using System.Text.Json;
using ClipboardSync.Messaging;
using PhotinoNetUtils.Localization;
using PhotinoNetUtils.Messaging;
using PhotinoNetUtils.Services;

namespace ClipboardSync.Services;

/// <summary>
///     Answers <c>app.bootstrap</c> with everything the interface reads while it starts, so the first
///     paint waits for one bridge round trip instead of one per surface. Each field keeps the exact
///     payload shape of its individual message, and those messages remain registered for reloads,
///     settings changes and compatibility.
/// </summary>
[Singleton]
internal partial class BootstrapService
{
    private static readonly Lazy<IReadOnlyList<string>?> DefaultLocaleKeys =
        new(ReadDefaultLocaleKeys);

    private BootstrapService() => NativeBridge.MessageReceived += HandleMessageAsync;

    private Task<NativeResponse?> HandleMessageAsync(NativeContext context) =>
        Task.FromResult(context.Request.Type == "app.bootstrap" ? Bootstrap(context) : null);

    private static NativeResponse Bootstrap(NativeContext context)
    {
        var info = new AppInfoPayload(
            AppBuild.Version,
            AppBuild.Platform,
            Constants.LogDirectory,
            WindowManager.Instance.DrawsWindowCorners,
            AppBuild.Debug);

        return context.Reply("app.bootstrap.result",
            new AppBootstrapPayload(info, SettingsService.Instance.CurrentPayload, LocalePayloadNow()));
    }

    /// <summary>
    ///     Builds the same <see cref="LocalePayload" /> the shared <c>i18n.get</c> handler answers with,
    ///     using the default locale's keys so every shipped translation key is included with its
    ///     fallback already resolved.
    /// </summary>
    private static LocalePayload LocalePayloadNow()
    {
        var locale = Localization.CurrentLanguage;
        var strings = new Dictionary<string, string>(Localization.KeyComparer);

        if (DefaultLocaleKeys.Value is { } keys)
            foreach (var key in keys)
                strings[key] = Localization.Get(locale, key);

        return new(locale, strings, Localization.AvailableLocales);
    }

    private static IReadOnlyList<string>? ReadDefaultLocaleKeys()
    {
        try
        {
            var resource = $"ClipboardSync.Resources.i18n.{Localization.DefaultLocale}.jsonc";
            using var stream = typeof(BootstrapService).Assembly.GetManifestResourceStream(resource);

            if (stream is null)
                return null;

            using var document = JsonDocument.Parse(stream, new JsonDocumentOptions
            {
                CommentHandling = JsonCommentHandling.Skip,
                AllowTrailingCommas = true
            });

            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            List<string> keys = [];

            foreach (var property in document.RootElement.EnumerateObject())
                if (seen.Add(property.Name))
                    keys.Add(property.Name);

            return keys;
        }
        catch (Exception ex)
        {
            Constants.Logger.Debug(ex, "Could not read the default locale keys for bootstrap");
            return null;
        }
    }
}
