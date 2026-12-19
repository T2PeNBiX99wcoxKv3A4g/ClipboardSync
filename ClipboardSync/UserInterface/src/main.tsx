import {StrictMode} from "react";
import {createRoot} from "react-dom/client";
import "./globals.scss";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import App from "./App";
import {TooltipLayer} from "./components/TooltipLayer";
import {LocalizationProvider, seedLocalization} from "./Localization";
import {loadBootstrap, type AppBootstrapPayload} from "./api/bootstrap";
import {primeBootstrapSettings, startSettingsSync} from "./api/settings";
import {seedAppInfo} from "./api/system";

const rootElement = document.getElementById("root");
if (rootElement) {
    const start = (payload: AppBootstrapPayload | null) => {
        if (payload) {
            if (payload.info)
                seedAppInfo(payload.info);
            if (payload.settings)
                primeBootstrapSettings(payload.settings);
            if (payload.i18n)
                seedLocalization(payload.i18n, payload.settings?.language);
        }

        startSettingsSync();

        createRoot(rootElement).render(
            <StrictMode>
                <LocalizationProvider>
                    <App/>
                    {/* The host only ever creates this one window, so the panel has room everywhere. */}
                    <TooltipLayer/>
                </LocalizationProvider>
            </StrictMode>
        );
    };

    // Wait briefly for the single bootstrap reply so the first frame already has the settings,
    // strings and build info, then draw anyway rather than leaving the window blank.
    let settled = false;
    const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        start(null);
    }, 300);

    void loadBootstrap().then((payload) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        start(payload);
    }, () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        start(null);
    });
}
