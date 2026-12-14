import {Native} from "@t2penbix99wcoxkv3a4g/photino-net-utils";
import {data, readBlock} from "./data";
import {onPushedEvent} from "./events";

export type TransferStatus =
    | "synced"
    | "queued"
    | "sending"
    | "waiting"
    | "retrying"
    | "receiving"
    | "received"
    | "failed";
export type TransferDirection = "out" | "in";
export type ClipboardKind = "text" | "link" | "image" | "file";

export interface ClipboardFile {
    path: string;
    size: number;
    directory: boolean;
}

export interface ClipboardItem {
    id: string;
    originDeviceId: string;
    originDeviceName: string;
    kind: ClipboardKind;
    content: string;
    meta?: string | null;
    at: number;
    direction: TransferDirection;
    status: TransferStatus;
    reached: number;
    peers: number;
    files?: ClipboardFile[] | null;
    totalBytes: number;
    progress: number;
}

export interface DeviceInfo {
    id: string;
    name: string;
    self: boolean;
    online: boolean;
    itemCount: number;
}

export interface DiscoveredDevice {
    id: string;
    name: string;
    host: string;
    port: number;
}

export interface DevicesState {
    self: DeviceInfo;
    peers: DeviceInfo[];
    discovered: DiscoveredDevice[];
}

export interface PairCode {
    code: string;
    deviceId: string;
    deviceName: string;
}

export interface IncomingPairRequest {
    requestId: string;
    deviceId: string;
    deviceName: string;
    code: string;
}

export interface PairResult {
    ok: boolean;
    deviceId?: string | null;
    deviceName?: string | null;
    error?: string | null;
}

const EMPTY_DEVICES: DevicesState = {
    self: {id: "", name: "this_device", self: true, online: true, itemCount: 0},
    peers: [],
    discovered: [],
};

/**
 * A loopback URL for a stored picture. The page takes it with its own connection pool and cache, so
 * a screenshot never travels through the bridge as base64.
 */
export async function getImagePreview(itemId: string): Promise<string | null> {
    if (!Native.available) return null;

    try {
        return await data.url(`/image/${encodeURIComponent(itemId)}`);
    } catch {
        return null;
    }
}

/** Puts a stored image back on this device's clipboard. */
export async function copyImage(itemId: string): Promise<void> {
    if (!Native.available) return;
    await Native.request("image.copy", {itemId});
}

/** Puts a stored file selection back on this device's clipboard. */
export async function copyFiles(itemId: string): Promise<void> {
    if (!Native.available) return;
    await Native.request("file.copy", {itemId});
}

/**
 * Puts the stored text back on this device's clipboard. A very long text arrives on the board as a
 * clipped cell, so the host is asked for the record rather than the text the page already holds.
 */
export async function copyText(itemId: string): Promise<void> {
    if (!Native.available) return;
    await Native.request("text.copy", {itemId});
}

export async function startDiscovery(): Promise<void> {
    if (!Native.available) return;
    await Native.request("discovery.start");
}

export async function stopDiscovery(): Promise<void> {
    if (!Native.available) return;
    await Native.request("discovery.stop");
}

export async function startPairing(host: string, port: number): Promise<void> {
    if (!Native.available) return;
    await Native.request("pair.start", {host, port});
}

export async function respondToPairing(requestId: string, accept: boolean): Promise<void> {
    if (!Native.available) return;
    await Native.request("pair.respond", {requestId, accept});
}

export async function removeDevice(deviceId: string): Promise<void> {
    if (!Native.available) return;
    await Native.request("device.remove", {deviceId});
}

/** Clears the local board on this device and asks paired devices to clear theirs too. */
export async function clearHistory(): Promise<void> {
    if (!Native.available) return;
    await Native.request("history.clear");
}

/** A change notice without a body: the listener fetches what it needs. */
function onPing(type: string, handler: () => void): () => void {
    if (!Native.available) return () => undefined;

    return Native.on((message) => {
        if (message.type === type) handler();
    });
}

export function onDevicesChanged(handler: (devices: DevicesState) => void): () => void {
    if (!Native.available) {
        // A plain browser has no host to read from; it keeps showing the one-device board.
        handler(EMPTY_DEVICES);
        return () => undefined;
    }

    return watch("devices.changed", fetchDevices, handler);
}

export function onHistoryChanged(handler: (items: ClipboardItem[]) => void): () => void {
    if (!Native.available) {
        handler([]);
        return () => undefined;
    }

    return watch("history.changed", fetchHistory, handler);
}

/**
 * Reads the board once and again for every change notice, one read at a time.
 *
 * A single change publishes several notices in a row (queued, sending, synced), and the last one
 * usually arrives while the read it started is still running. A read that only coalesced would
 * apply the state from before that notice, and the row would keep its old status until something
 * else happened. A notice during a read therefore asks for one more read after it, and only that
 * newest answer is handed to the page, so two reads can never land out of order either.
 */
function watch<T>(type: string, read: () => Promise<T>, handler: (value: T) => void): () => void {
    let closed = false;
    let running = false;
    let again = false;

    const run = async () => {
        running = true;

        do {
            again = false;

            try {
                const value = await read();
                if (!closed) handler(value);
            } catch {
                // The host did not answer; the next notice asks again.
            }
        } while (again);

        running = false;
    };

    const notice = () => {
        if (running) {
            again = true;
            return;
        }

        void run();
    };

    const off = onPing(type, notice);

    // The page starts from what the host holds now, through the same single read.
    notice();

    return () => {
        closed = true;
        off();
    };
}

/**
 * Rows are kept exactly as the host sends them, in order and with duplicates: copying the same text
 * twice is two entries in the history, not one.
 */
async function fetchHistory(): Promise<ClipboardItem[]> {
    const block = await readBlock("/history");

    return block.rows.map((row) => ({
        id: String(row.id),
        originDeviceId: String(row.originDeviceId),
        originDeviceName: String(row.originDeviceName),
        kind: String(row.kind) as ClipboardKind,
        content: String(row.content),
        meta: String(row.meta ?? "") || null,
        at: Number(row.at),
        direction: String(row.direction) as TransferDirection,
        status: String(row.status) as TransferStatus,
        reached: Number(row.reached),
        peers: Number(row.peers),
        files: toFiles(String(row.files ?? "")),
        totalBytes: Number(row.totalBytes),
        progress: Number(row.progress),
    }));
}

/** The files of a file item travel as one string: path, size and directory flag, unit separated. */
function toFiles(value: string): ClipboardFile[] | null {
    if (!value) return null;

    return value.split("\u001e").map((entry) => {
        const [path, size, directory] = entry.split("\u001f");

        return {
            path,
            size: Number(size ?? 0),
            directory: directory === "1",
        };
    });
}

async function fetchDevices(): Promise<DevicesState> {
    const block = await readBlock("/devices");
    const rows = block.rows;

    const self = rows.find((row) => row.scope === "self");
    const peers = rows.filter((row) => row.scope === "peer");
    const discovered = rows.filter((row) => row.scope === "discovered");

    return {
        self: self ? toDevice(self) : EMPTY_DEVICES.self,
        peers: peers.map(toDevice),
        discovered: discovered.map((row) => ({
            id: String(row.id),
            name: String(row.name),
            host: String(row.host),
            port: Number(row.port),
        })),
    };
}

function toDevice(row: Record<string, string | number>): DeviceInfo {
    return {
        id: String(row.id),
        name: String(row.name),
        self: Number(row.self) !== 0,
        online: Number(row.online) !== 0,
        itemCount: Number(row.items),
    };
}

export function onPairCode(handler: (payload: PairCode) => void): () => void {
    return onPushedEvent("pair.code", handler);
}

export function onPairRequest(handler: (payload: IncomingPairRequest) => void): () => void {
    return onPushedEvent("pair.request", handler);
}

export function onPairResult(handler: (payload: PairResult) => void): () => void {
    return onPushedEvent("pair.result", handler);
}
