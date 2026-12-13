import styled from "styled-components";
import {type LocalizationKey, useTranslation} from "@t2penbix99wcoxkv3a4g/photino-net-utils";
import type {Page} from "../pages";
import {DevicesIcon, SlidersIcon} from "./Icons";

interface SidebarProps {
    page: Page;
    onNavigate: (page: Page) => void;
}

const items: { id: Page; label: LocalizationKey; icon: typeof DevicesIcon }[] = [
    {id: "devices", label: "devices", icon: DevicesIcon},
    {id: "settings", label: "settings", icon: SlidersIcon},
];

export function Sidebar({page, onNavigate}: SidebarProps) {
    const t = useTranslation();

    return (
        <Aside>
            <Nav>
                {items.map(({id, label, icon: Icon}) => (
                    <Item key={id} $active={page === id} onClick={() => onNavigate(id)} type="button">
                        <Icon size={18}/>
                        <span>{t(label)}</span>
                    </Item>
                ))}
            </Nav>
        </Aside>
    );
}

const Aside = styled.aside`
    display: flex;
    flex-direction: column;
    gap: 22px;
    width: 218px;
    flex-shrink: 0;
    padding: 16px 14px 18px;
    background: var(--bg-sidebar);
    border-right: 1px solid var(--border-color);
`;

const Nav = styled.nav`
    display: flex;
    flex-direction: column;
    gap: 3px;
`;

const Item = styled.button.attrs<{ $active: boolean }>((props) => ({
    className: props.$active ? "nav-item nav-item--rail is-active" : "nav-item nav-item--rail",
}))`
    svg {
        color: ${({$active}) => $active ? "var(--accent-primary)" : "var(--text-muted)"};
        transition: color 120ms ease, transform 160ms var(--ease-out);
        transform: scale(${({$active}) => $active ? 1.08 : 1});
    }

    &:hover svg {
        transform: scale(1.08);
    }
`;
