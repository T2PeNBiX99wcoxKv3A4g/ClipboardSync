import {useEffect} from "react";
import styled from "styled-components";
import {useTranslation} from "@t2penbix99wcoxkv3a4g/photino-net-utils";
import {ATTRIBUTIONS} from "../data/attributions";
import {XIcon} from "./Icons";
import {AttributionBrowser} from "./AttributionBrowser";

/** The open-source notices, shown as a floating panel over the settings. */
export function AttributionPage({onClose}: { onClose: () => void }) {
    const t = useTranslation();

    // Escape closes the panel, like the other overlays.
    useEffect(() => {
        const close = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };

        window.addEventListener("keydown", close);
        return () => window.removeEventListener("keydown", close);
    }, [onClose]);

    return (
        <Backdrop onClick={onClose}>
            <Panel
                aria-label={t("open_source_attribution")}
                aria-modal="true"
                onClick={(event) => event.stopPropagation()}
                role="dialog"
            >
                <header className="dialog-head">
                    <HeaderText>
                        <TitleRow>
                            <h2>{t("open_source_attribution")}</h2>
                            <span className="meta">{t("count_open_source_projects", {count: ATTRIBUTIONS.length})}</span>
                        </TitleRow>
                        <p>{t("open_source_licenses_for_the_libraries_clipboard_sync_uses")}</p>
                    </HeaderText>
                    <CloseButton onClick={onClose} title={t("close")} type="button">
                        <XIcon size={14}/>
                    </CloseButton>
                </header>

                <AttributionBrowser/>
            </Panel>
        </Backdrop>
    );
}

// Above the settings overlay this panel is opened from.
const Backdrop = styled.div.attrs({className: "overlay"})`
    z-index: 200;
`;

// The shared dialog sets the frame, the elevation and the entry animation; only the height of a
// panel that has to hold two scroll areas is its own.
const Panel = styled.div.attrs({className: "dialog dialog--wide"})`
    height: min(82vh, 780px);
    max-height: 100%;
`;

const HeaderText = styled.div`
    display: flex;
    flex-direction: column;
    gap: 3px;
`;

const TitleRow = styled.div`
    display: flex;
    align-items: baseline;
    gap: 8px;
`;

const CloseButton = styled.button.attrs({className: "btn btn--icon"})`
    flex-shrink: 0;
`;
