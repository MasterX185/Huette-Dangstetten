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

test("sign-in and password-reset feedback appears before the authentication form", () => {
    const feedbackIndex = html.indexOf('<div id="auth-message"');
    const formIndex = html.indexOf('<form id="auth-form"');
    assert.ok(feedbackIndex >= 0 && feedbackIndex < formIndex);
    assert.match(html.slice(feedbackIndex, formIndex), /role="status" aria-live="polite" aria-atomic="true"/);
    assert.match(app, /authMessage\.innerText = 'Anfrage wird gesendet …'/);
    assert.match(app, /Falls ein Konto zu dieser Adresse gehört, erhältst du eine E-Mail zum Zurücksetzen des Passworts/);
    assert.match(app, /authMessage\.innerText = resetErrors\[error\.code\] \|\| 'Die Anfrage konnte nicht gesendet werden/);
});

test("membership denial is handled separately from offline cached access", () => {
    assert.match(app, /workerCode === 'PORTAL_MEMBERSHIP_REQUIRED'/);
    assert.match(app, /if \(isPortalMembershipError\(error\)\)[\s\S]*clearOfflineUserCache\(user\.uid\)[\s\S]*signOut\(auth\)/);
});