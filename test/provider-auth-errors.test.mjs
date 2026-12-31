import assert from "node:assert/strict";
import test from "node:test";
import { getProviderAuthErrorMessage } from "../src/core/provider-auth-errors.mjs";

test("explains how to enable GitHub sign-in and configure its Firebase callback", () => {
    const message = getProviderAuthErrorMessage({ code: "auth/operation-not-allowed" }, "GitHub");

    assert.match(message, /Authentication > Anmeldemethode/);
    assert.match(message, /https:\/\/huette-dangstetten-3a737\.firebaseapp\.com\/__\/auth\/handler/);
});

test("explains how to authorize the current website domain", () => {
    const message = getProviderAuthErrorMessage({ code: "auth/unauthorized-domain" }, "GitHub");

    assert.match(message, /Autorisierte Domains/);
});

test("keeps useful details for unrecognized provider errors", () => {
    assert.equal(
        getProviderAuthErrorMessage({ message: "OAuth request failed" }, "GitHub"),
        "GitHub-Anmeldung fehlgeschlagen: OAuth request failed"
    );
});