import {type UpdateChangelog, type UpdateProgress} from "@photino-net-utils/bridge";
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
} from "@photino-net-utils/bridge";

export type {
    AppInfo,
    StartupStatus,
    UpdateAck,
    UpdateChangelog,
    UpdateCheck,
    UpdatePhase,
    UpdateProgress,
} from "@photino-net-utils/bridge";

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
