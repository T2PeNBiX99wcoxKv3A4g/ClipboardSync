using System.Runtime.CompilerServices;
using System.Text.Json;
using ClipboardSync.Messaging;
using Photino.NET;
using PhotinoNetUtils.Hosting;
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

    /// <summary>How long the interface is given to paint its first frame before the window is hidden.</summary>
    private static readonly TimeSpan FirstRenderDelay = TimeSpan.FromMilliseconds(750);

    /// <summary>How long a hidden start waits for the interface to report in before hiding anyway.</summary>
    private static readonly TimeSpan StartupHideTimeout = TimeSpan.FromSeconds(10);

    /// <summary>
    ///     The newest event of each type, held until the page reports in again. Only the payload is
    ///     kept, so nothing is serialized until the page is really able to receive it.
    /// </summary>
    private readonly Dictionary<string, PendingEvent> _pending = new();

    /// <summary>
    ///     The newest event of each type as it was pushed, so a page that only received a ping can
    ///     read the body back through <c>app.pull</c>. The payload is serialized only when pulled.
    /// </summary>
    private readonly Dictionary<string, object?> _latest = new();

    private bool _allowClose;
    private bool _hideWhenRendered;
    private bool _maximized;
    private PhotinoWindow? _mainWindow;

    /// <summary>Whether the interface has reported in; before that, pushing an event to it crashes.</summary>
    private bool _mainWindowReady;

    private PageSuspension? _pageSuspension;
    private WebViewRecovery? _webViewRecovery;

    /// <summary>
    ///     One scheme server per window, so a bridge call is answered for the window that sent it.
    /// </summary>
    private readonly ConditionalWeakTable<PhotinoWindow, SchemeServer> _schemes = new();

    private WindowManager() => NativeBridge.MessageReceived += HandleMessageAsync;

    /// <summary>
    ///     The local data plane the scheme forwards <c>/data</c> requests to. Set before any window
    ///     is created.
    /// </summary>
    public StaticServer? DataServer { get; set; }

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

    /// <summary>Answers the page's requests; every window that loads the scheme needs this.</summary>
    private PhotinoResourceResponse? HandleResource(object sender, ulong requestId, string method, string url,
                                                    string headers, ReadOnlyMemory<byte> body)
    {
        // A null answer means "reply later", so it must not be turned into a 404 here.
        if (sender is PhotinoWindow window && DataServer is { } data)
            return _schemes.GetValue(window,
                    target => SchemeServer.Create(Constants.DataDirectory, typeof(Program).Assembly)
                        .Attach(target)
                        .ForwardData(data))
                .Handle(sender, requestId, method, url, headers, body);

        return new PhotinoResourceResponse
        {
            StatusCode = 404,
            Headers = "Content-Type: text/plain",
            Body = new MemoryStream("Not found"u8.ToArray())
        };
    }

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
            // Windows creates a hidden start unshown below; the other platforms keep the native
            // minimized startup until their first render.
            .SetMinimized(!ShowMainWindowOnStartup && !OperatingSystem.IsWindows())
            .ApplyAppPolicy(AppUrl)
            .RegisterWebMessageReceivedHandler((sender, message) =>
                _ = NativeBridge.HandleMessageAsync(sender as PhotinoWindow, message))
            // The maximize state is reported back when the window manager changes it, not only when
            // this app asks, so the interface's button always matches the window.
            .RegisterMaximizedHandler((_, _) => NotifyWindowState(_maximized = true))
            .RegisterRestoredHandler((_, _) => NotifyWindowState(_maximized = false))
            .RegisterResourceHandler(AppScheme, HandleResource)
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

            // Starting hidden creates the native window without showing it, so nothing flashes on
            // startup. The window stays unshown until the interface has rendered, then the tray hide
            // path runs like any other close to tray.
            if (!ShowMainWindowOnStartup)
            {
                _hideWhenRendered = true;
                Log.Information("Starting hidden; the window stays unshown until its interface has rendered");

                // The interface is expected to report in; this makes sure the window still ends up
                // hidden when it cannot (a broken bundle, for instance) instead of sitting in the
                // taskbar.
                _ = Task.Delay(StartupHideTimeout).ContinueWith(_ => HideWhenRendered());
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
        _pageSuspension.Suspended += () =>
        {
            lock (_gate)
                _mainWindowReady = false;
        };
        _pageSuspension.Resumed += AskInterfaceToReportIn;
    }

    /// <summary>Starts the message loop; blocks until the window is closed for good.</summary>
    public void Run()
    {
        // A real close ends the application; the tray icon and any helper window must not keep the
        // process resident once the window is gone.
        PhotinoApplication.Current.ShutdownMode = PhotinoShutdownMode.OnMainWindowClose;

        if (_mainWindow is { } window)
        {
            // On Windows a hidden start must create the window without showing it first: the normal
            // startup show() displays the window before applying a minimized state. Linux needs the
            // window realized so its transparency can be applied, so it keeps the native minimized
            // startup there.
            if (!ShowMainWindowOnStartup && OperatingSystem.IsWindows())
                window.Initialize();

            window.WaitForClose();
        }
    }

    /// <summary>Shows the main window, restoring it first when it is hidden or minimised.</summary>
    public void ShowMainWindow(string? page = null)
    {
        Log.Information("Showing the main window");
        AppMemory.KeepActive();

        // A link or tray action that asks for the window wins over a hidden start.
        _hideWhenRendered = false;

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

        // A window nobody can see is the best moment to hand the heap back. The web view has its own
        // process, so this only trims what the host itself hoards after the window stays hidden.
        AppMemory.TrimWhenIdle();
    }

    /// <summary>
    ///     A resumed page has to report in before anything is pushed: a frozen one (Windows) answers at
    ///     once, a dropped one (Linux) when it has loaded again.
    /// </summary>
    private void AskInterfaceToReportIn()
    {
        var message = SerializeEvent("app.resume", null);
        if (message is not null)
            Send(message, "app.resume");
    }

    /// <summary>Runs an action on the UI thread, once the message loop is running.</summary>
    public void RunOnMainWindow(Action action) => _mainWindow?.Invoke(action);

    /// <summary>
    ///     Pushes an event to the interface with its body attached. Anything sent while the web view is
    ///     still loading would abort the process, so the newest event of each type waits and is sent
    ///     once the page is ready.
    /// </summary>
    /// <remarks>
    ///     The body always travels with the event, the way the other apps in this family push theirs.
    ///     A bare ping plus <c>app.pull</c> costs a second round trip per event, and a burst of them
    ///     (an update download reports every 50 ms) comes back out of order: the page then applies an
    ///     older percentage after a newer one and the progress bar jumps backwards.
    /// </remarks>
    public void NotifyMainWindow(string type, object? data)
    {
        // Sending to a web view that is still loading aborts the process, so the newest event of each
        // type waits until the page reports in again; a page that mounts loads its own state anyway.
        bool ready;

        lock (_gate)
        {
            _latest[type] = data;
            ready = _mainWindowReady;

            if (!ready)
                _pending[type] = new(type, data);
        }

        if (!ready)
            return;

        if (SerializeEvent(type, data) is { } message)
            Send(message, type);
    }

    /// <summary>Serializes one unsolicited event, turning a payload failure into a logged warning.</summary>
    private static string? SerializeEvent(string type, object? data)
    {
        var result = Try.Run(() => NativeBridge.SerializeEvent(type, data));

        if (result.Exception is { } exception)
            Constants.Logger.Warning(exception, "Could not serialize event {Type}", type);

        return result.GetOrNull();
    }

    private void Send(string message, string type) =>
        Try.Run(() => _mainWindow?.SendWebMessage(message))
            .OnFailure(ex => Log.Warning(ex, "Failed to push {Type} to the interface", type));

    /// <summary>
    ///     Hides the main window the way the close button does, but only once the interface has really
    ///     rendered. Hiding it any earlier, while the web view is still starting up, leaves that view
    ///     blank for good, so a hidden start keeps the window unshown until then.
    /// </summary>
    private void HideWhenRendered()
    {
        if (!_hideWhenRendered)
            return;

        _hideWhenRendered = false;
        Log.Information("The interface has rendered; hiding the main window to the tray");

        _ = Task.Delay(FirstRenderDelay).ContinueWith(_ => HideMainWindow());
    }

    private void FlushPending()
    {
        PendingEvent[] pending;

        lock (_gate)
        {
            pending = [.. _pending.Values];
            _pending.Clear();
        }

        foreach (var item in pending)
            if (SerializeEvent(item.Type, item.Data) is { } message)
                Send(message, item.Type);
    }

    private Task<NativeResponse?> HandleMessageAsync(NativeContext context)
    {
        switch (context.Request.Type)
        {
            case "app.ready":
                lock (_gate)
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

        object? data;
        lock (_gate)
            _latest.TryGetValue(type, out data);

        JsonElement? payload = null;

        if (data is not null)
        {
            var result = Try.Run(() =>
                JsonSerializer.SerializeToElement(data, AppJsonContext.Default.GetTypeInfo(data.GetType())!));

            if (result.TryGet(out var element))
                payload = element;
            else if (result.Exception is { } exception)
                Constants.Logger.Warning(exception, "Could not serialize the pulled body of {Type}", type);
        }

        return context.Reply("app.pull.result", new AppEventPayload(type, payload));
    }

    private void NotifyWindowState(bool maximized) =>
        NotifyMainWindow("window.state", new WindowStatePayload(maximized));

    private void ToggleMaximize()
    {
        if (_mainWindow is not { } window)
            return;

        _maximized = !_maximized;
        window.SetMaximized(_maximized);
        NotifyWindowState(_maximized);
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

    /// <summary>One event payload waiting for a page that is still starting.</summary>
    private sealed record PendingEvent(string Type, object? Data);
}
