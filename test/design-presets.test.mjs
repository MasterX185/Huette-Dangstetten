import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    CURATED_EXTRA_DESIGNS,
    EXTRA_DESIGNS,
    EXTRA_DESIGN_VARIABLES,
    EXTRA_LAYOUT_DESIGNS,
    getCuratedDesignCategory,
    getDesignLayout,
    getDesignPalette
} from '../design-presets.mjs';

const stylesheet = readFileSync(new URL('../style.css', import.meta.url), 'utf8');

test('provides 200 extra designs, including 100 new layout designs', () => {
    assert.equal(EXTRA_DESIGNS.length, 200);
    assert.equal(EXTRA_LAYOUT_DESIGNS.length, 100);
    assert.equal(new Set(EXTRA_DESIGNS.map(design => design.id)).size, 200);
    assert.equal(new Set(EXTRA_DESIGNS.map(design => design.name)).size, 200);
});

test('curates twenty named palettes and layout variants for the chooser', () => {
    assert.equal(CURATED_EXTRA_DESIGNS.length, 20);
    assert.equal(new Set(CURATED_EXTRA_DESIGNS.map(design => design.id)).size, 20);
    assert.equal(CURATED_EXTRA_DESIGNS.filter(design => design.layout).length, 10);
    assert.equal(CURATED_EXTRA_DESIGNS.filter(design => !design.layout).length, 10);
});

test('combines singleton design families while retaining families with multiple choices', () => {
    const categoryCounts = new Map();
    for (const design of CURATED_EXTRA_DESIGNS) {
        const key = `${Boolean(design.layout)}:${design.category}`;
        categoryCounts.set(key, (categoryCounts.get(key) || 0) + 1);
    }
    const singletons = CURATED_EXTRA_DESIGNS.filter(design =>
        categoryCounts.get(`${Boolean(design.layout)}:${design.category}`) === 1
    );
    const repeatedFamily = CURATED_EXTRA_DESIGNS.find(design =>
        categoryCounts.get(`${Boolean(design.layout)}:${design.category}`) > 1
    );

    assert.ok(singletons.length > 0);
    assert.ok(singletons.some(design => design.layout));
    assert.ok(singletons.some(design => !design.layout));
    for (const design of singletons) {
        assert.equal(getCuratedDesignCategory(design), design.layout ? 'Weitere Layouts' : 'Weitere Farbwelten');
    }
    assert.equal(getCuratedDesignCategory(repeatedFamily), repeatedFamily.category);
});

test('layout variants use deliberate, consistent geometry within each visual family', () => {
    const layoutsByFamily = new Map();
    for (const design of EXTRA_LAYOUT_DESIGNS) {
        const layout = getDesignLayout(design.id);
        assert.deepEqual(layout, design.layout);
        assert.ok(layout.id);
        assert.ok(layout.family);
        const dimensions = Object.fromEntries(Object.entries(layout).filter(([key]) => key !== 'id'));
        const familyLayouts = layoutsByFamily.get(layout.family) || new Set();
        familyLayouts.add(JSON.stringify(dimensions));
        layoutsByFamily.set(layout.family, familyLayouts);
        for (const value of Object.values(layout)) assert.match(value, /^(layout-\d{3}|atlas|editorial|orchard|mineral|seaside|ceramic|meadow|nocturne|citrus|festival|\d+px)$/);
    }
    assert.equal(layoutsByFamily.size, 10);
    assert.ok([...layoutsByFamily.values()].every(layouts => layouts.size === 1));
    assert.equal(getDesignLayout(EXTRA_DESIGNS[0].id), null);
});

test('all generated palettes keep restrained radii and shadows in both color modes', () => {
    for (const design of EXTRA_DESIGNS) {
        for (const palette of [getDesignPalette(design.id), getDesignPalette(design.id, true)]) {
            for (const variable of ['--radius-sm', '--radius-md', '--radius-lg']) {
                assert.ok(Number.parseInt(palette[variable], 10) <= 24, `${design.id} ${variable}`);
            }
            const shadowAlpha = Number(palette['--shadow'].match(/,\s*([\d.]+)\)$/)?.[1]);
            assert.ok(shadowAlpha <= 0.1, `${design.id} shadow alpha ${shadowAlpha}`);
        }
    }
});

test('named visual styles keep restrained typography, surfaces, and button treatments', () => {
    const nothingOs = stylesheet.match(/:root\[data-design="nothingos"\][\s\S]*?(?=:root\[data-design="oneui"\])/)[0];
    const liquidGlass = stylesheet.match(/:root\[data-design="liquidglass"\][\s\S]*?(?=@media \(max-width: 640px\))/)[0];

    assert.match(nothingOs, /font-family: "Arial", "Helvetica Neue", sans-serif/);
    assert.doesNotMatch(nothingOs, /Courier New|border-radius:\s*999px/);
    assert.match(liquidGlass, /--radius-lg: 22px/);
    assert.match(liquidGlass, /background: var\(--primary\)/);
    assert.match(liquidGlass, /linear-gradient\(/);
    assert.doesNotMatch(liquidGlass, /background-attachment:\s*fixed/);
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