/**
 * The site's configuration: a script, not a form. `defineSite` hands over what the build found on
 * disk, so anything that can be computed can be written down instead of repeated.
 *
 * The language list comes from `labels.mjs`; the first block is the default language.
 */
import {readFileSync} from "node:fs";
import {defineSite} from "@t2penbix99wcoxkv3a4g/pressroom";

// The release workflow writes the published version here before Pages builds the site.
const version = readFileSync(new URL("../../../.version", import.meta.url), "utf8").trim();

export default defineSite(() => ({
    name: "ClipboardSync",
    tagline: "Copy once, paste on every device you own.",
    description: "ClipboardSync shares text, links, images, files and folders between your own devices over an "
        + "encrypted peer-to-peer connection.",
    url: "https://t2penbix99wcoxkv3a4g.github.io/ClipboardSync/",
    icon: "./icon.svg",
    repository: "https://github.com/T2PeNBiX99wcoxKv3A4g/ClipboardSync",
    version,
    defaultLanguage: "en-US",
    appearance: "system",
    search: true,
    // The file's last commit is the page's last update, and what the sitemap puts in `<lastmod>`.
    lastUpdated: true,

    screenshots: {
        main: "https://raw.githubusercontent.com/T2PeNBiX99wcoxKv3A4g/ClipboardSync/master/docs/main-window.png",
    },

    groups: [
        {id: "setup", docs: ["Getting-Started", "Pairing", "Syncing"]},
        {id: "reference", docs: ["Settings", "Security", "Troubleshooting"]},
        {id: "history", docs: ["Changelog"]},
    ],

    // The changelog is written by the release workflow, so the page reads the file the repository
    // already holds instead of a copy under `docs/`.
    sources: {
        Changelog: {file: "../../CHANGELOG.md", remote: "master/CHANGELOG.md"},
    },

    theme: {
        preset: "midnight",
        accent: "#ff9a5c",
        accentStrong: "#ff8a3d",
        background: "#0a0908",
        card: "rgba(28, 24, 20, 0.78)",
        topBar: "rgba(10, 9, 8, 0.82)",
        textPrimary: "#fff8f0",
        textSecondary: "#c6b6a6",
        textMuted: "#806e5d",
        body: "#d9cdc1",
        border: "rgba(255, 138, 61, 0.14)",
        borderHover: "rgba(255, 138, 61, 0.42)",
    },
}));
