import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const app = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const moduleSource = await readFile(new URL('../src/tabs/help/support-tickets.mjs', import.meta.url), 'utf8');
const styles = await readFile(new URL('../style.css', import.meta.url), 'utf8');

test('provides an accessible support-ticket form and conversation area in Help', () => {
    assert.match(html, /<section class="support-ticket-system" aria-labelledby="support-ticket-title">/);
    assert.match(html, /<form id="support-ticket-form" class="support-ticket-form">/);
    assert.match(html, /name="subject" type="text" required minlength="3" maxlength="120"/);
    assert.match(html, /name="message" required maxlength="3000"/);
    assert.match(html, /id="support-ticket-status" class="support-ticket-status" role="status" aria-live="polite"/);
    assert.match(html, /id="support-ticket-list"/);
    assert.match(html, /id="support-ticket-detail"/);
});

test('uses private owner-filtered ticket queries and role-aware replies', () => {
    assert.match(moduleSource, /where\("ownerUid", "==", user\.uid\)/);
    assert.match(moduleSource, /profile\?\.role === "admin"/);
    assert.match(moduleSource, /writeBatch\(db\)/);
    assert.match(moduleSource, /status: isAdmin \? "answered" : "open"/);
    assert.match(moduleSource, /status: "closed"/);
    assert.doesNotMatch(moduleSource, /\.innerHTML\s*=/);
    assert.match(app, /void refreshSupportTickets\(\)/);
});

test('opens the landingpage directly in the in-app browser instead of an overlay', () => {
    assert.equal((html.match(/data-open-landingpage/g) || []).length, 3);
    assert.doesNotMatch(html, /id="landingpage-dialog"/);
    assert.doesNotMatch(html, /id="landingpage-iframe"/);
    assert.match(app, /querySelectorAll\('\[data-open-landingpage\]'\)/);
    assert.match(app, /void openLandingpage\(\)/);
    assert.match(app, /import\('@capacitor\/browser'\)/);
    assert.match(app, /Browser\.open\(\{ url: landingpageUrl/);
    assert.doesNotMatch(app, /landingpageDialog\?\.showModal\(\)/);
});

test('styles ticket flows and landingpage for narrow screens and platform designs', () => {
    assert.match(styles, /\.support-ticket-layout\s*\{\s*display:\s*grid/);
    assert.match(styles, /@media \(max-width: 640px\)\s*\{[\s\S]*?\.support-ticket-layout \{ grid-template-columns: minmax\(0, 1fr\);/);
    assert.doesNotMatch(styles, /\.landingpage-dialog/);
    for (const design of ['nothingos', 'oneui', 'ios']) {
        assert.ok(styles.includes(`:root[data-design="${design}"] .support-ticket-list-item`));
    }
});