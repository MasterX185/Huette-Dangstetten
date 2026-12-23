import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const styles = await readFile(new URL('../style.css', import.meta.url), 'utf8');
const customSelects = await readFile(new URL('../src/core/custom-select-menus.js', import.meta.url), 'utf8');

test('offers all platform designs in the main appearance picker', () => {
    for (const [id, label] of [
        ['nothingos', 'Nothing OS'],
        ['oneui', 'One UI'],
        ['ios', 'iOS']
    ]) {
        assert.ok(html.includes(`<option value="${id}">${label}</option>`), `${label} must be selectable`);
    }
});

test('does not let the generic select enhancer create a second design picker', () => {
    assert.ok(html.includes('<select id="design-select" data-custom-select="false">'));
    assert.ok(customSelects.includes('[data-custom-select="false"]'));
});

test('provides light and dark styling for each platform design', () => {
    for (const id of ['nothingos', 'oneui', 'ios']) {
        assert.ok(styles.includes(`:root[data-design="${id}"] {`), `${id} must have a light palette`);
        assert.ok(styles.includes(`:root[data-design="${id}"][data-theme="dark"] {`), `${id} must have a dark palette`);
    }
});