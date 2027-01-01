import assert from "node:assert/strict";
import test from "node:test";
import "fake-indexeddb/auto";
import {
    clearOfflineUserCache,
    enqueuePendingMutation,
    getPendingMutationCount,
    getPendingMutations,
    updatePendingMutation
} from "../../offline-data-cache.mjs";
import {
    collection,
    deleteDoc,
    doc,
    getDoc,
    getDocs,
    getFirestore,
    getRateLimitRetryDelayMs,
    getSnapshotPollDelayMs,
    increment,
    limit,
    orderBy,
    query,
    refreshCachedReads,
    runTransaction,
    serverTimestamp,
    setDoc,
    syncPendingWrites,
    addDoc,
    onSnapshot,
    updateDoc,
    where,
    writeBatch
} from "../../neon-firestore.mjs";

const endpoint = "https://worker.example/database";

test("scales snapshot polling with active listeners and honors Retry-After", () => {
    assert.equal(getSnapshotPollDelayMs(1), 5000);
    assert.equal(getSnapshotPollDelayMs(10), 10000);
    assert.equal(getSnapshotPollDelayMs(15), 15000);
    assert.equal(getSnapshotPollDelayMs(50), 50000);
    assert.equal(getSnapshotPollDelayMs(50, 60000), 60000);
});

test("backs off database reads when a rate-limit response has no Retry-After", () => {
    assert.equal(getRateLimitRetryDelayMs(17000, 0), 17000);
    assert.equal(getRateLimitRetryDelayMs(0, 0), 30000);
    assert.equal(getRateLimitRetryDelayMs(0, 1), 60000);
    assert.equal(getRateLimitRetryDelayMs(0, 2), 120000);
    assert.equal(getRateLimitRetryDelayMs(0, 99), 300000);
});

test("preserves Retry-After on rate-limited database reads", async () => {
    const restoreFetch = replaceFetch(async () => new Response(JSON.stringify({ error: "Zu viele Anfragen" }), {
        status: 429,
        headers: { "Retry-After": "17" }
    }));

    try {
        const db = makeFirestore("retry-after-user");
        await assert.rejects(() => getDocs(collection(db, "announcements")), error => {
            assert.equal(error.status, 429);
            assert.equal(error.retryAfterMs, 17000);
            return true;
        });
    } finally {
        restoreFetch();
    }
});

function makeFirestore(uid = "test-user") {
    return getFirestore({}, { currentUser: { uid, getIdToken: async () => "firebase-id-token" } }, endpoint);
}

function replaceFetch(replacement) {
    const original = globalThis.fetch;
    globalThis.fetch = replacement;
    return () => { globalThis.fetch = original; };
}

function committedWriteResponse(payload, status = "committed") {
    const writes = payload.action === "write" ? [payload.write] : payload.writes || [];
    return new Response(JSON.stringify({
        committed: true,
        operationId: payload.requestId,
        status,
        committedAt: "2026-12-27T20:00:00.000Z",
        persistedPaths: writes.map(write => write.path)
    }), { status: 200 });
}

test("maps Firestore-style queries and decodes timestamp fields", async () => {
    const requests = [];
    const restoreFetch = replaceFetch(async (url, options) => {
        requests.push({ url, options });
        return new Response(JSON.stringify({ documents: [{
            path: "users/member-1",
            id: "member-1",
            revision: 3,
            data: { name: "Member", createdAt: "2026-01-01T00:00:00.000Z" }
        }], collectionRevision: 7 }), { status: 200 });
    });

    try {
        const db = makeFirestore();
        const snapshot = await getDocs(query(collection(db, "users"), where("role", "==", "user")));
        assert.equal(snapshot.size, 1);
        assert.equal(snapshot.docs[0].metadata.hasPendingWrites, false);
        assert.equal(snapshot.metadata.fromCache, false);
        assert.equal(snapshot.docs[0].data().createdAt.toDate().toISOString(), "2026-01-01T00:00:00.000Z");
        assert.equal(snapshot.collectionRevision, 7);
        assert.equal(requests[0].url, endpoint);
        assert.equal(requests[0].options.headers.Authorization, "Bearer firebase-id-token");
        assert.deepEqual(JSON.parse(requests[0].options.body), {
            action: "query",
            collectionPath: "users",
            filters: [{ field: "role", op: "==", value: "user" }],
            orderBy: [],
            cursor: null
        });
    } finally {
        restoreFetch();
    }
});

test("sends collection revisions and reuses cached documents for unchanged reads", async () => {
    const requests = [];
    const restoreFetch = replaceFetch(async (_url, options) => {
        const payload = JSON.parse(options.body);
        requests.push(payload);
        if (payload.knownCollectionRevision === 11) {
            return new Response(JSON.stringify({ notModified: true, collectionRevision: 11 }), { status: 200 });
        }
        return new Response(JSON.stringify({ documents: [{
            path: "chats/room/messages/one",
            id: "one",
            revision: 3,
            data: { text: "Wichtig", createdAt: "2026-12-01T10:00:00.000Z" }
        }], collectionRevision: 11 }), { status: 200 });
    });

    try {
        const db = makeFirestore("conditional-read-user");
        const chatMessages = query(collection(db, "chats/room/messages"), orderBy("createdAt", "desc"), limit(50));
        const first = await getDocs(chatMessages);
        const second = await getDocs(chatMessages);
        assert.equal(first.docs[0].data().text, "Wichtig");
        assert.equal(second.docs[0].data().text, "Wichtig");
        assert.equal(second.collectionRevision, 11);
        assert.equal(requests.length, 2);
        assert.equal(requests[0].knownCollectionRevision, undefined);
        assert.equal(requests[1].knownCollectionRevision, 11);
        assert.equal(requests[1].collectionPath, "chats/room/messages");
    } finally {
        restoreFetch();
    }
});

test("reuses cached public blog documents while the collection revision is unchanged", async () => {
    const requests = [];
    const restoreFetch = replaceFetch(async (_url, options) => {
        const payload = JSON.parse(options.body);
        requests.push(payload);
        const result = payload.knownCollectionRevision === 4
            ? { notModified: true, collectionRevision: 4 }
            : { documents: [{
                path: "blogs/post-1",
                id: "post-1",
                revision: 1,
                data: { title: "News", createdAt: "2026-12-01T10:00:00.000Z" }
            }], collectionRevision: 4 };
        return new Response(JSON.stringify(result), { status: 200 });
    });

    try {
        const db = makeFirestore("conditional-blog-user");
        const blogQuery = query(collection(db, "blogs"), orderBy("createdAt", "desc"));
        const first = await getDocs(blogQuery);
        const second = await getDocs(blogQuery);
        assert.equal(first.docs[0].data().title, "News");
        assert.equal(second.docs[0].data().title, "News");
        assert.equal(requests.length, 2);
        assert.equal(requests[1].knownCollectionRevision, 4);
    } finally {
        restoreFetch();
    }
});

test("preserves document references for missing documents and serializes field transforms", async () => {
    let requestBody;
    const restoreFetch = replaceFetch(async (_url, options) => {
        requestBody = JSON.parse(options.body);
        return new Response(JSON.stringify({ document: null }), { status: 200 });
    });

    try {
        const db = makeFirestore();
        const ref = doc(db, "users", "missing-user");
        const snapshot = await getDoc(ref);
        assert.equal(snapshot.exists(), false);
        assert.equal(snapshot.ref.path, "users/missing-user");

        await setDoc(ref, { updatedAt: serverTimestamp(), count: increment(1) }, { merge: true });
        assert.deepEqual(requestBody.write, {
            type: "set",
            path: "users/missing-user",
            data: {
                updatedAt: { __neonFieldTransform: "serverTimestamp" },
                count: { __neonFieldTransform: "increment", amount: 1 }
            },
            merge: true
        });
    } finally {
        restoreFetch();
    }
});

test("preserves Firestore nanoseconds from exported timestamp strings", async () => {
    const restoreFetch = replaceFetch(async () => new Response(JSON.stringify({ document: {
        path: "messages/message-1",
        id: "message-1",
        revision: 1,
        data: { createdAt: "2026-01-01T00:00:00.123456+00:00" }
    } }), { status: 200 }));

    try {
        const snapshot = await getDoc(doc(makeFirestore(), "messages", "message-1"));
        const timestamp = snapshot.data().createdAt;
        assert.equal(timestamp.nanoseconds, 123_456_000);
        assert.equal(JSON.stringify(timestamp), '"2026-01-01T00:00:00.123456Z"');
    } finally {
        restoreFetch();
    }
});

test("retries Firestore transactions after optimistic conflicts", async () => {
    let transactionRequests = 0;
    let callbackRuns = 0;
    const restoreFetch = replaceFetch(async (_url, options) => {
        const body = JSON.parse(options.body);
        if (body.action === "get") {
            return new Response(JSON.stringify({ document: {
                path: "users/member-1", id: "member-1", revision: 4,
                data: { role: "user", counter: 1 }
            } }), { status: 200 });
        }
        transactionRequests += 1;
        if (transactionRequests === 1) return new Response(JSON.stringify({ conflict: true }), { status: 409 });
        return committedWriteResponse(body);
    });

    try {
        const db = makeFirestore();
        const userRef = doc(db, "users", "member-1");
        const result = await runTransaction(db, async transaction => {
            callbackRuns += 1;
            const snapshot = await transaction.get(userRef);
            transaction.update(userRef, { counter: snapshot.data().counter + 1, updatedAt: serverTimestamp() });
            return snapshot.data().counter;
        });
        assert.equal(result, 1);
        assert.equal(transactionRequests, 2);
        assert.equal(callbackRuns, 2);
    } finally {
        restoreFetch();
    }
});

test("write batches use the configured endpoint and send all writes atomically", async () => {
    let requestBody;
    const restoreFetch = replaceFetch(async (_url, options) => {
        requestBody = JSON.parse(options.body);
        return committedWriteResponse(requestBody);
    });

    try {
        const db = makeFirestore();
        const batch = writeBatch(db);
        batch.set(doc(db, "users", "member-1"), { name: "Updated" });
        await batch.commit();
        assert.equal(requestBody.action, "batch");
        assert.deepEqual(requestBody.writes, [{ type: "set", path: "users/member-1", data: { name: "Updated" }, merge: false }]);
    } finally {
        restoreFetch();
    }
});

test("falls back to the signed-in user's cached query when the network is unavailable", async () => {
    let networkUnavailable = false;
    const restoreFetch = replaceFetch(async () => {
        if (networkUnavailable) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ documents: [{
            path: "announcements/current",
            id: "current",
            revision: 3,
            data: { message: "Cached notice" }
        }], collectionRevision: 7 }), { status: 200 });
    });

    try {
        const db = makeFirestore("offline-user-a");
        const queryRef = query(collection(db, "announcements"));
        const onlineSnapshot = await getDocs(queryRef);
        assert.equal(onlineSnapshot.metadata.fromCache, false);

        networkUnavailable = true;
        const cachedSnapshot = await getDocs(queryRef);
        assert.equal(cachedSnapshot.metadata.fromCache, true);
        assert.equal(cachedSnapshot.docs[0].metadata.fromCache, true);
        assert.equal(cachedSnapshot.docs[0].data().message, "Cached notice");

        const otherUserQuery = query(collection(makeFirestore("offline-user-b"), "announcements"));
        await assert.rejects(() => getDocs(otherUserQuery), TypeError);
    } finally {
        restoreFetch();
    }
});

test("does not use cached data to bypass a server permission denial", async () => {
    let denyRead = false;
    const restoreFetch = replaceFetch(async () => {
        if (denyRead) return new Response(JSON.stringify({ error: "Not allowed" }), { status: 403 });
        return new Response(JSON.stringify({ document: {
            path: "users/private-user",
            id: "private-user",
            revision: 1,
            data: { name: "Private" }
        } }), { status: 200 });
    });

    try {
        const user = makeFirestore("offline-user-permission");
        const userRef = doc(user, "users", "private-user");
        assert.equal((await getDoc(userRef)).data().name, "Private");

        denyRead = true;
        await assert.rejects(() => getDoc(userRef), error => error.code === "firestore/permission-denied");
    } finally {
        restoreFetch();
    }
});

test("invalidates matching cached reads after a successful write", async () => {
    let networkUnavailable = false;
    const restoreFetch = replaceFetch(async (_url, options) => {
        if (networkUnavailable) throw new TypeError("Failed to fetch");
        const request = JSON.parse(options.body);
        if (request.action === "query") {
            return new Response(JSON.stringify({ documents: [{
                path: "announcements/current",
                id: "current",
                revision: 1,
                data: { message: "Old notice" }
            }], collectionRevision: 1 }), { status: 200 });
        }
        return committedWriteResponse(request);
    });

    try {
        const db = makeFirestore("offline-user-write");
        const queryRef = query(collection(db, "announcements"));
        await getDocs(queryRef);
        await setDoc(doc(db, "announcements", "current"), { message: "New notice" });

        networkUnavailable = true;
        await assert.rejects(() => getDocs(queryRef), TypeError);
    } finally {
        restoreFetch();
    }
});

test("clears cached reads when a user signs out", async () => {
    let networkUnavailable = false;
    const restoreFetch = replaceFetch(async () => {
        if (networkUnavailable) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ document: {
            path: "users/offline-user-signout",
            id: "offline-user-signout",
            revision: 1,
            data: { name: "Cached profile" }
        } }), { status: 200 });
    });

    try {
        const db = makeFirestore("offline-user-signout");
        const profile = doc(db, "users", "offline-user-signout");
        await getDoc(profile);
        await clearOfflineUserCache("offline-user-signout");

        networkUnavailable = true;
        await assert.rejects(() => getDoc(profile), TypeError);
    } finally {
        restoreFetch();
    }
});

test("persists offline writes and replays them with the same idempotency key", async () => {
    let offline = true;
    let replayedRequest;
    const restoreFetch = replaceFetch(async (_url, options) => {
        replayedRequest = JSON.parse(options.body);
        if (offline) throw new TypeError("Failed to fetch");
        return committedWriteResponse(replayedRequest);
    });

    try {
        const uid = "offline-write-sync-user";
        const db = makeFirestore(uid);
        await setDoc(doc(db, "users", uid), { name: "Offline edit" });
        const queued = await getPendingMutations(uid);
        assert.equal(queued.length, 1);
        assert.equal(queued[0].status, "pending");
        assert.equal(await getPendingMutationCount(uid), 1);

        offline = false;
        assert.equal(await syncPendingWrites(db), 1);
        assert.equal(replayedRequest.requestId, queued[0].requestId);
        assert.equal((await getPendingMutations(uid)).length, 0);
    } finally {
        restoreFetch();
    }
});

test("does not race an immediate retry when the browser reports online during a network failure", async () => {
    const originalNavigator = globalThis.navigator;
    const originalSetTimeout = globalThis.setTimeout;
    let offline = true;
    let requests = 0;
    const scheduledRetries = [];
    const restoreFetch = replaceFetch(async (_url, options) => {
        requests += 1;
        if (offline) throw new TypeError("Failed to fetch");
        return committedWriteResponse(JSON.parse(options.body));
    });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
    globalThis.setTimeout = (callback, delay, ...args) => {
        scheduledRetries.push({ callback, delay, args });
        return scheduledRetries.length;
    };

    try {
        const uid = "online-flag-network-failure-user";
        const db = makeFirestore(uid);
        await setDoc(doc(db, "users", uid), { name: "Retry after network returns" });

        assert.equal(requests, 1);
        assert.equal(await getPendingMutationCount(uid), 1);
        assert.equal(scheduledRetries.length, 1);

        offline = false;
        assert.equal(await syncPendingWrites(db), 1);
        assert.equal(requests, 2);
        assert.equal(await getPendingMutationCount(uid), 0);
    } finally {
        globalThis.setTimeout = originalSetTimeout;
        Object.defineProperty(globalThis, "navigator", { configurable: true, value: originalNavigator });
        restoreFetch();
    }
});

test("shows offline chat messages in cached queries with a pending-write indicator", async () => {
    let online = true;
    const restoreFetch = replaceFetch(async (_url, options) => {
        if (!online) throw new TypeError("Network unavailable");
        return new Response(JSON.stringify({ documents: [{
            path: "chats/global/messages/old-message",
            id: "old-message",
            revision: 1,
            data: { text: "Vorhandene Nachricht", createdAt: "2026-01-01T10:00:00.000Z" }
        }], collectionRevision: 1 }), { status: 200 });
    });

    try {
        const uid = "offline-chat-optimistic-user";
        const db = makeFirestore(uid);
        const messages = query(collection(db, "chats/global/messages"), orderBy("createdAt", "desc"));
        await getDocs(messages);
        online = false;
        const messageRef = await addDoc(collection(db, "chats/global/messages"), {
            text: "Offline-Nachricht",
            senderUid: uid,
            createdAt: serverTimestamp()
        });

        const snapshot = await getDocs(messages);
        const pending = snapshot.docs.find(item => item.id === messageRef.path.split("/").at(-1));
        assert.ok(pending, "die neue Nachricht wird lokal in den Chat-Snapshot aufgenommen");
        assert.equal(pending.data().text, "Offline-Nachricht");
        assert.equal(pending.metadata.hasPendingWrites, true);
        assert.equal(snapshot.metadata.hasPendingWrites, true);
    } finally {
        restoreFetch();
    }
});

test("removes offline-deleted documents from cached collection snapshots immediately", async () => {
    let online = true;
    const restoreFetch = replaceFetch(async () => {
        if (!online) throw new TypeError("Network unavailable");
        return new Response(JSON.stringify({ documents: [{
            path: "cashGuests/guest-to-delete",
            id: "guest-to-delete",
            revision: 1,
            data: { name: "Offline-Gast" }
        }], collectionRevision: 1 }), { status: 200 });
    });

    try {
        const db = makeFirestore("offline-guest-delete-user");
        const guests = collection(db, "cashGuests");
        await getDocs(guests);
        online = false;
        await deleteDoc(doc(db, "cashGuests", "guest-to-delete"));

        const snapshot = await getDocs(guests);
        assert.equal(snapshot.docs.some(item => item.id === "guest-to-delete"), false);
        assert.equal(snapshot.metadata.hasPendingWrites, true);
    } finally {
        restoreFetch();
    }
});

test("applies offline updates to matching cached documents", async () => {
    let online = true;
    const restoreFetch = replaceFetch(async () => {
        if (!online) throw new TypeError("Network unavailable");
        return new Response(JSON.stringify({ documents: [{
            path: "cashGuests/guest-to-edit",
            id: "guest-to-edit",
            revision: 1,
            data: { name: "Alter Name", accountType: "guest" }
        }], collectionRevision: 1 }), { status: 200 });
    });

    try {
        const db = makeFirestore("offline-guest-edit-user");
        const guests = query(collection(db, "cashGuests"), where("accountType", "==", "guest"));
        await getDocs(guests);
        online = false;
        await updateDoc(doc(db, "cashGuests", "guest-to-edit"), { name: "Neuer Name" });

        const snapshot = await getDocs(guests);
        assert.equal(snapshot.docs[0].data().name, "Neuer Name");
        assert.equal(snapshot.docs[0].metadata.hasPendingWrites, true);
    } finally {
        restoreFetch();
    }
});

test("refreshes previously cached reads when requested at app startup", async () => {
    let requests = 0;
    const restoreFetch = replaceFetch(async () => {
        requests += 1;
        return new Response(JSON.stringify({ documents: [{
            path: "announcements/welcome",
            id: "welcome",
            revision: requests,
            data: { message: `Stand ${requests}` }
        }], collectionRevision: requests }), { status: 200 });
    });

    try {
        const db = makeFirestore("cached-read-refresh-user");
        await getDocs(collection(db, "announcements"));
        assert.equal(await refreshCachedReads(db), 1);
        assert.equal(requests, 2);
        const snapshot = await getDocs(collection(db, "announcements"));
        assert.equal(snapshot.docs[0].data().message, "Stand 3");
    } finally {
        restoreFetch();
    }
});

test("refreshes active snapshot listeners as soon as an offline delete is queued", async () => {
    let online = true;
    let deleted = false;
    const restoreFetch = replaceFetch(async (_url, options) => {
        if (!online) throw new TypeError("Network unavailable");
        const request = JSON.parse(options.body);
        if (request.action === "query") {
            return new Response(JSON.stringify({ documents: deleted ? [] : [{
                path: "cashGuests/live-delete",
                id: "live-delete",
                revision: 1,
                data: { name: "Wird lokal entfernt" }
            }], collectionRevision: deleted ? 2 : 1 }), { status: 200 });
        }
        if (request.action === "write" && request.write.type === "delete") deleted = true;
        return committedWriteResponse(request);
    });
    let unsubscribe = () => {};

    try {
        const db = makeFirestore("live-offline-delete-user");
        const guests = collection(db, "cashGuests");
        let callbackCount = 0;
        let resolveInitial;
        let resolveDeleted;
        let resolveConfirmed;
        const initialSnapshot = new Promise(resolve => { resolveInitial = resolve; });
        const deletedSnapshot = new Promise(resolve => { resolveDeleted = resolve; });
        const confirmedSnapshot = new Promise(resolve => { resolveConfirmed = resolve; });
        unsubscribe = onSnapshot(guests, snapshot => {
            callbackCount += 1;
            if (callbackCount === 1) resolveInitial(snapshot);
            if (!snapshot.docs.some(item => item.id === "live-delete")) resolveDeleted(snapshot);
            if (!snapshot.metadata.hasPendingWrites && !snapshot.docs.some(item => item.id === "live-delete")) resolveConfirmed(snapshot);
        });
        await initialSnapshot;
        online = false;
        await deleteDoc(doc(db, "cashGuests", "live-delete"));
        const snapshot = await Promise.race([
            deletedSnapshot,
            new Promise((_, reject) => setTimeout(() => reject(new Error("Listener wurde nicht sofort aktualisiert")), 1000))
        ]);
        assert.equal(snapshot.metadata.hasPendingWrites, true);
        online = true;
        assert.equal(await syncPendingWrites(db), 1);
        const confirmed = await Promise.race([
            confirmedSnapshot,
            new Promise((_, reject) => setTimeout(() => reject(new Error("Bestätigter Löschstatus wurde nicht angezeigt")), 1000))
        ]);
        assert.equal(confirmed.empty, true);
        assert.equal(confirmed.metadata.hasPendingWrites, false);
    } finally {
        unsubscribe();
        restoreFetch();
    }
});

test("keeps snapshot listeners alive across temporary network errors", async () => {
    const originalSetTimeout = globalThis.setTimeout;
    const scheduledReads = [];
    const originalNavigator = globalThis.navigator;
    let online = false;
    let errors = 0;
    let unsubscribe = () => {};
    const restoreFetch = replaceFetch(async () => {
        if (!online) throw new TypeError("Network unavailable");
        return new Response(JSON.stringify({ documents: [{
            path: "announcements/current",
            id: "current",
            revision: 1,
            data: { message: "Nach Wiederverbindung geladen" }
        }], collectionRevision: 1 }), { status: 200 });
    });

    globalThis.setTimeout = (callback, delay, ...args) => {
        if (delay === 5000) {
            scheduledReads.push(() => callback(...args));
            return 1;
        }
        return originalSetTimeout(callback, delay, ...args);
    };
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: false } });

    try {
        const db = makeFirestore("snapshot-retry-user");
        const snapshotPromise = new Promise(resolve => {
            unsubscribe = onSnapshot(collection(db, "announcements"), resolve, () => { errors += 1; });
        });
        for (let attempt = 0; attempt < 20 && !errors; attempt += 1) {
            await new Promise(resolve => originalSetTimeout(resolve, 0));
        }
        assert.equal(errors, 1);
        assert.equal(scheduledReads.length, 1, "ein temporärer Fehler plant einen erneuten Versuch");

        online = true;
        Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
        scheduledReads.shift()();
        const snapshot = await Promise.race([
            snapshotPromise,
            new Promise((_, reject) => originalSetTimeout(() => reject(new Error("Listener hat nicht erneut geladen")), 1000))
        ]);
        assert.equal(snapshot.docs[0].data().message, "Nach Wiederverbindung geladen");
    } finally {
        unsubscribe();
        globalThis.setTimeout = originalSetTimeout;
        Object.defineProperty(globalThis, "navigator", { configurable: true, value: originalNavigator });
        restoreFetch();
    }
});

test("keeps queued writes retryable after a server error", async () => {
    let serverAvailable = false;
    const restoreFetch = replaceFetch(async (_url, options) => serverAvailable
        ? committedWriteResponse(JSON.parse(options.body))
        : new Response(JSON.stringify({ error: "Datenbankanfrage fehlgeschlagen" }), { status: 500 }));

    try {
        const uid = "retry-server-error-user";
        const db = makeFirestore(uid);
        await setDoc(doc(db, "users", "retry-me"), { name: "Retry" });

        assert.equal(await syncPendingWrites(db), 0);
        const pending = await getPendingMutations(uid);
        assert.equal(pending.length, 1);
        assert.equal(pending[0].status, "pending");
        assert.equal(pending[0].lastStatus, 500);

        serverAvailable = true;
        assert.equal(await syncPendingWrites(db), 1);
        assert.equal(await getPendingMutationCount(uid), 0);
    } finally {
        restoreFetch();
    }
});

test("automatically retries queued writes after the server's Retry-After delay", async () => {
    const originalSetTimeout = globalThis.setTimeout;
    const scheduledRetries = [];
    let serverAvailable = false;
    const restoreFetch = replaceFetch(async (_url, options) => serverAvailable
        ? committedWriteResponse(JSON.parse(options.body))
        : new Response(JSON.stringify({ error: "Zu viele Anfragen" }), {
            status: 429,
            headers: { "Retry-After": "17" }
        }));
    globalThis.setTimeout = (callback, delay, ...args) => {
        if (delay === 17000) {
            scheduledRetries.push(() => callback(...args));
            return scheduledRetries.length;
        }
        return originalSetTimeout(callback, delay, ...args);
    };

    try {
        const uid = "retry-rate-limited-user";
        const db = makeFirestore(uid);
        await setDoc(doc(db, "users", "retry-me"), { name: "Retry" });

        assert.equal(await syncPendingWrites(db), 0);
        assert.equal(await getPendingMutationCount(uid), 1);
        assert.equal(scheduledRetries.length, 1);

        serverAvailable = true;
        await scheduledRetries[0]();
        assert.equal(await getPendingMutationCount(uid), 0);
    } finally {
        globalThis.setTimeout = originalSetTimeout;
        restoreFetch();
    }
});

test("retries legacy server errors but leaves missing receipt migrations blocked", async () => {
    let replayRequests = 0;
    const restoreFetch = replaceFetch(async (_url, options) => {
        replayRequests += 1;
        return committedWriteResponse(JSON.parse(options.body));
    });

    try {
        const uid = "retry-legacy-server-error-user";
        const db = makeFirestore(uid);
        const payload = {
            action: "write",
            requestId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            write: { type: "set", path: "users/retry-legacy", data: { name: "Retry" } }
        };
        const missingMigrationPayload = {
            action: "write",
            requestId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
            write: { type: "set", path: "users/retry-migration", data: { name: "Retry" } }
        };
        await enqueuePendingMutation(uid, payload);
        await updatePendingMutation(uid, payload.requestId, {
            status: "blocked",
            lastError: "Datenbankanfrage fehlgeschlagen"
        });
        await enqueuePendingMutation(uid, missingMigrationPayload);
        await updatePendingMutation(uid, missingMigrationPayload.requestId, {
            status: "blocked",
            lastStatus: 412,
            lastError: "Neon-Migration fehlt: Bitte image-worker/migrations/0007_offline_mutation_receipts.sql anwenden."
        });

        assert.equal(await syncPendingWrites(db), 1);
        assert.equal(replayRequests, 1);
        assert.equal(await getPendingMutationCount(uid), 1);
        const remaining = await getPendingMutations(uid);
        assert.equal(remaining[0].requestId, missingMigrationPayload.requestId);
        assert.equal(remaining[0].status, "blocked");
    } finally {
        restoreFetch();
    }
});

test("refreshes the pending count after an Android background sync completes", async () => {
    const originalSetTimeout = globalThis.setTimeout;
    const scheduledRetries = [];
    const uid = "native-background-sync-user";
    const requestId = "native-background-sync-request";
    let networkRequests = 0;
    const restoreFetch = replaceFetch(async () => {
        networkRequests += 1;
        throw new Error("Ein noch laufender Android-Auftrag darf nicht erneut gesendet werden.");
    });
    let completedRequests = [];
    let pendingRequestIds = [requestId];
    const nativeSyncAdapters = {
        getCompletedRequests: async () => completedRequests,
        getPendingRequestIds: async () => pendingRequestIds,
        acknowledgeCompletedRequests: async () => {}
    };
    globalThis.setTimeout = (callback, delay, ...args) => {
        scheduledRetries.push({ callback, delay, args });
        return scheduledRetries.length;
    };

    try {
        await enqueuePendingMutation(uid, {
            action: "write",
            requestId,
            write: { type: "set", path: "users/native-sync", data: { name: "Synced" } }
        });

        assert.equal(await syncPendingWrites(makeFirestore(uid), nativeSyncAdapters), 0);
        assert.equal(await getPendingMutationCount(uid), 1);
        assert.equal(scheduledRetries[0].delay, 5000);
        assert.equal(networkRequests, 0);

        completedRequests = [{
            uid,
            requestId,
            committed: true,
            operationId: requestId,
            status: "committed",
            committedAt: "2026-12-27T20:00:00.000Z",
            persistedPaths: ["users/native-sync"]
        }];
        pendingRequestIds = [];
        await scheduledRetries[0].callback(...scheduledRetries[0].args);

        assert.equal(await getPendingMutationCount(uid), 0);
        assert.equal(scheduledRetries.length, 1);
        assert.equal(networkRequests, 0);
    } finally {
        globalThis.setTimeout = originalSetTimeout;
        restoreFetch();
    }
});

test("retries queued writes previously blocked by HTTP 429", async () => {
    let attempts = 0;
    const restoreFetch = replaceFetch(async (_url, options) => {
        attempts += 1;
        return committedWriteResponse(JSON.parse(options.body));
    });

    try {
        const uid = "retry-legacy-rate-limit-user";
        const payload = {
            requestId: "legacy-rate-limit-retry",
            action: "write",
            write: { type: "set", path: "users/retry-rate-limit", data: { name: "Retry" } }
        };
        await enqueuePendingMutation(uid, payload);
        await updatePendingMutation(uid, payload.requestId, {
            status: "blocked",
            lastStatus: 429,
            lastError: "Zu viele Anfragen"
        });

        await syncPendingWrites(makeFirestore(uid));

        assert.equal(attempts, 1);
        assert.equal(await getPendingMutationCount(uid), 0);
    } finally {
        restoreFetch();
    }
});