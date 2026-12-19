import {useEffect, useState} from "react";
import {Native} from "@t2penbix99wcoxkv3a4g/photino-net-utils";
import {getAppInfo} from "../api/system";

/** Body of `window.state`: whether the window is maximized. */
interface WindowState {
    maximized?: boolean;
}

/** Window buttons: the host pushes the maximized state with each window state change. */
export function useWindowControls() {
    const [maximized, setMaximized] = useState(false);

    useEffect(() => {
        if (!Native.available)
            return;

        return Native.on("window.state", (message) => {
            const state = message.data as WindowState | undefined;
            if (typeof state?.maximized === "boolean") setMaximized(state.maximized);
        });
    }, []);

    return {
        maximized,
        minimize: () => Native.send({type: "window.minimize"}),
        toggleMaximize: () => Native.send({type: "window.toggleMaximize"}),
        close: () => Native.send({type: "window.close"}),
    };
}

/**
 * Whether the interface has to paint the window's rounded corners right now. It reads the host's
 * rounded flag through the cached `app.info` helper instead of issuing another request, and follows
 * `window.state` for the maximized state.
 */
export function useWindowCorners(): boolean {
    const [rounded, setRounded] = useState(false);
    const [maximized, setMaximized] = useState(false);

    useEffect(() => {
        if (!Native.available)
            return;

        let cancelled = false;

        void getAppInfo().then((info) => {
            if (!cancelled)
                setRounded(info.rounded === true);
        }, () => undefined);

        const unsubscribe = Native.on("window.state", (message) => {
            const state = message.data as WindowState | undefined;

            if (typeof state?.maximized === "boolean")
                setMaximized(state.maximized);
        });

        return () => {
            cancelled = true;
            unsubscribe();
        };
    }, []);

    // While it is true the page background is transparent, so the corners show what is behind the
    // window instead of a filled-in square.
    useEffect(() => {
        document.documentElement.classList.toggle("window-rounded", rounded);
    }, [rounded]);

    return rounded && !maximized;
}
