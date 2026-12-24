import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const styles = await readFile(new URL('../style.css', import.meta.url), 'utf8');
const app = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const customSelects = await readFile(new URL('../src/core/custom-select-menus.js', import.meta.url), 'utf8');

test('offers all platform designs in the main appearance picker', () => {
    const platformOptions = html.match(/<optgroup label="Plattformdesigns">([\s\S]*?)<\/optgroup>/)?.[1] || '';
    for (const [id, label] of [
        ['material3', 'Material 3 Expressive'],
        ['nothingos', 'Nothing OS'],
        ['oneui', 'One UI'],
        ['ios', 'iOS']
    ]) {
        assert.ok(platformOptions.includes(`<option value="${id}">${label}</option>`), `${label} must be selectable as a platform design`);
    }
});

test('does not let the generic select enhancer create a second design picker', () => {
    assert.ok(html.includes('<select id="design-select" data-custom-select="false">'));
    assert.ok(customSelects.includes('[data-custom-select="false"]'));
});

test('hides design choices excluded by the search filter', () => {
    assert.match(styles, /\.design-picker-choice\[hidden\]\s*\{\s*display:\s*none\s*;/);
});

test('organizes the design catalog by type and family with live result feedback', () => {
    for (const label of ['Grunddesigns', 'Farbwelten', 'Layoutdesigns', 'Plattformstile']) {
        assert.ok(app.includes(`${label}`), `${label} must be identified in the picker`);
    }
    assert.ok(app.includes('dataset.designFilter'), 'filter buttons must identify their design type');
    assert.ok(app.includes('dataset.designGroup'), 'design families must identify their type');
    assert.ok(app.includes('designPickerResultCount'), 'the result count must be announced');
    assert.ok(app.includes('designPickerEmptyState.hidden = visibleCount > 0'), 'empty searches must show an explanation');
    assert.ok(app.includes('button.dataset.searchText.includes(query)'), 'search must include each design family');
});

test('styles grouped design cards, category filters, and the selected-design marker', () => {
    assert.match(styles, /\.design-picker-group-choices\s*\{\s*display:\s*grid/);
    assert.match(styles, /\.design-picker-group\s*\{\s*display:\s*block/);
    assert.match(styles, /\.design-picker-group-header\s*\{[\s\S]*?cursor:\s*pointer/);
    assert.match(styles, /\.design-picker-filter\[aria-pressed="true"\]/);
    assert.match(styles, /\.design-picker-choice\[aria-pressed="true"\]::after/);
    assert.match(styles, /\.design-picker-empty\[hidden\]/);
});

test('previews use the selected design palette instead of unrelated generated colors', () => {
    assert.ok(app.includes('getDesignPreviewPalette('), 'all designs must use their own palette tokens');
    assert.ok(app.includes('refreshDesignPickerPreviews();'), 'palette previews should reflect the current light or dark mode');
    assert.doesNotMatch(app, /previewColors\[offset\]\s*\|\|\s*`hsl/);
});

test('keeps design families collapsed until selected, filtered, or searched', () => {
    assert.ok(app.includes("document.createElement('details')"), 'families should be collapsible');
    assert.ok(app.includes('section.open = option.value === designSelect.value'), 'the selected design family should start open');
    assert.match(app, /group\.open = query \|\| designPickerActiveFilter !== 'all'[\s\S]*?groupCount > 0/);
});

test('provides light and dark styling for each platform design', () => {
    for (const id of ['nothingos', 'oneui', 'ios']) {
        assert.ok(styles.includes(`:root[data-design="${id}"] {`), `${id} must have a light palette`);
        assert.ok(styles.includes(`:root[data-design="${id}"][data-theme="dark"] {`), `${id} must have a dark palette`);
    }
});

test('offers Glass as a selectable base design with its own light and dark palettes', () => {
    assert.ok(html.includes('<option value="glass">Glass</option>'));
    assert.match(styles, /:root\[data-design="glass"\]\s*\{[^}]*--surface:/);
    assert.match(styles, /:root\[data-design="glass"\]\[data-theme="dark"\]\s*\{[^}]*--surface:/);
    assert.match(styles, /:root\[data-design="glass"\] \.card[\s\S]*?backdrop-filter:/);
});

test('gives Frosted Glass richer layered surfaces and Liquid Glass a distinct luminous finish', () => {
    const frostedStyles = styles.slice(styles.indexOf(':root[data-design="frosted"] body {'));
    const liquidGlassStyles = styles.slice(styles.indexOf(':root[data-design="liquidglass"] {'));
    assert.match(frostedStyles, /:root\[data-design="frosted"\] \.bottom-nav/);
    assert.match(frostedStyles, /linear-gradient\(/);
    assert.match(frostedStyles, /inset 0 1px 0/);
    assert.match(liquidGlassStyles, /background:\s*radial-gradient\(/);
    assert.match(liquidGlassStyles, /backdrop-filter:\s*blur\(24px\) saturate\(1\.65\)/);
    assert.match(liquidGlassStyles, /box-shadow:[\s\S]*?inset 0 -1px 0/);
});

test('keeps brand icon choices rounded rectangles in every design', () => {
    assert.match(styles, /:root\[data-design\]\s+\.brand-design-choice\s*\{[^}]*border-radius:\s*16px/);
});

test('keeps Liquid Glass brand-choice labels inside their cards and layers the glass surface', () => {
    const liquidGlassStyles = styles.slice(styles.indexOf(':root[data-design="liquidglass"] {'));
    assert.match(liquidGlassStyles, /:root\[data-design="liquidglass"\] \.brand-design-choice (?:strong|span)\s*\{[^}]*overflow-wrap:\s*anywhere/);
    assert.match(liquidGlassStyles, /background:\s*linear-gradient\(/);
    assert.match(liquidGlassStyles, /backdrop-filter:\s*blur\(24px\) saturate\(/);
});

test('applies platform-specific typefaces to all text elements', () => {
    for (const id of ['nothingos', 'oneui', 'ios', 'material3']) {
        assert.match(
            styles,
            new RegExp(`:root\\[data-design="${id}"\\] body,\\s*:root\\[data-design="${id}"\\] body \\*\\s*\\{\\s*font-family: var\\(--font-body\\);`),
            `${id} must override the global font on descendants`
        );
    }
    assert.ok(styles.includes('"NDot 55"'), 'Nothing OS should prefer its signature display face when installed');
    assert.ok(styles.includes('"SamsungOne"'), 'One UI should prefer Samsung One when installed');
    assert.ok(styles.includes('"SF Pro Text"'), 'iOS should use the native system text face');
    assert.ok(styles.includes('"Roboto Flex"'), 'Material 3 Expressive should use a Roboto display face');
});

test('uses Nothing display and interface font stacks without bundling restricted fonts', () => {
    assert.match(styles, /:root\[data-design="nothingos"\]\s*\{\s*--font-body: "Ghost", "Geist", "NType 82"/);
    assert.match(styles, /:root\[data-design="nothingos"\]\s*\{[^}]*--font-display: "NDot 55", "NDot"/);
    assert.match(styles, /:root\[data-design="nothingos"\] h2/);
    assert.doesNotMatch(styles, /@font-face\s*\{[^}]*NDot/);
});

test('uses locally available display-font fallbacks for editorial and nature designs', () => {
    assert.match(styles, /:root\[data-design="forest"\],\s*:root\[data-design="nordic"\]\s*\{\s*--font-display: "Avenir Next", "Trebuchet MS", system-ui/);
    assert.match(styles, /:root\[data-design="botanical"\],\s*:root\[data-design="zen"\]\s*\{\s*--font-display: "Palatino Linotype", "Book Antiqua", Georgia/);
    assert.match(styles, /:root\[data-design="gallery"\]\s*\{\s*--font-display: Didot, "Bodoni 72", Georgia, serif;/);
    assert.match(styles, /\.settings-title\s*\{\s*font-family: var\(--font-display, inherit\);/);
});

test('gives platform designs distinct navigation and surface treatments', () => {
    assert.match(styles, /:root\[data-design="nothingos"\] \.menu-item\.active[\s\S]*?box-shadow: inset 3px 0 0 var\(--accent\)/);
    assert.match(styles, /:root\[data-design="oneui"\] #bottom-nav\s*\{[\s\S]*?width: 100%/);
    assert.match(styles, /:root\[data-design="ios"\] #bottom-nav\s*\{[\s\S]*?backdrop-filter: blur\(24px\)/);
});

test('reduces expensive glass effects on touch-first screens', () => {
    assert.match(styles, /@media\s*\(hover:\s*none\)\s*and\s*\(pointer:\s*coarse\)[\s\S]*?backdrop-filter:\s*none\s*!important/);
    assert.match(styles, /@media\s*\(hover:\s*none\)\s*and\s*\(pointer:\s*coarse\)[\s\S]*?body::before\s*\{\s*display:\s*none/);
});

test('extends Material 3 Expressive styling beyond the app bar and cards', () => {
    assert.match(styles, /:root\[data-design="material3"\] \.settings-disclosure > summary/);
    assert.match(styles, /:root\[data-design="material3"\] input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\)/);
    assert.match(styles, /:root\[data-design="material3"\] \.bottom-nav-item\.active/);
    assert.ok(styles.includes('--shape-expressive: 28px 28px 22px 28px'));
});