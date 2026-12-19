using System.Diagnostics.CodeAnalysis;
using ClipboardSync.Messaging;
using ClipboardSync.Security;
using ClipboardSync.Services;
using Photino.NET;
using PhotinoNetUtils;
using PhotinoNetUtils.Hosting;
using PhotinoNetUtils.Localization;
using PhotinoNetUtils.Messaging;
using PhotinoNetUtils.Platform;
using PhotinoNetUtils.Services;
using PhotinoNetUtils.Updates;
using Serilog;

namespace ClipboardSync;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        if (!OperatingSystem.IsWindows() && !OperatingSystem.IsLinux())
            throw new PlatformNotSupportedException("ClipboardSync supports Windows and Linux.");

        // Main must stay synchronous: [STAThread] is ignored for an async entry point, and the
        // Photino message loop / WebView2 require an STA thread.
        Logging.Initialize(Constants.Name, "clipboardsync");

        // The bridge serializes through this context; it has to know it before the interface speaks.
        NativeBridge.Initialize(AppJsonContext.Default);

        // Discover the translation files first: settings normalization maps a stored locale to one of them.
        Localization.Initialize(typeof(Program).Assembly, "ClipboardSync.Resources.i18n.",
            () => SettingsService.Instance.Language);

        // The language lives in the settings; load them before anything asks for a string.
        SettingsService.Instance.LoadAsync().GetAwaiter().GetResult();
        BlobStore.Configure(SettingsService.Instance.Current.BlobDirectory);

        if (OperatingSystem.IsLinux())
        {
            LinuxDiagnostics.Write();

            // The Wayland app id must match the desktop entry's file name, or the compositor will not
            // associate our windows with our icon.
            LinuxGtk.SetProgramName("clipboardsync");
        }

        try
        {
            foreach (var arg in args)
                Log.Information("arg: {Arg}", arg);

            if (args.Contains("--identity"))
            {
                var identity = DeviceIdentity.Instance;
                Console.WriteLine($"id={identity.Id}");
                Console.WriteLine($"publicKey={identity.PublicKeyBase64}");
                Console.WriteLine($"fingerprint={identity.Fingerprint}");
                Environment.Exit(0);
            }

            // Creates the long-term identity on first launch and loads the pinned peers. Neither
            // needs a window; both have to be ready before a pairing or session can start.
            _ = DeviceIdentity.Instance;
            PeerStore.Instance.InitializeAsync().GetAwaiter().GetResult();

            // Only one instance may run; later launches forward their arguments to it and exit.
            using var singleInstance = new SingleInstance(Constants.Name);
            if (!singleInstance.IsFirstInstance)
            {
                // A second launch with no arguments is still an activation request: send a marker so
                // the running instance shows its window instead of ignoring the empty payload.
                singleInstance.ForwardAsync(args.Length == 0 ? ["--activate"] : args).GetAwaiter().GetResult();
                return;
            }

            // The browser is the slowest part of a launch, so its environment starts here and runs
            // while everything below is set up. It has to wait until this process is known to be the
            // one that will show a window: a forwarded launch, a `--identity` query and the Linux
            // program name all come first, and none of them may start a browser.
            WindowManager.WebViewDataPath =
                WebViewCache.Prepare(Constants.DataDirectory, AppBuild.Token);
            PrewarmBrowser();

            // One origin for the page, its assets, its calls and its data: the shared static server
            // owns the data routes, and the scheme forwards /data to it.
            using var dataServer = StartDataServer();
#if DEBUG
            // A Debug build always talks to the Vite dev server, which is where hot reload lives. The
            // build token keeps a web view from showing a cached document after a rebuild.
            var appUrl = $"{Constants.DevServerUrl}/index.html?v={AppBuild.Token}";
#else
            var appUrl = $"{WindowManager.AppScheme}://app/index.html?v={AppBuild.Token}";
#endif

            Log.Information("Serving React app at {AppUrl}", appUrl);

            using var appInfo = new AppInfoService(new AppInfoOptions(
                typeof(Program).Assembly, Constants.LogDirectory, AppBuild.Debug,
                () => WindowManager.Instance.DrawsWindowCorners));
            using var startup = new StartupService(new StartupRegistration(
                typeof(Program).Assembly, Constants.Name, "edit-paste",
                "Clipboard sharing across your devices"));
            using var updates = new UpdateService(new UpdateOptions(
                Owner: "T2PeNBiX99wcoxKv3A4g",
                Repository: "ClipboardSync",
                AppName: Constants.Name,
                CurrentVersion: AppBuild.Version,
                AssetPattern: "ClipboardSync-{version}-win-x64.msi",
                LogDirectory: Constants.LogDirectory,
                Shutdown: () => WindowManager.Instance.Exit(),
                Notify: (type, data) => WindowManager.Instance.NotifyMainWindow(type, data)));

            // Touching each singleton constructs it, which is what registers its message handlers.
            _ = LinkService.Instance;
            _ = BootstrapService.Instance;

            var manager = WindowManager.Instance;
            manager.AppUrl = appUrl;
            manager.DataServer = dataServer;
            manager.IconPath = AppIcon.EnsureExtracted(typeof(Program).Assembly, Constants.Name);

            // The tray is the way back into a window that starts hidden, so a desktop without a tray
            // host gets the window instead: hiding it there would leave no way back into it. The
            // icon's own answer is only asked for once the window exists (below); asked for here, it
            // would only say that nothing exists yet.
            var hasTray = OperatingSystem.IsWindows() ||
                          OperatingSystem.IsLinux() && LinuxDiagnostics.AppIndicatorLibrary is not null;
            manager.ShowMainWindowOnStartup = !SettingsService.Instance.Current.StartHidden || !hasTray;

            manager.MainWindowCreated +=
                [SuppressMessage("ReSharper", "AccessToDisposedClosure")]
                () =>
                {
                    // The tray icon is a toolkit object, so it is built once the window owns the
                    // toolkit. Asked for any earlier, the request is merely queued and the answer can
                    // only say that nothing exists yet — which is the answer that closes the window
                    // for real instead of hiding it.
                    manager.CloseToTray = StartTray();
                    singleInstance.StartServer(_ => manager.ShowMainWindow());
                };

            manager.CreateMainWindow();

            // Watching the clipboard, listening for peers and reading the history start beside the
            // web view instead of in front of it; the data plane waits for the store to be ready.
            _ = StartServicesAsync();

            using var termination = TerminationSignals.Handle(manager.Exit);
            manager.Run();
            PhotinoTray.Hide();

            Log.Information("Exiting");
        }
        catch (Exception ex)
        {
            // The window procedure runs native code, so a failure there surfaces here. Record it
            // before the runtime prints its own crash dialog.
            Log.Fatal(ex, "Unhandled exception");
            throw;
        }
        finally
        {
            Logging.Shutdown();
        }
    }

    /// <summary>Starts the shared static server that answers the data routes.</summary>
    private static StaticServer StartDataServer()
    {
#if DEBUG
        var server = StaticServer.Start(
            Constants.DataDirectory,
            typeof(Program).Assembly,
            "Resources/wwwroot",
            DataRoutes.Map,
            [],
            scheme: WindowManager.AppScheme,
            useUnixSocket: false,
            // Vite's proxy points here, so the dev build fixes the port.
            port: 3301,
            relativeDataUrl: true);
#else
        var server = StaticServer.Start(
            Constants.DataDirectory,
            typeof(Program).Assembly,
            "Resources/wwwroot",
            DataRoutes.Map,
            scheme: WindowManager.AppScheme,
            useUnixSocket: true);
#endif
        DataPlane.BaseUrl = server.DataUrl;
        Log.Information("Data routes at {Url}", server.DataUrl);
        return server;
    }

    /// <summary>
    ///     Starts the browser environment before a window exists, so its startup overlaps with the
    ///     rest of the app's initialization. The profile and the scheme list have to be the ones the
    ///     window will use, or WebView2 starts a second environment instead of reusing this one.
    /// </summary>
    private static void PrewarmBrowser()
    {
        var warmed = Try.Run(() => PhotinoWindow.Prewarm(new PhotinoPrewarmOptions
        {
            TemporaryFilesPath = WindowManager.WebViewDataPath,
            // The window registers this scheme in both builds (its resource handler is also what
            // answers the debug build's forwarded data routes), so the environment key must match.
            CustomSchemes = [WindowManager.AppScheme]
        })).GetOrElse(ex =>
        {
            Log.Debug(ex, "The browser environment was not prewarmed");
            return false;
        });

        Log.Information("Browser prewarmed: {Warmed}", warmed);
    }

    /// <summary>
    ///     Shows the native tray icon and reports whether it exists, so closing the window only hides
    ///     it when there is really something to restore it from.
    /// </summary>
    /// <remarks>
    ///     The icon is native, so it is shown on the thread that owns the window: it reports clicks
    ///     through that window's message queue. Call it once that window exists — a request made
    ///     while the toolkit is still starting is only queued, and its answer says the icon is not
    ///     there yet. The answer can be kept because the icon is built exactly once and never
    ///     changes afterwards, so the state it reports is the state the close handler will see.
    /// </remarks>
    private static bool StartTray()
    {
        var manager = WindowManager.Instance;

        var visible = PhotinoTray.Show(
            Constants.WindowTitle,
            manager.IconPath,
            [
                new PhotinoTrayMenuItem
                {
                    Id = "open",
                    Label = Localization.Get("tray.open"),
                    Clicked = () => manager.ShowMainWindow()
                },
                new PhotinoTrayMenuItem
                {
                    Id = "reload",
                    Label = Localization.Get("tray.reload"),
                    Clicked = manager.ReloadWebView
                },
                new PhotinoTrayMenuItem
                {
                    Id = "settings",
                    Label = Localization.Get("tray.settings"),
                    Clicked = () => manager.ShowMainWindow("settings")
                },
                new PhotinoTrayMenuItem
                {
                    Id = "exit",
                    Label = Localization.Get("tray.exit"),
                    SeparatorBefore = true,
                    Clicked = manager.Exit
                }
            ],
            () => manager.ShowMainWindow());

        Log.Information("Tray icon created: {Visible}", visible);
        return visible;
    }

    /// <summary>
    ///     Starts the clipboard watcher, the peer listener and discovery once the store can answer.
    ///     They queue their first events until the interface reports in, so nothing is lost by
    ///     running them beside the window's own startup.
    /// </summary>
    private static async Task StartServicesAsync()
    {
        try
        {
            await ClipboardStore.Instance.InitializeAsync();

            _ = PairingService.Instance;
            _ = SyncService.Instance;
        }
        catch (Exception ex)
        {
            Log.Error(ex, "Could not start the clipboard services");
        }
    }
}
