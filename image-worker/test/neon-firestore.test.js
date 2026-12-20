import assert from "node:assert/strict";
import test from "node:test";
import {
    collection,
    doc,
    getDoc,
    getDocs,
    getFirestore,
    increment,
    query,
    runTransaction,
    serverTimestamp,
    setDoc,
    where,
    writeBatch
} from "../../neon-firestore.mjs";

const endpoint = "https://worker.example/database";

function makeFirestore() {
    return getFirestore({}, { currentUser: { getIdToken: async () => "firebase-id-token" } }, endpoint);
}

function replaceFetch(replacement) {
    const original = globalThis.fetch;
    globalThis.fetch = replacement;
    return () => { globalThis.fetch = original; };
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
        return new Response(JSON.stringify({ committed: true }), { status: 200 });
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
        return new Response(JSON.stringify({ committed: true }), { status: 200 });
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