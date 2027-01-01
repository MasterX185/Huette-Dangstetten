import assert from "node:assert/strict";
import test from "node:test";
import { publishChatRealtimeEvents } from "../src/chat-realtime-events.js";

test("publishes a private RTDB refresh signal only for authorized users after chat writes", async () => {
    const users = [
        { id: "alice", data: { role: "user", email: "alice@example.com" } },
        { id: "bob", data: { role: "member", email: "bob@example.com" } },
        { id: "outsider", data: { role: "user", email: "outsider@example.com" } },
        { id: "pending", data: { role: "pending", email: "pending@example.com" } }
    ];
    const requests = [];
    const published = await publishChatRealtimeEvents({
        store: { list: async (path, limit) => {
            assert.equal(path, "users");
            assert.equal(limit, 5000);
            return users;
        } },
        writes: [
            { type: "set", path: "chats/global/messages/message-1", data: { text: "private message body" } },
            { type: "update", path: "chats/global/messages/message-2", data: { text: "another message body" } },
            { type: "set", path: "chats/global/polls/poll-1", data: {} }
        ],
        env: {},
        getAccessToken: async (_env, scopes) => {
            assert.deepEqual(scopes, ["https://www.googleapis.com/auth/firebase.database"]);
            return { token: "worker-access-token", serviceAccount: { client_email: "worker@example.com" } };
        },
        canAccessRoom: async (_store, roomId, user) => roomId === "global" && user.uid !== "outsider",
        now: Date.parse("2026-12-28T12:00:00.000Z"),
        fetchImpl: async (url, options) => {
            requests.push({ url: String(url), options });
            return new Response("null", { status: 200 });
        }
    });

    assert.equal(published, 2);
    assert.deepEqual(requests.map(request => request.url), [
        "https://huette-dangstetten-3a737-default-rtdb.europe-west1.firebasedatabase.app/chatMessageEvents.json"
    ]);
    for (const request of requests) {
        assert.equal(request.options.method, "PATCH");
        assert.equal(request.options.headers.Authorization, "Bearer worker-access-token");
        assert.deepEqual(JSON.parse(request.options.body), {
            "alice/latest": {
                roomId: "global",
                messageId: "message-2",
                updatedAt: "2026-12-28T12:00:00.000Z"
            },
            "bob/latest": {
                roomId: "global",
                messageId: "message-2",
                updatedAt: "2026-12-28T12:00:00.000Z"
            }
        });
        assert.equal(request.options.body.includes("private message body"), false);
    }
});

test("does not contact Firebase for non-message writes", async () => {
    let tokenRequests = 0;
    assert.equal(await publishChatRealtimeEvents({
        writes: [{ type: "set", path: "chats/global/polls/poll-1", data: {} }],
        getAccessToken: async () => { tokenRequests += 1; },
        canAccessRoom: async () => true,
        fetchImpl: async () => assert.fail("must not publish a non-message write")
    }), 0);
    assert.equal(tokenRequests, 0);
});

test("publishes refresh signals for read receipt writes", async () => {
    let publishedBody;
    const count = await publishChatRealtimeEvents({
        store: { list: async () => [{ id: "alice", data: { role: "user" } }] },
        writes: [{ type: "set", path: "chats/global/readReceipts/alice", data: { lastReadAt: "now" } }],
        env: {},
        getAccessToken: async () => "token",
        canAccessRoom: async () => true,
        fetchImpl: async (_url, options) => {
            publishedBody = JSON.parse(options.body);
            return new Response("null", { status: 200 });
        }
    });

    assert.equal(count, 1);
    assert.equal(publishedBody["alice/latest"].roomId, "global");
    assert.equal(publishedBody["alice/latest"].messageId, "alice");
});

test("decodes escaped room IDs before checking RTDB refresh recipients", async () => {
    let accessedRoom;
    let publishedBody;
    const count = await publishChatRealtimeEvents({
        store: { list: async () => [{ id: "alice", data: { role: "user" } }] },
        writes: [{ type: "set", path: "chats/tag_Helfer%2FSchicht/messages/message-1", data: {} }],
        env: {},
        getAccessToken: async () => "token",
        canAccessRoom: async (_store, roomId) => { accessedRoom = roomId; return true; },
        fetchImpl: async (_url, options) => {
            publishedBody = JSON.parse(options.body);
            return new Response("null", { status: 200 });
        }
    });

    assert.equal(count, 1);
    assert.equal(accessedRoom, "tag_Helfer/Schicht");
    assert.equal(publishedBody["alice/latest"].roomId, "tag_Helfer/Schicht");
});

test("rejects a non-Firebase RTDB destination", async () => {
    await assert.rejects(publishChatRealtimeEvents({
        store: { list: async () => [{ id: "alice", data: { role: "user" } }] },
        writes: [{ type: "set", path: "chats/global/messages/message-1", data: {} }],
        env: { FIREBASE_DATABASE_URL: "https://attacker.example" },
        getAccessToken: async () => "token",
        canAccessRoom: async () => true,
        fetchImpl: async () => assert.fail("must reject the configured destination")
    }), /Firebase-Realtime-Database/);
});