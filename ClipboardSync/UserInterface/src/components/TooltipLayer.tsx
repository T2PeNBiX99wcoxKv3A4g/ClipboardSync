import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";

interface TooltipState {
    text: string;
    shortcut: string;
    center: number;
    top: number;
    bottom: number;
}

/** Elements whose whole accessible name can come from the attribute; a plain span must not get one. */
const NAMEABLE = new Set(["BUTTON", "A", "INPUT", "SELECT", "TEXTAREA", "SUMMARY"]);

/** Gap between the owner and the panel, and the inset the panel keeps from the window edge. */
const GAP = 6;
const INSET = 8;

/** The guessed width used for the first frame, before the panel has been measured. */
const GUESSED_WIDTH = 120;

/** How long the pointer has to rest on something before its panel appears. */
const POINTER_DELAY = 350;

/**
 * One hover panel for every `title` or `data-tooltip` element in the document.
 *
 * The interface relies on `title` for the label of every icon-only control, and the browser draws
 * those in its own black box, which ignores the theme and appears after an engine-defined delay.
 * Rather than wrapping every call site in a component, the titles are moved to `data-tooltip` as
 * soon as they appear and one panel draws them all; moving the attribute rather than copying it is
 * what keeps the native box from racing the custom one.
 *
 * `data-shortcut` is rendered as a `<kbd>` beside the text, so a control can show "Save" and its
 * key binding in the same panel.
 */
export function TooltipLayer() {
    const [tooltip, setTooltip] = useState<TooltipState | null>(null);
    const hovered = useRef<HTMLElement | null>(null);
    const timer = useRef<number | undefined>(undefined);

    useEffect(() => {
        const clearTimer = () => {
            window.clearTimeout(timer.current);
            timer.current = undefined;
        };

        const hide = () => {
            clearTimer();
            hovered.current = null;
            setTooltip(null);
        };

        const convert = (element: Element) => {
            const title = element.getAttribute("title");
            if (title === null) return;

            element.setAttribute("data-tooltip", title);
            element.removeAttribute("title");

            // Taking `title` away also takes away the only name an icon-only button had, so it is
            // handed to `aria-label` unless the element can already be named some other way.
            if (NAMEABLE.has(element.tagName)
                && !element.hasAttribute("aria-label")
                && element.textContent?.trim() === "")
                element.setAttribute("aria-label", title);
        };

        const convertTree = (root: Element) => {
            convert(root);
            root.querySelectorAll("[title]").forEach(convert);
        };

        // A render can set a new title on an element that is already on screen; the panel has to
        // follow it, or the copy button keeps claiming the state it was in when it was first
        // hovered.
        const observer = new MutationObserver((records) => {
            for (const record of records) {
                if (record.type === "attributes") {
                    if (record.target instanceof Element)
                        convert(record.target);
                    continue;
                }

                record.addedNodes.forEach((node) => {
                    if (node instanceof Element)
                        convertTree(node);
                });
            }
        });

        observer.observe(document.body, {
            subtree: true,
            attributes: true,
            attributeFilter: ["title"],
            childList: true,
        });

        document.querySelectorAll("[title]").forEach(convert);

        const targetOf = (target: EventTarget | null): HTMLElement | null =>
            target instanceof Element ? target.closest<HTMLElement>("[data-tooltip]") : null;

        const show = (element: HTMLElement, immediate: boolean) => {
            const text = element.getAttribute("data-tooltip") ?? "";
            if (text.length === 0) return;

            const shortcut = element.dataset.shortcut ?? "";
            hovered.current = element;

            const place = () => {
                // The pointer may have moved on while the delay was running.
                if (hovered.current !== element) return;

                const rect = element.getBoundingClientRect();

                setTooltip({
                    text,
                    shortcut,
                    center: rect.left + rect.width / 2,
                    top: rect.top,
                    bottom: rect.bottom,
                });
            };

            clearTimer();

            if (immediate) place();
            else timer.current = window.setTimeout(place, POINTER_DELAY);
        };

        const onPointerOver = (event: PointerEvent) => {
            const element = targetOf(event.target);
            if (element === hovered.current) return;

            hide();
            if (element) show(element, false);
        };

        const onPointerOut = (event: PointerEvent) => {
            const element = hovered.current;
            if (!element) return;

            // Moving between two children of the owner is not leaving it.
            if (event.relatedTarget instanceof Node && element.contains(event.relatedTarget)) return;

            hide();
        };

        /* A keyboard user gets the panel at once: the delay exists only to keep the pointer quiet. */
        const onFocusIn = (event: FocusEvent) => {
            const element = targetOf(event.target);
            if (!element || element === hovered.current) return;

            hide();
            show(element, true);
        };

        window.addEventListener("pointerover", onPointerOver);
        window.addEventListener("pointerout", onPointerOut);
        window.addEventListener("focusin", onFocusIn);
        window.addEventListener("focusout", hide);
        window.addEventListener("pointerdown", hide, true);
        window.addEventListener("blur", hide);
        window.addEventListener("scroll", hide, true);
        window.addEventListener("resize", hide);

        return () => {
            observer.disconnect();
            hide();
            window.removeEventListener("pointerover", onPointerOver);
            window.removeEventListener("pointerout", onPointerOut);
            window.removeEventListener("focusin", onFocusIn);
            window.removeEventListener("focusout", hide);
            window.removeEventListener("pointerdown", hide, true);
            window.removeEventListener("blur", hide);
            window.removeEventListener("scroll", hide, true);
            window.removeEventListener("resize", hide);
        };
    }, []);

    return tooltip ? createPortal(<TooltipPanel tooltip={tooltip}/>, document.body) : null;
}

function TooltipPanel({tooltip}: { tooltip: TooltipState }) {
    const panel = useRef<HTMLDivElement | null>(null);
    const [position, setPosition] = useState(() => ({
        left: Math.max(INSET, tooltip.center - GUESSED_WIDTH),
        top: tooltip.bottom + GAP,
    }));

    /* The panel places itself before it is painted, using its real size rather than a guess. */
    useLayoutEffect(() => {
        const element = panel.current;
        if (!element) return;

        const rect = element.getBoundingClientRect();
        const below = tooltip.bottom + GAP;
        const maxLeft = Math.max(INSET, window.innerWidth - rect.width - INSET);

        setPosition({
            left: Math.max(INSET, Math.min(tooltip.center - rect.width / 2, maxLeft)),
            top: below + rect.height <= window.innerHeight - INSET
                ? below
                : Math.max(INSET, tooltip.top - rect.height - GAP),
        });
    }, [tooltip]);

    return (
        <div className="tooltip" ref={panel} role="tooltip" style={position}>
            <span className="tooltip__text">{tooltip.text}</span>
            {tooltip.shortcut && <kbd className="tooltip__shortcut">{tooltip.shortcut}</kbd>}
        </div>
    );
}
