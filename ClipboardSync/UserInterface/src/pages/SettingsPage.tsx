import {lazy, Suspense, useEffect, useRef, useState} from "react";
import styled, {css, keyframes} from "styled-components";
import {type LocalizationKey, useTranslation} from "@t2penbix99wcoxkv3a4g/photino-net-utils";
import {
    type AppInfo,
    checkForUpdates,
    getUpdateStatus,
    openLogsFolder,
    openReleasesPage,
    RELEASES_URL,
    setStartup,
    startupStatus,
    type UpdateCheck
} from "../api/system";
import {getSettings, getSettingsDefaults, saveSettings, type Settings} from "../api/settings";
import {clearHistory} from "../api/peer";
import {Toggle} from "../components/Toggle";
import {Dropdown} from "../components/Dropdown";
import {
    CheckIcon,
    ClockIcon,
    DownloadIcon,
    ExternalIcon,
    FolderIcon,
    InfoIcon,
    RefreshIcon,
    SaveIcon,
    SlidersIcon,
    TrashIcon,
    XIcon,
} from "../components/Icons";

/* The licence texts are large, so the notices panel is loaded only when it is opened. */
const AttributionPage = lazy(() =>
    import("../components/AttributionPage").then((module) => ({default: module.AttributionPage}))
);

interface SettingsPageProps {
    info: AppInfo | null;
    /** A section the footer's update dot asked for: <c>updates</c>, <c>about</c>, etc. */
    focusSection?: string | null;
    onSectionFocused?: () => void;
    /** Downloads the installer and opens the progress dialog. */
    onInstallUpdate: () => void;
}

type SectionId = "general" | "sync" | "history" | "about";

const sections: { id: SectionId; label: LocalizationKey; icon: typeof SlidersIcon }[] = [
    {id: "general", label: "general", icon: SlidersIcon},
    {id: "sync", label: "sync", icon: RefreshIcon},
    {id: "history", label: "history", icon: ClockIcon},
    {id: "about", label: "about", icon: InfoIcon},
];

const languages = [
    {id: "system", label: "system_default"},
    {id: "en", label: "English"},
    {id: "ja", label: "日本語"},
    {id: "zh-CN", label: "简体中文"},
    {id: "zh-TW", label: "繁體中文"},
];

const themes: { id: string; label: LocalizationKey }[] = [
    {id: "system", label: "system_default"},
    {id: "light", label: "light"},
    {id: "dark", label: "dark"},
];

export function SettingsPage({info, focusSection, onSectionFocused, onInstallUpdate}: SettingsPageProps) {
    const t = useTranslation();
    const languageOptions = languages.map((language) => ({
        ...language,
        label: language.id === "system" ? t("system_default") : language.label,
    }));
    const themeOptions = themes.map((theme) => ({...theme, label: t(theme.label)}));
    const [settings, setSettings] = useState<Settings | null>(null);
    const [saved, setSaved] = useState<Settings | null>(null);
    const [startup, setStartupState] = useState<{ supported: boolean; enabled: boolean } | null>(null);
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
    const [updateState, setUpdateState] = useState<UpdateCheck | null>(null);
    const [updateBusy, setUpdateBusy] = useState(false);
    const [updateError, setUpdateError] = useState(false);
    const [confirmClear, setConfirmClear] = useState(false);
    const [clearing, setClearing] = useState(false);
    const [attributionOpen, setAttributionOpen] = useState(false);
    const [activeSection, setActiveSection] = useState<SectionId>("general");
    const pageRef = useRef<HTMLDivElement>(null);
    const sectionRefs = useRef<Record<SectionId, HTMLElement | null>>({
        general: null,
        sync: null,
        history: null,
        about: null,
    });
    const sectionNavReady = settings !== null;

    useEffect(() => {
        if (!sectionNavReady) return;

        const scroller = pageRef.current?.parentElement;
        if (!scroller) return;

        const updateActive = () => {
            const scrollerTop = scroller.getBoundingClientRect().top;
            const canScroll = scroller.scrollHeight > scroller.clientHeight + 8;
            const atBottom = canScroll &&
                scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 8;

            if (atBottom) {
                setActiveSection(sections[sections.length - 1].id);
                return;
            }

            const threshold = scrollerTop + 120;
            let current: SectionId = "general";

            for (const {id} of sections) {
                const element = sectionRefs.current[id];
                if (element && element.getBoundingClientRect().top <= threshold)
                    current = id;
            }

            setActiveSection(current);
        };

        updateActive();
        scroller.addEventListener("scroll", updateActive, {passive: true});
        window.addEventListener("resize", updateActive);

        return () => {
            scroller.removeEventListener("scroll", updateActive);
            window.removeEventListener("resize", updateActive);
        };
    }, [sectionNavReady]);

    useEffect(() => {
        let cancelled = false;

        void getSettings().then((next) => {
            if (cancelled) return;
            setSettings(next);
            setSaved(next);
        }, () => undefined);

        void startupStatus().then((next) => {
            if (!cancelled) setStartupState(next);
        }, () => undefined);

        void getUpdateStatus().then((next) => {
            if (!cancelled) setUpdateState(next);
        }, () => undefined);

        return () => {
            cancelled = true;
        };
    }, []);

    const update = <K extends keyof Settings>(key: K, value: Settings[K]) =>
        setSettings((current) => current ? {...current, [key]: value} : current);

    // The language is applied by the backend immediately; the other fields still need Save.
    const changeLanguage = (language: string) => {
        update("language", language);

        if (!settings || !saved) return;

        void saveSettings({...saved, language}).then((next) => {
            setSaved(next);
            setSettings((current) => current ? {...current, language: next.language} : current);
        }, () => {
            setNotice({ok: false, text: t("the_host_did_not_answer")});
        });
    };

    const changeTheme = (theme: string) => {
        update("theme", theme);

        if (!settings || !saved) return;

        void saveSettings({...saved, theme}).then((next) => {
            setSaved(next);
            setSettings((current) => current ? {...current, theme: next.theme} : current);
        }, () => {
            setNotice({ok: false, text: t("the_host_did_not_answer")});
        });
    };

    const dirty = settings !== null && saved !== null && JSON.stringify(settings) !== JSON.stringify(saved);

    const toggleStartup = (enabled: boolean) => {
        setStartupState((current) => current ? {...current, enabled} : current);

        void setStartup(enabled).then(setStartupState, () => {
            setNotice({ok: false, text: t("the_host_did_not_answer")});
        });
    };

    const save = () => {
        if (!settings || saving) return;

        setSaving(true);
        void saveSettings(settings).then((next) => {
            setSettings(next);
            setSaved(next);
            setNotice({ok: true, text: t("settings_saved")});
        }, (error) => {
            setNotice({ok: false, text: error instanceof Error ? error.message : t("the_host_did_not_answer")});
        }).finally(() => {
            setSaving(false);
            window.setTimeout(() => setNotice(null), 4000);
        });
    };

    const restoreDefaults = () => {
        if (!settings) return;

        void getSettingsDefaults().then((defaults) => {
            // Keep the device name: it identifies this device to peers, not a preference.
            setSettings({...defaults, deviceName: settings.deviceName});
        }, () => {
            setNotice({ok: false, text: t("the_host_did_not_answer")});
        });
    };

    const discard = () => {
        if (!saved) return;
        setSettings(saved);
        setNotice(null);
    };

    const jumpTo = (id: SectionId) => {
        const element = sectionRefs.current[id];
        if (!element) return;

        setActiveSection(id);
        element.scrollIntoView({behavior: "smooth", block: "start"});
    };

    // The footer's update dot opens Settings with a target section. Wait until the settings have
    // loaded, because the sections do not exist during the loading state.
    useEffect(() => {
        if (!focusSection || !settings) return;

        const target = sections.find((section) => section.id === focusSection);
        if (target) jumpTo(target.id);

        onSectionFocused?.();
    }, [focusSection, settings]);

    const checkUpdate = () => {
        setUpdateBusy(true);
        setUpdateError(false);
        void checkForUpdates().then((next) => {
            setUpdateState(next);
        }, () => {
            setUpdateError(true);
        }).finally(() => {
            setUpdateBusy(false);
        });
    };

    const clear = () => {
        setClearing(true);
        void clearHistory().then(() => {
            setConfirmClear(false);
            setNotice({ok: true, text: t("history_cleared")});
        }, (error) => {
            setNotice({ok: false, text: error instanceof Error ? error.message : t("the_host_did_not_answer")});
        }).finally(() => {
            setClearing(false);
            window.setTimeout(() => setNotice(null), 4000);
        });
    };

    if (!settings) {
        return <div className="empty empty--fill mono">{t("loading_settings")}</div>;
    }

    return (
        <Page ref={pageRef}>
            <Main>
                <Section id="settings-general" ref={(node) => {
                    sectionRefs.current.general = node;
                }}>
                    <div>
                        <h2 className="section-title">{t("general")}</h2>
                        <p className="section-subtitle">{t("how_clipboard_sync_looks_and_starts")}</p>
                    </div>
                    <div className="card">
                        <Field>
                            <FieldText>
                                <label htmlFor="device-name">{t("device_name")}</label>
                                <p className="truncate">{t("the_name_the_other_devices_see")}</p>
                            </FieldText>
                            <TextInput
                                id="device-name"
                                maxLength={48}
                                onChange={(event) => update("deviceName", event.target.value)}
                                value={settings.deviceName}
                            />
                        </Field>

                        <Field>
                            <FieldText>
                                <label htmlFor="language">{t("language")}</label>
                                <p className="truncate">{t("applies_to_the_interface_and_the_tray_menu")}</p>
                            </FieldText>
                            <Dropdown
                                label={t("language")}
                                onChange={changeLanguage}
                                options={languageOptions}
                                value={settings.language}
                            />
                        </Field>

                        <Field>
                            <FieldText>
                                <label>{t("theme")}</label>
                                <p className="truncate">{t("applies_to_the_interface")}</p>
                            </FieldText>
                            <Dropdown
                                label={t("theme")}
                                onChange={changeTheme}
                                options={themeOptions}
                                value={settings.theme}
                            />
                        </Field>

                        <Field>
                            <FieldText>
                                <label>{t("start_with_the_window_hidden")}</label>
                                <p className="truncate">{t("keep_clipboard_sync_in_the_tray_when_it_launches")}</p>
                            </FieldText>
                            <Toggle
                                checked={settings.startHidden}
                                label={t("start_with_the_window_hidden")}
                                onChange={(value) => update("startHidden", value)}
                            />
                        </Field>

                        <Field>
                            <FieldText>
                                <label>{t("launch_at_startup")}</label>
                                <p className="truncate">
                                    {startup?.supported === false
                                        ? t("this_platform_has_no_per_user_startup_entry")
                                        : t("start_clipboard_sync_when_you_sign_in")}
                                </p>
                            </FieldText>
                            <Toggle
                                checked={startup?.enabled ?? false}
                                disabled={!startup?.supported}
                                label={t("launch_at_startup")}
                                onChange={toggleStartup}
                            />
                        </Field>
                    </div>
                </Section>

                <Section id="settings-sync" ref={(node) => {
                    sectionRefs.current.sync = node;
                }}>
                    <div>
                        <h2 className="section-title">{t("sync")}</h2>
                        <p className="section-subtitle">{t("what_this_device_shares_with_its_paired_devices")}</p>
                    </div>
                    <div className="card">
                        <Field>
                            <FieldText>
                                <label>{t("enable_syncing")}</label>
                                <p className="truncate">{t("turn_off_to_stay_paired_but_stop_sending_and_receiving")}</p>
                            </FieldText>
                            <Toggle
                                checked={settings.syncEnabled}
                                label={t("enable_syncing")}
                                onChange={(value) => update("syncEnabled", value)}
                            />
                        </Field>
                        <Field>
                            <FieldText>
                                <label>{t("text_and_links")}</label>
                                <p className="truncate">{t("copying_text_or_a_url_sends_it_to_the_other_devices")}</p>
                            </FieldText>
                            <Toggle
                                checked={settings.syncText}
                                disabled={!settings.syncEnabled}
                                label={t("text_and_links")}
                                onChange={(value) => update("syncText", value)}
                            />
                        </Field>
                        <Field>
                            <FieldText>
                                <label>{t("images")}</label>
                                <p className="truncate">{t("copying_an_image_sends_it_to_the_other_devices")}</p>
                            </FieldText>
                            <Toggle
                                checked={settings.syncImages}
                                disabled={!settings.syncEnabled}
                                label={t("images")}
                                onChange={(value) => update("syncImages", value)}
                            />
                        </Field>
                        <Field>
                            <FieldText>
                                <label>{t("files_and_folders")}</label>
                                <p className="truncate">{t("copying_files_or_folders_sends_them_to_the_other_devices")}</p>
                            </FieldText>
                            <Toggle
                                checked={settings.syncFiles}
                                disabled={!settings.syncEnabled}
                                label={t("files_and_folders")}
                                onChange={(value) => update("syncFiles", value)}
                            />
                        </Field>
                        <Field>
                            <FieldText>
                                <label htmlFor="image-limit">{t("image_size_limit")}</label>
                                <p className="truncate">{t("images_larger_than_this_are_skipped")}</p>
                            </FieldText>
                            <SizeRow>
                                <NumberInput
                                    id="image-limit"
                                    max={32}
                                    min={1}
                                    onChange={(event) => update("maxImageMb", Number(event.target.value) || 1)}
                                    type="number"
                                    value={settings.maxImageMb}
                                />
                                <span className="meta">MB</span>
                            </SizeRow>
                        </Field>
                        <Field>
                            <FieldText>
                                <label htmlFor="file-limit">{t("file_size_limit")}</label>
                                <p className="truncate">{t("one_copied_selection_larger_than_this_is_skipped")}</p>
                            </FieldText>
                            <SizeRow>
                                <NumberInput
                                    id="file-limit"
                                    max={4096}
                                    min={1}
                                    onChange={(event) => update("maxFileMb", Number(event.target.value) || 1)}
                                    type="number"
                                    value={settings.maxFileMb}
                                />
                                <span className="meta">MB</span>
                            </SizeRow>
                        </Field>
                        <Field>
                            <FieldText>
                                <label htmlFor="blob-directory">{t("blob_storage_folder")}</label>
                                <p className="truncate">{t("leave_empty_to_use_the_app_data_folder_changing_it_moves_existing_blobs")}</p>
                            </FieldText>
                            <PathInput
                                id="blob-directory"
                                onChange={(event) => update("blobDirectory", event.target.value)}
                                placeholder={t("default")}
                                value={settings.blobDirectory}
                            />
                        </Field>
                    </div>
                    <p className="caption">{t("images_are_shared_as_png_files_and_folders_are_copied_recursively")}</p>
                </Section>

                <Section id="settings-history" ref={(node) => {
                    sectionRefs.current.history = node;
                }}>
                    <div>
                        <h2 className="section-title">{t("history")}</h2>
                        <p className="section-subtitle">{t("the_local_record_of_clipboard_items")}</p>
                    </div>
                    <div className="card">
                        <Field>
                            <FieldText>
                                <label>{t("clear_history")}</label>
                                <p className="truncate">{t("this_only_clears_history_the_system_clipboard_is_not_changed")}</p>
                            </FieldText>
                            {!confirmClear ? (
                                <GhostButton disabled={clearing} onClick={() => setConfirmClear(true)} type="button">
                                    <TrashIcon size={12}/>
                                    {t("clear_history")}
                                </GhostButton>
                            ) : (
                                <Actions>
                                    <GhostButton disabled={clearing} onClick={() => setConfirmClear(false)}
                                                 type="button">
                                        <XIcon size={12}/>
                                        {t("cancel")}
                                    </GhostButton>
                                    <DangerButton disabled={clearing} onClick={clear} type="button">
                                        <TrashIcon size={12}/>
                                        {clearing ? t("clearing") : t("clear")}
                                    </DangerButton>
                                </Actions>
                            )}
                        </Field>
                        {confirmClear && (
                            <ClearConfirm>
                                <ClearText>
                                    <strong>{t("clear_history_on_all_paired_devices")}</strong>
                                </ClearText>
                            </ClearConfirm>
                        )}
                        <Field>
                            <FieldText>
                                <label htmlFor="history-limit">{t("items_to_keep")}</label>
                                <p className="truncate">{t("older_items_are_removed_once_the_limit_is_reached")}</p>
                            </FieldText>
                            <NumberInput
                                id="history-limit"
                                max={5000}
                                min={10}
                                onChange={(event) => update("historyLimit", Number(event.target.value) || 10)}
                                type="number"
                                value={settings.historyLimit}
                            />
                        </Field>
                    </div>
                </Section>

                <Section id="settings-about" ref={(node) => {
                    sectionRefs.current.about = node;
                }}>
                    <div>
                        <h2 className="section-title">{t("about")}</h2>
                        <p className="section-subtitle">{t("the_build_running_on_this_device")}</p>
                    </div>
                    <UpdateCard $available={updateState?.available ?? false}>
                        <UpdateSummary>
                            <UpdateStatus $available={updateState?.available ?? false}>
                                <StatusDot $available={updateState?.available ?? false}/>
                                <span>
                                {updateError
                                    ? t("the_update_check_failed")
                                    : updateState
                                        ? updateState.available
                                            ? t("a_newer_version_is_available_v_version", {version: updateState.latest})
                                            : t("you_are_running_the_latest_version")
                                        : t("check_the_published_version")}
                            </span>
                            </UpdateStatus>
                            <UpdateCurrent>
                                {info ? `v${info.version} · ${info.platform}` : t("browser_preview")}
                            </UpdateCurrent>
                        </UpdateSummary>
                        <UpdateActions>
                            <GhostButton disabled={updateBusy} onClick={checkUpdate} type="button">
                                {updateBusy
                                    ? <span className="spin"><RefreshIcon size={12}/></span>
                                    : <RefreshIcon size={12}/>}
                                {updateBusy ? t("checking") : t("check_for_updates")}
                            </GhostButton>
                            {updateState?.available && info?.platform === "windows" && (
                                <ReleaseButton onClick={onInstallUpdate} type="button">
                                    <DownloadIcon size={12}/>
                                    {t("download_and_install")}
                                </ReleaseButton>
                            )}
                            {updateState?.available && (
                                <GhostButton onClick={() => void openReleasesPage(RELEASES_URL).catch(() => undefined)}
                                             type="button">
                                    <ExternalIcon size={12}/>
                                    {t("open_release_page")}
                                </GhostButton>
                            )}
                        </UpdateActions>
                    </UpdateCard>
                    <div className="card">
                        <Field>
                            <FieldText>
                                <label>{t("logs")}</label>
                                <p className="truncate">{info?.logDirectory || t("only_available_in_the_desktop_app")}</p>
                            </FieldText>
                            <GhostButton onClick={() => void openLogsFolder().catch(() => undefined)} type="button">
                                <FolderIcon size={13}/>
                                {t("open_logs")}
                            </GhostButton>
                        </Field>
                    </div>
                </Section>

                <AttributionLink onClick={() => setAttributionOpen(true)} type="button">
                    <InfoIcon size={12}/>
                    {t("open_source_attribution")}
                </AttributionLink>

                <SaveBar>
                    <Status>
                        {notice && (
                            <Notice $ok={notice.ok}>
                                {notice.ok && <CheckIcon size={12}/>}
                                {notice.text}
                            </Notice>
                        )}
                        {!notice && (dirty ? t("unsaved_changes") : t("all_changes_saved"))}
                    </Status>
                    <Actions>
                        <GhostAction disabled={saving} onClick={restoreDefaults} type="button">
                            <RefreshIcon size={12}/>
                            {t("restore_defaults")}
                        </GhostAction>
                        {dirty && (
                            <DiscardAction disabled={saving} onClick={discard} type="button">
                                <XIcon size={12}/>
                                {t("discard_changes")}
                            </DiscardAction>
                        )}
                        <SaveButton disabled={!dirty || saving} onClick={save} type="button">
                            <SaveIcon size={12}/>
                            {saving ? t("saving") : t("save_changes")}
                        </SaveButton>
                    </Actions>
                </SaveBar>
            </Main>

            <Toc aria-label={t("sections")}>
                <TocLabel>{t("sections")}</TocLabel>
                <TocList>
                    {sections.map(({id, label, icon: Icon}) => (
                        <TocItem
                            $active={activeSection === id}
                            key={id}
                            onClick={() => jumpTo(id)}
                            type="button"
                        >
                            <Icon size={12}/>
                            <span>{t(label)}</span>
                        </TocItem>
                    ))}
                </TocList>
            </Toc>

            {attributionOpen && (
                <Suspense fallback={null}>
                    <AttributionPage onClose={() => setAttributionOpen(false)}/>
                </Suspense>
            )}
        </Page>
    );
}

const Page = styled.div`
    display: flex;
    align-items: flex-start;
    gap: 24px;
    padding-bottom: 72px;
`;

const Main = styled.div`
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
`;

const Section = styled.section`
    display: flex;
    flex-direction: column;
    gap: 8px;
    scroll-margin-top: 12px;
`;

const Toc = styled.nav`
    position: sticky;
    top: 4px;
    flex-shrink: 0;
    width: 132px;
    padding: 4px 0 8px;
`;

/** The shared eyebrow, indented to line up with the rail's labels. */
const TocLabel = styled.span.attrs({className: "eyebrow"})`
    margin-bottom: 8px;
    padding-left: 14px;
`;

const TocList = styled.div`
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;

    &::before {
        content: "";
        position: absolute;
        top: 12px;
        bottom: 12px;
        left: 5px;
        width: 1px;
        background: var(--border-color);
    }
`;

const TocItem = styled.button<{ $active: boolean }>`
    position: relative;
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 6px 6px 6px 14px;
    border: 0;
    border-radius: var(--radius-sm);
    background: ${({$active}) => $active ? "var(--accent-tint)" : "transparent"};
    color: ${({$active}) => $active ? "var(--accent-primary)" : "var(--text-muted)"};
    font: inherit;
    font-size: 10.5px;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
    transition: var(--transition-colors);

    &::before {
        content: "";
        position: absolute;
        left: 2px;
        top: 50%;
        width: 7px;
        height: 7px;
        border: 1px solid var(--border-color-hover);
        border-radius: 50%;
        background: var(--bg-secondary);
        transform: translateY(-50%);
        transition: background 120ms ease, border-color 120ms ease, box-shadow 120ms ease;
    }

    ${({$active}) => $active && css`
        &::before {
            border-color: var(--accent-primary);
            background: var(--accent-primary);
            box-shadow: 0 0 0 3px var(--accent-ring);
        }
    `}
    &:hover {
        background: var(--bg-card-hover);
        color: var(--text-primary);
    }

    &:focus-visible {
        outline: 2px solid var(--border-color-focus);
        outline-offset: 1px;
    }
`;

const Field = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 24px;
    padding: 11px 16px;
    border-bottom: 1px solid var(--border-color);

    &:last-child {
        border-bottom: 0;
    }
`;

const FieldText = styled.div`
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;

    label {
        font-size: 11.5px;
        color: var(--text-primary);
    }

    p {
        font-size: 9.5px;
        color: var(--text-muted);
    }
`;

/** The settings' own field width; frame, focus ring and disabled state are `.input`. */
const TextInput = styled.input.attrs({className: "input"})`
    width: 220px;
`;

/** A number stays at the input's type size; only the digits get the mono face. */
const NumberInput = styled.input.attrs({className: "input mono"})`
    width: 92px;
`;

/** A path is read character by character, so it drops to the shared mono step. */
const PathInput = styled.input.attrs({className: "input input--mono"})`
    width: 280px;
`;

const UpdateActions = styled.div`
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
`;

/** The Updates card lifts out of the page when the published build is newer than this one. */
const UpdateCard = styled.div.attrs<{ $available: boolean }>((props) => ({
    className: props.$available ? "card card--accent" : "card",
}))`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 24px;
    padding: 16px;
`;

const UpdateSummary = styled.div`
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
`;

const UpdateStatus = styled.div<{ $available: boolean }>`
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 12.5px;
    font-weight: ${({$available}) => $available ? "600" : "500"};
    color: ${({$available}) => $available ? "var(--text-primary)" : "var(--text-secondary)"};
`;

/** Filled and breathing while a newer build is published, calm otherwise. */
const StatusDot = styled.span.attrs<{ $available: boolean }>((props) => ({
    className: props.$available ? "dot dot--md dot--accent" : "dot dot--md",
}))`
    animation: ${({$available}) => $available ? "uc-pulse-accent-wide 2s ease-in-out infinite" : "none"};
`;

const UpdateCurrent = styled.span.attrs({className: "meta"})`
    padding-left: 17px;
`;

const SizeRow = styled.div`
    display: flex;
    align-items: center;
    gap: 6px;
`;

/** A dense ghost action: `.btn--ghost` for the frame, this for the 9.5px label. */
const GhostButton = styled.button.attrs({className: "btn btn--ghost"})`
    flex-shrink: 0;
    padding: 5px 9px;
    font-size: 9.5px;
`;

/** The download action of a newer build: the same size, painted with the accent. */
const ReleaseButton = styled.button.attrs({className: "btn btn--accent"})`
    flex-shrink: 0;
    padding: 5px 9px;
    font-size: 9.5px;
`;

const ClearConfirm = styled.div.attrs({className: "banner banner--danger"})`
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 10px 12px;
`;

const ClearText = styled.div`
    display: flex;
    flex-direction: column;
    gap: 2px;

    strong {
        font-size: 10.5px;
        color: var(--text-primary);
    }
`;

const DangerButton = styled.button.attrs({className: "btn btn--danger"})`
    padding: 5px 9px;
    font-size: 9.5px;
`;

/** A quiet line at the bottom of the settings that opens the open-source notices. */
const AttributionLink = styled.button.attrs({className: "link-button link-button--muted"})`
    display: inline-flex;
    align-items: center;
    gap: 5px;
    align-self: flex-start;
    padding: 2px 0;
    font-size: 10px;
`;

const SaveBar = styled.div`
    position: sticky;
    bottom: -8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 10px 0 8px;
    background: linear-gradient(to top, var(--bg-primary) 70%, transparent);
`;

const Status = styled.div.attrs({className: "meta"})`
    display: flex;
`;

/** The save result: the same line, in the status colour of that outcome. */
const Notice = styled.span.attrs<{ $ok: boolean }>((props) => ({
    className: props.$ok ? "note note--success" : "note note--danger",
}))``;

const Actions = styled.div`
    display: flex;
    align-items: center;
    gap: 8px;
`;

const discardIn = keyframes`
    0% {
        opacity: 0;
        transform: translateX(12px) scale(0.9);
        filter: blur(2px);
    }
    60% {
        opacity: 1;
        transform: translateX(-2px) scale(1.03);
        filter: blur(0);
    }
    100% {
        opacity: 1;
        transform: translateX(0) scale(1);
        filter: blur(0);
    }
`;

const discardGlow = keyframes`
    from {
        box-shadow: 0 0 0 0 var(--danger-glow);
    }
    to {
        box-shadow: 0 0 0 9px transparent;
    }
`;

const GhostAction = styled.button.attrs({className: "btn btn--ghost"})`
    padding: 6px 11px;
    font-size: 10px;
`;

/** Slide in with the spring, then throw one short red ring: the click is reversible. */
const DiscardAction = styled.button.attrs({className: "btn btn--ghost"})`
    padding: 6px 11px;
    font-size: 10px;
    border-color: var(--danger-line);
    color: var(--danger);
    transform-origin: right center;
    will-change: transform, opacity;
    animation: ${discardIn} 260ms var(--ease-spring),
    ${discardGlow} 650ms ease-out 80ms;

    &:hover:not(:disabled) {
        border-color: var(--danger-line-hover);
        color: var(--danger);
    }
`;

const SaveButton = styled.button.attrs({className: "btn btn--primary"})`
    padding: 7px 14px;
    font-size: 11px;
`;
