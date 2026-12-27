import assert from "node:assert/strict";
import test from "node:test";
import { resolveSupportTicketNotificationRecipients } from "../src/support-ticket-notification.js";

const requestId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function makeStore(records) {
    return {
        async get(path) { return records.get(path) || null; },
        async query(collectionPath, { filters = [] } = {}) {
            return {
                documents: [...records.values()]
                    .filter(document => document.collectionPath === collectionPath)
                    .filter(document => filters.every(filter => document.data[filter.field] === filter.value))
            };
        }
    };
}

function ticketDocument() {
    return {
        path: "supportTickets/ticket-1",
        collectionPath: "supportTickets",
        id: "ticket-1",
        data: { ownerUid: "member-1", notificationRequestId: requestId }
    };
}

test("support-ticket notifications derive administrator recipients from a stored owner-authored ticket", async () => {
    const records = new Map([
        ["supportTickets/ticket-1", ticketDocument()],
        ["users/admin-1", { path: "users/admin-1", collectionPath: "users", id: "admin-1", data: { role: "admin" } }],
        ["users/member-1", { path: "users/member-1", collectionPath: "users", id: "member-1", data: { role: "user" } }]
    ]);
    const recipients = await resolveSupportTicketNotificationRecipients({
        store: makeStore(records), actorUid: "member-1", actorIsAdmin: false,
        data: { eventType: "opened", ticketId: "ticket-1" }, requestId
    });
    assert.deepEqual(recipients, ["admin-1"]);
});

test("support-ticket replies route to the owner for admins and to admins for the owner", async () => {
    const message = {
        path: "supportTickets/ticket-1/messages/message-1",
        collectionPath: "supportTickets/ticket-1/messages",
        id: "message-1",
        data: { authorUid: "admin-1", notificationRequestId: requestId }
    };
    const records = new Map([
        ["supportTickets/ticket-1", ticketDocument()],
        [message.path, message],
        ["users/admin-1", { path: "users/admin-1", collectionPath: "users", id: "admin-1", data: { role: "admin" } }]
    ]);
    const store = makeStore(records);
    assert.deepEqual(await resolveSupportTicketNotificationRecipients({
        store, actorUid: "admin-1", actorIsAdmin: true,
        data: { eventType: "reply", ticketId: "ticket-1", messageId: "message-1" }, requestId
    }), ["member-1"]);

    message.data.authorUid = "member-1";
    assert.deepEqual(await resolveSupportTicketNotificationRecipients({
        store, actorUid: "member-1", actorIsAdmin: false,
        data: { eventType: "reply", ticketId: "ticket-1", messageId: "message-1" }, requestId
    }), ["admin-1"]);
});

test("rejects forged support-ticket references and waits for offline-pending database writes", async () => {
    const store = makeStore(new Map());
    await assert.rejects(() => resolveSupportTicketNotificationRecipients({
        store, actorUid: "member-1", actorIsAdmin: false,
        data: { eventType: "opened", ticketId: "missing-ticket" }, requestId
    }), error => error.statusCode === 503);

    const records = new Map([["supportTickets/ticket-1", ticketDocument()]]);
    await assert.rejects(() => resolveSupportTicketNotificationRecipients({
        store: makeStore(records), actorUid: "member-1", actorIsAdmin: false,
        data: { eventType: "opened", ticketId: "ticket-1" }, requestId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    }), error => error.statusCode === 403);
    await assert.rejects(() => resolveSupportTicketNotificationRecipients({
        store: makeStore(records), actorUid: "outsider", actorIsAdmin: false,
        data: { eventType: "opened", ticketId: "ticket-1" }, requestId
    }), error => error.statusCode === 403);
});