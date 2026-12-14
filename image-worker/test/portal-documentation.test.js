import assert from "node:assert/strict";
import test from "node:test";
import { searchPortalDocumentation } from "../src/portal-documentation.js";

test("returns matching documentation for help, achievements, and support questions", () => {
    assert.match(searchPortalDocumentation("Wie funktioniert der Fortschritt bei Auszeichnungen?")[0].title, /Mitglieder/);
    assert.match(searchPortalDocumentation("Wo finde ich Support und Feedback?")[0].title, /Support/);
    assert.match(searchPortalDocumentation("Wie abonniere ich den Kalender?")[0].text, /Abo-Link/);
});

test("limits documentation context and provides a useful fallback", () => {
    assert.ok(searchPortalDocumentation("Frage ohne Stichwort").length <= 2);
    assert.ok(searchPortalDocumentation("Statistik und Kasse").length <= 3);
});