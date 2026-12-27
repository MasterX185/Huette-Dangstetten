import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const imprint = readFileSync(new URL("../impressum.html", import.meta.url), "utf8");
const privacy = readFileSync(new URL("../datenschutz.html", import.meta.url), "utf8");
const appShell = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("legal pages are explicitly linked, accessible drafts and attribute sourced operator details", () => {
    assert.match(imprint, /Unvollständige Arbeitsfassung/);
    assert.match(imprint, /hutte-dangstetten-2\.jimdosite\.com\/impressum/);
    assert.match(imprint, /Hütte Dankstetten/);
    assert.match(imprint, /Weißbuckhöfe 1/);
    assert.match(imprint, /David Liske/);
    assert.match(imprint, /huette-dangstetten@gmx\.de/);
    assert.match(imprint, /Ortsangaben.*voneinander ab/);
    assert.match(imprint, /datenschutz\.html/);
    assert.match(privacy, /keine vollständige oder rechtlich geprüfte Datenschutzerklärung/);
    assert.match(privacy, /Firebase Authentication/);
    assert.match(privacy, /Backblaze B2/);
    assert.match(privacy, /impressum\.html/);
    assert.ok((appShell.match(/href="impressum\.html"/g) || []).length >= 2);
    assert.ok((appShell.match(/href="datenschutz\.html"/g) || []).length >= 2);
    assert.match(appShell, /id="auth-submit-btn"[\s\S]*?impressum\.html[\s\S]*?datenschutz\.html/);
    assert.match(appShell, /data-admin-settings-panel="users"[\s\S]*?portal-member-access-panel/);
    assert.match(appShell, /Neue Benutzer/);
});