using Photino.NET;

namespace ClipboardSync.Services;

/// <summary>
///     The browser settings every ClipboardSync window shares. The page is an application, not a
///     document: no browser chrome, shortcuts, zoom, form fill, permission prompts or popup windows.
/// </summary>
internal static class BrowserWindowPolicy
{
    /// <summary>Locks the window down before it is created. A debug build keeps dev tools and shortcuts.</summary>
    /// <param name="window">The window being configured.</param>
    /// <param name="appUrl">The page the window is allowed to navigate to; other addresses are refused.</param>
    public static PhotinoWindow ApplyAppPolicy(this PhotinoWindow window, string? appUrl = null)
    {
        window
            .SetContextMenuEnabled(false)
            .SetStatusBarEnabled(false)
            .SetGeneralAutofillEnabled(false)
            .SetPasswordAutosaveEnabled(false)
            .SetReputationCheckingRequired(false)
            .SetGrantBrowserPermissions(false)
            // A release is an app, not a browser: no developer tools and no browser shortcuts
            // (F5, Ctrl+R, F12). A debug build keeps both.
            .SetDevToolsEnabled(Constants.IsDebugMode)
            .SetBrowserAcceleratorKeysEnabled(Constants.IsDebugMode)
            // The interface is not a document: it stays at 100% and Ctrl + wheel never zooms it.
            .SetZoom(100)
            .SetZoomEnabled(false)
            // A popup window is another browser window the app never draws or manages.
            .RegisterNewWindowRequestedHandler((_, args) => args.Handled = true);

        // The page has no need for camera, microphone, geolocation, notifications or clipboard-read
        // permission; denying them avoids the engine's own prompt.
        window.PermissionRequested += (_, args) => args.State = PhotinoPermissionState.Deny;

        if (appUrl is not null && Uri.TryCreate(appUrl, UriKind.Absolute, out var origin))
        {
            window.RegisterNavigationStartingHandler((_, args) =>
            {
                if (Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri)
                    && uri.Scheme == origin.Scheme
                    && uri.Authority == origin.Authority)
                    return;

                args.Cancel = true;
            });
        }

        return window;
    }
}
