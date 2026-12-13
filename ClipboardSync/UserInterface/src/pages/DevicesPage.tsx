import {useEffect, useState} from "react";
import styled from "styled-components";
import {useTranslation} from "@t2penbix99wcoxkv3a4g/photino-net-utils";
import {
    type ClipboardItem,
    type DevicesState,
    type DiscoveredDevice,
    getDevices,
    getHistory,
    type IncomingPairRequest,
    onDevicesChanged,
    onHistoryChanged,
    onPairCode,
    onPairRequest,
    onPairResult,
    type PairCode,
    removeDevice,
    respondToPairing,
    startDiscovery,
    startPairing,
    stopDiscovery,
} from "../api/peer";
import {ClipboardEntry} from "../components/ClipboardEntry";
import {
    CheckIcon,
    CopyIcon,
    LinkIcon,
    MonitorIcon,
    PlusIcon,
    RefreshIcon,
    ShieldIcon,
    XIcon
} from "../components/Icons";

interface DevicesPageProps {
    copiedId: string | null;
    onCopy: (item: ClipboardItem) => void;
}

const DEFAULT_PORT = 45456;

/** All paired devices and the clipboard board each of them holds. */
export function DevicesPage({copiedId, onCopy}: DevicesPageProps) {
    const t = useTranslation();
    const [devices, setDevices] = useState<DevicesState | null>(null);
    const [history, setHistory] = useState<ClipboardItem[]>([]);
    const [pairOpen, setPairOpen] = useState(false);
    const [pairCode, setPairCode] = useState<PairCode | null>(null);
    const [incoming, setIncoming] = useState<IncomingPairRequest | null>(null);
    const [pairError, setPairError] = useState<string | null>(null);
    const [pairing, setPairing] = useState(false);
    const [address, setAddress] = useState("");
    const [codeCopied, setCodeCopied] = useState(false);

    useEffect(() => {
        let cancelled = false;

        void getDevices().then((next) => {
            if (!cancelled) setDevices(next);
        }, () => undefined);

        void getHistory().then((next) => {
            if (!cancelled) setHistory(next);
        }, () => undefined);

        const offDevices = onDevicesChanged(setDevices);
        const offHistory = onHistoryChanged(setHistory);

        return () => {
            cancelled = true;
            offDevices();
            offHistory();
        };
    }, []);

    useEffect(() => {
        const offCode = onPairCode((code) => {
            setPairOpen(true);
            setPairing(true);
            setPairError(null);
            setPairCode(code);
        });

        const offRequest = onPairRequest((request) => {
            setPairOpen(true);
            setPairError(null);
            setIncoming(request);
        });

        const offResult = onPairResult((result) => {
            setPairing(false);

            if (result.ok) {
                closePairing();
                return;
            }

            setPairCode(null);
            setPairError(result.error ?? t("pairing_failed"));
        });

        return () => {
            offCode();
            offRequest();
            offResult();
        };
    }, [t]);

    const openPairing = () => {
        setPairOpen(true);
        setPairCode(null);
        setIncoming(null);
        setPairError(null);
        setPairing(false);
        void startDiscovery();
    };

    const closePairing = () => {
        setPairOpen(false);
        setPairCode(null);
        setIncoming(null);
        setPairError(null);
        setPairing(false);
        setAddress("");
        setCodeCopied(false);
        void stopDiscovery();
    };

    const pairWith = (host: string, port: number) => {
        setPairing(true);
        setPairError(null);
        setPairCode(null);
        void startPairing(host, port).catch(() => {
            setPairing(false);
            setPairError(t("pairing_failed"));
        });
    };

    const pairWithDiscovered = (device: DiscoveredDevice) => pairWith(device.host, device.port);

    const pairWithAddress = () => {
        const trimmed = address.trim();
        if (trimmed.length === 0) return;

        const separator = trimmed.lastIndexOf(':');
        const host = separator > 0 ? trimmed.slice(0, separator) : trimmed;
        const parsed = separator > 0 ? Number(trimmed.slice(separator + 1)) : DEFAULT_PORT;
        const port = Number.isFinite(parsed) && parsed > 0 && parsed <= 65535 ? parsed : DEFAULT_PORT;

        pairWith(host, port);
    };

    const answer = (accept: boolean) => {
        if (!incoming) return;

        void respondToPairing(incoming.requestId, accept).catch(() => undefined);
        setIncoming(null);
        closePairing();
    };

    const copyCode = () => {
        if (!pairCode) return;

        void navigator.clipboard?.writeText(pairCode.code).catch(() => undefined);
        setCodeCopied(true);
        window.setTimeout(() => setCodeCopied(false), 1600);
    };

    const board = devices ? [devices.self, ...devices.peers] : [];

    return (
        <Page>
            <Top>
                <PairButton onClick={openPairing} type="button">
                    <PlusIcon size={14}/>
                    {t("pair_a_device")}
                </PairButton>
            </Top>

            <Board>
                {board.map((device) => {
                    const items = history
                        .filter((item) => item.originDeviceId === device.id)
                        .sort((left, right) => right.at - left.at);

                    return (
                        <Column key={device.id || "self"} $offline={!device.online}>
                            <ColumnHead>
                                <DeviceIcon $online={device.online}>
                                    <MonitorIcon size={18}/>
                                </DeviceIcon>
                                <DeviceInfo>
                                    <NameRow>
                                        <strong className="truncate">{device.name}</strong>
                                        {device.self && <SelfBadge>{t("this_device")}</SelfBadge>}
                                    </NameRow>
                                    <StateLine>
                                        <span className={device.online ? "dot dot--accent dot--live" : "dot"}/>
                                        {device.online ? t("online") : t("offline")}
                                        <span>·</span>
                                        {t("count_items", {count: items.length})}
                                    </StateLine>
                                </DeviceInfo>
                                {!device.self && (
                                    <RemoveButton
                                        onClick={() => void removeDevice(device.id).catch(() => undefined)}
                                        title={t("unpair")}
                                        type="button"
                                    >
                                        <XIcon size={12}/>
                                    </RemoveButton>
                                )}
                            </ColumnHead>

                            <ColumnBody>
                                {items.length === 0 ? (
                                    <p className="empty">{t("no_clipboard_items_from_this_device_yet")}</p>
                                ) : items.map((item) => (
                                    <ClipboardEntry
                                        copied={copiedId === item.id}
                                        item={item}
                                        key={item.id}
                                        onCopy={onCopy}
                                    />
                                ))}

                                {!device.online && (
                                    <OfflineNote>
                                        {t("this_device_is_offline_new_items_wait_here_until_it_reconnects")}
                                    </OfflineNote>
                                )}
                            </ColumnBody>
                        </Column>
                    );
                })}
            </Board>

            {devices && devices.peers.length === 0 && (
                <EmptyBoard>
                    <PlusIcon size={20}/>
                    <p>{t("no_other_devices_are_paired_yet_pair_one_to_share_the_clipboard")}</p>
                    <PairButton onClick={openPairing} type="button">
                        <PlusIcon size={14}/>
                        {t("pair_a_device")}
                    </PairButton>
                </EmptyBoard>
            )}

            {pairOpen && (
                <div className="overlay" onMouseDown={closePairing}>
                    <Dialog
                        aria-label={t("pair_a_device")}
                        aria-modal="true"
                        onMouseDown={(event) => event.stopPropagation()}
                        role="dialog"
                    >
                        <div className="dialog-head">
                            <div>
                                <h3>{t("pair_a_device")}</h3>
                                <p>{t("both_devices_show_the_same_code_so_you_can_check_the_connection")}</p>
                            </div>
                            <CloseButton onClick={closePairing} title={t("close")} type="button">
                                <XIcon size={14}/>
                            </CloseButton>
                        </div>

                        {incoming ? (
                            <Section>
                                <span className="eyebrow">{t("incoming_pairing_request")}</span>
                                <PromptName>{incoming.deviceName}</PromptName>
                                <CodeBox>
                                    <Code>{incoming.code}</Code>
                                </CodeBox>
                                <Hint>{t("compare_this_code_with_the_other_device")}</Hint>
                                <div className="dialog-actions">
                                    <button className="btn btn--ghost is-destructive" onClick={() => answer(false)} type="button">
                                        <XIcon size={12}/>
                                        {t("reject")}
                                    </button>
                                    <button className="btn btn--primary" onClick={() => answer(true)} type="button">
                                        <CheckIcon size={12}/>
                                        {t("accept")}
                                    </button>
                                </div>
                            </Section>
                        ) : pairCode ? (
                            <Section>
                                <span className="eyebrow">{t("pairing_code")}</span>
                                <PromptName>{pairCode.deviceName}</PromptName>
                                <CodeBox>
                                    <Code>{pairCode.code}</Code>
                                    <CodeButton onClick={copyCode} title={t("copy_code")} type="button">
                                        {codeCopied ? <CheckIcon size={14}/> : <CopyIcon size={14}/>}
                                    </CodeButton>
                                </CodeBox>
                                <Hint>{t("compare_this_code_with_the_other_device_then_accept_there")}</Hint>
                                <p className="meta">{t("waiting_for_the_other_device")}</p>
                            </Section>
                        ) : (
                            <>
                                {pairError && <p className="banner banner--danger">{pairError}</p>}

                                <Section>
                                    <span className="eyebrow">{t("discovered_devices")}</span>
                                    {devices && devices.discovered.length > 0 ? (
                                        <DeviceList>
                                            {devices.discovered.map((device) => (
                                                <DiscoveredRow key={device.id}>
                                                    <DiscoveredText>
                                                        <strong>{device.name}</strong>
                                                        <span className="meta meta--sm">{device.host}:{device.port}</span>
                                                    </DiscoveredText>
                                                    <SmallPair
                                                        disabled={pairing}
                                                        onClick={() => pairWithDiscovered(device)}
                                                        type="button"
                                                    >
                                                        <LinkIcon size={11}/>
                                                        {t("pair")}
                                                    </SmallPair>
                                                </DiscoveredRow>
                                            ))}
                                        </DeviceList>
                                    ) : (
                                        <EmptyDiscovered>
                                            <RefreshIcon size={14}/>
                                            {t("scanning_the_local_network")}
                                        </EmptyDiscovered>
                                    )}
                                </Section>

                                <Section>
                                    <span className="eyebrow">{t("enter_an_address")}</span>
                                    <AddressRow>
                                        <AddressInput
                                            onChange={(event) => setAddress(event.target.value)}
                                            onKeyDown={(event) => {
                                                if (event.key === "Enter") pairWithAddress();
                                            }}
                                            placeholder="192.168.1.20:45456"
                                            value={address}
                                        />
                                        <SmallPair
                                            disabled={pairing || address.trim().length === 0}
                                            onClick={pairWithAddress}
                                            type="button"
                                        >
                                            <LinkIcon size={11}/>
                                            {t("pair")}
                                        </SmallPair>
                                    </AddressRow>
                                </Section>
                            </>
                        )}

                        <Hint>
                            <ShieldIcon size={14}/>
                            <span>{t("the_pairing_proves_both_devices_own_their_keys_the_code_is_never_sent_as_a_password")}</span>
                        </Hint>
                    </Dialog>
                </div>
            )}
        </Page>
    );
}

/** The shared page shell; this view also has to fill the window height. */
const Page = styled.div.attrs({className: "page"})`
    min-height: 100%;
`;

const Top = styled.div`
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 16px;
`;

/** `.btn--accent` brings the tint and the hover lift; only the denser padding stays here. */
const PairButton = styled.button.attrs({className: "btn btn--accent"})`
    flex-shrink: 0;
    padding: 7px 12px;
`;

const Board = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(285px, 1fr));
    gap: 12px;
    align-items: start;
`;

/** One row of columns fills the window; further rows keep the same height and scroll the page. */
const Column = styled.section.attrs({className: "card"})<{ $offline: boolean }>`
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-height: 0;
    height: clamp(320px, calc(100vh - 250px), 900px);
    padding: 12px;
    opacity: ${({$offline}) => $offline ? 0.82 : 1};
`;

const ColumnHead = styled.header`
    display: flex;
    align-items: center;
    gap: 9px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--border-color);
`;

const DeviceIcon = styled.span<{ $online: boolean }>`
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    flex-shrink: 0;
    border-radius: var(--radius-md);
    background: ${({$online}) => $online ? "var(--accent-tint)" : "var(--neutral-tint)"};
    color: ${({$online}) => $online ? "var(--accent-primary)" : "var(--text-muted)"};
`;

const DeviceInfo = styled.div`
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
`;

const NameRow = styled.div`
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;

    strong {
        font-size: 12.5px;
        font-weight: 600;
    }
`;

const SelfBadge = styled.span.attrs({className: "badge badge--pill badge--outline"})`
    flex-shrink: 0;
`;

/** `.meta--sm` is the shared machine line; only the dimmed separator is local. */
const StateLine = styled.div.attrs({className: "meta meta--sm"})`
    overflow: hidden;

    span {
        opacity: 0.65;
    }
`;

const RemoveButton = styled.button.attrs({className: "btn btn--icon is-danger"})`
    width: 24px;
    height: 24px;
    margin-left: auto;
    flex-shrink: 0;
`;

const ColumnBody = styled.div`
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    padding-right: 2px;
    overflow-y: auto;
`;

const OfflineNote = styled.p.attrs({className: "banner banner--note"})`
    padding: 7px 9px;
    font-size: 9px;
`;

const EmptyBoard = styled.div.attrs({className: "empty empty--dashed"})`
    padding: 26px 16px;

    p {
        max-width: 360px;
        font-size: 10.5px;
    }
`;

/** `.dialog` is the shared frame and elevation; this one is the compact pairing width. */
const Dialog = styled.div.attrs({className: "dialog"})`
    width: min(420px, 100%);
`;

const CloseButton = styled.button.attrs({className: "btn btn--icon"})`
    flex-shrink: 0;
`;

const Section = styled.section`
    display: flex;
    flex-direction: column;
    gap: 8px;
`;

const PromptName = styled.strong`
    font-size: 12px;
    font-weight: 600;
`;

const CodeBox = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 13px 14px;
    border: 1px dashed var(--border-color-hover);
    border-radius: var(--radius-md);
    background: var(--bg-panel);
`;

const Code = styled.strong.attrs({className: "mono"})`
    font-size: 21px;
    font-weight: 500;
    letter-spacing: 0.13em;
    color: var(--accent-primary);
`;

/** The one icon button that keeps its frame at rest, so it borrows the outlined action. */
const CodeButton = styled.button.attrs({className: "btn btn--ghost"})`
    width: 28px;
    height: 28px;
    padding: 0;
`;

const Hint = styled.div.attrs({className: "note"})`
    align-items: flex-start;
    gap: 7px;
    line-height: 1.6;

    svg {
        flex-shrink: 0;
        margin-top: 1px;
    }
`;

const DeviceList = styled.div`
    display: flex;
    flex-direction: column;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-sm);
    overflow: hidden;
`;

const DiscoveredRow = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--border-color);

    &:last-child {
        border-bottom: 0;
    }
`;

const DiscoveredText = styled.div`
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;

    strong {
        font-size: 11px;
        font-weight: 500;
    }
`;

const SmallPair = styled.button.attrs({className: "btn btn--accent"})`
    flex-shrink: 0;
    padding: 4px 9px;
    font-size: 9.5px;
`;

const EmptyDiscovered = styled.div.attrs({className: "empty empty--inline"})`
    padding: 12px 10px;
`;

const AddressRow = styled.div`
    display: flex;
    gap: 6px;
`;

const AddressInput = styled.input.attrs({className: "input input--mono"})`
    flex: 1;
`;
