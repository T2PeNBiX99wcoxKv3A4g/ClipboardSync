import {type AppInfo, Native, type UpdateChangelog, type UpdateProgress} from "@t2penbix99wcoxkv3a4g/photino-net-utils";
import {onPushedEvent} from "./events";

/**
 * The app-side system messages the shared bridge does not know about. Startup, update and
 * link-opening calls come straight from `@t2penbix99wcoxkv3a4g/photino-net-utils`.
 */
export {
    cancelUpdateDownload,
    checkForUpdates,
    getUpdateStatus,
    installUpdate,
    openLogsFolder,
    openReleasesPage,
    openUrl,
    setStartup,
    startupStatus,
    startUpdateDownload,
} from "@t2penbix99wcoxkv3a4g/photino-net-utils";

export type {
    AppInfo,
    StartupStatus,
    UpdateAck,
    UpdateChangelog,
    UpdateCheck,
    UpdatePhase,
    UpdateProgress,
} from "@t2penbix99wcoxkv3a4g/photino-net-utils";

/** How long callers wait for the host's build answer before asking again. */
const AppInfoTimeoutMs = 4_000;

let cachedAppInfo: AppInfo | null = null;
let appInfoRequest: Promise<AppInfo> | null = null;

/** Seeds the `app.info` cache from an `app.bootstrap` reply. */
export function seedAppInfo(info: AppInfo): void {
    if (info.platform === "web")
        return;

    cachedAppInfo = info;
    appInfoRequest = Promise.resolve(info);
}

/** The build answer once one has arrived, for synchronous first renders. */
export function knownAppInfo(): AppInfo | null {
    return cachedAppInfo;
}

/**
 * Reads the version, platform and debug flag from the desktop host. Without a host the shared
 * browser stub is returned; with one, the answer is shared so the footer, rounded corners and
 * update dialog never issue duplicate `app.info` requests. A short deadline lets callers retry a
 * request that was lost while the window was still starting instead of leaving the footer stuck.
 */
export async function getAppInfo(): Promise<AppInfo> {
    if (!Native.available)
        return {version: "dev", platform: "web", logDirectory: "", rounded: false, debug: false};

    if (cachedAppInfo)
        return cachedAppInfo;

    appInfoRequest ??= Native.request<AppInfo>("app.info", undefined, AppInfoTimeoutMs)
        .then((info) => {
            // A browser stub is not a desktop answer; keep retrying through the next caller.
            if (info.platform !== "web") {
                cachedAppInfo = info;
                return info;
            }

            appInfoRequest = null;
            return info;
        }, (error) => {
            appInfoRequest = null;
            throw error;
        });

    return await appInfoRequest;
}

/** Download progress; the host pings and the body is read back with the rest of the app's data. */
export function onUpdateProgress(handler: (progress: UpdateProgress) => void): () => void {
    return onPushedEvent("update.progress", handler);
}

/** The release notes of the update being offered, fetched while it downloads. */
export function onUpdateChangelog(handler: (changelog: UpdateChangelog) => void): () => void {
    return onPushedEvent("update.changelog", handler);
}

/** Used only in a browser preview; the desktop host owns the real release URL. */
export const RELEASES_URL = "https://github.com/T2PeNBiX99wcoxKv3A4g/ClipboardSync/releases/latest";
