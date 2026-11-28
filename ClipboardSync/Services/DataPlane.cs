using System.Text;
using ClipboardSync.Messaging;
using ClipboardSync.Models;
using Photino.NET;
using PhotinoNetUtils.Hosting;

namespace ClipboardSync.Services;

/// <summary>
///     The data plane: the clipboard history and the device board travel as binary
///     <see cref="DataBlock" />s, and a stored image as the file itself. The page asks through the
///     app's own scheme, so the answer is built here and never passes through an HTTP stack.
/// </summary>
internal static class DataPlane
{
    public const string BasePath = "/data";
    public const ushort HistoryKind = 1;
    public const ushort DevicesKind = 2;

    /// <summary>
    ///     A block stores a cell's byte length in a u16, so a longer value cannot travel in one and
    ///     the block refuses to build. A single oversized clipboard text would therefore hide the
    ///     whole board, so a cell is clipped to this; the store keeps the full value and the copy
    ///     and apply paths read it from there.
    /// </summary>
    private const int MaxCellBytes = ushort.MaxValue;

    private static string _baseUrl = $"{WindowManager.AppScheme}://app/data";

    /// <summary>
    ///     The prefix the page asks under. It is the app's own scheme in a release build; a debug
    ///     build points it at the dev server's proxy, which forwards to the host.
    /// </summary>
    public static string BaseUrl
    {
        get => _baseUrl;
        set
        {
            if (value.Length > 0)
                _baseUrl = value;
        }
    }

    /// <summary>Answers one data route, or null when the path is not one of them.</summary>
    public static async Task<PhotinoResourceResponse?> HandleAsync(string path)
    {
        switch (path)
        {
            case $"{BasePath}/history":
                var (history, historyTotal) = await HistoryAsync();
                return Block(history, historyTotal);

            case $"{BasePath}/devices":
                var (devices, devicesTotal) = await DevicesAsync();
                return Block(devices, devicesTotal);
        }

        if (path.StartsWith($"{BasePath}/image/", StringComparison.Ordinal))
            return Image(await ImagePathAsync(path[(BasePath.Length + "/image/".Length)..]));

        return null;
    }

    /// <summary>The history block and how many rows it was built from.</summary>
    public static async Task<(byte[] Body, int Total)> HistoryAsync()
    {
        // The window is already up while the store finishes its cleanup, so a first request can
        // arrive before the schema exists.
        await ClipboardStore.Instance.Ready;

        var block = BuildHistory(await SyncService.Instance.HistoryForDataAsync());
        return (block.Build(), block.Count);
    }

    /// <summary>The device board block and how many rows it was built from.</summary>
    public static async Task<(byte[] Body, int Total)> DevicesAsync()
    {
        await ClipboardStore.Instance.Ready;

        var block = BuildDevices(await SyncService.Instance.DevicesForDataAsync());
        return (block.Build(), block.Count);
    }

    /// <summary>The stored file of an image item, or null when there is none.</summary>
    public static async Task<string?> ImagePathAsync(string id)
    {
        if (id.Length == 0)
            return null;

        await ClipboardStore.Instance.Ready;

        var record = await ClipboardStore.Instance.FindAsync(Uri.UnescapeDataString(id));

        if (record is not { Kind: "image", DataFile: { Length: > 0 } stored })
            return null;

        // The stored path is relative to the app's data directory, not to the process.
        var file = Path.Combine(Constants.DataDirectory, stored);
        return System.IO.File.Exists(file) ? file : null;
    }

    private static PhotinoResourceResponse Block(byte[] body, int total) =>
        new()
        {
            Headers =
                $"Content-Type: {DataBlock.ContentType}\r\n" +
                $"Cache-Control: no-store\r\n" +
                $"{DataBlock.TotalHeader}: {total}",
            Body = new MemoryStream(body)
        };

    private static PhotinoResourceResponse Image(string? file) =>
        file is null
            ? new()
            {
                StatusCode = 404,
                Headers = "Content-Type: text/plain; charset=utf-8\r\nCache-Control: no-store",
                Body = new MemoryStream("Not found"u8.ToArray())
            }
            : new()
            {
                // A picture is megabytes; the native layer streams it from disk, and the web view's
                // own cache keeps it until the file changes.
                Headers = "Content-Type: image/png\r\nCache-Control: public, max-age=600",
                FilePath = file
            };

    private static DataBlock BuildHistory(HistoryPayload payload)
    {
        var block = new DataBlock(HistoryKind)
            .Text("id")
            .Text("originDeviceId")
            .Text("originDeviceName")
            .Text("kind")
            .Text("content")
            .Text("meta")
            .Text("direction")
            .Text("status")
            .Text("files")
            .Number("at")
            .Number("reached")
            .Number("peers")
            .Number("totalBytes")
            .Number("progress");

        // Rows are written in the order the store returns them, duplicates included: copying the same
        // text twice is two entries in the history, not one.
        foreach (var item in payload.Items)
            block.Row(
                [
                    item.Id,
                    item.OriginDeviceId,
                    Cell(item.OriginDeviceName),
                    item.Kind,
                    Cell(item.Content),
                    Cell(item.Meta ?? ""),
                    item.Direction,
                    item.Status,
                    Files(item.Files)
                ],
                item.At,
                item.Reached,
                item.Peers,
                item.TotalBytes,
                item.Progress);

        return block;
    }

    private static DataBlock BuildDevices(DevicesPayload payload)
    {
        var block = new DataBlock(DevicesKind)
            .Text("scope")
            .Text("id")
            .Text("name")
            .Text("host")
            .Number("port")
            .Number("self")
            .Number("online")
            .Number("items");

        block.Row(["self", payload.Self.Id, Cell(payload.Self.Name), ""],
            0, payload.Self.Self ? 1 : 0, payload.Self.Online ? 1 : 0, payload.Self.ItemCount);

        foreach (var peer in payload.Peers)
            block.Row(["peer", peer.Id, Cell(peer.Name), ""],
                0, peer.Self ? 1 : 0, peer.Online ? 1 : 0, peer.ItemCount);

        foreach (var device in payload.Discovered)
            block.Row(["discovered", device.Id, Cell(device.Name), Cell(device.Host)], device.Port, 0, 0, 0);

        return block;
    }

    /// <summary>
    ///     The files of a file item as one string: path, size and directory flag, with unit and
    ///     record separators, which a path cannot contain. Only the complete entries that fit are
    ///     sent, so the interface never reads a half-written one.
    /// </summary>
    private static string Files(ClipboardFileEntry[]? files)
    {
        if (files is not { Length: > 0 })
            return "";

        var builder = new StringBuilder();
        var used = 0;

        foreach (var file in files)
        {
            var entry = $"{file.Path}\u001f{file.Size}\u001f{(file.Directory ? 1 : 0)}";
            var length = Encoding.UTF8.GetByteCount(entry) + (builder.Length > 0 ? 1 : 0);

            if (used + length > MaxCellBytes)
                break;

            if (builder.Length > 0)
                builder.Append('\u001e');

            builder.Append(entry);
            used += length;
        }

        return builder.ToString();
    }

    private static string Cell(string value) =>
        Encoding.UTF8.GetByteCount(value) <= MaxCellBytes ? value : Clip(value);

    /// <summary>Keeps the start of a value, stopping on a character boundary.</summary>
    private static string Clip(string value)
    {
        var bytes = Encoding.UTF8.GetBytes(value);
        var length = MaxCellBytes;

        while (length > 0 && (bytes[length] & 0xC0) == 0x80)
            length--;

        return Encoding.UTF8.GetString(bytes, 0, length);
    }
}
