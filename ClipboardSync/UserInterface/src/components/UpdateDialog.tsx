import type {MouseEvent} from "react";
import styled, {css, keyframes} from "styled-components";
import {Markdown, openUrl, useTranslation} from "@t2penbix99wcoxkv3a4g/photino-net-utils";
import type {UpdateProgress} from "../api/system";
import {XIcon} from "./Icons";

interface UpdateDialogProps {
    progress: UpdateProgress | null;
    changelog: string | null;
    error: string | null;
    onCancel: () => void;
    onClose: () => void;
}

/** Formats a byte count for the progress line. */
function formatBytes(value: number) {
    if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
    return `${Math.max(0, Math.round(value / 1024))} KB`;
}

/** The floating download / install dialog, with the changelog of the newest release. */
export function UpdateDialog({progress, changelog, error, onCancel, onClose}: UpdateDialogProps) {
    const t = useTranslation();
    const phase = progress?.phase ?? "changelog";
    const failed = error ?? (phase === "error" ? progress?.error ?? null : null);
    const installing = phase === "ready";
    const downloading = !failed && !installing;
    const percent = phase === "ready"
        ? 100
        : phase === "downloading" && progress && progress.percent >= 0
            ? progress.percent
            : null;

    const openLink = (event: MouseEvent<HTMLDivElement>) => {
        const anchor = (event.target as HTMLElement).closest("a");
        if (!anchor?.href)
            return;

        event.preventDefault();
        void openUrl(anchor.href).catch(() => undefined);
    };

    return (
        <Backdrop role="dialog" aria-modal="true">
            <Card>
                <Header>
                    <h2>{t("updating_clipboard_sync")}</h2>
                    {failed && (
                        <CloseButton aria-label={t("close")} onClick={onClose} title={t("close")} type="button">
                            <XIcon size={13}/>
                        </CloseButton>
                    )}
                </Header>

                <Status $failed={Boolean(failed)} $installing={installing}>
                    {failed
                        ? t("update_failed")
                        : installing
                            ? t("installing")
                            : phase === "downloading"
                                ? t("downloading")
                                : t("loading_changes")}
                </Status>

                {!failed && (
                    <>
                        <Track
                            aria-label={t("downloading")}
                            aria-valuemax={100}
                            aria-valuemin={0}
                            aria-valuenow={percent ?? undefined}
                            role="progressbar"
                        >
                            <Fill
                                $percent={percent}
                            />
                        </Track>
                        <Meta>
                            <Percent>{percent === null ? "…" : `${percent}%`}</Percent>
                            {progress && progress.total > 0 && (
                                <Bytes>
                                    {formatBytes(progress.downloaded)} / {formatBytes(progress.total)}
                                </Bytes>
                            )}
                        </Meta>
                    </>
                )}

                {failed && <Failure>{failed}</Failure>}

                <ChangesHeader>{t("changes")}</ChangesHeader>
                <Changelog onClick={openLink}>
                    {changelog?.trim()
                        ? <Markdown source={changelog}/>
                        : phase === "changelog" && !failed
                            ? t("loading_changes")
                            : t("no_changelog_was_published")}
                </Changelog>

                {downloading && (
                    <Actions>
                        <CancelButton onClick={onCancel} type="button">
                            <XIcon size={12}/>
                            {t("cancel")}
                        </CancelButton>
                    </Actions>
                )}
            </Card>
        </Backdrop>
    );
}

const slide = keyframes`
    from {
        transform: translateX(-110%);
    }
    to {
        transform: translateX(320%);
    }
`;

/** A highlight that keeps crossing the fill, so a slow transfer still looks alive. */
const sheen = keyframes`
    from {
        transform: translateX(-130%) skewX(-14deg);
    }
    to {
        transform: translateX(360%) skewX(-14deg);
    }
`;

const Backdrop = styled.div`
    position: fixed;
    inset: 0;
    z-index: 300;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(2px);
`;

const Card = styled.div`
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: min(560px, calc(100vw - 48px));
    max-height: min(72vh, 660px);
    padding: 18px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-md);
    background: var(--bg-card);
    box-shadow: 0 18px 60px rgba(0, 0, 0, 0.45);
`;

const Header = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;

    h2 {
        font-size: 14px;
        font-weight: 600;
    }
`;

const CloseButton = styled.button`
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;

    &:hover {
        background: var(--bg-card-hover);
        color: var(--text-primary);
    }
`;

const Status = styled.span<{ $failed: boolean; $installing: boolean }>`
    font-size: 11.5px;
    color: ${({$failed, $installing}) =>
        $failed ? "var(--danger)" : $installing ? "var(--accent-primary)" : "var(--text-secondary)"};
`;

const Track = styled.div`
    position: relative;
    height: 12px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--bg-input-strong);
    box-shadow: inset 0 0 0 1px var(--border-color), inset 0 1px 3px rgba(0, 0, 0, 0.3);
`;

/**
 * The fill of the bar. The sweep of an unknown percentage and the measured width are two separate
 * style branches: the sweep only ever carries the animation, and the measured fill only ever carries
 * the transition. There is no minimum width — a small percentage is a small bar, not a dot that a
 * fast download never grows out of. The highlight is a child of the fill, so it can never run past
 * the part that has arrived.
 */
const Fill = styled.div<{ $percent: number | null }>`
    position: relative;
    height: 100%;
    overflow: hidden;
    border-radius: inherit;
    background: var(--accent-gradient);
    box-shadow: 0 0 12px rgba(255, 138, 61, 0.4);

    &::after {
        content: "";
        position: absolute;
        inset: 0;
        background: linear-gradient(100deg, transparent 25%, rgba(255, 255, 255, 0.45) 50%, transparent 75%);
        animation: ${sheen} 1.8s ease-in-out infinite;
    }

    ${({$percent}) => $percent === null
        ? css`
            width: 36%;
            animation: ${slide} 1.15s cubic-bezier(0.45, 0, 0.55, 1) infinite;
        `
        : css`
            width: ${Math.max(0, Math.min(100, $percent))}%;
            transition: width 220ms cubic-bezier(0.22, 1, 0.36, 1);
        `}
`;

const Meta = styled.div`
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
`;

const Percent = styled.span`
    font-size: 15px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--accent-primary);
`;

const Bytes = styled.span`
    font-size: 10px;
    color: var(--text-muted);
`;

const Failure = styled.p`
    font-size: 10.5px;
    color: var(--danger);
`;

const ChangesHeader = styled.span`
    margin-top: 2px;
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-muted);
`;

const Changelog = styled.div`
    flex: 1;
    min-height: 120px;
    margin: 0;
    overflow: auto;
    padding: 10px 12px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-sm);
    background: var(--bg-secondary);
    color: var(--text-secondary);
    font-size: 10.5px;
    line-height: 1.55;
    user-select: text;

    h1, h2, h3 {
        margin: 12px 0 5px;
        color: var(--text-primary);
        line-height: 1.3;
    }

    h1 {
        font-size: 14px;
    }

    h2 {
        padding-bottom: 4px;
        border-bottom: 1px solid var(--border-color);
        font-size: 12.5px;
    }

    h3 {
        font-size: 11px;
    }

    p {
        margin: 5px 0;
    }

    ul, ol {
        margin: 4px 0 8px;
        padding-left: 18px;
    }

    li {
        margin: 2px 0;
    }

    a {
        color: var(--accent-primary);
        text-decoration: none;

        &:hover {
            text-decoration: underline;
        }
    }

    code {
        padding: 1px 4px;
        border-radius: 3px;
        background: var(--bg-pill);
        font-family: var(--font-mono);
        font-size: 0.92em;
    }

    pre {
        margin: 6px 0;
        padding: 8px 10px;
        overflow: auto;
        border: 1px solid var(--border-color);
        border-radius: var(--radius-sm);
        background: var(--bg-media-soft);

        code {
            padding: 0;
            background: transparent;
        }
    }

    blockquote {
        margin: 6px 0;
        padding-left: 8px;
        border-left: 2px solid var(--border-color-hover);
        color: var(--text-muted);
    }

    hr {
        margin: 10px 0;
        border: 0;
        border-top: 1px solid var(--border-color);
    }

    > :first-child {
        margin-top: 0;
    }

    > :last-child {
        margin-bottom: 0;
    }
`;

const Actions = styled.div`
    display: flex;
    justify-content: flex-end;
`;

const CancelButton = styled.button`
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 10px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: 9.5px;
    cursor: pointer;

    &:hover {
        border-color: var(--border-color-hover);
        color: var(--text-primary);
    }
`;
