/**
 * The glyphs the home page draws, in the order its labels list the entries.
 *
 * lucide supplies the feature marks; simple-icons ships path data instead of components, so the
 * brands are turned into a glyph here. simple-icons dropped the Windows mark, so it is drawn.
 */
import React from "react";
import {ClipboardList, Type, Image as ImageIcon, FolderOpen, Network, Lock, KeyRound, RadioTower, Monitor} from "lucide-react";
import {siArchlinux, siFedora, siUbuntu} from "simple-icons";

const windows = "M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z";

const brand = (path: string) => ({size = 16}: {size?: number}) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d={path}/>
    </svg>
);

export const icons = {
    features: [ClipboardList, Type, ImageIcon, FolderOpen, Network, Lock, KeyRound, RadioTower, Monitor],
    platforms: [brand(windows), brand(siFedora.path), brand(siUbuntu.path), brand(siArchlinux.path)],
};
