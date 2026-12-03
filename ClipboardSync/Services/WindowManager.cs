using System.Text.Json;
using ClipboardSync.Hosting;
using ClipboardSync.Messaging;
using Photino.NET;
using PhotinoNetUtils.Interop;
using PhotinoNetUtils.Messaging;
using PhotinoNetUtils.Platform;
using PhotinoNetUtils.Services;

namespace ClipboardSync.Services;

/// <summary>
///     Owns the Photino window and the message loop: creation, hiding to the tray and bringing it
///     back.
/// </summary>
[Singleton]
internal partial class WindowManager
{
    /// <summary>
    ///     Per-app web view data folder. On Windows, Photino defaults to a WebView2 folder shared by
    ///     every Photino app, which breaks when another app holds it, so keep ours separate. It is
    ///     prepared once, before any window exists, so the browser can be warmed for the same folder.
    /// </summary>
    internal static string WebViewDataPath { get; set; } = Path.Combine(Constants.DataDirectory, "webview");

    private readonly Lock _gate = new();

    /// <summary>
    ///     How long the window may stay hidden before its page is dropped. A window that comes back
    ///     within it is exactly as fast as before; one left in the tray gives the page's memory back
    ///     after a minute instead of holding it all day.
    /// </summary>
    private static readonly TimeSpan SuspendDelay = TimeSpan.FromMinutes(1);

    /// <summary>The newest event of each type, held until the page reports in.</summary>
    private readonly Dictionary<string, string> _pending = new();

    /// <summary>
    ///     The newest event of each type as it was pushed, so a page that only received a ping can ask
    ///     for the body through <c>app.pull</c>.
    /// </summary>
    private readonly Dictionary<string, string> _latest = new();

    private bool _allowClose;
    private bool _hideWhenRendered;
    private PhotinoWindow? _mainWindow;

    /// <summary>Whether the interface has reported in; before that, pushing an event to it crashes.</summary>
    private bool _mainWindowReady;

    private PageSuspension? _pageSuspension;
    private WebViewRecovery? _webViewRecovery;

    private WindowManager() => NativeBridge.MessageReceived += HandleMessageAsync;

    /// <summary>
    ///     Whether the interface has to paint the window's rounded corners, because the platform leaves
    ///     an undecorated window without a frame (Linux).
    /// </summary>
    public bool DrawsWindowCorners { get; private set; }

    /// <summary>Address the window loads the interface from, set before the window is created.</summary>
    public string AppUrl { get; set; } = "";

    /// <summary>The scheme the page is served from, for example <c>clipboardsync</c>.</summary>
    public const string AppScheme = "clipboardsync";

    /// <summary>Whether the window is shown at startup instead of hiding to the tray.</summary>
    public bool ShowMainWindowOnStartup { get; set; } = true;

    /// <summary>Path to the extracted icon for the window, or null to keep the default.</summary>
    public string? IconPath { get; set; }

    /// <summary>
    ///     Whether closing the window hides it. Set once the tray reports whether it was really
    ///     created, so a missing tray can never leave the window hidden with no way back.
    /// </summary>
    public bool CloseToTray { get; set; }

    /// <summary>Raised once the window's native handle exists (the message loop is about to start).</summary>
    public event Action? MainWindowCreated;

    public void CreateMainWindow()
    {
        var window = new PhotinoWindow()
            // The native layer prints every property setter and message it handles. That is useful
            // while debugging, but it floods the log with JSON payloads in a release build.
            .SetLogVerbosity(Constants.IsDebugMode ? 3 : 0)
            .SetTitle(Constants.WindowTitle)
            .SetTemporaryFilesPath(WebViewDataPath)
            .SetUseOsDefaultSize(false)
            .SetSize(new(1180, 780))
            .SetMinSize(900, 600)
            // Only here so nothing flashes; the window is hidden once the interface has rendered.
            .SetMinimized(!ShowMainWindowOnStartup)
            .SetContextMenuEnabled(false)
            // A release is an app, not a browser: no developer tools and no browser shortcuts
            // (F5, Ctrl+R, F12). A debug build keeps both.
            .SetDevToolsEnabled(Constants.IsDebugMode)
            .SetBrowserAcceleratorKeysEnabled(Constants.IsDebugMode)
            .RegisterWebMessageReceivedHandler((sender, message) =>
                _ = NativeBridge.HandleMessageAsync(sender as PhotinoWindow, message))
            .RegisterWindowClosingHandler((_, _) =>
            {
                // Stay resident: closing the window hides it instead of shutting down.
                if (_allowClose || !CloseToTray)
                {
                    Log.Information("Main window closing (allowed)");
                    return false;
                }

                Log.Information("Main window closing -> hiding to the tray");
                HideMainWindow();
                return true;
            });

#if !DEBUG
        // Everything the page asks for — assets, calls and data — arrives through the app's scheme,
        // and this host answers it without an HTTP server. A debug build is served by Vite instead.
        window.RegisterResourceHandler(AppScheme, SchemeHost.Create().Handle);
#endif

        if (IconPath is { Length: > 0 } icon)
            window.SetIconFile(icon);

        // Windows keeps its native frame and only drops the non-client area, because the interface
        // draws the title bar. On Linux the GTK client-side frame is replaced by the interface's own
        // title bar; this is the same path AntiBot/URLCheck use.
        if (OperatingSystem.IsWindows())
            window.SetChromeless(true, keepFrame: true);

        window.RegisterWindowCreatedHandler((_, _) =>
        {
            if (OperatingSystem.IsWindows())
            {
                // Photino drops a Start Menu shortcut for the toast registration and never revisits
                // it, so a build that moved or changed its icon would keep the old one.
                StartMenuShortcut.Refresh(Constants.WindowTitle);
            }
            else if (OperatingSystem.IsLinux())
            {
                LinuxWindow.UseClientSideFrame(window.WindowHandle);

                // GTK only accepts the RGBA visual while the window is being realised, so the check
                // and the visual have to run after the native window exists.
#pragma warning disable CS0618 // Replaced by Photino's creation-time transparency, which is too early here.
                DrawsWindowCorners = LinuxWindow.EnableTransparency(window.WindowHandle);
#pragma warning restore CS0618
            }

            // Hiding a window while its web view is still starting leaves it blank, so it stays
            // minimised until the interface reports in (or the timeout below hides it anyway).
            if (!ShowMainWindowOnStartup)
            {
                _hideWhenRendered = true;
                Log.Information("Starting hidden; the window stays minimised until its interface has rendered");
                _ = Task.Delay(TimeSpan.FromMinutes(5)).ContinueWith(_ => HideWhenRendered());
            }

            MainWindowCreated?.Invoke();
        });

        _webViewRecovery = WebViewRecovery.Attach(window, AppUrl);
        window.Load(AppUrl);
        _mainWindow = window;

        // An idle history is a lot of page, so it is dropped once the window stayed hidden long
        // enough. The service also brings it back before the window appears, and tells us to hold
        // pushes until the interface reports in again.
        _pageSuspension = new PageSuspension(window, SuspendDelay);
        _pageSuspension.Suspended += () => _mainWindowReady = false;
        _pageSuspension.Resumed += AskInterfaceToReportIn;
    }

    /// <summary>Starts the message loop; blocks until the window is closed for good.</summary>
    public void Run()
    {
        // A real close ends the application; the tray icon and any helper window must not keep the
        // process resident once the window is gone.
        PhotinoApplication.Current.ShutdownMode = PhotinoShutdownMode.OnMainWindowClose;
        _mainWindow?.WaitForClose();
    }

    /// <summary>Shows the main window, restoring it first when it is hidden or minimised.</summary>
    public void ShowMainWindow(string? page = null)
    {
        Log.Information("Showing the main window");
        RunOnMainWindow(() =>
        {
            // The page starts loading before the window appears, so it is already there when it does.
            _pageSuspension?.Shown();
            Show(_mainWindow!);
        });

        if (page is { Length: > 0 })
            NotifyMainWindow("app.navigate", new AppNavigatePayload(page));
    }

    public void HideMainWindow()
    {
        Log.Information("Hiding the main window");
        RunOnMainWindow(() => Hide(_mainWindow!));
        _pageSuspension?.Hidden();

        // A hidden window has nothing to draw, so it is a good moment to hand the heap back.
        AppMemory.TrimIfBloated();
    }

    /// <summary>
    ///     A resumed page has to report in before anything is pushed: a frozen one (Windows) answers at
    ///     once, a dropped one (Linux) when it has loaded again.
    /// </summary>
    private void AskInterfaceToReportIn()
    {
        var message = Try.Run(() => NativeBridge.SerializeEvent("app.resume")).GetOrNull();
        if (message is not null)
            Send(message, "app.resume");
    }

    /// <summary>Runs an action on the UI thread, once the message loop is running.</summary>
    public void RunOnMainWindow(Action action) => _mainWindow?.Invoke(action);

    /// <summary>
    ///     Pushes an event to the interface. A release build only sends a bare ping and keeps the body
    ///     here, where the page reads it back with <c>app.pull</c>; a debug build is served by Vite and
    ///     has no scheme of its own, so its events still carry the body. Anything sent while the web
    ///     view is still loading would abort the process, so the newest event of each type waits and is
    ///     sent once the page is ready.
    /// </summary>
    public void NotifyMainWindow(string type, object? data)
    {
        var message = Try.Run(() => NativeBridge.SerializeEvent(type, data)).GetOrNull();
        if (message is null)
            return;

        lock (_gate)
            _latest[type] = message;

        if (!_mainWindowReady)
        {
            // A restore can finish before the page reports in; dropping the event would leave the
            // header showing the state from before it.
            lock (_gate)
                _pending[type] = message;

            return;
        }

        Send(Push(type, message), type);
    }

    /// <summary>
    ///     What the web view receives: the whole event in a debug build, which has no scheme to fetch
    ///     the body from, and a bare ping in release, where the page asks for the body instead.
    /// </summary>
    private static string Push(string type, string message) =>
#if DEBUG
        message;
#else
        NativeBridge.SerializeEvent(type);
#endif

    private void Send(string message, string type) =>
        Try.Run(() => _mainWindow?.SendWebMessage(message))
            .OnFailure(ex => Log.Warning(ex, "Failed to push {Type} to the interface", type));

    private void HideWhenRendered()
    {
        if (!_hideWhenRendered || _mainWindow is not { } window)
            return;

        _hideWhenRendered = false;
        RunOnMainWindow(() => Hide(window));
        _pageSuspension?.Hidden();
    }

    private void FlushPending()
    {
        KeyValuePair<string, string>[] pending;

        lock (_gate)
        {
            pending = _pending.ToArray();
            _pending.Clear();
        }

        foreach (var (type, message) in pending)
            Send(Push(type, message), type);
    }

    private Task<NativeResponse?> HandleMessageAsync(NativeContext context)
    {
        switch (context.Request.Type)
        {
            case "app.ready":
                _mainWindowReady = true;
                FlushPending();
                HideWhenRendered();
                break;

            case "window.minimize":
                RunOnMainWindow(() => _mainWindow?.SetMinimized(true));
                break;

            case "window.toggleMaximize":
                RunOnMainWindow(ToggleMaximize);
                break;

            case "window.close":
                RunOnMainWindow(() => _mainWindow?.Close());
                break;

            case "window.drag":
                RunOnMainWindow(() =>
                    Try.Run(() => _mainWindow?.StartDragging())
                        .OnFailure(ex => Log.Warning(ex, "Could not start a drag")));
                break;

            case "app.pull":
                return Task.FromResult<NativeResponse?>(Pull(context));

            case "window.resize":
                RunOnMainWindow(() =>
                {
                    var direction = context.Payload<WindowResizeRequest>()?.Direction ?? "";

                    Try.Run(() => _mainWindow?.StartResizing(direction))
                        .OnFailure(ex => Log.Warning(ex, "Could not start a resize for {Direction}", direction));
                });
                break;
        }

        return Task.FromResult<NativeResponse?>(null);
    }

    /// <summary>
    ///     Answers a ping with the body of the event that triggered it: a release build pushes only the
    ///     type, so this is how the page learns what changed. The body is the same serialization a
    ///     debug build would have handed over with the event.
    /// </summary>
    private NativeResponse Pull(NativeContext context)
    {
        if (context.Payload<EventPullRequest>()?.Type is not { Length: > 0 } type)
            return context.Fail("app.pull.result", "An event type is required.");

        string? message;
        lock (_gate)
            _latest.TryGetValue(type, out message);

        var payload = message is null
            ? null
            : Try.Run(() => JsonSerializer.Deserialize(message, AppJsonContext.Default.NativeEvent))
                .GetOrNull()?.Data;

        return context.Reply("app.pull.result", new AppEventPayload(type, payload));
    }

    private void NotifyWindowState(bool maximized) =>
        NotifyMainWindow("window.state", new WindowStatePayload(maximized));

    private void ToggleMaximize()
    {
        if (_mainWindow is not { } window)
            return;

        var maximized = !window.Maximized;
        window.SetMaximized(maximized);
        NotifyWindowState(maximized);
    }

    public void Exit()
    {
        _allowClose = true;
        _pageSuspension?.Dispose();
        _webViewRecovery?.Dispose();
        RunOnMainWindow(() => _mainWindow?.Close());
    }

    /// <summary>Reloads the main UI from the tray's recovery action.</summary>
    public void ReloadWebView() => _webViewRecovery?.Reload();

    private static void Show(PhotinoWindow window)
    {
        if (OperatingSystem.IsWindows())
        {
            var handle = window.WindowHandle;
            if (handle == IntPtr.Zero)
                return;

            NativeMethods.ShowWindow(handle, NativeMethods.SwRestore);
            NativeMethods.SetForegroundWindow(handle);
            return;
        }

        if (OperatingSystem.IsLinux())
        {
            // The native layer hands over the GTK toplevel itself, so no window is looked up by title.
            if (LinuxGtk.Present(window.WindowHandle))
                return;

            window.SetMinimized(false);
            window.SetTopMost(true);
        }
    }

    private static void Hide(PhotinoWindow window)
    {
        if (OperatingSystem.IsWindows())
        {
            var handle = window.WindowHandle;
            if (handle != IntPtr.Zero)
                NativeMethods.ShowWindow(handle, NativeMethods.SwHide);
            return;
        }

        // Minimising leaves the window in the taskbar; hiding it outright does not.
        if (OperatingSystem.IsLinux() && !LinuxGtk.Hide(window.WindowHandle))
            window.SetMinimized(true);
    }
}