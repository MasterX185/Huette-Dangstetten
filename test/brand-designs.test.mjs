import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { BRAND_DESIGNS, DEFAULT_BRAND_DESIGN, normalizeBrandDesign } from '../brand-designs.mjs';

test('provides unique brand choices with an SVG asset for every design', async () => {
    assert.equal(BRAND_DESIGNS.length, 23);
    assert.equal(new Set(BRAND_DESIGNS.map(design => design.id)).size, BRAND_DESIGNS.length);
    await Promise.all(BRAND_DESIGNS.map(design => access(new URL(`../${design.src}`, import.meta.url))));
});

test('provides a monochrome Android launcher icon for every brand choice', async () => {
    await Promise.all(BRAND_DESIGNS.map(async ({ id }) => {
        const launcherIcon = await readFile(new URL(`../android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_${id}.xml`, import.meta.url), 'utf8');
        assert.match(launcherIcon, new RegExp(`<monochrome android:drawable="@mipmap/ic_launcher_monochrome_${id}"\\s*/>`));
        await access(new URL(`../android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_monochrome_${id}.png`, import.meta.url));
    }));

    for (const launcherIconName of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
        const launcherIcon = await readFile(new URL(`../android/app/src/main/res/mipmap-anydpi-v26/${launcherIconName}`, import.meta.url), 'utf8');
        assert.match(launcherIcon, /<monochrome android:drawable="@mipmap\/ic_launcher_monochrome_cabin"\s*\/>/);
    }
});

test('normalizes unknown brand choices to the default hut mark', () => {
    assert.equal(DEFAULT_BRAND_DESIGN, 'cabin');
    assert.equal(normalizeBrandDesign('mountain'), 'mountain');
    assert.equal(normalizeBrandDesign('wildflower'), 'wildflower');
    assert.equal(normalizeBrandDesign('sprout'), 'sprout');
    assert.equal(normalizeBrandDesign('not-a-design'), DEFAULT_BRAND_DESIGN);
});