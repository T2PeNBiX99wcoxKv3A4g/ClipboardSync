import React, {useEffect, useRef, useState} from "react";
import {
    createTranslator,
    type I18nPayload,
    type LocalizationKey,
    loadStrings,
    LocaleContext,
    type Translate,
    TranslationContext,
} from "@t2penbix99wcoxkv3a4g/photino-net-utils";
import {latestSettingsPayload, subscribeSettings} from "./api/settings";

type AnyTranslate = Translate<string>;

let seeded: I18nPayload | null = null;
let availableLocales: string[] | null = null;
/** The settings language the loaded table came from; null means English, undefined means unknown. */
let appliedLanguage: string | null | undefined = undefined;

/** Uses the table `app.bootstrap` already carried, avoiding the first `i18n.get` round trip. */
export function seedLocalization(payload: I18nPayload | null | undefined,
                                 language: string | null | undefined): void {
    if (!payload || typeof payload.locale !== "string" || !payload.strings)
        return;

    seeded = payload;
    if (Array.isArray(payload.available))
        availableLocales = payload.available;
    appliedLanguage = language === undefined ? undefined : language || null;

    if (typeof document !== "undefined")
        document.documentElement.lang = payload.locale;
}

/** The locale codes the host offers, once a table has been loaded or bootstrapped. */
export function knownLocales(): string[] | null {
    return availableLocales;
}

/** The available locales, asking for the string table only when bootstrap did not carry them. */
export async function loadAvailableLocales(): Promise<string[]> {
    if (availableLocales)
        return availableLocales;

    try {
        const payload = await loadStrings();
        if (Array.isArray(payload.available))
            availableLocales = payload.available;
        return payload.available ?? [];
    } catch {
        return [];
    }
}

function sameStrings(left: Record<string, string>, right: Record<string, string>): boolean {
    const leftKeys = Object.keys(left);

    if (leftKeys.length !== Object.keys(right).length)
        return false;

    for (const key of leftKeys)
        if (!Object.prototype.hasOwnProperty.call(right, key) || left[key] !== right[key])
            return false;

    return true;
}

function normalizeLanguage(value: unknown): string | null {
    return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Loads the string table from the host once and reloads it only when the language setting actually
 * changes. The table `app.bootstrap` carried seeds the provider, so the first mount has the strings
 * already and no `i18n.get` round trip is made.
 */
export const LocalizationProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
    const [translate, setTranslate] = useState<AnyTranslate>(
        () => createTranslator<LocalizationKey>(seeded?.strings ?? {}) as unknown as AnyTranslate);
    const [locale, setLocale] = useState(() => seeded?.locale ?? "en");
    const stringsRef = useRef<Record<string, string>>(seeded?.strings ?? {});

    useEffect(() => {
        let cancelled = false;
        let sequence = 0;

        const apply = (payload: I18nPayload) => {
            if (!payload || typeof payload.locale !== "string" || !payload.strings)
                return;

            seeded = payload;
            if (Array.isArray(payload.available))
                availableLocales = payload.available;

            if (!sameStrings(stringsRef.current, payload.strings)) {
                stringsRef.current = payload.strings;
                const next = createTranslator<LocalizationKey>(payload.strings) as unknown as AnyTranslate;
                setTranslate(() => next);
            }

            setLocale(payload.locale);
        };

        const load = async () => {
            const request = ++sequence;

            try {
                const payload = await loadStrings();

                if (cancelled || request !== sequence)
                    return;

                apply(payload);
            } catch {
                // Keep the key-fallback translator.
            }
        };

        // Use the stored language as the comparison baseline, never the resolved locale table.
        if (appliedLanguage === undefined) {
            const latest = latestSettingsPayload();
            if (latest)
                appliedLanguage = normalizeLanguage(latest.language);
        }

        if (!seeded)
            void load();

        const applyLanguage = (requested: string | null) => {
            if (appliedLanguage === undefined) {
                appliedLanguage = requested;
                return;
            }

            if (requested === appliedLanguage)
                return;

            appliedLanguage = requested;
            void load();
        };

        const unsubscribe = subscribeSettings((payload) =>
            applyLanguage(normalizeLanguage(payload.language)));

        return () => {
            cancelled = true;
            sequence++;
            unsubscribe();
        };
    }, []);

    useEffect(() => {
        document.documentElement.lang = locale;
    }, [locale]);

    return (
        <TranslationContext.Provider value={translate}>
            <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>
        </TranslationContext.Provider>
    );
};
