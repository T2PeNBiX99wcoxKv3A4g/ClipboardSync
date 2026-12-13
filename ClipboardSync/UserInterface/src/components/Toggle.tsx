import styled from "styled-components";

interface ToggleProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
    disabled?: boolean;
    label: string;
}

/** A small switch used by the settings and device lists. */
export function Toggle({checked, onChange, disabled = false, label}: ToggleProps) {
    return (
        <Switch
            $checked={checked}
            aria-checked={checked}
            aria-label={label}
            disabled={disabled}
            onClick={() => onChange(!checked)}
            role="switch"
            type="button"
        >
            <Knob/>
        </Switch>
    );
}

const Switch = styled.button.attrs<{ $checked: boolean }>((props) => ({
    className: props.$checked ? "brand-fill" : "",
}))`
    position: relative;
    width: 36px;
    height: 20px;
    flex-shrink: 0;
    padding: 0;
    border: 1px solid ${({$checked}) => $checked ? "transparent" : "var(--border-color-hover)"};
    border-radius: var(--radius-pill);
    /* Only the off track is painted here; when it is on, the .brand-fill class supplies the
       gradient, and a local background would win over it. */
    ${({$checked}) => !$checked && "background: var(--bg-input-strong);"}
    cursor: pointer;
    transition: background 160ms ease, border-color 160ms ease, opacity 160ms ease;

    &:disabled {
        opacity: var(--disabled-opacity);
        cursor: default;
    }

    &:focus-visible {
        outline: 2px solid var(--border-color-focus);
        outline-offset: 2px;
    }
`;

const Knob = styled.span`
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    /* No token for a knob white: it has to stay light on the gradient track and on the dark one. */
    background: #f8fafc;
    box-shadow: var(--elev-1);
    transition: transform 160ms var(--ease-out);

    ${Switch}[aria-checked="true"] & {
        transform: translateX(16px);
    }
`;
