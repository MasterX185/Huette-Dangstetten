import assert from "node:assert/strict";
import test from "node:test";
import {
    ADMIN_NOTIFICATION_TYPES,
    getPushTokensForDelivery,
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

test("support-ticket email and push are an independent notification category", () => {
    assert.ok(NOTIFICATION_TYPES.includes("supportTickets"));
    assert.ok(!ADMIN_NOTIFICATION_TYPES.includes("supportTickets"));
    assert.equal(notificationEmailCategory("supportTickets"), "Support-Anfrage");
    assert.equal(shouldSendEmailNotification({ notificationPreferences: {} }, "supportTickets"), true);
    assert.equal(shouldSendEmailNotification({ notificationPreferences: { supportTickets: false } }, "supportTickets"), false);
    assert.equal(shouldSendEmailNotification({ notificationPreferences: { emailEnabled: false } }, "supportTickets"), false);
});

test("invitation and test email policies respect independent channel preferences", () => {
    assert.equal(shouldSendEmailNotification({ notificationPreferences: { invitations: false, emailEnabled: false } }, "invitations"), false);
    assert.equal(shouldSendEmailNotification({ notificationPreferences: { invitations: true, emailEnabled: false } }, "invitations"), false);
    assert.equal(shouldSendEmailNotification({ notificationPreferences: { invitations: true, emailEnabled: true } }, "invitations"), true);
    assert.equal(shouldSendEmailNotification({ notificationPreferences: { emailEnabled: true } }, "test"), false);
    assert.equal(notificationEmailCategory("eventRequests"), "Event-Anfrage");
});

test("call notifications are push-only and follow the independent calls preference", () => {
    assert.ok(NOTIFICATION_TYPES.includes("calls"));
    assert.equal(shouldSendEmailNotification({ notificationPreferences: { emailEnabled: true, calls: true } }, "calls"), false);
});

test("push delivery only uses opted-in registered installations and keeps unmanaged legacy devices working", () => {
    const user = {
        pushTokens: ["current-token", "disabled-token", "legacy-token"],
        pushDevices: {
            "installation-current": {
                token: "current-token",
                permissionState: "granted",
                enabled: true,
                registered: true
            },
            "installation-disabled": {
                token: "disabled-token",
                permissionState: "granted",
                enabled: false,
                registered: true
            },
            "installation-denied": {
                token: "denied-token",
                permissionState: "denied",
                enabled: true,
                registered: false
            }
        }
    };

    assert.deepEqual(getPushTokensForDelivery(user), ["current-token", "legacy-token"]);
});