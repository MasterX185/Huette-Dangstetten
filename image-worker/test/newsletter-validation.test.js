import assert from "node:assert/strict";
import test from "node:test";
import {
    selectNewsletterRecipients,
    validateMemberEmailPayload,
    validateNewsletterPayload,
    validateNewsletterRecipientUids
} from "../src/newsletter-validation.js";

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

test("sends only selected opted-in newsletter users", () => {
    const recipients = selectNewsletterRecipients([
        { id: "member-one", name: "Anna", email: "anna@example.com", notificationPreferences: { newsletter: true } },
        { id: "member-two", name: "Bert", email: "bert@example.com", notificationPreferences: { newsletter: true } },
        { id: "member-three", name: "Chris", email: "chris@example.com", notificationPreferences: { newsletter: false } }
    ], ["member-two", "member-three"]);

    assert.deepEqual(recipients, [{ email: "bert@example.com", name: "Bert" }]);
});

test("validates and deduplicates selected newsletter user IDs", () => {
    assert.deepEqual(validateNewsletterRecipientUids(["member-one", "member-one", "member-two"]), ["member-one", "member-two"]);
    assert.throws(() => validateNewsletterRecipientUids([]));
    assert.throws(() => validateNewsletterRecipientUids(["invalid/id"]));
    assert.throws(() => validateNewsletterRecipientUids(Array(5001).fill("member-one")));
});

test("validates direct member email fields and idempotency IDs", () => {
    assert.deepEqual(validateMemberEmailPayload({
        recipientUid: "member-one",
        title: "  Konto-Hinweis ",
        body: "  Bitte melde dich beim Hüttenteam.  ",
        requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    }), {
        recipientUid: "member-one",
        title: "Konto-Hinweis",
        body: "Bitte melde dich beim Hüttenteam.",
        requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    });
    assert.throws(() => validateMemberEmailPayload({
        recipientUid: "users/member-one",
        title: "Betreff",
        body: "Text",
        requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    }));
    assert.throws(() => validateMemberEmailPayload({
        recipientUid: "member-one",
        title: "Betreff",
        body: "Text",
        requestId: "not-a-uuid"
    }));
});