import {useEffect, useRef, useState} from "react";
import styled, {keyframes} from "styled-components";
import {Native, ResizeHandles, type LocalizationKey, type ThemeMode, useTheme, useTranslation} from "@t2penbix99wcoxkv3a4g/photino-net-utils";
import {type AppInfo, cancelUpdateDownload, getAppInfo, getUpdateStatus, installUpdate, type UpdateCheck, onUpdateChangelog, onUpdateProgress, type UpdateProgress, startUpdateDownload} from "./api/system";
import {getSettings, onSettingsChanged} from "./api/settings";
import {type ClipboardItem, copyFiles, copyImage, copyText} from "./api/peer";
import {onPushedEvent} from "./api/events";
import {useWindowCorners} from "./hooks/window";
import {Sidebar} from "./components/Sidebar";
import {TitleBar} from "./components/TitleBar";
import {UpdateDialog} from "./components/UpdateDialog";
import {DevicesPage} from "./pages/DevicesPage";
import {SettingsPage} from "./pages/SettingsPage";
import type {Page} from "./pages";

/** Pages fade in from a little below, which makes a switch feel like a change of view. */
const pageIn = keyframes`
    from {
        opacity: 0;
        transform: translateY(8px) scale(0.995);
    }
    to {
        opacity: 1;
        transform: translateY(0) scale(1);
    }
`;

const pageMeta: Record<Page, { title: LocalizationKey; subtitle: LocalizationKey }> = {
    devices: {
        title: "devices",
        subtitle: "every_device_on_the_mesh_with_the_clipboard_history_it_holds",
    },
    settings: {
        title: "settings",
        subtitle: "how_clipboard_sync_looks_starts_and_shares",
    },
};

interface UpdateDialogState {
    progress: UpdateProgress | null;
    changelog: string | null;
    error: string | null;
}

/** How far a phase is through one download; a late event must not move it back. */
const phaseOrder: Record<UpdateProgress["phase"], number> = {
    changelog: 0,
    downloading: 1,
    ready: 2,
    error: 3,
    cancelled: 3,
};

/**
 * Keeps the bar moving forward. The host reports a download every 50 ms, so an event can arrive after
 * a newer one; without this a late percentage would shorten the bar that already passed it.
 */
function advanceProgress(current: UpdateProgress | null, incoming: UpdateProgress): UpdateProgress {
    if (!current) return incoming;
    if (incoming.phase === "error" || incoming.phase === "cancelled") return incoming;
    if (phaseOrder[incoming.phase] < phaseOrder[current.phase]) return current;
    if (incoming.phase === "downloading" && incoming.percent < current.percent) return current;
    return incoming;
}

export default function App() {
    const t = useTranslation();
    const corners = useWindowCorners();
    const installing = useRef(false);
    const cancelled = useRef(false);
    const [page, setPage] = useState<Page>("devices");
    const [info, setInfo] = useState<AppInfo | null>(null);
    const [theme, setTheme] = useState<ThemeMode>("system");
    const [update, setUpdate] = useState<UpdateCheck | null>(null);
    const [updateDialog, setUpdateDialog] = useState<UpdateDialogState | null>(null);
    const [settingsSection, setSettingsSection] = useState<string | null>(null);
    const [copiedId, setCopiedId] = useState<string | null>(null);

    useEffect(() => {
        void getAppInfo().then(setInfo, () => setInfo(null));
    }, []);

    // The backend caches the published version, so this normally answers at once.
    useEffect(() => {
        void getUpdateStatus().then(setUpdate, () => undefined);
    }, []);

    // The theme follows the stored setting, and follows the OS while it is "system".
    useEffect(() => {
        const apply = (mode: string) =>
            setTheme(mode === "light" || mode === "dark" ? mode : "system");

        void getSettings().then((settings) => apply(settings.theme), () => undefined);
        return onSettingsChanged((settings) => apply(settings.theme));
    }, []);

    useTheme(theme);

    // The host waits for this before pushing events; sending to a web view that is still loading
    // would abort it.
    useEffect(() => {
        const timer = window.setTimeout(() => Native.send({type: "app.ready"}), 200);
        return () => window.clearTimeout(timer);
    }, []);

    // The host pings for what changed; every body is read back from the host with the page's own
    // requests. The tray can ask for a page while the window is hidden.
    useEffect(() => {
        const offUpdate = onPushedEvent<UpdateCheck>("update.checked", setUpdate);

        const offNavigate = onPushedEvent<{ page?: Page }>("app.navigate", ({page: next}) => {
            if (next) setPage(next);
        });

        // The host waits for this before it pushes events again: either the frozen page is
        // answering, or a dropped one has just mounted.
        const offResume = Native.on((message) => {
            if (message.type === "app.resume")
                window.setTimeout(() => Native.send({type: "app.ready"}), 200);
        });

        return () => {
            offUpdate();
            offNavigate();
            offResume();
        };
    }, []);

    useEffect(() => onUpdateProgress((progress) => {
        if (progress.phase === "ready" && !cancelled.current && !installing.current) {
            installing.current = true;
            void installUpdate().then(
                (ack) => {
                    if (!ack.ok) setUpdateDialog((current) => current
                        ? {...current, error: ack.error ?? t("update_failed")}
                        : current);
                },
                (error) => setUpdateDialog((current) => current
                    ? {...current, error: error instanceof Error ? error.message : String(error)}
                    : current)
            );
        }

        if (progress.phase === "cancelled") {
            setUpdateDialog(null);
            return;
        }

        setUpdateDialog((current) => current
            ? {
                ...current,
                progress: advanceProgress(current.progress, progress),
                error: progress.phase === "error"
                    ? progress.error ?? t("update_failed")
                    : current.error
            }
            : current);
    }), [t]);

    useEffect(() => onUpdateChangelog(({text}) => {
        setUpdateDialog((current) => current ? {...current, changelog: text} : current);
    }), []);

    const copy = (item: ClipboardItem) => {
        if (item.kind === "image")
            void copyImage(item.id).catch(() => undefined);
        else if (item.kind === "file")
            void copyFiles(item.id).catch(() => undefined);
        else
            void copyText(item.id).catch(() => undefined);

        setCopiedId(item.id);
        window.setTimeout(() => setCopiedId((current) => current === item.id ? null : current), 1600);
    };

    const startUpdate = () => {
        installing.current = false;
        cancelled.current = false;
        setUpdateDialog({
            progress: {phase: "changelog", downloaded: 0, total: 0, percent: 0},
            changelog: null,
            error: null
        });

        void startUpdateDownload().then(
            (ack) => {
                if (!ack.ok) setUpdateDialog((current) => current
                    ? {...current, error: ack.error ?? t("update_failed")}
                    : current);
            },
            (error) => setUpdateDialog((current) => current
                ? {...current, error: error instanceof Error ? error.message : String(error)}
                : current)
        );
    };

    const cancelUpdate = () => {
        cancelled.current = true;
        void cancelUpdateDownload().catch(() => undefined);
        setUpdateDialog(null);
    };

    const {title, subtitle} = pageMeta[page];

    return (
        <Root $rounded={corners}>
            <TitleBar/>

            <Shell>
                <Sidebar onNavigate={setPage} page={page}/>

                <Main>
                    <Header>
                        <HeaderText key={page}>
                            <h1>{t(title)}</h1>
                            <p>{t(subtitle)}</p>
                        </HeaderText>
                    </Header>

                    <Content key={page}>
                        {page === "devices"
                            ? <DevicesPage copiedId={copiedId} onCopy={copy}/>
                            : (
                                <SettingsPage
                                    focusSection={settingsSection}
                                    info={info}
                                    onInstallUpdate={startUpdate}
                                    onSectionFocused={() => setSettingsSection(null)}
                                />
                            )}
                    </Content>

                    <Footer>
                        <Version>
                            <VersionText>
                                {info
                                    ? `v${info.version} · ${info.platform}${info.debug ? " · debug" : ""}`
                                    : t("browser_preview")}
                            </VersionText>
                            {update?.available && (
                                <UpdateDot
                                    aria-label={t("version_version_is_available", {version: update.latest})}
                                    onClick={() => {
                                        setPage("settings");
                                        setSettingsSection("about");
                                    }}
                                    title={t("version_version_is_available", {version: update.latest})}
                                    type="button"
                                />
                            )}
                        </Version>
                    </Footer>
                </Main>
            </Shell>

            {updateDialog && (
                <UpdateDialog
                    changelog={updateDialog.changelog}
                    error={updateDialog.error}
                    onCancel={cancelUpdate}
                    onClose={() => setUpdateDialog(null)}
                    progress={updateDialog.progress}
                />
            )}

            <ResizeHandles/>
        </Root>
    );
}

const Root = styled.div<{ $rounded: boolean }>`
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    background: var(--bg-primary);

    /* An undecorated window gets no frame from the compositor, so the corners are drawn here. */
    border-radius: ${({$rounded}) => ($rounded ? "10px" : "0")};
    box-shadow: ${({$rounded}) => ($rounded ? "inset 0 0 0 1px var(--border-color)" : "none")};
`;

const Shell = styled.div`
    display: flex;
    flex: 1;
    min-height: 0;
    background: radial-gradient(1100px 620px at 18% -10%, rgba(255, 138, 61, 0.1), transparent 60%),
    radial-gradient(900px 500px at 110% 15%, rgba(255, 107, 107, 0.08), transparent 55%),
    var(--bg-primary);
`;

const Main = styled.main`
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
`;

const Header = styled.header`
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 20px;
    padding: 22px 26px 16px;
    border-bottom: 1px solid var(--border-color);
`;

const HeaderText = styled.div`
    display: flex;
    flex-direction: column;
    gap: 3px;
    animation: ${pageIn} 0.18s cubic-bezier(0.22, 1, 0.36, 1);

    h1 {
        font-size: 20px;
        font-weight: 600;
        letter-spacing: -0.02em;
    }

    p {
        font-size: 12px;
        color: var(--text-secondary);
    }
`;

const Content = styled.div`
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    padding: 18px 26px 22px;
    overflow: auto;
    animation: ${pageIn} 0.18s cubic-bezier(0.22, 1, 0.36, 1);
`;

const Footer = styled.footer`
    display: flex;
    justify-content: flex-end;
    gap: 16px;
    padding: 7px 26px;
    border-top: 1px solid var(--border-color);
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--text-muted);
`;

const Version = styled.span`
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
`;

const VersionText = styled.span`
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
`;

/** Shown next to the version only when the published build is newer than this one. */
const UpdateDot = styled.button`
    width: 7px;
    height: 7px;
    flex-shrink: 0;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--accent-primary);
    box-shadow: 0 0 0 3px rgba(255, 138, 61, 0.14), 0 0 10px rgba(255, 138, 61, 0.55);
    cursor: pointer;
    transition: transform 120ms ease, box-shadow 120ms ease;

    &:hover {
        transform: scale(1.25);
        box-shadow: 0 0 0 4px rgba(255, 138, 61, 0.2), 0 0 14px rgba(255, 138, 61, 0.7);
    }

    &:focus-visible {
        outline: 2px solid var(--border-color-focus);
        outline-offset: 3px;
    }
`;
