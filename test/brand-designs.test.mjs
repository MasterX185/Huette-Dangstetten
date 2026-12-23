import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { test } from 'node:test';
import { BRAND_DESIGNS, DEFAULT_BRAND_DESIGN, normalizeBrandDesign } from '../brand-designs.mjs';

test('provides unique brand choices with an SVG asset for every design', async () => {
    assert.equal(BRAND_DESIGNS.length, 23);
    assert.equal(new Set(BRAND_DESIGNS.map(design => design.id)).size, BRAND_DESIGNS.length);
    await Promise.all(BRAND_DESIGNS.map(design => access(new URL(`../${design.src}`, import.meta.url))));
});

test('normalizes unknown brand choices to the default hut mark', () => {
    assert.equal(DEFAULT_BRAND_DESIGN, 'cabin');
    assert.equal(normalizeBrandDesign('mountain'), 'mountain');
    assert.equal(normalizeBrandDesign('wildflower'), 'wildflower');
    assert.equal(normalizeBrandDesign('sprout'), 'sprout');
    assert.equal(normalizeBrandDesign('not-a-design'), DEFAULT_BRAND_DESIGN);
});