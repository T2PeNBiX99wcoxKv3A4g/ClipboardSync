import {type UpdateChangelog, type UpdateProgress} from "@t2penbix99wcoxkv3a4g/photino-net-utils";
import {onPushedEvent} from "./events";

export {
    cancelUpdateDownload,
    checkForUpdates,
    getAppInfo,
    getUpdateStatus,
    installUpdate,
    openLogsFolder,
    openReleasesPage,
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
