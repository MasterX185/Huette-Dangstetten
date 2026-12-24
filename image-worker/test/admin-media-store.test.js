import assert from "node:assert/strict";
import test from "node:test";
import { createAdminMediaStore } from "../src/admin-media-store.js";

const MEDIA_ROW = {
    id: "f9bf4d1f-84bc-4a80-9f2d-c25fbcc323ae",
    storage_provider: "b2",
    original_filename: "report.pdf",
    mime_type: "application/pdf",
    file_size: "4096",
    owner_uid: "admin-test",
    category: "chat",
    legacy_path: "/media/chat/f9bf4d1f-84bc-4a80-9f2d-c25fbcc323ae",
    created_at: "2026-12-01T10:00:00.000Z",
    deleted_at: null,
    deletion_status: "active",
    deletion_attempts: 0,
    reference_count: 2
};

function makeStore(queryImpl = async () => []) {
    const calls = [];
    const store = createAdminMediaStore({ DATABASE_URL: "postgres://test.invalid/db" }, connectionString => {
        assert.equal(connectionString, "postgres://test.invalid/db");
        return { async query(statement, parameters = []) {
            calls.push({ statement, parameters });
            return queryImpl(statement, parameters);
        } };
    });
    return { store, calls };
}

test("admin media listing uses bounded parameterized pagination and maps only public metadata", async () => {
    const { store, calls } = makeStore(async statement => statement.includes("FROM media AS media") ? [MEDIA_ROW] : []);
    const [media] = await store.listMedia({
        limit: 25,
        sort: "uploaded",
        category: "chat",
        provider: "b2",
        ownerUid: "uploader-1",
        search: "meeting",
        kind: "pdf",
        from: "2026-11-01",
        to: "2026-12-31",
        status: "active"
    });

    assert.equal(media.id, MEDIA_ROW.id);
    assert.equal(media.referenceCount, 2);
    assert.equal(media.fileSize, 4096);
    assert.equal(media.deletionStatus, "active");
    assert.equal(Object.hasOwn(media, "objectKey"), false);
    assert.equal(calls.length, 1);
    assert.match(calls[0].statement, /LIMIT \$\d+/);
    assert.match(calls[0].statement, /LEFT JOIN LATERAL/);
    assert.match(calls[0].statement, /ORDER BY media\.created_at DESC, media\.id DESC/);
    assert.equal(calls[0].parameters[0], "chat");
    assert.equal(calls[0].parameters[1], "b2");
    assert.ok(calls[0].parameters.includes("uploader-1"));
    assert.ok(calls[0].parameters.includes("meeting"));
    assert.ok(calls[0].parameters.includes("application/pdf"));
    assert.equal(calls[0].parameters.at(-1), 26);
});

test("admin media cursors are bound to an allowlisted sort and invalid filters are rejected", async () => {
    const { store, calls } = makeStore(async () => [MEDIA_ROW]);
    const cursor = { sort: "size", value: 4096, id: MEDIA_ROW.id };
    await store.listMedia({ limit: 5, sort: "size", cursor, status: "all" });
    assert.match(calls[0].statement, /media\.file_size < \$1::bigint/);
    assert.deepEqual(calls[0].parameters, [4096, 4096, MEDIA_ROW.id, 6]);

    await assert.rejects(store.listMedia({ provider: "../../storage" }), /Speicheranbieter/);
    await assert.rejects(store.listMedia({ sort: "created_at DESC; DROP TABLE media_files" }), /Seitengröße/);
    await assert.rejects(store.listMedia({ limit: 51 }), /Seitengröße/);
    await assert.rejects(store.listMedia({ sort: "filename", cursor: { sort: "uploaded", id: MEDIA_ROW.id, value: "x" } }), /Cursor/);
});

test("Backblaze inventory registration validates canonical object keys and binds indexed metadata", async () => {
    const inventoryId = "a7e70944-2e96-4360-b177-bbdcff441e67";
    const uploadId = "3ea41217-2d60-482b-8db6-a85c0f7a20fd";
    const checksum = "a".repeat(64);
    const item = {
        id: "f9bf4d1f-84bc-4a80-9f2d-c25fbcc323ae",
        objectKey: `blog/${inventoryId}-${uploadId}/${checksum}.jpg`,
        originalFilename: `B2-${inventoryId}.jpg`,
        mimeType: "image/jpeg",
        fileSize: 4096,
        checksumSha256: checksum,
        category: "blog",
        legacyPaths: [`/photo/blog/${inventoryId}.jpg`, `/media/blog/${inventoryId}`],
        uploadedAt: "2026-12-01T10:00:00.000Z"
    };
    const { store, calls } = makeStore(async statement => statement.includes("jsonb_to_recordset") ? [{ id: item.id }] : []);
    assert.equal(await store.syncBackblazeMedia([item]), 1);
    assert.match(calls[0].statement, /INSERT INTO media_files/);
    assert.match(calls[0].statement, /media_references/);
    assert.deepEqual(JSON.parse(calls[0].parameters[0])[0], {
        id: item.id,
        object_key: item.objectKey,
        original_filename: item.originalFilename,
        mime_type: item.mimeType,
        file_size: item.fileSize,
        checksum_sha256: checksum,
        category: "blog",
        legacy_paths: item.legacyPaths,
        uploaded_at: item.uploadedAt
    });
    await assert.rejects(store.syncBackblazeMedia([{ ...item, objectKey: `blog/${inventoryId}/../${checksum}.jpg` }]), /Backblaze-Medieneintrag/);
    await assert.rejects(store.syncBackblazeMedia([{ ...item, legacyPaths: ["/photo/blog/someone-elses-file.jpg"] }]), /Backblaze-Medieneintrag/);
});

test("admin media details, aggregates, and audit writes use bounded queries", async () => {
    const { store, calls } = makeStore(async statement => {
        if (statement.includes("FROM media WHERE media.id")) return [MEDIA_ROW];
        if (statement.includes("FROM media_references AS reference")) return [{
            document_path: "chats/private-room/messages/message-1",
            collection_path: "chats/private-room/messages",
            document_id: "message-1",
            sender_uid: "member-1",
            event_name: null
        }];
        if (statement.includes("FROM media_deletion_jobs")) return [{ pending_count: "1", failed_count: "0" }];
        if (statement.includes("COUNT(*) FILTER")) return [{ total_count: "1", total_bytes: "4096", image_count: "0", video_count: "0", other_count: "1" }];
        if (statement.includes("GROUP BY category")) return [{ category: "chat", file_count: "1" }];
        if (statement.includes("orphan_count")) return [{ orphan_count: "0" }];
        if (statement.includes("INSERT INTO media_admin_audit")) return [{ id: "8f914a65-3652-42f3-a4f5-77cb14e34f13" }];
        return [];
    });

    const media = await store.getMediaById(MEDIA_ROW.id);
    assert.equal(media.id, MEDIA_ROW.id);
    const references = await store.getReferences(MEDIA_ROW.legacy_path, 10);
    assert.equal(references[0].uploaderUid, "member-1");
    assert.equal(references[0].documentPath, "chats/private-room/messages/message-1");
    const stats = await store.getStats();
    assert.deepEqual(stats, {
        totalCount: 1,
        totalBytes: 4096,
        imageCount: 0,
        videoCount: 0,
        otherCount: 1,
        sourceCounts: [{ source: "chat", count: 1 }],
        pendingDeletionCount: 1,
        failedDeletionCount: 0,
        orphanCount: 0
    });
    const auditId = await store.recordAudit({
        id: "8f914a65-3652-42f3-a4f5-77cb14e34f13",
        adminUid: "admin-1",
        action: "delete_completed",
        mediaId: MEDIA_ROW.id,
        canonicalPath: MEDIA_ROW.legacy_path,
        filename: MEDIA_ROW.original_filename,
        source: "chat",
        result: "completed",
        reason: "authorized test"
    });
    assert.equal(auditId, "8f914a65-3652-42f3-a4f5-77cb14e34f13");
    assert.ok(calls.some(call => call.statement.includes("INSERT INTO media_admin_audit")));
    assert.ok(calls.every(call => !call.statement.includes("object_key")));
});