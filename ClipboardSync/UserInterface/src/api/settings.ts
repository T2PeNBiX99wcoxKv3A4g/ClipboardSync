import {
    loadSettings,
    loadSettingsDefaults,
    Native,
    resetSettings,
    saveSettings as save,
} from "@t2penbix99wcoxkv3a4g/photino-net-utils";
import {onPushedEvent} from "./events";
import type {AppSettingsGenerated} from "./settings.generated";

/** Mirrors `ClipboardSync.Models.AppSettings`; generated from the C# model. */
export type Settings = AppSettingsGenerated;

/**
 * ClipboardSync's settings messages carry the flat settings object directly, unlike apps that wrap
 * it in a `{settings, limits, ...}` reply.
 */
export type SettingsPayload = Settings;

let remembered: SettingsPayload | null = null;
let loading: Promise<SettingsPayload> | null = null;
let syncStarted = false;
const listeners = new Set<(payload: SettingsPayload) => void>();

/**
 * The settings payload this window last loaded or received. Surfaces that mount later — the
 * settings page after startup — read it without asking the host again.
 */
export function latestSettingsPayload(): SettingsPayload | null {
    return remembered;
}

/** Told whenever the settings move, so every holder of one copy redraws from the new payload. */
export function subscribeSettings(listener: (payload: SettingsPayload) => void): () => void {
    listeners.add(listener);

    return () => {
        listeners.delete(listener);
    };
}

/** Keeps {@link remembered} in step with what the host answered and hands the same value back. */
export function rememberSettings(payload: SettingsPayload): SettingsPayload {
    remembered = payload;

    for (const listener of [...listeners])
        listener(payload);

    return payload;
}

/** Seeds the settings `app.bootstrap` already carried, avoiding the first `settings.get` round trip. */
export function primeBootstrapSettings(payload: SettingsPayload): void {
    remembered = payload;
}

/** The settings, shared by every caller in this window and asked for once. */
export function loadSettingsPayload(): Promise<SettingsPayload> {
    if (remembered)
        return Promise.resolve(remembered);

    if (!Native.available)
        return loadSettings<SettingsPayload>();

    loading ??= loadSettings<SettingsPayload>()
        .then((payload) => {
            loading = null;
            return rememberSettings(payload);
        }, (error: unknown) => {
            loading = null;
            throw error;
        });

    return loading;
}

/** Stores the settings, remembers what the host kept, and hands the reply back. */
export async function saveSettingsPayload(settings: unknown): Promise<SettingsPayload> {
    return rememberSettings(await save<SettingsPayload>(settings));
}

/** Restores the host defaults, remembers the reply, and hands it back. */
export async function resetSettingsPayload(): Promise<SettingsPayload> {
    return rememberSettings(await resetSettings<SettingsPayload>());
}

/**
 * Pushes one change per window onto the shared remembered settings. Started once by the page,
 * before the first render, so no surface has to subscribe to the ping itself.
 */
export function startSettingsSync(): void {
    if (syncStarted) return;
    syncStarted = true;

    if (!Native.available) return;

    onPushedEvent<SettingsPayload>("settings.changed", (payload) => {
        if (payload)
            rememberSettings(payload);
    });
}

/**
 * Reads the settings. Every default belongs to the host, so nothing here repeats one; a browser
 * preview has no settings file and gets the page's own "could not read" state instead.
 */
export async function getSettings(): Promise<Settings> {
    return await loadSettingsPayload();
}

export async function saveSettings(settings: Settings): Promise<Settings> {
    return await saveSettingsPayload(settings);
}

/** The values a fresh install starts from; the bridge asks the host once and remembers the answer. */
export async function getSettingsDefaults(): Promise<Settings> {
    return await loadSettingsDefaults<Settings>();
}

/** Fires when the settings were saved, so every open view can pick the new values up. */
export function onSettingsChanged(handler: (settings: Settings) => void): () => void {
    return onPushedEvent<Settings>("settings.changed", handler);
}
