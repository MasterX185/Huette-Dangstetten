import assert from "node:assert/strict";
import test from "node:test";
import {
    ADMIN_NOTIFICATION_TYPES,
    NOTIFICATION_TYPES,
    notificationEmailCategory,
    shouldSendEmailNotification
} from "../src/notification-policy.js";

test("general calendar notifications are an admin-only notification category", () => {
    assert.ok(NOTIFICATION_TYPES.includes("calendarEvents"));
    assert.ok(ADMIN_NOTIFICATION_TYPES.includes("calendarEvents"));
    assert.equal(notificationEmailCategory("calendarEvents"), "Benachrichtigung");
});

test("calendar notification email respects per-user email and category preferences", () => {
    assert.equal(shouldSendEmailNotification({ notificationPreferences: {} }, "calendarEvents"), true);
    assert.equal(shouldSendEmailNotification({ notificationPreferences: { calendarEvents: false } }, "calendarEvents"), false);
    assert.equal(shouldSendEmailNotification({ notificationPreferences: { emailEnabled: false } }, "calendarEvents"), false);
});

test("invitation and test email policies remain unchanged", () => {
    assert.equal(shouldSendEmailNotification({ notificationPreferences: { invitations: false, emailEnabled: false } }, "invitations"), true);
    assert.equal(shouldSendEmailNotification({ notificationPreferences: { emailEnabled: true } }, "test"), false);
});