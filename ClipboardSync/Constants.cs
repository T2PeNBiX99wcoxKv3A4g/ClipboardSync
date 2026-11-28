global using PhotinoNetUtils.Extensions;
global using PhotinoNetUtils.Utils;
using JetBrains.Annotations;
using PhotinoNetUtils;
using Serilog;

namespace ClipboardSync;

[PublicAPI]
public static class Constants
{
#if DEBUG
    [PublicAPI] internal const bool IsDebugMode = true;
#else
    [PublicAPI] internal const bool IsDebugMode = false;
#endif

    public const string Name = "ClipboardSync";
    public const string WindowTitle = Name;

    /// <summary>The Vite dev server a Debug build loads the interface from.</summary>
    public const string DevServerUrl = "http://127.0.0.1:3300";

    /// <summary>
    ///     The shared "Core" logger. Resolved from the configured <see cref="Log.Logger" /> on every
    ///     access, so it must not be captured before <see cref="Logging.Initialize" /> has run.
    /// </summary>
    internal static ILogger Logger => Log.Logger.ForContext("SourceContext", "Core");

    /// <summary>
    ///     Where the settings live: <c>%APPDATA%\ClipboardSync</c> (roaming).
    /// </summary>
    internal static string SettingsDirectory => AppPaths.SettingsDirectory(Name);

    /// <summary>Where <see cref="Logging" /> writes its rolling files.</summary>
    internal static string LogDirectory => AppPaths.LogDirectory(Name);

    /// <summary>
    ///     A directory we own, used as the host's content root. The scheme host serves a
    ///     <c>wwwroot</c> folder from it when one is present, which without the folder would land
    ///     next to the executable.
    /// </summary>
    internal static string DataDirectory => AppPaths.DataDirectory(Name);
}