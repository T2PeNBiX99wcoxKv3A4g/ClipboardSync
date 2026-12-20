using System.Collections.Concurrent;
using System.Text.Json;
using ClipboardSync.Messaging;
using ClipboardSync.Models;
using ClipboardSync.Security;
using Microsoft.Data.Sqlite;
using PhotinoNetUtils.Data;

namespace ClipboardSync.Services;

/// <summary>
///     The replicated clipboard board in SQLite through the shared <see cref="SqliteDatabase" />:
///     readers run on their own connections, writes are serialized per file, and busy operations are
///     retried. Delivery state and file manifests are stored as JSON columns; the rows themselves
///     remain easy to inspect with any SQLite client.
/// </summary>
[Singleton]
internal partial class ClipboardStore
{
    private const string CreateSchema =
        """
        CREATE TABLE IF NOT EXISTS Items (
            Id TEXT NOT NULL CONSTRAINT PK_Items PRIMARY KEY,
            OriginDeviceId TEXT NOT NULL,
            OriginDeviceName TEXT NOT NULL,
            Kind TEXT NOT NULL,
            Content TEXT NOT NULL,
            Meta TEXT NULL,
            DataFile TEXT NULL,
            Hash TEXT NULL,
            At INTEGER NOT NULL,
            TotalBytes INTEGER NOT NULL DEFAULT 0,
            Progress INTEGER NOT NULL DEFAULT 0,
            Files TEXT NULL,
            Roots TEXT NULL,
            PendingFor TEXT NOT NULL DEFAULT '[]',
            DeliveredTo TEXT NOT NULL DEFAULT '[]',
            FailedFor TEXT NOT NULL DEFAULT '[]'
        );
        CREATE INDEX IF NOT EXISTS IX_Items_At ON Items (At DESC);
        CREATE TABLE IF NOT EXISTS Meta (
            Key TEXT NOT NULL CONSTRAINT PK_Meta PRIMARY KEY,
            Value TEXT NOT NULL
        );
        """;

    private const string SelectColumns =
        "Id, OriginDeviceId, OriginDeviceName, Kind, Content, Meta, DataFile, Hash, At, TotalBytes, Progress, Files, Roots, PendingFor, DeliveredTo, FailedFor";

    private static readonly string DatabasePath = Path.Combine(Constants.DataDirectory, "history.db");
    private static readonly string LegacyPath = Path.Combine(Constants.DataDirectory, "history.json");

    private readonly SqliteDatabase _database;
    private readonly ConcurrentDictionary<string, long> _progress = new(StringComparer.Ordinal);

    /// <summary>Completes once the schema exists; the data plane waits for it before it reads.</summary>
    private readonly TaskCompletionSource _ready = new(TaskCreationOptions.RunContinuationsAsynchronously);

    private ClipboardStore()
    {
        Directory.CreateDirectory(Constants.DataDirectory);
        _database = new SqliteDatabase(DatabasePath);
    }

    /// <summary>Items at or before this time were cleared and must not come back.</summary>
    public long ClearAt { get; private set; }

    /// <summary>Completes once the store can answer, whether or not the setup itself succeeded.</summary>
    public Task Ready => _ready.Task;

    /// <summary>
    ///     Creates the schema, imports an older history.json once, and removes interrupted incoming
    ///     items. It runs beside the window starting up; a reader that arrives early waits on
    ///     <see cref="Ready" /> instead of the launch waiting for the whole cleanup.
    /// </summary>
    public async Task InitializeAsync()
    {
        // The schema is what a reader needs; the cleanup below can take longer on a big history, so
        // it runs after Ready instead of holding the first query behind it.
        try
        {
            var schema = await _database.WriteAsync(async (connection, transaction, token) =>
            {
                await using var command = connection.CreateCommand();
                command.Transaction = transaction;
                command.CommandText = CreateSchema;
                await command.ExecuteNonQueryAsync(token);
            });
            schema.GetOrThrow();

            await MigrateLegacyAsync();
            ClearAt = await ReadClearAtAsync();
        }
        finally
        {
            _ready.TrySetResult();
        }

        // Normalise interrupted or contradictory delivery state before anything reads the board.
        try
        {
            await NormalizeDeliveriesAsync();
        }
        catch (Exception ex)
        {
            Constants.Logger.Warning(ex, "Failed to normalize clipboard delivery state");
        }

        // A cleanup that fails leaves files behind but the store itself usable, so it must not stop
        // the services from starting.
        try
        {
            await CleanupAsync();
        }
        catch (Exception ex)
        {
            Constants.Logger.Warning(ex, "Failed to clean up the clipboard store");
        }
    }

    /// <summary>Newest first. Reads never take the write gate: SQLite sees the last committed snapshot.</summary>
    public async Task<IReadOnlyList<ClipboardRecord>> SnapshotAsync()
    {
        var result = await _database.ReadAsync(async (connection, token) =>
        {
            await using var command = connection.CreateCommand();
            command.CommandText = $"SELECT {SelectColumns} FROM Items ORDER BY At DESC";

            var items = new List<ClipboardRecord>();
            await using var reader = await command.ExecuteReaderAsync(token);

            while (await reader.ReadAsync(token))
                items.Add(OverlayProgress(ReadRecord(reader)));

            return (IReadOnlyList<ClipboardRecord>)items;
        });

        return result.GetOrElse(ex =>
        {
            Constants.Logger.Warning(ex, "Failed to read the clipboard history");
            return [];
        });
    }

    public async Task<ClipboardRecord?> FindAsync(string id)
    {
        var result = await _database.ReadAsync<ClipboardRecord?>(async (connection, token) =>
        {
            await using var command = connection.CreateCommand();
            command.CommandText = $"SELECT {SelectColumns} FROM Items WHERE Id = $id";
            command.Parameters.AddWithValue("$id", id);

            await using var reader = await command.ExecuteReaderAsync(token);
            return await reader.ReadAsync(token) ? OverlayProgress(ReadRecord(reader)) : null;
        });

        return result.GetOrElse(ex =>
        {
            Constants.Logger.Warning(ex, "Failed to read a clipboard item");
            return null;
        });
    }

    /// <summary>Clears every item and its local files, and remembers when it happened.</summary>
    public async Task<long> ClearAsync()
    {
        // Take the timestamp under the same write gate as the delete, so two clears cannot make
        // the recorded cut-off move backwards.
        var result = await _database.WriteAsync(async (connection, transaction, token) =>
        {
            var at = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var removed = await ClearLockedAsync(connection, transaction, at, token);
            return (At: at, Removed: removed);
        });
        result.GetOrThrow();

        await ApplyClearAsync(result.Value.At, result.Value.Removed);
        return result.Value.At;
    }

    /// <summary>Applies a clear from a peer only when it is newer than the local one.</summary>
    public async Task<bool> ClearIfNewerAsync(long at)
    {
        if (at <= ClearAt)
            return false;

        var result = await _database.WriteAsync(async (connection, transaction, token) =>
        {
            if (at <= await ReadClearAtAsync(connection, transaction, token))
                return (Cleared: false, Removed: new List<(string Id, string? DataFile)>());

            return (Cleared: true, Removed: await ClearLockedAsync(connection, transaction, at, token));
        });
        result.GetOrThrow();

        if (!result.Value.Cleared)
            return false;

        await ApplyClearAsync(at, result.Value.Removed);
        return true;
    }

    private static async Task<List<(string Id, string? DataFile)>> ClearLockedAsync(SqliteConnection connection,
        SqliteTransaction transaction, long at, CancellationToken token)
    {
        var removed = new List<(string Id, string? DataFile)>();
        await using (var select = connection.CreateCommand())
        {
            select.Transaction = transaction;
            select.CommandText = "SELECT Id, DataFile FROM Items";

            await using var reader = await select.ExecuteReaderAsync(token);
            while (await reader.ReadAsync(token))
                removed.Add((reader.GetString(0), reader.IsDBNull(1) ? null : reader.GetString(1)));
        }

        await using (var delete = connection.CreateCommand())
        {
            delete.Transaction = transaction;
            delete.CommandText = "DELETE FROM Items";
            await delete.ExecuteNonQueryAsync(token);
        }

        await using (var meta = connection.CreateCommand())
        {
            meta.Transaction = transaction;
            meta.CommandText =
                "INSERT INTO Meta (Key, Value) VALUES ('history.clearedAt', $value) " +
                "ON CONFLICT(Key) DO UPDATE SET Value = excluded.Value";
            meta.Parameters.AddWithValue("$value", at.ToString());
            await meta.ExecuteNonQueryAsync(token);
        }

        return removed;
    }

    private async Task ApplyClearAsync(long at, List<(string Id, string? DataFile)> removed)
    {
        ClearAt = at;
        _progress.Clear();

        foreach (var (id, dataFile) in removed)
        {
            await DeleteBinaryAsync(dataFile);
            await ClipboardFiles.DeleteViewAsync(id);
        }

        await BlobStore.GarbageCollectAsync([]);
    }

    private static async Task<long> ReadClearAtAsync(SqliteConnection connection, SqliteTransaction? transaction,
        CancellationToken token)
    {
        await using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "SELECT Value FROM Meta WHERE Key = 'history.clearedAt'";

        var value = await command.ExecuteScalarAsync(token);
        return value is string text && long.TryParse(text, out var at) ? at : 0;
    }

    private async Task<long> ReadClearAtAsync()
    {
        var result = await _database.ReadAsync((connection, token) => ReadClearAtAsync(connection, null, token));
        return result.GetOrThrow();
    }

    /// <summary>Adds an item once. Returns false when the id is already known or the item predates a clear.</summary>
    public async Task<bool> AddAsync(ClipboardRecord record)
    {
        if (record.At <= ClearAt)
            return false;

        var result = await _database.WriteAsync(async (connection, transaction, token) =>
        {
            if (record.At <= await ReadClearAtAsync(connection, transaction, token))
                return (Added: false, Removed: new List<(string Id, string? DataFile)>(), Hashes: new List<string>());

            await using var command = connection.CreateCommand();
            command.Transaction = transaction;
            command.CommandText =
                """
                INSERT OR IGNORE INTO Items
                    (Id, OriginDeviceId, OriginDeviceName, Kind, Content, Meta, DataFile, Hash, At,
                     TotalBytes, Progress, Files, Roots, PendingFor, DeliveredTo, FailedFor)
                VALUES
                    ($id, $originId, $originName, $kind, $content, $meta, $dataFile, $hash, $at,
                     $totalBytes, $progress, $files, $roots, $pending, $delivered, $failed);
                """;

            AddRecordParameters(command, record);
            var added = await command.ExecuteNonQueryAsync(token) > 0;

            var removed = new List<(string Id, string? DataFile)>();
            var hashes = new List<string>();
            if (added)
            {
                removed = await TrimAsync(connection, transaction, token);
                if (removed.Count > 0)
                    hashes = new List<string>(await ReadHashesAsync(connection, transaction, token));
            }

            return (Added: added, Removed: removed, Hashes: hashes);
        });
        result.GetOrThrow();

        var (added, removedItems, removedHashes) = result.Value;
        if (added)
        {
            foreach (var (id, dataFile) in removedItems)
            {
                await DeleteBinaryAsync(dataFile);
                await ClipboardFiles.DeleteViewAsync(id);
                _progress.TryRemove(id, out _);
            }

            if (removedItems.Count > 0)
                await BlobStore.GarbageCollectAsync(removedHashes);
        }

        return added;
    }

    public Task MarkPendingAsync(string id, string peerId) => UpdateDeliveryAsync(id, peerId, DeliveryState.Pending);

    public Task MarkDeliveredAsync(string id, string peerId) => UpdateDeliveryAsync(id, peerId, DeliveryState.Delivered);

    public Task MarkFailedAsync(string id, string peerId) => UpdateDeliveryAsync(id, peerId, DeliveryState.Failed);

    /// <summary>Transient progress for the interface; it is not written on every chunk.</summary>
    public void SetProgress(string id, long progress) => _progress[id] = progress;

    /// <summary>
    ///     Moves the transient progress forward only. One item can be served to several devices at
    ///     the same time and each session reports its own bytes, so a later report is not always the
    ///     larger one and the line on the board must not move backwards.
    /// </summary>
    public void AdvanceProgress(string id, long progress) =>
        _progress.AddOrUpdate(id, progress, (_, current) => Math.Max(current, progress));

    /// <summary>Marks a received file item complete.</summary>
    public async Task CompleteFileAsync(string id)
    {
        var result = await _database.WriteAsync(async (connection, transaction, token) =>
        {
            await using var command = connection.CreateCommand();
            command.Transaction = transaction;
            command.CommandText = "UPDATE Items SET Progress = TotalBytes WHERE Id = $id";
            command.Parameters.AddWithValue("$id", id);
            await command.ExecuteNonQueryAsync(token);
        });
        result.GetOrThrow();
        _progress.TryRemove(id, out _);
    }

    /// <summary>Forgets a device's delivery state when it is unpaired.</summary>
    public async Task ForgetPeerAsync(string peerId)
    {
        var result = await _database.WriteAsync(async (connection, transaction, token) =>
        {
            await using var select = connection.CreateCommand();
            select.Transaction = transaction;
            select.CommandText = $"SELECT {SelectColumns} FROM Items";

            var changed = new List<ClipboardRecord>();
            await using (var reader = await select.ExecuteReaderAsync(token))
                while (await reader.ReadAsync(token))
                    changed.Add(ReadRecord(reader));

            foreach (var record in changed)
            {
                var touched = record.PendingFor.RemoveAll(peer => peer == peerId) > 0;
                touched |= record.DeliveredTo.RemoveAll(peer => peer == peerId) > 0;
                touched |= record.FailedFor.RemoveAll(peer => peer == peerId) > 0;

                if (touched)
                    await UpdateAsync(connection, transaction, record, token);
            }
        });
        result.GetOrThrow();
    }

    /// <summary>Removes an item and its local files.</summary>
    public async Task RemoveAsync(string id)
    {
        var result = await _database.WriteAsync<(ClipboardRecord Record, IEnumerable<string> Hashes)?>(
            async (connection, transaction, token) =>
            {
                var record = await ReadOneAsync(connection, transaction, id, token);

                if (record is null)
                    return null;

                await using (var command = connection.CreateCommand())
                {
                    command.Transaction = transaction;
                    command.CommandText = "DELETE FROM Items WHERE Id = $id";
                    command.Parameters.AddWithValue("$id", id);
                    await command.ExecuteNonQueryAsync(token);
                }

                var hashes = await ReadHashesAsync(connection, transaction, token);
                return (record, hashes);
            });
        result.GetOrThrow();

        if (result.Value is not { Record: var removed, Hashes: var hashes })
            return;

        await DeleteRecordFilesAsync(removed);
        _progress.TryRemove(id, out _);
        await BlobStore.GarbageCollectAsync(hashes);
    }

    /// <summary>Drops blobs no item refers to, for example after a refused capture.</summary>
    public async Task CollectGarbageAsync() =>
        await BlobStore.GarbageCollectAsync(await ReadHashesAsync());

    private async Task UpdateDeliveryAsync(string id, string peerId, DeliveryState state)
    {
        var result = await _database.WriteAsync(async (connection, transaction, token) =>
        {
            var record = await ReadOneAsync(connection, transaction, id, token);

            if (record is null)
                return;

            switch (state)
            {
                case DeliveryState.Pending:
                    record.FailedFor.RemoveAll(peer => peer == peerId);
                    if (!record.DeliveredTo.Contains(peerId) && !record.PendingFor.Contains(peerId))
                        record.PendingFor.Add(peerId);
                    break;

                case DeliveryState.Delivered:
                    record.PendingFor.RemoveAll(peer => peer == peerId);
                    record.FailedFor.RemoveAll(peer => peer == peerId);
                    if (!record.DeliveredTo.Contains(peerId))
                        record.DeliveredTo.Add(peerId);
                    break;

                case DeliveryState.Failed:
                    record.PendingFor.RemoveAll(peer => peer == peerId);
                    if (!record.DeliveredTo.Contains(peerId) && !record.FailedFor.Contains(peerId))
                        record.FailedFor.Add(peerId);
                    break;
            }

            await UpdateAsync(connection, transaction, record, token);
        });
        result.GetOrThrow();
    }

    private static async Task<List<(string Id, string? DataFile)>> TrimAsync(SqliteConnection connection,
        SqliteTransaction transaction, CancellationToken token)
    {
        var limit = Math.Clamp(SettingsService.Instance.Current.HistoryLimit, 10, 5000);
        var removed = new List<(string Id, string? DataFile)>();

        await using (var select = connection.CreateCommand())
        {
            select.Transaction = transaction;
            select.CommandText = "SELECT Id, DataFile FROM Items ORDER BY At DESC LIMIT -1 OFFSET $limit";
            select.Parameters.AddWithValue("$limit", limit);

            await using var reader = await select.ExecuteReaderAsync(token);
            while (await reader.ReadAsync(token))
                removed.Add((reader.GetString(0), reader.IsDBNull(1) ? null : reader.GetString(1)));
        }

        foreach (var (id, _) in removed)
        {
            await using var delete = connection.CreateCommand();
            delete.Transaction = transaction;
            delete.CommandText = "DELETE FROM Items WHERE Id = $id";
            delete.Parameters.AddWithValue("$id", id);
            await delete.ExecuteNonQueryAsync(token);
        }

        return removed;
    }

    private async Task MigrateLegacyAsync()
    {
        if (!File.Exists(LegacyPath))
            return;

        try
        {
            var countResult = await _database.ReadAsync(async (connection, token) =>
            {
                await using var count = connection.CreateCommand();
                count.CommandText = "SELECT COUNT(*) FROM Items";
                return Convert.ToInt64(await count.ExecuteScalarAsync(token));
            });

            if (countResult.GetOrThrow() > 0)
            {
                File.Move(LegacyPath, LegacyPath + ".migrated", true);
                return;
            }

            var json = await File.ReadAllTextAsync(LegacyPath);
            var stored = JsonSerializer.Deserialize(json, AppJsonContext.Default.ClipboardRecordArray) ?? [];

            var migrate = await _database.WriteAsync(async (connection, transaction, token) =>
            {
                foreach (var record in stored)
                {
                    await using var insert = connection.CreateCommand();
                    insert.Transaction = transaction;
                    insert.CommandText =
                        """
                        INSERT OR IGNORE INTO Items
                            (Id, OriginDeviceId, OriginDeviceName, Kind, Content, Meta, DataFile, Hash, At,
                             TotalBytes, Progress, Files, Roots, PendingFor, DeliveredTo, FailedFor)
                        VALUES
                            ($id, $originId, $originName, $kind, $content, $meta, $dataFile, $hash, $at,
                             $totalBytes, $progress, $files, $roots, $pending, $delivered, $failed);
                        """;
                    AddRecordParameters(insert, record);
                    await insert.ExecuteNonQueryAsync(token);
                }
            });
            migrate.GetOrThrow();

            File.Move(LegacyPath, LegacyPath + ".migrated", true);
            Constants.Logger.Information("Migrated {Count} clipboard items from history.json", stored.Length);
        }
        catch (Exception ex)
        {
            Constants.Logger.Warning(ex, "Failed to migrate history.json");
        }
    }

    /// <summary>
    ///     Heals rows written by older builds: a delivered peer never also stays pending or failed,
    ///     and an in-flight pending marker left by a dead process becomes retryable again.
    /// </summary>
    private async Task NormalizeDeliveriesAsync()
    {
        var result = await _database.WriteAsync(async (connection, transaction, token) =>
        {
            var records = new List<ClipboardRecord>();

            await using (var select = connection.CreateCommand())
            {
                select.Transaction = transaction;
                select.CommandText = $"SELECT {SelectColumns} FROM Items";

                await using var reader = await select.ExecuteReaderAsync(token);
                while (await reader.ReadAsync(token))
                    records.Add(ReadRecord(reader));
            }

            foreach (var record in records)
            {
                var changed = false;

                foreach (var peer in record.DeliveredTo)
                {
                    changed |= record.PendingFor.RemoveAll(id => id == peer) > 0;
                    changed |= record.FailedFor.RemoveAll(id => id == peer) > 0;
                }

                if (record.PendingFor.Count > 0)
                {
                    foreach (var peer in record.PendingFor)
                        if (!record.DeliveredTo.Contains(peer) && !record.FailedFor.Contains(peer))
                            record.FailedFor.Add(peer);

                    record.PendingFor.Clear();
                    changed = true;
                }

                if (changed)
                    await UpdateAsync(connection, transaction, record, token);
            }
        });
        result.GetOrThrow();
    }

    private async Task CleanupAsync()
    {
        var localId = DeviceIdentity.Instance.Id;
        var itemsResult = await _database.ReadAsync(async (connection, token) =>
        {
            var items = new List<ClipboardRecord>();
            await using var command = connection.CreateCommand();
            command.CommandText = $"SELECT {SelectColumns} FROM Items";
            await using var reader = await command.ExecuteReaderAsync(token);
            while (await reader.ReadAsync(token))
                items.Add(ReadRecord(reader));
            return items;
        });
        var items = itemsResult.GetOrThrow();

        var incomplete = items
            .Where(item => item.Kind == "file" &&
                           item.OriginDeviceId != localId &&
                           item.Progress < item.TotalBytes)
            .ToArray();

        if (incomplete.Length > 0)
        {
            var deleteResult = await _database.WriteAsync(async (connection, transaction, token) =>
            {
                foreach (var item in incomplete)
                {
                    await using var delete = connection.CreateCommand();
                    delete.Transaction = transaction;
                    delete.CommandText = "DELETE FROM Items WHERE Id = $id";
                    delete.Parameters.AddWithValue("$id", item.Id);
                    await delete.ExecuteNonQueryAsync(token);
                }
            });
            deleteResult.GetOrThrow();

            foreach (var item in incomplete)
            {
                await DeleteRecordFilesAsync(item);
                items.Remove(item);
            }
        }

        var ids = items.Select(item => item.Id).ToHashSet(StringComparer.Ordinal);
        var views = Path.Combine(Constants.DataDirectory, "clipboard", "items");

        if (Directory.Exists(views))
            try
            {
                foreach (var directory in Directory.EnumerateDirectories(views))
                    if (!ids.Contains(Path.GetFileName(directory)))
                        await ClipboardFiles.DeleteViewAsync(Path.GetFileName(directory));
            }
            catch (Exception ex)
            {
                Constants.Logger.Debug(ex, "Failed to clean up clipboard views");
            }

        await BlobStore.GarbageCollectAsync(items.SelectMany(item => item.Files ?? [])
            .Where(entry => !entry.Directory && entry.Hash.Length == 64)
            .Select(entry => entry.Hash));
    }

    private async Task<IEnumerable<string>> ReadHashesAsync()
    {
        var result = await _database.ReadAsync((connection, token) => ReadHashesAsync(connection, null, token));
        return result.GetOrThrow();
    }

    private static async Task<IEnumerable<string>> ReadHashesAsync(SqliteConnection connection,
        SqliteTransaction? transaction, CancellationToken token)
    {
        await using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "SELECT Files FROM Items WHERE Files IS NOT NULL";

        var hashes = new List<string>();
        await using var reader = await command.ExecuteReaderAsync(token);
        while (await reader.ReadAsync(token))
        {
            var files = JsonSerializer.Deserialize(reader.GetString(0), AppJsonContext.Default.ClipboardFileEntryArray);
            if (files is null)
                continue;

            hashes.AddRange(files.Where(entry => !entry.Directory && entry.Hash.Length == 64)
                .Select(entry => entry.Hash));
        }

        return hashes;
    }

    private static async Task<ClipboardRecord?> ReadOneAsync(SqliteConnection connection,
        SqliteTransaction transaction, string id, CancellationToken token)
    {
        await using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = $"SELECT {SelectColumns} FROM Items WHERE Id = $id";
        command.Parameters.AddWithValue("$id", id);

        await using var reader = await command.ExecuteReaderAsync(token);
        return await reader.ReadAsync(token) ? ReadRecord(reader) : null;
    }

    private static ClipboardRecord ReadRecord(SqliteDataReader reader) => new()
    {
        Id = reader.GetString(0),
        OriginDeviceId = reader.GetString(1),
        OriginDeviceName = reader.GetString(2),
        Kind = reader.GetString(3),
        Content = reader.GetString(4),
        Meta = reader.IsDBNull(5) ? null : reader.GetString(5),
        DataFile = reader.IsDBNull(6) ? null : reader.GetString(6),
        Hash = reader.IsDBNull(7) ? null : reader.GetString(7),
        At = reader.GetInt64(8),
        TotalBytes = reader.GetInt64(9),
        Progress = reader.GetInt64(10),
        Files = ParseFiles(reader.IsDBNull(11) ? null : reader.GetString(11)),
        Roots = ParseStrings(reader.IsDBNull(12) ? null : reader.GetString(12)),
        PendingFor = ParseStrings(reader.IsDBNull(13) ? null : reader.GetString(13)) ?? [],
        DeliveredTo = ParseStrings(reader.IsDBNull(14) ? null : reader.GetString(14)) ?? [],
        FailedFor = ParseStrings(reader.IsDBNull(15) ? null : reader.GetString(15)) ?? []
    };

    private ClipboardRecord OverlayProgress(ClipboardRecord record)
    {
        if (_progress.TryGetValue(record.Id, out var progress))
            record.Progress = progress;

        return record;
    }

    private static async Task UpdateAsync(SqliteConnection connection, SqliteTransaction transaction,
        ClipboardRecord record, CancellationToken token)
    {
        await using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText =
            """
            UPDATE Items SET
                OriginDeviceId = $originId, OriginDeviceName = $originName, Kind = $kind,
                Content = $content, Meta = $meta, DataFile = $dataFile, Hash = $hash, At = $at,
                TotalBytes = $totalBytes, Progress = $progress, Files = $files, Roots = $roots,
                PendingFor = $pending, DeliveredTo = $delivered, FailedFor = $failed
            WHERE Id = $id;
            """;
        AddRecordParameters(command, record);
        await command.ExecuteNonQueryAsync(token);
    }

    private static void AddRecordParameters(SqliteCommand command, ClipboardRecord record)
    {
        command.Parameters.AddWithValue("$id", record.Id);
        command.Parameters.AddWithValue("$originId", record.OriginDeviceId);
        command.Parameters.AddWithValue("$originName", record.OriginDeviceName);
        command.Parameters.AddWithValue("$kind", record.Kind);
        command.Parameters.AddWithValue("$content", record.Content);
        command.Parameters.AddWithValue("$meta", (object?)record.Meta ?? DBNull.Value);
        command.Parameters.AddWithValue("$dataFile", (object?)record.DataFile ?? DBNull.Value);
        command.Parameters.AddWithValue("$hash", (object?)record.Hash ?? DBNull.Value);
        command.Parameters.AddWithValue("$at", record.At);
        command.Parameters.AddWithValue("$totalBytes", record.TotalBytes);
        command.Parameters.AddWithValue("$progress", record.Progress);
        command.Parameters.AddWithValue("$files", JsonFiles(record.Files) ?? (object)DBNull.Value);
        command.Parameters.AddWithValue("$roots", JsonStrings(record.Roots) ?? (object)DBNull.Value);
        command.Parameters.AddWithValue("$pending", JsonStrings(record.PendingFor) ?? "[]");
        command.Parameters.AddWithValue("$delivered", JsonStrings(record.DeliveredTo) ?? "[]");
        command.Parameters.AddWithValue("$failed", JsonStrings(record.FailedFor) ?? "[]");
    }

    private static string? JsonFiles(List<ClipboardFileEntry>? files) =>
        files is null ? null : JsonSerializer.Serialize(files.ToArray(), AppJsonContext.Default.ClipboardFileEntryArray);

    private static string? JsonStrings(List<string>? values) =>
        values is null ? null : JsonSerializer.Serialize(values, AppJsonContext.Default.ListString);

    private static List<ClipboardFileEntry>? ParseFiles(string? json) =>
        json is null ? null : JsonSerializer.Deserialize(json, AppJsonContext.Default.ClipboardFileEntryArray)?.ToList();

    private static List<string>? ParseStrings(string? json) =>
        json is null ? null : JsonSerializer.Deserialize(json, AppJsonContext.Default.ListString);

    public static async Task<string> SaveBinaryAsync(string id, byte[] data, string extension)
    {
        var directory = Path.Combine(Constants.DataDirectory, "clipboard");
        Directory.CreateDirectory(directory);

        var name = id + extension;
        await File.WriteAllBytesAsync(Path.Combine(directory, name), data);
        return Path.Combine("clipboard", name);
    }

    public static async Task<byte[]?> ReadBinaryAsync(string? relativePath)
    {
        if (string.IsNullOrEmpty(relativePath))
            return null;

        var path = Path.Combine(Constants.DataDirectory, relativePath);
        return File.Exists(path) ? await File.ReadAllBytesAsync(path) : null;
    }

    private static async Task DeleteRecordFilesAsync(ClipboardRecord record)
    {
        await DeleteBinaryAsync(record.DataFile);
        await ClipboardFiles.DeleteViewAsync(record.Id);
    }

    private static Task DeleteBinaryAsync(string? relativePath)
    {
        if (string.IsNullOrEmpty(relativePath))
            return Task.CompletedTask;

        return Task.Run(() =>
        {
            Try.Run(() =>
            {
                var path = Path.Combine(Constants.DataDirectory, relativePath);
                if (Directory.Exists(path))
                    Directory.Delete(path, true);
                else if (File.Exists(path))
                    File.Delete(path);
            }).OnFailure(ex => Constants.Logger.Debug(ex, "Failed to delete {Path}", relativePath));
        });
    }

    private enum DeliveryState
    {
        Pending,
        Delivered,
        Failed
    }
}