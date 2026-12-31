import assert from "node:assert/strict";
import test from "node:test";
import { createPortalStore, documentPathParts, normalizeCollectionPath } from "../src/portal-store.js";

test("parses root and nested Firestore document paths", () => {
    assert.deepEqual(documentPathParts("users/user-1"), {
        collectionPath: "users",
        documentId: "user-1"
    });
    assert.deepEqual(documentPathParts("blogs/post-1/comments/comment-1"), {
        collectionPath: "blogs/post-1/comments",
        documentId: "comment-1"
    });
});

test("rejects malformed document and collection paths", () => {
    for (const path of ["", "/users/user-1", "users/", "users", "users//user-1", "users/../private"]) {
        assert.throws(() => documentPathParts(path), TypeError);
    }
    for (const path of ["", "/users", "users/", "users/user-1/comments/user-2", "users//comments"]) {
        assert.throws(() => normalizeCollectionPath(path), TypeError);
    }
});

test("validates document data and collection limits before querying", async () => {
    const calls = [];
    const store = createPortalStore({ DATABASE_URL: "postgres://example" }, () => ({
        query: async (...args) => {
            calls.push(args);
            return [];
        }
    }));

    await assert.rejects(() => store.put("users/user-1", []), TypeError);
    await assert.rejects(() => store.list("users", 0), RangeError);
    await assert.rejects(() => store.list("users", 5001), RangeError);
    assert.equal(calls.length, 0);
});

test("uses parameterized SQL for reads, writes, collection queries, and deletes", async () => {
    const calls = [];
    const inserted = {
        document_path: "users/user-1",
        collection_path: "users",
        document_id: "user-1",
        data: { name: "Member" },
        revision: "1",
        updated_at: "2026-01-01T00:00:00Z"
    };
    const store = createPortalStore({ DATABASE_URL: "postgres://example" }, () => ({
        query: async (statement, parameters) => {
            calls.push({ statement, parameters });
            return statement.startsWith("INSERT") ? [inserted] : [];
        }
    }));

    const saved = await store.put("users/user-1", { name: "Member" });
    assert.deepEqual(saved, {
        path: "users/user-1",
        collectionPath: "users",
        id: "user-1",
        data: { name: "Member" },
        revision: 1,
        updatedAt: "2026-01-01T00:00:00Z"
    });
    await store.get("users/user-1");
    await store.list("users", 25);
    assert.equal(await store.delete("users/user-1"), false);

    assert.equal(calls.length, 4);
    assert.ok(calls.every(call => !call.statement.includes("user-1")));
    assert.deepEqual(calls[0].parameters, ["users/user-1", "users", "user-1", JSON.stringify({ name: "Member" })]);
    assert.deepEqual(calls[2].parameters, ["users", 25]);
});

test("lists nested subcollection documents through validated parameterized paths", async () => {
    const calls = [];
    const nestedDocument = {
        document_path: "blogs/post-1/comments/comment-1",
        collection_path: "blogs/post-1/comments",
        document_id: "comment-1",
        data: { text: "A comment" },
        revision: "2"
    };
    const store = createPortalStore({ DATABASE_URL: "postgres://example" }, () => ({
        query: async (statement, parameters) => {
            calls.push({ statement, parameters });
            return [nestedDocument];
        }
    }));

    const documents = await store.listSubcollectionDocuments("blogs", "comments", 25);
    assert.deepEqual(documents.map(document => document.path), [nestedDocument.document_path]);
    assert.match(calls[0].statement, /collection_path LIKE \$1/);
    assert.match(calls[0].statement, /array_length\(string_to_array\(collection_path/);
    assert.deepEqual(calls[0].parameters, ["blogs/%/comments", "blogs", "comments", 25]);
    await assert.rejects(() => store.listSubcollectionDocuments("blogs/comments", "reactions"), TypeError);
    await assert.rejects(() => store.listSubcollectionDocuments("blogs", "comments", 5001), RangeError);
    assert.equal(calls.length, 1);
});

test("admin chat history queries use bounded descending keyset pagination", async () => {
    const calls = [];
    const row = {
        document_path: "chats/global/messages/message-1",
        collection_path: "chats/global/messages",
        document_id: "message-1",
        data: { text: "hello", createdAt: "2026-12-01T10:00:00.000Z" },
        revision: "1"
    };
    const store = createPortalStore({ DATABASE_URL: "postgres://example" }, () => ({
        query: async (statement, parameters) => {
            calls.push({ statement, parameters });
            return [row];
        }
    }));

    const messages = await store.queryChatMessages("global", {
        limit: 26,
        cursor: { id: "message-2", createdAt: "2026-12-01T11:00:00.000Z" }
    });
    assert.equal(messages[0].path, row.document_path);
    assert.match(calls[0].statement, /collection_path LIKE 'chats\/%\/messages'/);
    assert.match(calls[0].statement, /ORDER BY COALESCE\(data->>'createdAt', data->>'timestamp'/);
    assert.match(calls[0].statement, /document_id\) < \(\$2::timestamptz, \$3::text\)/);
    assert.deepEqual(calls[0].parameters, ["chats/global/messages", "2026-12-01T11:00:00.000Z", "message-2", 26]);
    await assert.rejects(store.queryChatMessages("../private"), /Chatverlaufsabfrage/);
    await assert.rejects(store.queryChatMessages("global", { limit: 102 }), /Chatverlaufsabfrage/);
    assert.equal(calls.length, 1);
});

test("chat history queries keep a slash in a room ID inside one Neon path segment", async () => {
    const calls = [];
    const store = createPortalStore({ DATABASE_URL: "postgres://example" }, () => ({
        query: async (statement, parameters) => {
            calls.push({ statement, parameters });
            return [];
        }
    }));

    await store.query("chats/tag_Helfer%2FSchicht 1/messages", {
        orderBy: [{ field: "createdAt", direction: "desc" }],
        limit: 50
    });

    const messageQuery = calls.find(call => call.statement.includes("ORDER BY COALESCE(data->>'createdAt'"));
    assert.deepEqual(messageQuery.parameters, ["chats/tag_Helfer%2FSchicht 1/messages", null, "", 50]);
});

test("chat room queries use SQL-side keyset pagination and can return unchanged collection revisions", async () => {
    const calls = [];
    const row = {
        document_path: "chats/dm_a@example.com_b@example.com/messages/message-1",
        collection_path: "chats/dm_a@example.com_b@example.com/messages",
        document_id: "message-1",
        data: { text: "hello", createdAt: "2026-12-01T10:00:00.000Z" },
        revision: "1"
    };
    const store = createPortalStore({ DATABASE_URL: "postgres://example" }, () => ({
        query: async (statement, parameters) => {
            calls.push({ statement, parameters });
            if (statement.includes("FROM portal_collection_versions")) return [{ revision: "7" }];
            return [row];
        }
    }));

    const page = await store.query("chats/dm_a@example.com_b@example.com/messages", {
        orderBy: [{ field: "createdAt", direction: "desc" }], limit: 50
    });
    assert.equal(page.collectionRevision, 7);
    assert.equal(page.documents[0].id, "message-1");
    const messageQuery = calls.find(call => call.statement.includes("ORDER BY COALESCE(data->>'createdAt'"));
    assert.ok(messageQuery);
    assert.match(messageQuery.statement, /document_id DESC LIMIT \$4/);
    assert.deepEqual(messageQuery.parameters, ["chats/dm_a@example.com_b@example.com/messages", null, "", 50]);

    calls.length = 0;
    const unchanged = await store.query("chats/dm_a@example.com_b@example.com/messages", {
        orderBy: [{ field: "createdAt", direction: "desc" }], limit: 50, knownCollectionRevision: 7
    });
    assert.deepEqual(unchanged, { notModified: true, collectionRevision: 7 });
    assert.equal(calls.length, 1);
    assert.match(calls[0].statement, /FROM portal_collection_versions/);
});

test("public blog queries use collection revisions and gallery pages are bounded in SQL", async () => {
    const calls = [];
    const blogRow = {
        document_path: "blogs/post-1",
        collection_path: "blogs",
        document_id: "post-1",
        data: { title: "News", createdAt: "2026-12-01T10:00:00.000Z" },
        revision: "1"
    };
    const galleryRow = {
        document_path: "galleryPhotos/photo-1",
        collection_path: "galleryPhotos",
        document_id: "photo-1",
        data: { createdAt: "2026-12-01T10:00:00.000Z", uploadStatus: "ready" },
        revision: "1"
    };
    const store = createPortalStore({ DATABASE_URL: "postgres://example" }, () => ({
        query: async (statement, parameters) => {
            calls.push({ statement, parameters });
            if (statement.includes("FROM portal_collection_versions")) return [{ revision: "9" }];
            if (statement.includes("ORDER BY document_id ASC LIMIT $2")) return [blogRow];
            return [galleryRow];
        }
    }));

    const blogs = await store.query("blogs", { orderBy: [{ field: "createdAt", direction: "desc" }], limit: 50 });
    assert.equal(blogs.collectionRevision, 9);
    assert.equal(blogs.documents[0].id, "post-1");
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].parameters, ["blogs", 5000]);

    calls.length = 0;
    const unchangedBlogs = await store.query("blogs", {
        orderBy: [{ field: "createdAt", direction: "desc" }], limit: 50, knownCollectionRevision: 9
    });
    assert.deepEqual(unchangedBlogs, { notModified: true, collectionRevision: 9 });
    assert.equal(calls.length, 1);

    calls.length = 0;
    const gallery = await store.query("galleryPhotos", {
        orderBy: [{ field: "createdAt", direction: "desc" }], limit: 30
    });
    assert.equal(gallery.documents[0].id, "photo-1");
    assert.equal(calls.length, 1);
    assert.match(calls[0].statement, /ORDER BY data->>'createdAt' DESC, document_id ASC LIMIT \$4/);
    assert.deepEqual(calls[0].parameters, ["galleryPhotos", null, "", 30]);
});

test("requires a worker DATABASE_URL", () => {
    assert.throws(() => createPortalStore({}), /DATABASE_URL/);
});

test("filters, orders, paginates, and returns a collection revision", async () => {
    const calls = [];
    const documents = [
        { document_path: "messages/1", collection_path: "messages", document_id: "1", data: { createdAt: "2026-01-01T00:00:00.000Z", tags: ["chat"] }, revision: "1" },
        { document_path: "messages/2", collection_path: "messages", document_id: "2", data: { createdAt: "2026-02-01T00:00:00.000Z", tags: ["chat", "important"] }, revision: "2" },
        { document_path: "messages/3", collection_path: "messages", document_id: "3", data: { createdAt: "2026-03-01T00:00:00.000Z", tags: ["other"] }, revision: "3" }
    ];
    const store = createPortalStore({ DATABASE_URL: "postgres://example" }, () => ({
        query: async (statement, parameters) => {
            calls.push({ statement, parameters });
            if (statement.includes("FROM portal_documents")) return documents;
            return [{ revision: "7" }];
        }
    }));

    const firstPage = await store.query("messages", {
        filters: [{ field: "tags", op: "array-contains", value: "chat" }],
        orderBy: [{ field: "createdAt", direction: "desc" }],
        limit: 1
    });
    assert.deepEqual(firstPage.documents.map(document => document.id), ["2"]);
    assert.equal(firstPage.collectionRevision, 7);

    const secondPage = await store.query("messages", {
        filters: [{ field: "tags", op: "array-contains", value: "chat" }],
        orderBy: [{ field: "createdAt", direction: "desc" }],
        limit: 1,
        cursor: { path: "messages/2", id: "2", data: documents[1].data }
    });
    assert.deepEqual(secondPage.documents.map(document => document.id), ["1"]);
    assert.equal(calls.length, 4);
});

test("filters and paginates guest booking history in SQL beyond the collection scan limit", async () => {
    const calls = [];
    const matchingEntry = {
        document_path: "drinkEntries/entry-9000",
        collection_path: "drinkEntries",
        document_id: "entry-9000",
        data: { userId: "guest_12345678-1234-1234-1234-123456789abc" },
        revision: "1"
    };
    const store = createPortalStore({ DATABASE_URL: "postgres://example" }, () => ({
        query: async (statement, parameters) => {
            calls.push({ statement, parameters });
            if (statement.includes("FROM portal_documents")) return [matchingEntry];
            return [{ revision: "12" }];
        }
    }));

    const result = await store.query("drinkEntries", {
        filters: [{ field: "userId", op: "==", value: matchingEntry.data.userId }],
        limit: 200,
        cursor: { path: "drinkEntries/entry-4000", id: "entry-4000", data: {} }
    });

    assert.deepEqual(result.documents.map(document => document.id), ["entry-9000"]);
    const entryQuery = calls.find(call => call.statement.includes("FROM portal_documents"));
    assert.match(entryQuery.statement, /data\s*@>\s*jsonb_build_object\('userId'/);
    assert.deepEqual(entryQuery.parameters, ["drinkEntries", matchingEntry.data.userId, "entry-4000", 200]);
    assert.ok(calls.indexOf(entryQuery) > calls.findIndex(call => call.statement.includes("portal_collection_versions")));
    assert.equal(result.collectionRevision, 12);
});

test("applies optimistic writes atomically with JSON document data", async () => {
    let call;
    const store = createPortalStore({ DATABASE_URL: "postgres://example" }, () => ({
        query: async (statement, parameters) => {
            call = { statement, parameters };
            return [{ committed: true }];
        }
    }));

    assert.equal(await store.applyWrites(
        [{ path: "users/user-1", revision: 3 }],
        [{ path: "users", revision: 9 }],
        [{ type: "update", path: "users/user-1", data: { role: "user" } }]
    ), true);
    assert.match(call.statement, /portal_apply_document_writes/);
    assert.deepEqual(JSON.parse(call.parameters[0]), [{ path: "users/user-1", revision: 3 }]);
    assert.deepEqual(JSON.parse(call.parameters[2]), [{ type: "update", path: "users/user-1", data: { role: "user" } }]);
});

test("stores idempotency receipts with the authenticated owner and write hash", async () => {
    const calls = [];
    const hash = "a".repeat(64);
    const store = createPortalStore({ DATABASE_URL: "postgres://example" }, () => ({
        query: async (statement, parameters) => {
            calls.push({ statement, parameters });
            if (statement.startsWith("SELECT request_hash")) return [{ request_hash: hash }];
            return [{ result: "committed" }];
        }
    }));

    assert.equal(await store.getMutationReceipt("member-1", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"), hash);
    assert.equal(await store.applyIdempotentWrites(
        "member-1",
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        hash,
        [{ path: "users/member-1", revision: 1 }],
        [],
        [{ type: "update", path: "users/member-1", data: { name: "Offline" } }]
    ), "committed");

    assert.match(calls[0].statement, /portal_mutation_receipts/);
    assert.deepEqual(calls[0].parameters, ["member-1", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"]);
    assert.match(calls[1].statement, /portal_apply_idempotent_document_writes/);
    assert.equal(calls[1].parameters[0], "member-1");
    assert.equal(calls[1].parameters[2], hash);
});

test("compares exported and new timestamp offsets as the same instant", async () => {
    const records = [
        { document_path: "messages/old", collection_path: "messages", document_id: "old", data: { createdAt: "2026-01-01T00:00:00.000+00:00" }, revision: "1" },
        { document_path: "messages/new", collection_path: "messages", document_id: "new", data: { createdAt: "2026-01-01T02:00:00.000+02:00" }, revision: "1" },
        { document_path: "messages/future", collection_path: "messages", document_id: "future", data: { createdAt: "2026-01-01T01:00:00.000Z" }, revision: "1" }
    ];
    const store = createPortalStore({ DATABASE_URL: "postgres://example" }, () => ({
        query: async statement => statement.includes("FROM portal_documents") ? records : []
    }));

    const equalInstant = await store.query("messages", {
        filters: [{ field: "createdAt", op: "==", value: "2026-01-01T00:00:00.000Z" }]
    });
    const newerThanInstant = await store.query("messages", {
        filters: [{ field: "createdAt", op: ">", value: "2026-01-01T00:00:00.000Z" }]
    });

    assert.deepEqual(equalInstant.documents.map(document => document.id), ["new", "old"]);
    assert.deepEqual(newerThanInstant.documents.map(document => document.id), ["future"]);
});

test("orders timestamp values with sub-millisecond precision", async () => {
    const records = [
        { document_path: "messages/first", collection_path: "messages", document_id: "first", data: { createdAt: "2026-01-01T00:00:00.123456Z" }, revision: "1" },
        { document_path: "messages/second", collection_path: "messages", document_id: "second", data: { createdAt: "2026-01-01T00:00:00.123457Z" }, revision: "1" }
    ];
    const store = createPortalStore({ DATABASE_URL: "postgres://example" }, () => ({
        query: async statement => statement.includes("FROM portal_documents") ? records : []
    }));

    const result = await store.query("messages", {
        filters: [{ field: "createdAt", op: ">", value: "2026-01-01T00:00:00.123456Z" }]
    });
    assert.deepEqual(result.documents.map(document => document.id), ["second"]);
});