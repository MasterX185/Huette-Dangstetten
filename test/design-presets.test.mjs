import assert from 'node:assert/strict';
import test from 'node:test';
import {
    EXTRA_DESIGNS,
    EXTRA_DESIGN_VARIABLES,
    EXTRA_LAYOUT_DESIGNS,
    getDesignLayout,
    getDesignPalette
} from '../design-presets.mjs';

test('provides 200 extra designs, including 100 new layout designs', () => {
    assert.equal(EXTRA_DESIGNS.length, 200);
    assert.equal(EXTRA_LAYOUT_DESIGNS.length, 100);
    assert.equal(new Set(EXTRA_DESIGNS.map(design => design.id)).size, 200);
    assert.equal(new Set(EXTRA_DESIGNS.map(design => design.name)).size, 200);
});

test('all new layout designs have a unique, complete layout signature', () => {
    const layoutSignatures = new Set();
    for (const design of EXTRA_LAYOUT_DESIGNS) {
        const layout = getDesignLayout(design.id);
        assert.deepEqual(layout, design.layout);
        assert.ok(layout.id);
        assert.ok(layout.family);
        const dimensions = Object.fromEntries(Object.entries(layout).filter(([key]) => key !== 'id' && key !== 'family'));
        layoutSignatures.add(JSON.stringify(dimensions));
        for (const value of Object.values(layout)) assert.match(value, /^(layout-\d{3}|atlas|editorial|orchard|mineral|seaside|ceramic|meadow|nocturne|citrus|festival|\d+px)$/);
    }
    assert.equal(layoutSignatures.size, 100);
    assert.equal(getDesignLayout(EXTRA_DESIGNS[0].id), null);
});

test('matches generated palettes to their named color families', () => {
    assert.equal(EXTRA_DESIGNS.find(design => design.id === 'fjord-01').hue, 188);
    assert.equal(EXTRA_DESIGNS.find(design => design.id === 'fjord-01').saturation, 51);
    assert.equal(EXTRA_DESIGNS.find(design => design.id === 'cosmos-01').hue, 216);
    assert.equal(EXTRA_LAYOUT_DESIGNS.find(design => design.id === 'atlas-01').hue, 202);
    assert.ok(EXTRA_LAYOUT_DESIGNS.every(({ layout }) => Number.parseInt(layout.contentWidth, 10) <= 1240));
});

test('every design has complete, distinct light and dark palettes', () => {
    const lightPalettes = new Set();
    const darkPalettes = new Set();
    for (const design of EXTRA_DESIGNS) {
        const lightPalette = getDesignPalette(design.id);
        const darkPalette = getDesignPalette(design.id, true);

        assert.deepEqual(Object.keys(lightPalette).sort(), [...EXTRA_DESIGN_VARIABLES].sort());
        assert.deepEqual(Object.keys(darkPalette).sort(), [...EXTRA_DESIGN_VARIABLES].sort());
        assert.notEqual(lightPalette['--background'], darkPalette['--background']);
        assert.notEqual(lightPalette['--primary'], darkPalette['--primary']);
        assert.ok(Object.values(lightPalette).every(value => typeof value === 'string' && value.length > 0));
        assert.ok(Object.values(darkPalette).every(value => typeof value === 'string' && value.length > 0));
        lightPalettes.add(JSON.stringify(lightPalette));
        darkPalettes.add(JSON.stringify(darkPalette));
    }
    assert.equal(lightPalettes.size, EXTRA_DESIGNS.length);
    assert.equal(darkPalettes.size, EXTRA_DESIGNS.length);
});

test('returns no palette for an unknown design', () => {
    assert.equal(getDesignPalette('not-a-design'), null);
    assert.equal(getDesignLayout('not-a-design'), null);
});