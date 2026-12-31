import assert from "node:assert/strict";
import { test } from "node:test";
import { CURATED_EXTRA_DESIGNS, EXTRA_DESIGNS, getDesignPalette } from "../design-presets.mjs";
import {
    AVAILABLE_DESIGNS,
    BASE_DESIGNS,
    DEFAULT_DESIGN,
    applyDesign,
    getDesignPreviewPalette
} from "../src/core/design-system.js";

function createRoot() {
    const values = new Map();
    return {
        dataset: {},
        style: {
            getPropertyValue: name => values.get(name) || "",
            removeProperty: name => values.delete(name),
            setProperty: (name, value) => values.set(name, value)
        }
    };
}

test("exposes a curated set of 19 base and 20 additional designs", () => {
    assert.equal(BASE_DESIGNS.length, 19);
    assert.equal(EXTRA_DESIGNS.length, 200);
    assert.equal(CURATED_EXTRA_DESIGNS.length, 20);
    assert.equal(AVAILABLE_DESIGNS.length, 39);
    assert.equal(new Set(AVAILABLE_DESIGNS).size, 39);
    for (const design of ["pixel", "terminal", "brutalist", "cyberpunk", "liquidglass"]) {
        assert.equal(AVAILABLE_DESIGNS.includes(design), false);
    }
});

test("applies the Material 3, One UI, iOS, and Nothing OS platform designs", () => {
    const root = createRoot();
    for (const design of ["material3", "oneui", "ios", "nothingos"]) {
        assert.ok(AVAILABLE_DESIGNS.includes(design));
        assert.equal(applyDesign(root, design), design);
        assert.equal(root.dataset.design, design);
    }
});

test("keeps Frosted Glass as a selectable design", () => {
    const root = createRoot();
    assert.ok(AVAILABLE_DESIGNS.includes("frosted"));
    assert.equal(applyDesign(root, "frosted"), "frosted");
    assert.equal(root.dataset.design, "frosted");
});

test("applies additional design palettes and clears them when switching to a base design", () => {
    const root = createRoot();
    const layoutDesign = EXTRA_DESIGNS.find(design => design.layout);
    const expectedDarkPalette = getDesignPalette(layoutDesign.id, true);

    assert.equal(applyDesign(root, layoutDesign.id, true), layoutDesign.id);
    assert.equal(root.dataset.design, layoutDesign.id);
    assert.equal(root.dataset.layout, layoutDesign.layout.id);
    assert.equal(root.dataset.layoutFamily, layoutDesign.layout.family);
    assert.equal(root.style.getPropertyValue("--primary"), expectedDarkPalette["--primary"]);
    assert.ok(root.style.getPropertyValue("--layout-content-width"));

    assert.equal(applyDesign(root, "forest", false), "forest");
    assert.equal(root.dataset.design, "forest");
    assert.equal("layout" in root.dataset, false);
    assert.equal("layoutFamily" in root.dataset, false);
    assert.equal(root.style.getPropertyValue("--primary"), "");
});

test("reads the active CSS palette for base-design previews and restores the current design", () => {
    const root = createRoot();
    root.dataset.design = "forest";
    root.dataset.theme = "dark";
    root.style.setProperty("--primary", "inline-color");
    root.style.setProperty("--layout-content-width", "1111px");

    const palette = getDesignPreviewPalette(root, "ios", false, element => {
        assert.equal(element.dataset.design, "ios");
        assert.equal(element.dataset.theme, "light");
        assert.equal(element.style.getPropertyValue("--primary"), "");
        return { getPropertyValue: variable => ({
            "--primary": "#007aff",
            "--secondary": "#5856d6",
            "--accent": "#ff9500",
            "--background": "#f2f2f7",
            "--surface": "#ffffff",
            "--text": "#1c1c1e",
            "--text-muted": "#6d6d72",
            "--border": "#d8d8de"
        })[variable] || "" };
    });

    assert.equal(palette["--primary"], "#007aff");
    assert.equal(palette["--background"], "#f2f2f7");
    assert.deepEqual(root.dataset, { design: "forest", theme: "dark" });
    assert.equal(root.style.getPropertyValue("--primary"), "inline-color");
    assert.equal(root.style.getPropertyValue("--layout-content-width"), "1111px");
});

test("uses generated palettes directly for additional-design previews", () => {
    const root = createRoot();
    const design = EXTRA_DESIGNS[0];
    assert.deepEqual(getDesignPreviewPalette(root, design.id, true, () => assert.fail("CSS lookup is unnecessary")), getDesignPalette(design.id, true));
});

test("falls back to the existing default for unknown and retired designs", () => {
    const root = createRoot();

    assert.equal(applyDesign(root, "unknown-design"), DEFAULT_DESIGN);
    assert.equal(applyDesign(root, "pixel"), DEFAULT_DESIGN);
    assert.equal(root.dataset.design, DEFAULT_DESIGN);
});