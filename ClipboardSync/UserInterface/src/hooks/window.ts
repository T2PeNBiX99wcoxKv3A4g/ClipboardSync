import {useEffect, useState} from "react";
import {Native} from "@t2penbix99wcoxkv3a4g/photino-net-utils";
import {getAppInfo} from "../api/system";
import {onPushedEvent} from "../api/events";

/** Body of `window.state`: whether the window is maximized. */
interface WindowState {
    maximized?: boolean;
}

/** Window buttons: the maximized state arrives as a ping and the body is read back from the host. */
export function useWindowControls() {
    const [maximized, setMaximized] = useState(false);

    useEffect(() => onPushedEvent<WindowState>("window.state", (state) => {
        if (typeof state.maximized === "boolean") setMaximized(state.maximized);
    }), []);

    return {
        maximized,
        minimize: () => Native.send({type: "window.minimize"}),
        toggleMaximize: () => Native.send({type: "window.toggleMaximize"}),
        close: () => Native.send({type: "window.close"}),
    };
}

/**
 * Whether the interface has to paint the window's rounded corners right now. The host reports that in
 * `app.info` (`rounded`), and it stops while the window is maximized: a maximized window covers the
 * screen, so its corners are the screen's.
 */
export function useWindowCorners(): boolean {
    const [rounded, setRounded] = useState(false);
    const {maximized} = useWindowControls();

    useEffect(() => {
        if (!Native.available) return;

        let cancelled = false;

        void getAppInfo().then((info) => {
            if (!cancelled) setRounded(info.rounded === true);
        }, () => undefined);

        return () => {
            cancelled = true;
        };
    }, []);

    // While it is true the page background is transparent, so the corners show what is behind the
    // window instead of a filled-in square.
    useEffect(() => {
        document.documentElement.classList.toggle("window-rounded", rounded);
    }, [rounded]);

    return rounded && !maximized;
}
