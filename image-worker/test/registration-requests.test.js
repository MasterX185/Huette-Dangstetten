import assert from "node:assert/strict";
import test from "node:test";
import { handleRegistrationRequests } from "../src/registration-requests.js";

function createStore(seed = {}) {
    const documents = new Map();
    const collectionRevisions = new Map();
    let beforeNextApply = null;
    for (const [path, data] of Object.entries(seed)) {
        const collectionPath = path.split("/").slice(0, -1).join("/");
        documents.set(path, { path, collectionPath, id: path.split("/").at(-1), data, revision: 1 });
        collectionRevisions.set(collectionPath, 1);
    }
    return {
        async get(path) { return documents.get(path) || null; },
        async list(collectionPath, limit = 5000) {
            return [...documents.values()].filter(document => document.collectionPath === collectionPath).slice(0, limit);
        },
        async query(collectionPath, { filters = [], orderBy = [], limit = 5000 } = {}) {
            let result = [...documents.values()].filter(document => document.collectionPath === collectionPath);
            for (const filter of filters) result = result.filter(document => document.data[filter.field] === filter.value);
            for (const order of [...orderBy].reverse()) {
                result.sort((left, right) => String(left.data[order.field] || "").localeCompare(String(right.data[order.field] || "")) * (order.direction === "desc" ? -1 : 1));
            }
            return { documents: result.slice(0, limit), collectionRevision: await this.getCollectionRevision(collectionPath) };
        },
        async getCollectionRevision(path) { return collectionRevisions.get(path) || 0; },
        async applyWrites(expectedDocuments, expectedCollections, writes) {
            if (beforeNextApply) {
                const hook = beforeNextApply;
                beforeNextApply = null;
                await hook();
            }
            for (const expected of expectedDocuments) {
                const current = documents.get(expected.path);
                if (expected.revision === null ? Boolean(current) : current?.revision !== expected.revision) return false;
            }
            for (const expected of expectedCollections) {
                if ((collectionRevisions.get(expected.path) || 0) !== expected.revision) return false;
            }
            for (const write of writes) {
                const collectionPath = write.path.split("/").slice(0, -1).join("/");
                if (write.type === "delete") documents.delete(write.path);
                else {
                    const current = documents.get(write.path);
                    documents.set(write.path, {
                        path: write.path,
                        collectionPath,
                        id: write.path.split("/").at(-1),
                        data: write.data,
                        revision: (current?.revision || 0) + 1
                    });
                }
                collectionRevisions.set(collectionPath, (collectionRevisions.get(collectionPath) || 0) + 1);
            }
            return true;
        },
        async put(path, data) {
            const collectionPath = path.split("/").slice(0, -1).join("/");
            const current = documents.get(path);
            const document = { path, collectionPath, id: path.split("/").at(-1), data, revision: (current?.revision || 0) + 1 };
            documents.set(path, document);
            collectionRevisions.set(collectionPath, (collectionRevisions.get(collectionPath) || 0) + 1);
            return document;
        },
        setBeforeNextApply(hook) { beforeNextApply = hook; }
    };
}

function makeRequest(method, payload) {
    return new Request("https://worker.example/registration-requests", {
        method,
        headers: { "Content-Type": "application/json" },
        ...(payload ? { body: JSON.stringify(payload) } : {})
    });
}

const dependencies = store => ({ getStore: () => store, sendDecisionEmail: async () => true });

test("authenticated signup records a pending request without exposing its Firebase UID to the admin list", async () => {
    const store = createStore({ "users/admin-user": { role: "admin" } });
    const user = { payload: { sub: "firebase-user-123", email: "new@example.test", email_verified: true } };
    const submitted = await handleRegistrationRequests(makeRequest("POST", { action: "submit", name: "New Member" }), {}, user, dependencies(store));
    assert.equal(submitted.status, 201);
    assert.equal(submitted.body.status, "pending");

    const listed = await handleRegistrationRequests(makeRequest("GET"), {}, { payload: { sub: "admin-user" } }, dependencies(store));
    assert.equal(listed.status, 200);
    assert.equal(listed.body.requests.length, 1);
    assert.equal(listed.body.requests[0].name, "New Member");
    assert.equal(listed.body.requests[0].email, "new@example.test");
    assert.equal(Object.hasOwn(listed.body.requests[0], "uid"), false);

    const repeated = await handleRegistrationRequests(makeRequest("POST", { action: "submit", name: "Changed name" }), {}, user, dependencies(store));
    assert.deepEqual(repeated.body, { status: "pending" });
    assert.equal(listed.body.requests[0].id.length > 10, true);
});

test("only admins may list or decide registrations; a requester cannot approve itself", async () => {
    const store = createStore();
    await handleRegistrationRequests(makeRequest("POST", { action: "submit", name: "New Member" }), {}, {
        payload: { sub: "user-123", email: "new@example.test" }
    }, dependencies(store));
    const list = await handleRegistrationRequests(makeRequest("GET"), {}, { payload: { sub: "user-123" } }, dependencies(store));
    assert.equal(list.status, 403);
    const decision = await handleRegistrationRequests(makeRequest("POST", { action: "approve", requestId: "user-123" }), {}, {
        payload: { sub: "user-123" }
    }, dependencies(store));
    assert.equal(decision.status, 403);
    assert.equal(await store.get("users/user-123"), null);
});

test("acceptance creates a normal profile and queues the decision email exactly once", async () => {
    const store = createStore({ "users/admin-user": { role: "admin" } });
    const request = await handleRegistrationRequests(makeRequest("POST", { action: "submit", name: "Accepted Person" }), {}, {
        payload: { sub: "member-123", email: "accepted@example.test", email_verified: true }
    }, dependencies(store));
    const listed = await handleRegistrationRequests(makeRequest("GET"), {}, { payload: { sub: "admin-user" } }, dependencies(store));
    const requestId = listed.body.requests[0].id;
    const mails = [];
    const options = { getStore: () => store, sendDecisionEmail: async mail => { mails.push(mail); return true; } };
    const approved = await handleRegistrationRequests(makeRequest("POST", { action: "approve", requestId }), {}, { payload: { sub: "admin-user" } }, options);
    assert.deepEqual(approved.body, { status: "approved", emailQueued: true });
    assert.deepEqual((await store.get("users/member-123")).data, {
        name: "Accepted Person", email: "accepted@example.test", role: "user", tags: []
    });
    assert.equal((await store.get(`registrationRequests/${requestId}`)).data.notificationEmailStatus, "queued");
    assert.equal(mails[0].decision, "approved");
    const secondDecision = await handleRegistrationRequests(makeRequest("POST", { action: "approve", requestId }), {}, { payload: { sub: "admin-user" } }, options);
    assert.equal(secondDecision.status, 409);
    assert.equal(mails.length, 1);
    assert.equal(request.body.status, "pending");
});

test("rejection preserves the Firebase identity, sends a neutral notice, and supports failed-email retry", async () => {
    const store = createStore({ "users/admin-user": { role: "admin" } });
    await handleRegistrationRequests(makeRequest("POST", { action: "submit", name: "Rejected Person" }), {}, {
        payload: { sub: "member-456", email: "rejected@example.test" }
    }, dependencies(store));
    const listed = await handleRegistrationRequests(makeRequest("GET"), {}, { payload: { sub: "admin-user" } }, dependencies(store));
    const requestId = listed.body.requests[0].id;
    let attempts = 0;
    const options = {
        getStore: () => store,
        sendDecisionEmail: async details => {
            attempts += 1;
            assert.equal(details.decision, "rejected");
            return attempts > 1;
        }
    };
    const rejected = await handleRegistrationRequests(makeRequest("POST", { action: "reject", requestId }), {}, { payload: { sub: "admin-user" } }, options);
    assert.equal(rejected.body.status, "rejected");
    assert.equal(rejected.body.emailQueued, false);
    assert.equal(await store.get("users/member-456"), null);
    assert.equal((await store.get(`registrationRequests/${requestId}`)).data.status, "rejected");
    const retried = await handleRegistrationRequests(makeRequest("POST", { action: "retryEmail", requestId }), {}, { payload: { sub: "admin-user" } }, options);
    assert.deepEqual(retried.body, { status: "rejected", emailQueued: true });
    assert.equal(attempts, 2);
    const duplicateRetry = await handleRegistrationRequests(makeRequest("POST", { action: "retryEmail", requestId }), {}, { payload: { sub: "admin-user" } }, options);
    assert.equal(duplicateRetry.body.duplicate, true);
    assert.equal(attempts, 2);
});

test("simultaneous approve and reject decisions cannot both win", async () => {
    const store = createStore({ "users/admin-a": { role: "admin" }, "users/admin-b": { role: "admin" } });
    await handleRegistrationRequests(makeRequest("POST", { action: "submit", name: "Race Person" }), {}, {
        payload: { sub: "member-race", email: "race@example.test" }
    }, dependencies(store));
    const listed = await handleRegistrationRequests(makeRequest("GET"), {}, { payload: { sub: "admin-a" } }, dependencies(store));
    const requestId = listed.body.requests[0].id;
    const [approved, rejected] = await Promise.all([
        handleRegistrationRequests(makeRequest("POST", { action: "approve", requestId }), {}, { payload: { sub: "admin-a" } }, dependencies(store)),
        handleRegistrationRequests(makeRequest("POST", { action: "reject", requestId }), {}, { payload: { sub: "admin-b" } }, dependencies(store))
    ]);
    assert.equal([approved.status, rejected.status].filter(status => status === 200).length, 1);
    assert.equal([approved.status, rejected.status].filter(status => status === 409).length, 1);
    const profile = await store.get("users/member-race");
    assert.equal(Boolean(profile), (await store.get(`registrationRequests/${requestId}`)).data.status === "approved");
});

test("approval is blocked without creating a profile if the Firebase account was deleted or disabled", async () => {
    const store = createStore({ "users/admin-user": { role: "admin" } });
    await handleRegistrationRequests(makeRequest("POST", { action: "submit", name: "Stale Person" }), {}, {
        payload: { sub: "member-stale", email: "stale@example.test" }
    }, dependencies(store));
    const listed = await handleRegistrationRequests(makeRequest("GET"), {}, { payload: { sub: "admin-user" } }, dependencies(store));
    const result = await handleRegistrationRequests(makeRequest("POST", { action: "approve", requestId: listed.body.requests[0].id }), {}, {
        payload: { sub: "admin-user" }
    }, {
        ...dependencies(store),
        verifyFirebaseAccount: async () => false
    });
    assert.equal(result.status, 409);
    assert.equal(await store.get("users/member-stale"), null);
    assert.equal((await store.get(`registrationRequests/${listed.body.requests[0].id}`)).data.status, "pending");
});

test("an administrator who loses the role before the transaction commits cannot decide a registration", async () => {
    const store = createStore({ "users/admin-user": { role: "admin" } });
    await handleRegistrationRequests(makeRequest("POST", { action: "submit", name: "Race Person" }), {}, {
        payload: { sub: "member-role-race", email: "role-race@example.test" }
    }, dependencies(store));
    const listed = await handleRegistrationRequests(makeRequest("GET"), {}, { payload: { sub: "admin-user" } }, dependencies(store));
    const requestId = listed.body.requests[0].id;
    store.setBeforeNextApply(async () => store.put("users/admin-user", { role: "user" }));
    let emailCalls = 0;
    const result = await handleRegistrationRequests(makeRequest("POST", { action: "approve", requestId }), {}, {
        payload: { sub: "admin-user" }
    }, { ...dependencies(store), sendDecisionEmail: async () => { emailCalls += 1; return true; } });
    assert.equal(result.status, 409);
    assert.equal(await store.get("users/member-role-race"), null);
    assert.equal((await store.get(`registrationRequests/${requestId}`)).data.status, "pending");
    assert.equal(emailCalls, 0);
});