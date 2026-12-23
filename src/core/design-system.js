import {
    EXTRA_DESIGNS,
    EXTRA_DESIGN_VARIABLES,
    getDesignLayout,
    getDesignPalette
} from "../../design-presets.mjs";

export const DEFAULT_DESIGN = "forest";

export const BASE_DESIGNS = Object.freeze([
    "forest", "slate", "terracotta", "dashboard", "pixel",
    "nordic", "terminal", "newspaper", "blueprint", "botanical",
    "sunset", "monochrome", "postcard", "copper", "minimal",
    "frosted", "material3", "brutalist", "bauhaus",
    "aurora", "zen", "retro", "highcontrast", "compact",
    "cyberpunk", "clay", "swiss", "sketchbook", "gallery",
    "nothingos", "oneui", "ios"
]);

export const AVAILABLE_DESIGNS = Object.freeze([
    ...BASE_DESIGNS,
    ...EXTRA_DESIGNS.map(design => design.id)
]);

export function applyDesignPalette(root, design, isDark) {
    EXTRA_DESIGN_VARIABLES.forEach(variable => root.style.removeProperty(variable));
    const palette = getDesignPalette(design, isDark);
    if (!palette) return;
    Object.entries(palette).forEach(([variable, value]) => root.style.setProperty(variable, value));
}

export function applyDesign(root, design, isDark = false) {
    const selectedDesign = AVAILABLE_DESIGNS.includes(design) ? design : DEFAULT_DESIGN;
    root.dataset.design = selectedDesign;

    const layout = getDesignLayout(selectedDesign);
    if (layout) {
        root.dataset.layout = layout.id;
        root.dataset.layoutFamily = layout.family;
    } else {
        delete root.dataset.layout;
        delete root.dataset.layoutFamily;
    }

    applyDesignPalette(root, selectedDesign, isDark);
    return selectedDesign;
}