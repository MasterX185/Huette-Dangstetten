import assert from "node:assert/strict";
import test from "node:test";
import { doc, getFirestore, onSnapshot } from "../neon-firestore.mjs";

test("snapshot subscriptions recover after transient database errors with bounded backoff", async () => {
    const originalFetch = globalThis.fetch;
    const originalSetTimeout = globalThis.setTimeout;
    const originalClearTimeout = globalThis.clearTimeout;
    const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const scheduled = [];
    let requestCount = 0;
    let nextCount = 0;
    let errorCount = 0;
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
    globalThis.setTimeout = (callback, delay) => {
        const timer = { callback, delay, id: Symbol("timer") };
        scheduled.push(timer);
        return timer.id;
    };
    globalThis.clearTimeout = id => {
        const index = scheduled.findIndex(timer => timer.id === id);
        if (index >= 0) scheduled.splice(index, 1);
    };
    globalThis.fetch = async () => {
        requestCount += 1;
        if (requestCount === 1) return new Response(JSON.stringify({ error: "Temporary database error" }), { status: 503 });
        return new Response(JSON.stringify({
            document: {
                path: "users/snapshot-recovery-user",
                id: "snapshot-recovery-user",
                data: { name: "Recovered" },
                revision: 1
            }
        }), { status: 200, headers: { "Content-Type": "application/json" } });
    };

    const database = getFirestore({}, {
        currentUser: { uid: "snapshot-recovery-user", getIdToken: async () => "test-token" }
    }, "https://worker.example/database");
    let unsubscribe;
    try {
        unsubscribe = onSnapshot(doc(database, "users", "snapshot-recovery-user"), snapshot => {
            nextCount += 1;
            assert.equal(snapshot.data().name, "Recovered");
        }, () => { errorCount += 1; });
        await new Promise(resolve => setImmediate(resolve));

        assert.equal(errorCount, 1);
        assert.equal(nextCount, 0);
        assert.equal(scheduled.length, 1);
        assert.equal(scheduled[0].delay, 30_000);

        scheduled.shift().callback();
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(requestCount, 2);
        assert.equal(nextCount, 1);
    } finally {
        unsubscribe?.();
        globalThis.fetch = originalFetch;
        globalThis.setTimeout = originalSetTimeout;
        globalThis.clearTimeout = originalClearTimeout;
        if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
        else delete globalThis.navigator;
    }
});