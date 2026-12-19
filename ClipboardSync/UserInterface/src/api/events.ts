import {Native} from "@t2penbix99wcoxkv3a4g/photino-net-utils";

/**
 * Subscribes to one pushed event and hands the listener its body. The shared WebViewEvents pump
 * sends each event with its body attached, so no second round trip is needed.
 */
export function onPushedEvent<T>(type: string, handler: (payload: T) => void): () => void {
    if (!Native.available) return () => undefined;

    return Native.on(type, (message) => {
        if (message.data !== undefined && message.data !== null)
            handler(message.data as T);
    });
}
