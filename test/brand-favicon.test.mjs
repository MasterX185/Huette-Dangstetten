import assert from 'node:assert/strict';
import test from 'node:test';
import { setBrandFavicon } from '../src/core/brand-favicon.js';

test('switches the browser favicon to the selected SVG and disables static icon links', () => {
    const svgLink = { rel: 'icon', type: 'image/svg+xml', href: '/old.svg' };
    const pngLink = { rel: 'icon', type: 'image/png', href: '/favicon.png' };
    const icoLink = { rel: 'icon', type: 'image/x-icon', href: '/favicon.ico' };
    const links = [svgLink, pngLink, icoLink];
    const documentRef = {
        baseURI: 'https://portal.example/app/',
        querySelectorAll: () => links,
        createElement: () => ({}),
        head: { append: link => links.push(link) }
    };

    assert.equal(setBrandFavicon(documentRef, {
        id: 'waypoint',
        src: 'favicon_io/huettenportal-mark-waypoint.svg'
    }), true);
    assert.equal(svgLink.href, 'https://portal.example/app/favicon_io/huettenportal-mark-waypoint.svg?design=waypoint');
    assert.equal(svgLink.sizes, 'any');
    assert.equal(pngLink.rel, 'alternate');
    assert.equal(icoLink.rel, 'alternate');
});

test('uses an earned achievement data SVG directly as the browser favicon', () => {
    const svgLink = { rel: 'icon', type: 'image/svg+xml', href: '/old.svg' };
    const documentRef = {
        baseURI: 'https://portal.example/app/',
        querySelectorAll: () => [svgLink],
        createElement: () => ({}),
        head: { append: () => {} }
    };
    const artwork = 'data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C%2Fsvg%3E';

    assert.equal(setBrandFavicon(documentRef, { id: 'achievement-award-1', src: artwork }), true);
    assert.equal(svgLink.href, artwork);
});

test('does nothing when no brand asset is provided', () => {
    assert.equal(setBrandFavicon(null, { src: 'mark.svg' }), false);
    assert.equal(setBrandFavicon({ querySelectorAll: () => [] }, {}), false);
});