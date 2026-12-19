using System.Text.Json;
using PhotinoNetUtils.Localization;
using PhotinoNetUtils.Services;

namespace ClipboardSync.Messaging;

// Response bodies. These are named records rather than anonymous types because the
// source-generated JSON context has to know every shape the app can serialize.

/// <summary>
///     Body for <c>app.bootstrap</c>: the initial state the interface needs on load in one round
///     trip. Every field keeps the exact shape of its individual message and stays available there
///     for reloads, settings changes and compatibility.
/// </summary>
internal sealed record AppBootstrapPayload(
    AppInfoPayload Info,
    SettingsPayload Settings,
    LocalePayload I18n);

/// <summary>Body for a bare <c>{ "ok": true }</c> acknowledgement.</summary>
internal sealed record OkPayload(bool Ok = true);

/// <summary>Body for <c>settings.get</c> and for the <c>settings.changed</c> event.</summary>
internal sealed record SettingsPayload(
    string DeviceName,
    string Language,
    string Theme,
    bool StartHidden,
    bool SyncEnabled,
    bool SyncText,
    bool SyncImages,
    bool SyncFiles,
    int HistoryLimit,
    int MaxImageMb,
    int MaxFileMb,
    string BlobDirectory);

/// <summary>Payload for <c>app.navigate</c>: the page the tray asked the interface to open.</summary>
internal sealed record AppNavigatePayload(string Page);

/// <summary>Request body for <c>app.pull</c>: which pushed event's body the page wants.</summary>
internal sealed record EventPullRequest(string Type);

/// <summary>Body for <c>app.pull</c>: the newest body the host pushed for that event type.</summary>
internal sealed record AppEventPayload(string Type, JsonElement? Data);

/// <summary>Body for <c>system.openUrl</c>.</summary>
internal sealed record OpenUrlRequest(string Url);
