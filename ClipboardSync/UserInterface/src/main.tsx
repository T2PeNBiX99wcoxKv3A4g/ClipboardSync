import {StrictMode} from "react";
import {createRoot} from "react-dom/client";
import {LocalizationProvider} from "@t2penbix99wcoxkv3a4g/photino-net-utils";
import "./globals.scss";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import App from "./App";
import {TooltipLayer} from "./components/TooltipLayer";

const rootElement = document.getElementById("root");
if (rootElement)
    createRoot(rootElement).render(
        <StrictMode>
            <LocalizationProvider>
                <App/>
                {/* The host only ever creates this one window, so the panel has room everywhere. */}
                <TooltipLayer/>
            </LocalizationProvider>
        </StrictMode>
    );
