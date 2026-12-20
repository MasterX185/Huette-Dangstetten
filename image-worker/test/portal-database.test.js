import assert from "node:assert/strict";
import test from "node:test";
import { handlePortalDatabase } from "../src/index.js";

function createStore(initialDocuments = {}, { conflict = false } = {}) {
    const documents = new Map(Object.entries(initialDocuments));
    const writes = [];
    return {
        documents,
        writes,
        async get(path) {
            return documents.get(path) || null;
        },
        async query(collectionPath) {
            return {
                documents: [...documents.values()].filter(document => document.collectionPath === collectionPath),
                collectionRevision: 4
            };
        },
        async getCollectionRevision() {
            return 4;
        },
        async applyWrites(expectedDocuments, expectedCollections, batch) {
            writes.push({ expectedDocuments, expectedCollections, batch });
            if (conflict) return false;
            for (const write of batch) {
                if (write.type === "delete") documents.delete(write.path);
                else {
                    const previous = documents.get(write.path);
                    const [collectionPath, id] = [write.path.slice(0, write.path.lastIndexOf("/")), write.path.slice(write.path.lastIndexOf("/") + 1)];
                    documents.set(write.path, {
                        path: write.path,
                        collectionPath,
                        id,
                        data: write.data,
                        revision: (previous?.revision || 0) + 1
                    });
                }
            }
            return true;
        }
    };
}

function request(body) {
    return new Request("https://worker.example/database", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    });
}

const member = { payload: { sub: "member-1", email: "member@example.com" } };

test("database endpoint denies private reads and returns allowed documents", async () => {
    const store = createStore({
        "users/member-1": { path: "users/member-1", collectionPath: "users", id: "member-1", data: { role: "user" }, revision: 1 },
        "cashGuests/guest_1": { path: "cashGuests/guest_1", collectionPath: "cashGuests", id: "guest_1", data: { name: "Private" }, revision: 1 }
    });

    const allowed = await handlePortalDatabase(request({ action: "get", path: "users/member-1" }), {}, member, () => store);
    assert.equal(allowed.status, 200);
    assert.deepEqual((await allowed.json()).document.data, { role: "user" });

    const denied = await handlePortalDatabase(request({ action: "get", path: "cashGuests/guest_1" }), {}, member, () => store);
    assert.equal(denied.status, 403);
    const missingPrivate = await handlePortalDatabase(request({ action: "get", path: "cashGuests/missing" }), {}, member, () => store);
    assert.equal(missingPrivate.status, 403);
});

test("database endpoint rejects profile role escalation and commits safe updates", async () => {
    const store = createStore({
        "users/member-1": { path: "users/member-1", collectionPath: "users", id: "member-1", data: { role: "user", notificationPreferences: {} }, revision: 1 }
    });
    const denied = await handlePortalDatabase(request({
        action: "write",
        write: { type: "update", path: "users/member-1", data: { role: "admin" } }
    }), {}, member, () => store);
    assert.equal(denied.status, 403);
    assert.equal(store.writes.length, 0);

    const accepted = await handlePortalDatabase(request({
        action: "write",
        write: { type: "update", path: "users/member-1", data: { notificationPreferences: { email: true } } }
    }), {}, member, () => store);
    assert.equal(accepted.status, 200);
    assert.deepEqual(store.writes[0].batch[0].data, { role: "user", notificationPreferences: { email: true } });
});

test("database endpoint reports transaction conflicts without committing", async () => {
    const store = createStore({
        "users/member-1": { path: "users/member-1", collectionPath: "users", id: "member-1", data: { role: "user", notificationPreferences: {} }, revision: 1 }
    }, { conflict: true });
    const response = await handlePortalDatabase(request({
        action: "transaction",
        readVersions: [{ path: "users/member-1", revision: 1 }],
        collectionVersions: [{ path: "users", revision: 4 }],
        writes: [{ type: "update", path: "users/member-1", data: { notificationPreferences: { email: true } } }]
    }), {}, member, () => store);

    assert.equal(response.status, 409);
    assert.equal(store.writes.length, 1);
});

test("database endpoint includes the admin profile in the authorization compare-and-swap", async () => {
    const admin = { payload: { sub: "admin-1", email: "admin@example.com" } };
    const store = createStore({
        "users/admin-1": { path: "users/admin-1", collectionPath: "users", id: "admin-1", data: { role: "admin" }, revision: 5 }
    });
    const response = await handlePortalDatabase(request({
        action: "write",
        write: { type: "set", path: "drinks/drink-1", data: { name: "Drink", priceCents: 100, active: true } }
    }), {}, admin, () => store);

    assert.equal(response.status, 200);
    assert.ok(store.writes[0].expectedDocuments.some(expected => expected.path === "users/admin-1" && expected.revision === 5));
});