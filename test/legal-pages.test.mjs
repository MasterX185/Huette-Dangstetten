import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const imprint = readFileSync(new URL("../impressum.html", import.meta.url), "utf8");
const privacy = readFileSync(new URL("../datenschutz.html", import.meta.url), "utf8");
const appShell = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("legal pages are explicitly linked, accessible drafts and do not invent operator details", () => {
    assert.match(imprint, /Unvollständige Arbeitsfassung/);
    assert.match(imprint, /Name und Rechtsform sind nicht verifiziert/);
    assert.match(imprint, /datenschutz\.html/);
    assert.match(privacy, /keine vollständige oder rechtlich geprüfte Datenschutzerklärung/);
    assert.match(privacy, /Firebase Authentication/);
    assert.match(privacy, /Backblaze B2/);
    assert.match(privacy, /impressum\.html/);
    assert.ok((appShell.match(/href="impressum\.html"/g) || []).length >= 2);
    assert.ok((appShell.match(/href="datenschutz\.html"/g) || []).length >= 2);
    assert.match(appShell, /id="auth-submit-btn"[\s\S]*?impressum\.html[\s\S]*?datenschutz\.html/);
    assert.match(appShell, /data-admin-settings-panel="users"[\s\S]*?portal-member-access-form/);
});