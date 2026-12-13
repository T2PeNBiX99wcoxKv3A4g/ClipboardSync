import {useEffect, useRef, useState} from "react";
import styled from "styled-components";
import {CheckIcon, ChevronDownIcon} from "./Icons";

export interface DropdownOption {
    id: string;
    label: string;
}

interface DropdownProps {
    value: string;
    options: DropdownOption[];
    onChange: (id: string) => void;
    label: string;
}

/** A compact custom listbox; native selects cannot be styled consistently in the web view. */
export function Dropdown({value, options, onChange, label}: DropdownProps) {
    const [open, setOpen] = useState(false);
    const root = useRef<HTMLDivElement>(null);
    const selected = options.find((option) => option.id === value) ?? options[0];

    useEffect(() => {
        if (!open) return;

        const close = () => setOpen(false);

        const onPointerDown = (event: PointerEvent) => {
            if (root.current && !root.current.contains(event.target as Node))
                close();
        };

        const onClick = (event: MouseEvent) => {
            if (root.current && !root.current.contains(event.target as Node))
                close();
        };

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") close();
        };

        const onFocusIn = (event: FocusEvent) => {
            if (root.current && !root.current.contains(event.target as Node))
                close();
        };

        document.addEventListener("pointerdown", onPointerDown, true);
        document.addEventListener("click", onClick, true);
        document.addEventListener("keydown", onKeyDown);
        document.addEventListener("focusin", onFocusIn);
        window.addEventListener("blur", close);

        return () => {
            document.removeEventListener("pointerdown", onPointerDown, true);
            document.removeEventListener("click", onClick, true);
            document.removeEventListener("keydown", onKeyDown);
            document.removeEventListener("focusin", onFocusIn);
            window.removeEventListener("blur", close);
        };
    }, [open]);

    const choose = (id: string) => {
        onChange(id);
        setOpen(false);
    };

    return (
        <Root
            onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                    setOpen(false);
            }}
            ref={root}
        >
            <Trigger
                aria-expanded={open}
                aria-haspopup="listbox"
                aria-label={label}
                onClick={() => setOpen((current) => !current)}
                onKeyDown={(event) => {
                    if (event.key === "ArrowDown") {
                        event.preventDefault();
                        setOpen(true);
                    }
                }}
                type="button"
            >
                <span>{selected?.label}</span>
                <Chevron $open={open}>
                    <ChevronDownIcon size={14}/>
                </Chevron>
            </Trigger>

            {open && (
                <Panel aria-label={label} role="listbox">
                    {options.map((option) => {
                        const active = option.id === value;

                        return (
                            <Option
                                $active={active}
                                aria-selected={active}
                                key={option.id}
                                onClick={() => choose(option.id)}
                                role="option"
                                type="button"
                            >
                                <span>{option.label}</span>
                                {active && <CheckIcon size={13}/>}
                            </Option>
                        );
                    })}
                </Panel>
            )}
        </Root>
    );
}

const Root = styled.div`
    position: relative;
    width: 150px;
`;

const Trigger = styled.button.attrs({className: "input"})`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    /* A button does not inherit the line box an input gets, so the trigger keeps the row height
       of the .input it stands in for. */
    line-height: 1.5;
    text-align: left;
    cursor: pointer;

    &:hover,
    &[aria-expanded="true"] {
        border-color: var(--border-color-hover);
        background: var(--bg-card-hover);
    }
`;

const Chevron = styled.span<{ $open: boolean }>`
    display: grid;
    place-items: center;
    color: var(--text-muted);
    transform: rotate(${({$open}) => $open ? 180 : 0}deg);
    transition: transform 160ms var(--ease-out);
`;

const Panel = styled.div.attrs({className: "menu menu--down"})`
    position: absolute;
    top: calc(100% + 5px);
    right: 0;
    z-index: 50;
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: max(100%, 150px);
`;

const Option = styled.button.attrs<{ $active: boolean }>((props) => ({
    className: props.$active ? "menu-item is-active" : "menu-item",
}))`
    &:focus-visible {
        outline: 2px solid var(--border-color-focus);
        outline-offset: -1px;
    }
`;
