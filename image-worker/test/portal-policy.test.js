import assert from "node:assert/strict";
import test from "node:test";
import { authorizePortalWrite, canReadPortalDocument } from "../src/portal-policy.js";

function createStore(documents = {}) {
    return {
        async get(path) {
            const data = documents[path];
            return data ? { path, data, revision: 1 } : null;
        }
    };
}

const member = { uid: "member-1", payload: { email: "member@example.com" } };
const admin = { uid: "admin-1", payload: { email: "admin@example.com" } };

test("allows authenticated profile reads and denies private admin collections", async () => {
    const store = createStore({ "users/admin-1": { role: "admin" } });
    assert.equal(await canReadPortalDocument(store, "users/member-1", { data: {} }, member), true);
    assert.equal(await canReadPortalDocument(store, "cashGuests/guest_1", { data: {} }, member), false);
    assert.equal(await canReadPortalDocument(store, "cashGuests/guest_1", { data: {} }, admin), true);
});

test("restricts invitations and targeted calendar events to recipients", async () => {
    const store = createStore({
        "users/admin-1": { role: "admin" },
        "invitations/invite-1": { recipients: ["member-1"] }
    });
    assert.equal(await canReadPortalDocument(store, "invitations/invite-1", { data: { recipients: ["member-1"] } }, member), true);
    assert.equal(await canReadPortalDocument(store, "invitations/invite-1", { data: { recipients: ["member-1"] } }, { uid: "other", payload: {} }), false);
    assert.equal(await canReadPortalDocument(store, "targetedCalendarEvents/event-1", { data: { audienceUserIds: ["member-1"] } }, member), true);
    assert.equal(await canReadPortalDocument(store, "targetedCalendarEvents/event-1", { data: { audienceUserIds: ["member-1"] } }, { uid: "other", payload: {} }), false);
});

test("allows members to change safe fields on their own profiles only", async () => {
    const store = createStore({ "users/member-1": { role: "user" } });
    await authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", notificationPreferences: { email: true } }
    }, { data: { role: "user", notificationPreferences: {} } });
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "admin" }
    }, { data: { role: "user" } }), /Berechtigung/);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/other-user",
        data: { name: "changed" }
    }, { data: { name: "other" } }), /Berechtigung/);
});

test("only admins can change protected catalog data", async () => {
    const store = createStore({ "users/admin-1": { role: "admin" } });
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "set",
        path: "drinks/drink-1",
        data: { name: "Drink" }
    }, null), /Berechtigung/);
    await authorizePortalWrite(store, admin, {
        type: "set",
        path: "drinks/drink-1",
        data: { name: "Drink", priceCents: 100, active: true }
    }, null);
});

test("allows admin profile management except onboarding-state changes", async () => {
    const store = createStore({ "users/admin-1": { role: "admin" } });
    await authorizePortalWrite(store, admin, {
        type: "update",
        path: "users/member-1",
        data: { role: "admin" }
    }, { data: { role: "user" } });
    await assert.rejects(() => authorizePortalWrite(store, admin, {
        type: "update",
        path: "users/member-1",
        data: { role: "admin", onboardingCompleted: true }
    }, { data: { role: "user", onboardingCompleted: false } }), /Berechtigung/);
    await authorizePortalWrite(store, admin, {
        type: "delete",
        path: "users/member-1"
    }, { data: { role: "user" } });
});

test("allows announcement updates when exported timestamps normalize to UTC", async () => {
    const store = createStore({ "users/admin-1": { role: "admin" } });
    const commitTime = "2026-01-01T01:00:00.000Z";
    const before = {
        data: {
            title: "Hinweis",
            message: "Alt",
            type: "info",
            active: true,
            createdAt: "2026-01-01T00:00:00.000+00:00",
            updatedAt: "2026-01-01T00:00:00.000+00:00"
        }
    };
    await authorizePortalWrite(store, admin, {
        type: "set",
        path: "announcements/current",
        commitTime,
        data: {
            ...before.data,
            message: "Neu",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: commitTime
        }
    }, before);
});

test("requires a registration voucher to be created with a new user profile", async () => {
    const store = createStore();
    const userWrite = {
        type: "set",
        path: "users/member-1",
        data: { role: "user", tags: [], design: "forest" }
    };
    const voucherWrite = {
        type: "set",
        path: "registrationVouchers/member-1",
        data: {
            userId: "member-1",
            promoType: "signupBuyTenGetOne",
            status: "available",
            createdAt: "2026-01-01T00:00:00.000Z"
        }
    };

    await assert.rejects(() => authorizePortalWrite(store, member, userWrite, null, [userWrite]), /Berechtigung/);
    await authorizePortalWrite(store, member, userWrite, null, [userWrite, voucherWrite]);
    await authorizePortalWrite(store, member, voucherWrite, null, [userWrite, voucherWrite]);
});

test("validates drink ledger entries against the current catalog and invitation", async () => {
    const store = createStore({
        "users/admin-1": { role: "admin" },
        "users/member-1": { role: "user", name: "Member" },
        "invitations/event-1": { subject: "Summer event" },
        "drinks/drink-1": { name: "Soda", priceCents: 250, active: true }
    });
    const entry = {
        recordType: "drinkIssue",
        invitationId: "event-1",
        eventName: "Summer event",
        userId: "member-1",
        userName: "Member",
        drinkId: "drink-1",
        drinkName: "Soda",
        drinkPriceCents: 250,
        issueType: "single",
        chargedCents: 250,
        flatRatePurchaseId: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        recordedBy: "admin-1",
        recordedByName: "Admin"
    };

    await authorizePortalWrite(store, admin, {
        type: "set", path: "drinkEntries/entry-1", data: entry
    }, null, []);
    await assert.rejects(() => authorizePortalWrite(store, admin, {
        type: "set", path: "drinkEntries/entry-2", data: { ...entry, drinkPriceCents: 1 }
    }, null, []), /Berechtigung/);
});

test("members cannot post to private chat rooms they do not belong to", async () => {
    const store = createStore({ "users/member-1": { role: "user", tags: [] } });
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "set",
        path: "chats/private-user/messages/message-1",
        data: { text: "hello", senderUid: "member-1" }
    }, null), /Berechtigung/);
    await authorizePortalWrite(store, member, {
        type: "set",
        path: "chats/global/messages/message-2",
        data: { text: "hello", senderUid: "member-1" }
    }, null);
});