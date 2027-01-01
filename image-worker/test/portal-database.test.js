import assert from "node:assert/strict";
import test from "node:test";
import { handlePortalDatabase } from "../src/index.js";

function createStore(initialDocuments = {}, { conflict = false } = {}) {
    const documents = new Map(Object.entries(initialDocuments));
    const writes = [];
    const receipts = new Map();
    return {
        documents,
        writes,
        async getMutationReceipt(ownerUid, requestId) {
            return receipts.get(`${ownerUid}:${requestId}`) || null;
        },
        async get(path) {
            return documents.get(path) || null;
        },
        async query(collectionPath, { filters = [], limit = 5000, knownCollectionRevision = null } = {}) {
            if (collectionPath === "blogs" && knownCollectionRevision === 4) {
                return { notModified: true, collectionRevision: 4 };
            }
            const matches = [...documents.values()]
                .filter(document => document.collectionPath === collectionPath)
                .filter(document => filters.every(filter => filter.op === "==" && document.data[filter.field] === filter.value));
            return {
                documents: matches.slice(0, limit),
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
        },
        async applyIdempotentWrites(ownerUid, requestId, requestHash, expectedDocuments, expectedCollections, batch) {
            const key = `${ownerUid}:${requestId}`;
            const existingHash = receipts.get(key);
            if (existingHash) return existingHash === requestHash ? "duplicate" : "conflict";
            const committed = await this.applyWrites(expectedDocuments, expectedCollections, batch);
            if (!committed) return "conflict";
            receipts.set(key, requestHash);
            return "committed";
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
const admin = { payload: { sub: "admin-1", email: "admin@example.com" } };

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

test("database endpoint confirms unchanged public blog lists without returning post data", async () => {
    const store = createStore({
        "blogs/post-1": {
            path: "blogs/post-1",
            collectionPath: "blogs",
            id: "post-1",
            data: { title: "News", createdAt: "2026-12-01T10:00:00.000Z" },
            revision: 1
        }
    });
    const response = await handlePortalDatabase(request({
        action: "query",
        collectionPath: "blogs",
        filters: [],
        orderBy: [{ field: "createdAt", direction: "desc" }],
        knownCollectionRevision: 4
    }), {}, member, () => store);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { notModified: true, collectionRevision: 4 });
});

test("database endpoint allows guest renames and deletes guest profiles without deleting booking history", async () => {
    const guestId = "guest_12345678-1234-1234-1234-123456789abc";
    const guestPath = `cashGuests/${guestId}`;
    const guestData = {
        name: "Alter Name",
        createdAt: "2026-01-01T00:00:00.000Z",
        createdBy: admin.payload.sub,
        createdByName: "Admin"
    };
    const store = createStore({
        "users/admin-1": { path: "users/admin-1", collectionPath: "users", id: "admin-1", data: { role: "admin" }, revision: 1 },
        [guestPath]: { path: guestPath, collectionPath: "cashGuests", id: guestId, data: guestData, revision: 1 }
    });

    const renamed = await handlePortalDatabase(request({
        action: "write",
        write: { type: "update", path: guestPath, data: { ...guestData, name: "Neuer Name" } }
    }), {}, admin, () => store);
    assert.equal(renamed.status, 200);
    assert.equal(store.documents.get(guestPath).data.name, "Neuer Name");

    const deleted = await handlePortalDatabase(request({
        action: "write",
        write: { type: "delete", path: guestPath }
    }), {}, admin, () => store);
    assert.equal(deleted.status, 200);
    assert.equal(store.documents.has(guestPath), false);

    const bookedStore = createStore({
        "users/admin-1": { path: "users/admin-1", collectionPath: "users", id: "admin-1", data: { role: "admin" }, revision: 1 },
        [guestPath]: { path: guestPath, collectionPath: "cashGuests", id: guestId, data: { ...guestData, linkingTo: "member-2" }, revision: 1 },
        "drinkEntries/entry-1": { path: "drinkEntries/entry-1", collectionPath: "drinkEntries", id: "entry-1", data: { userId: guestId, invitationId: "festival-2024" }, revision: 1 }
    });
    const deletedWithHistory = await handlePortalDatabase(request({
        action: "write",
        write: { type: "delete", path: guestPath }
    }), {}, admin, () => bookedStore);
    assert.equal(deletedWithHistory.status, 200);
    assert.equal(bookedStore.documents.has(guestPath), false);
    assert.equal(bookedStore.documents.has("drinkEntries/entry-1"), true);
});

test("database endpoint allows rename and deletion of legacy auto-ID cash guests", async () => {
    const guestId = "abcdef0123456789abcd";
    const guestPath = `cashGuests/${guestId}`;
    const guestData = {
        name: "Alter Gast",
        createdAt: "2026-01-01T00:00:00.000Z",
        createdBy: admin.payload.sub,
        createdByName: "Admin"
    };
    const store = createStore({
        "users/admin-1": { path: "users/admin-1", collectionPath: "users", id: "admin-1", data: { role: "admin" }, revision: 1 },
        [guestPath]: { path: guestPath, collectionPath: "cashGuests", id: guestId, data: guestData, revision: 1 }
    });

    const renamed = await handlePortalDatabase(request({
        action: "write",
        write: { type: "update", path: guestPath, data: { ...guestData, name: "Neuer Name" } }
    }), {}, admin, () => store);
    assert.equal(renamed.status, 200);

    const deleted = await handlePortalDatabase(request({
        action: "write",
        write: { type: "delete", path: guestPath }
    }), {}, admin, () => store);
    assert.equal(deleted.status, 200);
    assert.equal(store.documents.has(guestPath), false);

    const bookedStore = createStore({
        "users/admin-1": { path: "users/admin-1", collectionPath: "users", id: "admin-1", data: { role: "admin" }, revision: 1 },
        [guestPath]: { path: guestPath, collectionPath: "cashGuests", id: guestId, data: guestData, revision: 1 },
        "drinkEntries/entry-1": { path: "drinkEntries/entry-1", collectionPath: "drinkEntries", id: "entry-1", data: { userId: guestId }, revision: 1 }
    });
    const deletedWithHistory = await handlePortalDatabase(request({
        action: "write",
        write: { type: "delete", path: guestPath }
    }), {}, admin, () => bookedStore);
    assert.equal(deletedWithHistory.status, 200);
    assert.equal(bookedStore.documents.has(guestPath), false);
    assert.equal(bookedStore.documents.has("drinkEntries/entry-1"), true);
});

test("database endpoint hides private fields on other users' profiles", async () => {
    const otherProfile = {
        path: "users/another-member",
        collectionPath: "users",
        id: "another-member",
        data: {
            name: "Another Member",
            email: "member@example.com",
            role: "user",
            tags: ["volunteers"],
            photoURL: "https://example.com/avatar.png",
            socialLinks: { github: "https://github.com/member" },
            avatarConfig: {
                skinTone: "warm",
                hairColor: "brown",
                hairstyle: "curly",
                outfitColor: "forest",
                backgroundColor: "sunset",
                accessory: "glasses"
            },
            pushTokens: ["private-token"],
            pushDevices: {
                "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa": {
                    installationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                    token: "private-device-token",
                    enabled: true,
                    registered: true
                }
            },
            fcmTokens: ["private-fcm-token"],
            notificationPreferences: { newsletter: true },
            pushPreferences: { pushEnabled: true },
            assistantChatContextEnabled: true
        },
        revision: 1
    };
    const store = createStore({
        "users/member-1": { path: "users/member-1", collectionPath: "users", id: "member-1", data: { role: "user", pushTokens: ["own-token"] }, revision: 1 },
        [otherProfile.path]: otherProfile
    });

    const response = await handlePortalDatabase(request({ action: "get", path: otherProfile.path }), {}, member, () => store);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).document.data, {
        name: "Another Member",
        email: "member@example.com",
        role: "user",
        tags: ["volunteers"],
        photoURL: "https://example.com/avatar.png",
        socialLinks: { github: "https://github.com/member" },
        avatarConfig: {
            skinTone: "warm",
            hairColor: "brown",
            hairstyle: "curly",
            outfitColor: "forest",
            backgroundColor: "sunset",
            accessory: "glasses"
        }
    });

    const ownProfile = await handlePortalDatabase(request({ action: "get", path: "users/member-1" }), {}, member, () => store);
    assert.deepEqual((await ownProfile.json()).document.data, { role: "user", pushTokens: ["own-token"] });
});

test("database endpoint preserves full profile reads for admins", async () => {
    const privateProfile = {
        path: "users/another-member",
        collectionPath: "users",
        id: "another-member",
        data: { role: "user", pushTokens: ["private-token"], notificationPreferences: { newsletter: true } },
        revision: 1
    };
    const store = createStore({
        "users/admin-1": { path: "users/admin-1", collectionPath: "users", id: "admin-1", data: { role: "admin" }, revision: 1 },
        [privateProfile.path]: privateProfile
    });
    const response = await handlePortalDatabase(request({ action: "get", path: privateProfile.path }), {}, {
        payload: { sub: "admin-1", email: "admin@example.com" }
    }, () => store);

    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).document.data, privateProfile.data);
});

test("database endpoint rejects user queries against private profile fields", async () => {
    const store = createStore({
        "users/member-1": { path: "users/member-1", collectionPath: "users", id: "member-1", data: { role: "user" }, revision: 1 },
        "users/another-member": {
            path: "users/another-member",
            collectionPath: "users",
            id: "another-member",
            data: { role: "user", name: "Another Member", pushPreferences: { pushEnabled: true } },
            revision: 1
        }
    });

    const privateFilter = await handlePortalDatabase(request({
        action: "query",
        collectionPath: "users",
        filters: [{ field: "pushPreferences.pushEnabled", op: "==", value: true }]
    }), {}, member, () => store);
    assert.equal(privateFilter.status, 403);

    const privateOrder = await handlePortalDatabase(request({
        action: "query",
        collectionPath: "users",
        orderBy: [{ field: "pushTokens", direction: "asc" }]
    }), {}, member, () => store);
    assert.equal(privateOrder.status, 403);

    const privateDeviceFilter = await handlePortalDatabase(request({
        action: "query",
        collectionPath: "users",
        filters: [{ field: "pushDevices.aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.token", op: "==", value: "private-device-token" }]
    }), {}, member, () => store);
    assert.equal(privateDeviceFilter.status, 403);

    const publicQuery = await handlePortalDatabase(request({
        action: "query",
        collectionPath: "users",
        filters: [{ field: "role", op: "==", value: "user" }]
    }), {}, member, () => store);
    assert.equal(publicQuery.status, 200);
    assert.deepEqual((await publicQuery.json()).documents[1].data, { role: "user", name: "Another Member" });
});

test("registration requests and owner mappings are private even through generic database access", async () => {
    const requestId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const store = createStore({
        "users/member-1": { path: "users/member-1", collectionPath: "users", id: "member-1", data: { role: "user" }, revision: 1 },
        "users/admin-1": { path: "users/admin-1", collectionPath: "users", id: "admin-1", data: { role: "admin" }, revision: 1 },
        [`registrationRequests/${requestId}`]: {
            path: `registrationRequests/${requestId}`,
            collectionPath: "registrationRequests",
            id: requestId,
            data: { uid: "firebase-private-user-id", email: "private@example.test", status: "pending" },
            revision: 1
        },
        "registrationRequestOwners/firebase-private-user-id": {
            path: "registrationRequestOwners/firebase-private-user-id",
            collectionPath: "registrationRequestOwners",
            id: "firebase-private-user-id",
            data: { requestId },
            revision: 1
        }
    });

    for (const actor of [member, { payload: { sub: "admin-1", email: "admin@example.test" } }]) {
        for (const path of [`registrationRequests/${requestId}`, "registrationRequestOwners/firebase-private-user-id"]) {
            const response = await handlePortalDatabase(request({ action: "get", path }), {}, actor, () => store);
            assert.equal(response.status, 403);
        }
        for (const collectionPath of ["registrationRequests", "registrationRequestOwners"]) {
            const response = await handlePortalDatabase(request({ action: "query", collectionPath }), {}, actor, () => store);
            assert.equal(response.status, 403);
        }
    }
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

test("database endpoint applies retried offline writes once and rejects reused request IDs", async () => {
    const store = createStore({
        "users/member-1": {
            path: "users/member-1",
            collectionPath: "users",
            id: "member-1",
            data: { role: "user", name: "Before" },
            revision: 1
        }
    });
    const mutation = {
        action: "write",
        requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        write: { type: "update", path: "users/member-1", data: { name: "After" } }
    };

    const first = await handlePortalDatabase(request(mutation), {}, member, () => store);
    const retry = await handlePortalDatabase(request(mutation), {}, member, () => store);
    const reusedId = await handlePortalDatabase(request({
        ...mutation,
        write: { type: "update", path: "users/member-1", data: { name: "Different" } }
    }), {}, member, () => store);

    assert.equal(first.status, 200);
    const firstResult = await first.clone().json();
    assert.equal(firstResult.committed, true);
    assert.equal(firstResult.operationId, mutation.requestId);
    assert.equal(firstResult.status, "committed");
    assert.ok(Number.isFinite(Date.parse(firstResult.committedAt)));
    assert.equal(retry.status, 200);
    const retryResult = await retry.json();
    assert.equal(retryResult.duplicate, true);
    assert.equal(retryResult.committed, true);
    assert.equal(retryResult.operationId, mutation.requestId);
    assert.equal(retryResult.status, "duplicate");
    assert.equal(reusedId.status, 409);
    assert.equal(store.writes.length, 1);
});

test("database endpoint filters support-ticket queries by owner while admins can list all tickets", async () => {
    const ticketData = ownerUid => ({ ownerUid, subject: "Support", status: "open" });
    const store = createStore({
        "users/member-1": { path: "users/member-1", collectionPath: "users", id: "member-1", data: { role: "user" }, revision: 1 },
        "users/admin-1": { path: "users/admin-1", collectionPath: "users", id: "admin-1", data: { role: "admin" }, revision: 1 },
        "supportTickets/ticket-1": { path: "supportTickets/ticket-1", collectionPath: "supportTickets", id: "ticket-1", data: ticketData("member-1"), revision: 1 },
        "supportTickets/ticket-2": { path: "supportTickets/ticket-2", collectionPath: "supportTickets", id: "ticket-2", data: ticketData("another-member"), revision: 1 }
    });

    const unfilteredMemberQuery = await handlePortalDatabase(request({
        action: "query",
        collectionPath: "supportTickets"
    }), {}, member, () => store);
    assert.equal(unfilteredMemberQuery.status, 403);

    const ownTickets = await handlePortalDatabase(request({
        action: "query",
        collectionPath: "supportTickets",
        filters: [{ field: "ownerUid", op: "==", value: "member-1" }]
    }), {}, member, () => store);
    assert.equal(ownTickets.status, 200);
    assert.deepEqual((await ownTickets.json()).documents.map(document => document.id), ["ticket-1"]);

    const adminTickets = await handlePortalDatabase(request({
        action: "query",
        collectionPath: "supportTickets"
    }), {}, admin, () => store);
    assert.equal(adminTickets.status, 200);
    assert.equal((await adminTickets.json()).documents.length, 2);
});

test("database endpoint identifies a missing offline mutation migration", async () => {
    const store = createStore();
    store.getMutationReceipt = async () => {
        throw Object.assign(new Error('relation "portal_mutation_receipts" does not exist'), { code: "42P01" });
    };

    const response = await handlePortalDatabase(request({
        action: "write",
        requestId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        write: { type: "set", path: "users/member-1", data: { name: "Member" } }
    }), {}, member, () => store);

    assert.equal(response.status, 412);
    assert.match((await response.json()).error, /0007_offline_mutation_receipts\.sql/);
});