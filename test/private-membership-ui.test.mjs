import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [html, app] = await Promise.all([
    readFile(new URL("../index.html", import.meta.url), "utf8"),
    readFile(new URL("../app.js", import.meta.url), "utf8")
]);

test("the sign-in screen offers email registration and submits a pending admin approval request", () => {
    assert.match(html, /Freigabeanfrage automatisch an die Administratoren gesendet/);
    assert.doesNotMatch(html, /id="auth-toggle-btn"|id="auth-name"/);
    assert.match(html, /<form id="auth-form"[\s\S]*?id="auth-register-btn"/);
    assert.match(html, /id="auth-password-confirm-group"[\s\S]*?id="auth-password-confirm"/);
    assert.match(html, /id="auth-register-btn"[\s\S]*?Noch kein Konto\?/);
    assert.match(app, /createUserWithEmailAndPassword/);
    assert.match(app, /registerEmailAuthAccount/);
    assert.match(app, /submitRequest: \(user, name\) => sendRegistrationRequest/);
    assert.match(app, /sendRegistrationRequest\(\{[\s\S]*payload: \{ action: 'submit'/);
    assert.match(app, /function setEmailAuthMode/);
    assert.match(app, /auth-password-confirm/);
    assert.doesNotMatch(app, /verifyRegistrationRecaptcha/);
});

test("membership denial is handled separately from offline cached access", () => {
    assert.match(app, /workerCode === 'PORTAL_MEMBERSHIP_REQUIRED'/);
    assert.match(app, /if \(isPortalMembershipError\(error\)\)[\s\S]*clearOfflineUserCache\(user\.uid\)[\s\S]*signOut\(auth\)/);
});