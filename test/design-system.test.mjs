import assert from "node:assert/strict";
import { test } from "node:test";
import { EXTRA_DESIGNS, getDesignPalette } from "../design-presets.mjs";
import {
    AVAILABLE_DESIGNS,
    BASE_DESIGNS,
    DEFAULT_DESIGN,
    applyDesign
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

test("shares all 32 base and 200 additional design names", () => {
    assert.equal(BASE_DESIGNS.length, 32);
    assert.equal(EXTRA_DESIGNS.length, 200);
    assert.equal(AVAILABLE_DESIGNS.length, 232);
    assert.equal(new Set(AVAILABLE_DESIGNS).size, 232);
});

test("applies the Nothing OS, One UI, and iOS platform designs", () => {
    const root = createRoot();
    for (const design of ["nothingos", "oneui", "ios"]) {
        assert.ok(AVAILABLE_DESIGNS.includes(design));
        assert.equal(applyDesign(root, design), design);
        assert.equal(root.dataset.design, design);
    }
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

test("falls back to the existing default for an unknown design without changing design names", () => {
    const root = createRoot();

    assert.equal(applyDesign(root, "unknown-design"), DEFAULT_DESIGN);
    assert.equal(root.dataset.design, DEFAULT_DESIGN);
});