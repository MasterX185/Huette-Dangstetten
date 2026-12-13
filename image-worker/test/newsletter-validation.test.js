import assert from "node:assert/strict";
import test from "node:test";
import { selectNewsletterRecipients, validateNewsletterPayload } from "../src/newsletter-validation.js";

test("validates and normalizes newsletter subject and body", () => {
    assert.deepEqual(validateNewsletterPayload({ title: "  Hüttenfest\nInfos ", body: "  Hallo zusammen  " }), {
        title: "Hüttenfest Infos",
        body: "Hallo zusammen"
    });
    assert.throws(() => validateNewsletterPayload({ title: "", body: "Text" }));
    assert.throws(() => validateNewsletterPayload({ title: "Betreff", body: "x".repeat(4501) }));
});

test("sends only opted-in users with email notifications enabled and valid unique addresses", () => {
    const recipients = selectNewsletterRecipients([
        { name: "Anna", email: "Anna@example.com", notificationPreferences: { newsletter: true } },
        { name: "Andere Schreibweise", email: "anna@example.com", notificationPreferences: { newsletter: true } },
        { email: "not-opted-in@example.com", notificationPreferences: { newsletter: false } },
        { email: "disabled@example.com", notificationPreferences: { newsletter: true, emailEnabled: false } },
        { email: "invalid-address", notificationPreferences: { newsletter: true } }
    ]);

    assert.deepEqual(recipients, [{ email: "Anna@example.com", name: "Anna" }]);
});