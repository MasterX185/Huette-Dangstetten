import assert from "node:assert/strict";
import test from "node:test";
import { migrateMediaBatch } from "../src/media-migration.js";
import { sha256 } from "../src/media-storage.js";

function migrationEnvironment() {
    const objects = new Map();
    const rows = new Map();
    return {
        objects,
        rows,
        __MEDIA_STORAGE_BACKENDS: Object.fromEntries(["neon", "b2"].map(provider => [provider, {
            async uploadFile(key, body) { objects.set(`${provider}:${key}`, body); },
            async getFile(key) { const body = objects.get(`${provider}:${key}`); return body ? { body } : null; },
            async fileExists(key) { return objects.has(`${provider}:${key}`); },
            async deleteFile(key) { return objects.delete(`${provider}:${key}`); }
        }])),
        __MEDIA_METADATA_STORE: {
            async getFileMetadata(path) { return rows.get(path) || null; },
            async upsertFileMetadata(metadata) { rows.set(metadata.legacyPath, metadata); return metadata; },
            async deleteFileMetadata(path) { return rows.delete(path); }
        }
    };
}

const image = new TextEncoder().encode("verified legacy image");
const item = {
    category: "blog",
    legacyPath: "/photo/blog/image-1.jpg",
    originalFilename: "image-1.jpg",
    mimeType: "image/jpeg",
    extension: "jpg",
    size: image.byteLength
};

test("migration dry run inventories a file without writing it", async () => {
    const env = migrationEnvironment();
    const result = await migrateMediaBatch({ env, items: [item], readLegacyFile: async () => ({ body: image }) });
    assert.equal(result.results[0].status, "ready");
    assert.equal(result.results[0].storageProvider, "neon");
    assert.equal(env.objects.size, 0);
    assert.equal(env.rows.size, 0);
});

test("migration verifies size and checksum before recording a new reference", async () => {
    const env = migrationEnvironment();
    const result = await migrateMediaBatch({
        env, items: [item], dryRun: false, ownerUid: "admin-1", readLegacyFile: async () => ({ body: image })
    });
    assert.equal(result.results[0].status, "migrated");
    assert.equal(result.results[0].checksumSha256, await sha256(image));
    assert.equal(env.rows.get(item.legacyPath).fileSize, image.byteLength);
    assert.equal(env.objects.size, 1);
});

test("migration sends album media to Backblaze B2 and verifies it before recording metadata", async () => {
    const env = migrationEnvironment();
    const albumItem = {
        ...item,
        category: "album",
        legacyPath: "/media/album/album-1",
        originalFilename: "album.pdf",
        mimeType: "application/pdf",
        extension: "pdf"
    };
    const result = await migrateMediaBatch({
        env, items: [albumItem], dryRun: false, readLegacyFile: async () => ({ body: image })
    });
    assert.equal(result.results[0].status, "migrated");
    assert.equal(result.results[0].storageProvider, "b2");
    assert.equal(env.objects.size, 1);
    assert.ok([...env.objects.keys()][0].startsWith("b2:"));
    assert.equal(env.rows.get(albumItem.legacyPath).storageProvider, "b2");
});

test("migration does not record metadata when the source size or target checksum differs", async () => {
    const env = migrationEnvironment();
    const wrongSize = await migrateMediaBatch({
        env, items: [{ ...item, size: image.byteLength + 1 }], dryRun: false,
        readLegacyFile: async () => ({ body: image })
    });
    assert.equal(wrongSize.results[0].status, "failed");
    assert.equal(env.rows.size, 0);

    const mismatchEnv = migrationEnvironment();
    mismatchEnv.__MEDIA_STORAGE_BACKENDS.neon.getFile = async () => ({ body: new TextEncoder().encode("wrong bytes") });
    const mismatch = await migrateMediaBatch({
        env: mismatchEnv, items: [item], dryRun: false, readLegacyFile: async () => ({ body: image })
    });
    assert.equal(mismatch.results[0].status, "failed");
    assert.equal(mismatchEnv.rows.size, 0);
    assert.equal(mismatchEnv.objects.size, 0);
});

test("migration only processes a bounded batch and returns its continuation offset", async () => {
    const env = migrationEnvironment();
    const items = Array.from({ length: 7 }, (_, index) => ({
        ...item,
        legacyPath: `/photo/blog/image-${index}.jpg`
    }));
    const result = await migrateMediaBatch({ env, items, offset: 2, limit: 3, readLegacyFile: async () => ({ body: image }) });
    assert.equal(result.processed, 3);
    assert.equal(result.nextOffset, 5);
    assert.equal(env.rows.size, 0);
});

test("migration does not resurrect a tombstoned legacy reference", async () => {
    const env = migrationEnvironment();
    env.rows.set(item.legacyPath, { deletedAt: "2026-01-01T00:00:00.000Z" });
    const result = await migrateMediaBatch({
        env, items: [item], dryRun: false,
        readLegacyFile: async () => { throw new Error("Deleted sources must not be fetched again"); }
    });
    assert.equal(result.results[0].status, "deleted");
    assert.equal(env.objects.size, 0);
});