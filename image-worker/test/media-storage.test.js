import assert from "node:assert/strict";
import test from "node:test";
import {
    createObjectKey,
    deleteFile,
    fileExists,
    fileMatchesBytes,
    getFile,
    getFileMetadata,
    getStorageProvider,
    saveFileMetadata,
    sha256,
    uploadFile
} from "../src/media-storage.js";

test("routes durable app images to Neon and user uploads or videos to R2", () => {
    assert.equal(getStorageProvider("profile", "image/jpeg"), "neon");
    assert.equal(getStorageProvider("blog", "image/webp"), "neon");
    assert.equal(getStorageProvider("voucher", "image/png"), "neon");
    assert.equal(getStorageProvider("chat", "image/jpeg"), "r2");
    assert.equal(getStorageProvider("album", "image/jpeg"), "r2");
    assert.equal(getStorageProvider("profile", "video/mp4"), "r2");
    assert.throws(() => getStorageProvider("unknown", "image/png"), /Unbekannte Medienkategorie/);
});

test("object keys are versioned and reject unsafe path components", () => {
    const checksum = "a".repeat(64);
    assert.equal(createObjectKey("profile", "avatar-1", checksum, "jpg"), `profile/avatar-1/${checksum}.jpg`);
    assert.throws(() => createObjectKey("profile", "../avatar", checksum, "jpg"), /Ungültige Objektpfad/);
});

test("storage abstraction routes upload, download, existence, deletion, and metadata operations", async () => {
    const objects = new Map();
    const rows = new Map();
    const env = {
        __MEDIA_STORAGE_BACKENDS: {
            neon: {
                async uploadFile(key, bytes, options) { objects.set(key, { bytes, options }); },
                async getFile(key) {
                    const object = objects.get(key);
                    return object ? { body: object.bytes, contentType: object.options.contentType, contentLength: object.bytes.length } : null;
                },
                async fileExists(key) { return objects.has(key); },
                async deleteFile(key) { return objects.delete(key); }
            }
        },
        __MEDIA_METADATA_STORE: {
            async getFileMetadata(path) { return rows.get(path) || null; },
            async upsertFileMetadata(metadata) { rows.set(metadata.legacyPath, metadata); return metadata; },
            async deleteFileMetadata(path) { return rows.delete(path); }
        }
    };
    const bytes = new TextEncoder().encode("private image");
    const checksumSha256 = await sha256(bytes);
    const key = createObjectKey("profile", "avatar-1", checksumSha256, "jpg");
    const uploaded = await uploadFile(env, {
        category: "profile", mimeType: "image/jpeg", key, body: bytes, checksumSha256
    });
    assert.deepEqual(uploaded, { provider: "neon", key });
    assert.equal(await fileExists(env, uploaded), true);
    assert.deepEqual((await getFile(env, uploaded)).body, bytes);

    const metadata = {
        id: "15970a1f-28cd-4ce0-95ba-f7947075e81c",
        storageProvider: "neon",
        objectKey: key,
        originalFilename: "avatar.jpg",
        mimeType: "image/jpeg",
        fileSize: bytes.length,
        checksumSha256,
        ownerUid: "member-1",
        category: "profile",
        legacyPath: "/photo/profile/avatar.jpg"
    };
    await saveFileMetadata(env, metadata);
    assert.equal((await getFileMetadata(env, metadata.legacyPath)).id, metadata.id);
    assert.equal(await deleteFile(env, uploaded), true);
    assert.equal(await fileExists(env, uploaded), false);
});

test("metadata rejects provider/category mismatches and invalid legacy references", async () => {
    const env = { __MEDIA_METADATA_STORE: {} };
    const metadata = {
        id: "15970a1f-28cd-4ce0-95ba-f7947075e81c",
        storageProvider: "r2",
        objectKey: "profile/avatar/file.jpg",
        originalFilename: "avatar.jpg",
        mimeType: "image/jpeg",
        fileSize: 1,
        checksumSha256: "a".repeat(64),
        ownerUid: "member-1",
        category: "profile",
        legacyPath: "/photo/profile/avatar.jpg"
    };
    await assert.rejects(saveFileMetadata(env, metadata), /Provider stimmen nicht überein/);
    await assert.rejects(getFileMetadata(env, "/photo/../private/file.jpg"), /Ungültiger Medienverweis/);
});

test("Neon S3 operations use the configured private bucket and preserve object metadata", async () => {
    const calls = [];
    const bytes = new TextEncoder().encode("neon object");
    const env = {
        AWS_ACCESS_KEY_ID: "test-access",
        AWS_SECRET_ACCESS_KEY: "test-secret",
        AWS_ENDPOINT_URL_S3: "https://branch.example.storage.neon.tech",
        AWS_REGION: "us-east-2",
        NEON_STORAGE_BUCKET: "portal-assets",
        __NEON_S3_CLIENT: {
            async send(command) {
                calls.push(command);
                if (command.constructor.name === "GetObjectCommand") {
                    return { Body: bytes, ContentType: "image/jpeg", ContentLength: bytes.length, CacheControl: "private, max-age=300" };
                }
                return {};
            }
        }
    };
    const key = createObjectKey("blog", "post-image", "b".repeat(64), "jpg");
    await uploadFile(env, {
        category: "blog", mimeType: "image/jpeg", key, body: bytes, checksumSha256: "b".repeat(64)
    });
    const downloaded = await getFile(env, { provider: "neon", key });
    assert.deepEqual(downloaded.body, bytes);
    assert.equal(downloaded.cacheControl, "private, max-age=300");
    assert.equal(await fileExists(env, { provider: "neon", key }), true);
    await deleteFile(env, { provider: "neon", key });
    assert.deepEqual(calls.map(command => command.constructor.name), [
        "PutObjectCommand", "GetObjectCommand", "HeadObjectCommand", "DeleteObjectCommand"
    ]);
    assert.equal(calls[0].input.Bucket, "portal-assets");
    assert.equal(calls[0].input.Key, key);
});

test("Cloudflare R2 uses its binding for upload, ranged download, existence, and delete", async () => {
    const objects = new Map();
    const env = {
        MEDIA_R2: {
            async put(key, body, options) {
                objects.set(key, { body: new Uint8Array(body), options });
                return { key };
            },
            async get(key, options) {
                const object = objects.get(key);
                if (!object) return null;
                const body = options?.range
                    ? object.body.slice(options.range.offset, options.range.offset + options.range.length)
                    : object.body;
                return {
                    body,
                    size: object.body.length,
                    httpEtag: '"r2-etag"',
                    httpMetadata: object.options.httpMetadata
                };
            },
            async head(key) { return objects.has(key) ? { key } : null; },
            async delete(key) { objects.delete(key); }
        }
    };
    const bytes = new TextEncoder().encode("chat attachment");
    const key = createObjectKey("chat", "room-file", "c".repeat(64), "pdf");
    const uploaded = await uploadFile(env, {
        category: "chat", mimeType: "application/pdf", key, body: bytes, checksumSha256: "c".repeat(64)
    });
    assert.equal(uploaded.provider, "r2");
    assert.equal(objects.get(key).options.httpMetadata.cacheControl, "private, max-age=300");
    assert.equal(await fileExists(env, uploaded), true);
    const partial = await getFile(env, { ...uploaded, range: { start: 0, end: 4 } });
    assert.deepEqual(partial.body, bytes.slice(0, 5));
    assert.equal(partial.statusCode, 206);
    await deleteFile(env, uploaded);
    assert.equal(await fileExists(env, uploaded), false);
});

test("Neon and R2 storage failures are reported without falling through to another provider", async () => {
    const bytes = new Uint8Array([1]);
    const key = createObjectKey("chat", "missing-binding", "d".repeat(64), "pdf");
    const neonKey = createObjectKey("blog", "missing-credentials", "e".repeat(64), "jpg");
    await assert.rejects(uploadFile({}, {
        category: "blog", mimeType: "image/jpeg", key: neonKey, body: bytes
    }), /Neon-Storage-Zugangsdaten oder S3-Endpunkt/);
    await assert.rejects(uploadFile({}, {
        category: "chat", mimeType: "application/pdf", key, body: bytes
    }), /MEDIA_R2 ist nicht konfiguriert/);
    await assert.rejects(uploadFile({ MEDIA_R2: { put: async () => { throw new Error("R2 unavailable"); } } }, {
        category: "chat", mimeType: "application/pdf", key, body: bytes
    }), /R2 unavailable/);
});

test("migration target verification compares streamed bytes without buffering a second full file", async () => {
    const expected = new TextEncoder().encode("streamed object verification");
    const matchingStream = new ReadableStream({
        start(controller) {
            controller.enqueue(expected.slice(0, 7));
            controller.enqueue(expected.slice(7));
            controller.close();
        }
    });
    assert.equal(await fileMatchesBytes(matchingStream, expected), true);

    const mismatchingStream = new ReadableStream({
        start(controller) {
            controller.enqueue(new TextEncoder().encode("different bytes"));
            controller.close();
        }
    });
    assert.equal(await fileMatchesBytes(mismatchingStream, expected), false);
});