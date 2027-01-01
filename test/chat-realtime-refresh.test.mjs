import assert from "node:assert/strict";
import test from "node:test";
import { subscribeToChatRealtimeRefresh } from "../src/tabs/chat/services/chat-realtime-refresh.mjs";

test("refreshes the currently open chat from initial and subsequent RTDB events", () => {
    let listener;
    const refreshes = [];
    const target = {};
    const unsubscribe = () => {};
    const result = subscribeToChatRealtimeRefresh({
        realtimeDb: target,
        realtime: {
            ref: (database, path) => {
                assert.equal(database, target);
                assert.equal(path, "chatMessageEvents/alice/latest");
                return path;
            },
            onValue: (reference, callback) => {
                assert.equal(reference, "chatMessageEvents/alice/latest");
                listener = callback;
                return unsubscribe;
            }
        },
        uid: "alice",
        getCurrentRoom: () => "dm_alice@example.com_bob@example.com",
        refreshRoom: (...args) => refreshes.push(args)
    });

    listener({ val: () => ({ roomId: "dm_alice@example.com_bob@example.com", messageId: "old-message" }) });
    listener({ val: () => ({ roomId: "dm_alice@example.com_bob@example.com", messageId: "alice" }) });
    listener({ val: () => ({ roomId: "global", messageId: "new-message" }) });
    listener({ val: () => ({ roomId: "dm_alice@example.com_bob@example.com", messageId: "new-message" }) });

    assert.deepEqual(refreshes, [
        ["dm_alice@example.com_bob@example.com", "old-message"],
        ["dm_alice@example.com_bob@example.com", "alice"],
        ["dm_alice@example.com_bob@example.com", "new-message"]
    ]);
    assert.equal(result, unsubscribe);
});

test("ignores malformed RTDB events and missing realtime support", () => {
    let listener;
    let refreshCount = 0;
    subscribeToChatRealtimeRefresh({
        realtimeDb: {},
        realtime: {
            ref: (_database, path) => path,
            onValue: (_reference, callback) => { listener = callback; return () => {}; }
        },
        uid: "alice",
        getCurrentRoom: () => "global",
        refreshRoom: () => { refreshCount += 1; }
    });
    listener({ val: () => null });
    listener({ val: () => ({ roomId: "bad/room", messageId: "message-1" }) });
    listener({ val: () => ({ roomId: "global", messageId: "bad/id" }) });
    assert.equal(refreshCount, 0);

    assert.equal(typeof subscribeToChatRealtimeRefresh({ uid: "alice" }), "function");
});

test("refreshes a tag room whose name contains a slash", () => {
    let listener;
    const refreshedRooms = [];
    subscribeToChatRealtimeRefresh({
        realtimeDb: {},
        realtime: {
            ref: (_database, path) => path,
            onValue: (_reference, callback) => { listener = callback; return () => {}; }
        },
        uid: "alice",
        getCurrentRoom: () => "tag_Helfer/Schicht 1",
        refreshRoom: roomId => refreshedRooms.push(roomId)
    });

    listener({ val: () => ({ roomId: "tag_Helfer/Schicht 1", messageId: "message-1" }) });
    assert.deepEqual(refreshedRooms, ["tag_Helfer/Schicht 1"]);
});