import {type NativeMessage, Native} from "@t2penbix99wcoxkv3a4g/photino-net-utils";

/** The body `app.pull` answers with: the event's type and its newest payload. */
interface PulledEvent<T> {
    type: string;
    data?: T | null;
}

/**
 * The body of a pushed event. A release build only receives a bare ping over the web view channel,
 * so the body is read back from the host over the app's own scheme; a debug build, which is served
 * from the Vite dev server, still hands the body over with the ping.
 */
export async function pullEvent<T>(message: NativeMessage): Promise<T | null> {
    if (message.data !== undefined && message.data !== null)
        return message.data as T;

    const reply = await Native.request<PulledEvent<T> | null>("app.pull", {type: message.type});

    return reply?.data ?? null;
}

/**
 * Subscribes to one pushed event and hands the listener its body, fetched from the host when the
 * ping carries none. A failed fetch leaves the view as it was; the next ping asks again.
 */
export function onPushedEvent<T>(type: string, handler: (payload: T) => void): () => void {
    if (!Native.available) return () => undefined;

    return Native.on((message) => {
        if (message.type !== type) return;

        void pullEvent<T>(message).then(
            (payload) => {
                if (payload !== null) handler(payload);
            },
            () => undefined
        );
    });
}
