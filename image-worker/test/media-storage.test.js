import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import {
    createObjectKey,
    deleteFile,
    fileExists,
    fileMatchesBytes,
    getFile,
    getFileMetadata,
    getStorageProvider,
    listBackblazeFiles,
    normalizeS3Endpoint,
    readFileBytes,
    saveFileMetadata,
    sha256,
    uploadFile
} from "../src/media-storage.js";

test("routes new uploaded media from every feature to Backblaze B2", () => {
    for (const category of ["profile", "blog", "achievement", "voucher", "static", "chat", "album", "event", "video"]) {
        assert.equal(getStorageProvider(category, "image/jpeg"), "b2");
    }
    assert.equal(getStorageProvider("profile", "video/mp4"), "b2");
    assert.equal(getStorageProvider("chat", "application/pdf"), "b2");
    assert.throws(() => getStorageProvider("unknown", "image/png"), /Unbekannte Medienkategorie/);
});

test("object keys are versioned and reject unsafe path components", () => {
    const checksum = "a".repeat(64);
    assert.equal(createObjectKey("profile", "avatar-1", checksum, "jpg"), `profile/avatar-1/${checksum}.jpg`);
    assert.throws(() => createObjectKey("profile", "../avatar", checksum, "jpg"), /Ungültige Objektpfad/);
});

test("Backblaze inventory listing passes bounded pagination through the storage adapter", async () => {
    const calls = [];
    const env = {
        __MEDIA_STORAGE_BACKENDS: {
            b2: {
                async listFiles(options) {
                    calls.push(options);
                    return { items: [{ key: "blog/object/hash.jpg", size: 12 }], nextContinuationToken: "next-page" };
                }
            }
        }
    };
    const page = await listBackblazeFiles(env, { continuationToken: "page-token", limit: 500 });
    assert.deepEqual(calls, [{ continuationToken: "page-token", limit: 500 }]);
    assert.equal(page.nextContinuationToken, "next-page");
    await assert.rejects(listBackblazeFiles(env, { limit: 1001 }), /Backblaze-Inventarabfrage/);
    await assert.rejects(listBackblazeFiles(env, { continuationToken: "x".repeat(2049) }), /Backblaze-Inventarabfrage/);
});

test("storage abstraction routes upload, download, existence, deletion, and metadata operations", async () => {
    const objects = new Map();
    const rows = new Map();
    const env = {
        __MEDIA_STORAGE_BACKENDS: {
            b2: {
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
    assert.deepEqual(uploaded, { provider: "b2", key });
    assert.equal(await fileExists(env, uploaded), true);
    assert.deepEqual((await getFile(env, uploaded)).body, bytes);

    const metadata = {
        id: "15970a1f-28cd-4ce0-95ba-f7947075e81c",
        storageProvider: "b2",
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
        storageProvider: "unknown",
        objectKey: "profile/avatar/file.jpg",
        originalFilename: "avatar.jpg",
        mimeType: "image/jpeg",
        fileSize: 1,
        checksumSha256: "a".repeat(64),
        ownerUid: "member-1",
        category: "profile",
        legacyPath: "/photo/profile/avatar.jpg"
    };
    await assert.rejects(saveFileMetadata(env, metadata), /Ungültige Medienmetadaten/);
    await assert.rejects(getFileMetadata(env, "/photo/../private/file.jpg"), /Ungültiger Medienverweis/);
});

test("existing Neon S3 objects remain readable and removable", async () => {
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
    const downloaded = await getFile(env, { provider: "neon", key });
    assert.deepEqual(downloaded.body, bytes);
    assert.equal(downloaded.cacheControl, "private, max-age=300");
    assert.equal(await fileExists(env, { provider: "neon", key }), true);
    await deleteFile(env, { provider: "neon", key });
    assert.deepEqual(calls.map(command => command.constructor.name), [
        "GetObjectCommand", "HeadObjectCommand", "DeleteObjectCommand"
    ]);
    assert.ok(calls.every(command => command.input.Bucket === "portal-assets"));
    assert.ok(calls.every(command => command.input.Key === key));
});

test("Backblaze B2 S3 operations use isolated credentials, ranged downloads, and the configured bucket", async () => {
    const calls = [];
    const bytes = new TextEncoder().encode("chat attachment");
    const env = {
        B2_KEY_ID: "b2-key-id",
        B2_APPLICATION_KEY: "b2-application-key",
        B2_ENDPOINT_URL_S3: "https://s3.eu-central-003.backblazeb2.com",
        B2_REGION: "eu-central-003",
        B2_BUCKET_NAME: "portal-private-media",
        __B2_S3_CLIENT: {
            async send(command) {
                calls.push(command);
                if (command.constructor.name === "GetObjectCommand") {
                    return {
                        Body: bytes.slice(0, 5),
                        ContentType: "application/pdf",
                        ContentLength: 5,
                        ContentRange: `bytes 0-4/${bytes.length}`,
                        CacheControl: "private, max-age=300"
                    };
                }
                return {};
            }
        }
    };
    const key = createObjectKey("chat", "room-file", "c".repeat(64), "pdf");
    const uploaded = await uploadFile(env, {
        category: "chat", mimeType: "application/pdf", key, body: bytes, checksumSha256: "c".repeat(64)
    });
    assert.deepEqual(uploaded, { provider: "b2", key });
    const partial = await getFile(env, { provider: "b2", key, range: { start: 0, end: 4 } });
    assert.deepEqual(partial.body, bytes.slice(0, 5));
    assert.equal(partial.statusCode, 206);
    assert.equal(partial.contentRange, `bytes 0-4/${bytes.length}`);
    assert.equal(await fileExists(env, { provider: "b2", key }), true);
    assert.equal(await deleteFile(env, { provider: "b2", key }), true);
    assert.deepEqual(calls.map(command => command.constructor.name), [
        "PutObjectCommand", "GetObjectCommand", "HeadObjectCommand", "DeleteObjectCommand"
    ]);
    assert.deepEqual(calls.map(command => command.input.Bucket), Array(4).fill("portal-private-media"));
    assert.equal(calls[0].input.Key, key);
    assert.equal(calls[0].input.ContentLength, bytes.byteLength);
    assert.equal(calls[0].input.ContentType, "application/pdf");
    assert.equal(calls[0].input.CacheControl, "private, max-age=300");
    assert.equal(calls[0].input.Metadata.sha256, "c".repeat(64));
    assert.equal(calls[1].input.Range, "bytes=0-4");
});

test("S3 endpoints are normalized before creating storage clients", () => {
    assert.equal(normalizeS3Endpoint("  s3.eu-central-003.backblazeb2.com  "), "https://s3.eu-central-003.backblazeb2.com");
    assert.equal(normalizeS3Endpoint(" https://branch.example.storage.neon.tech "), "https://branch.example.storage.neon.tech");
    assert.equal(normalizeS3Endpoint("http://localhost:9000"), "http://localhost:9000");
});

test("S3 operations and browser XML parsing work without a native DOMParser", async () => {
    const nativeParser = globalThis.DOMParser;
    const bytes = new TextEncoder().encode("worker-compatible object");
    const requests = [];
    globalThis.DOMParser = undefined;
    try {
        const env = {
            B2_KEY_ID: "b2-key-id",
            B2_APPLICATION_KEY: "b2-application-key",
            B2_ENDPOINT_URL_S3: "  s3.eu-central-003.backblazeb2.com  ",
            B2_REGION: "eu-central-003",
            B2_BUCKET_NAME: "portal-private-media",
            __MEDIA_S3_REQUEST_HANDLER: {
                async handle(request) {
                    requests.push(request);
                    return {
                        response: {
                            statusCode: 200,
                            headers: request.method === "GET" ? {
                                "content-type": "application/octet-stream",
                                "content-length": String(bytes.length)
                            } : {},
                            body: request.method === "GET" ? Readable.from([bytes]) : Readable.from([])
                        }
                    };
                }
            }
        };
        const key = createObjectKey("album", "worker-runtime", "e".repeat(64), "bin");
        await uploadFile(env, { category: "album", mimeType: "application/octet-stream", key, body: bytes });
        const downloaded = await getFile(env, { provider: "b2", key });
        assert.deepEqual(await readFileBytes(downloaded.body), bytes);
        assert.equal(typeof globalThis.DOMParser, "function");
        assert.ok(requests.length >= 2);
        assert.ok(requests.every(request => request.protocol === "https:"));
        assert.ok(requests.every(request => request.hostname === "portal-private-media.s3.eu-central-003.backblazeb2.com"));
        const putRequest = requests.find(request => request.method === "PUT");
        assert.ok(putRequest);
        assert.equal(putRequest.headers["content-length"], String(bytes.byteLength));
        assert.equal(putRequest.headers["x-amz-checksum-crc32"], undefined);

        const { parseXML } = await import("@aws-sdk/xml-builder/dist-es/xml-parser.browser.js");
        assert.deepEqual(parseXML("<Error><Code>NoSuchKey</Code><Message>missing</Message></Error>"), {
            Error: { Code: "NoSuchKey", Message: "missing" }
        });
    } finally {
        if (nativeParser === undefined) delete globalThis.DOMParser;
        else globalThis.DOMParser = nativeParser;
    }
});

test("Backblaze B2 uploads files larger than 1 MB as fixed-length binary PUT requests", async () => {
    const bytes = Uint8Array.from({ length: 1024 * 1024 + 137 }, (_, index) => index % 251);
    let putRequest;
    const env = {
        B2_KEY_ID: "b2-key-id",
        B2_APPLICATION_KEY: "b2-application-key",
        B2_ENDPOINT_URL_S3: "s3.eu-central-003.backblazeb2.com",
        B2_REGION: "eu-central-003",
        B2_BUCKET_NAME: "portal-private-media",
        __MEDIA_S3_REQUEST_HANDLER: {
            async handle(request) {
                if (request.method === "PUT") putRequest = request;
                return {
                    response: {
                        statusCode: 200,
                        headers: {},
                        body: Readable.from([])
                    }
                };
            }
        }
    };
    const key = createObjectKey("video", "large-upload", "f".repeat(64), "mp4");

    await uploadFile(env, { category: "video", mimeType: "video/mp4", key, body: bytes });

    assert.ok(putRequest);
    assert.equal(putRequest.headers["content-length"], String(bytes.byteLength));
    assert.equal(putRequest.headers["transfer-encoding"], undefined);
    assert.equal(putRequest.headers["x-amz-checksum-crc32"], undefined);
    assert.ok(putRequest.body instanceof Uint8Array);
    assert.equal(putRequest.body.byteLength, bytes.byteLength);
    assert.deepEqual(putRequest.body, bytes);
});

test("S3 XML errors preserve HTTP status, error code, and message without native DOMParser", async () => {
    const nativeParser = globalThis.DOMParser;
    globalThis.DOMParser = undefined;
    try {
        const env = {
            B2_KEY_ID: "b2-key-id",
            B2_APPLICATION_KEY: "b2-application-key",
            B2_ENDPOINT_URL_S3: "s3.eu-central-003.backblazeb2.com",
            B2_REGION: "eu-central-003",
            B2_BUCKET_NAME: "portal-private-media",
            __MEDIA_S3_REQUEST_HANDLER: {
                async handle() {
                    return {
                        response: {
                            statusCode: 403,
                            headers: { "content-type": "application/xml" },
                            body: Readable.from([
                                "<Error><Code>SignatureDoesNotMatch</Code><Message>Request signature mismatch</Message></Error>"
                            ])
                        }
                    };
                }
            }
        };
        const key = createObjectKey("album", "s3-error", "a".repeat(64), "jpg");

        await assert.rejects(
            uploadFile(env, { category: "album", mimeType: "image/jpeg", key, body: new Uint8Array([1]) }),
            error => {
                assert.equal(error.$metadata.httpStatusCode, 403);
                assert.equal(error.name, "SignatureDoesNotMatch");
                assert.match(error.message, /Request signature mismatch/);
                return true;
            }
        );
    } finally {
        if (nativeParser === undefined) delete globalThis.DOMParser;
        else globalThis.DOMParser = nativeParser;
    }
});

test("Backblaze B2 does not fall back to Neon credentials", async () => {
    const key = createObjectKey("album", "missing-credentials", "d".repeat(64), "jpg");
    await assert.rejects(uploadFile({
        AWS_ACCESS_KEY_ID: "neon-key",
        AWS_SECRET_ACCESS_KEY: "neon-secret",
        AWS_ENDPOINT_URL_S3: "https://neon.example",
        AWS_REGION: "us-east-2",
        B2_BUCKET_NAME: "portal-private-media"
    }, {
        category: "album", mimeType: "image/jpeg", key, body: new Uint8Array([1])
    }), /Backblaze-B2-Zugangsdaten oder S3-Endpunkt/);
});

test("new uploads report missing Backblaze B2 credentials", async () => {
    const bytes = new Uint8Array([1]);
    const key = createObjectKey("blog", "missing-credentials", "d".repeat(64), "jpg");
    await assert.rejects(uploadFile({}, {
        category: "blog", mimeType: "image/jpeg", key, body: bytes
    }), /Backblaze-B2-Zugangsdaten oder S3-Endpunkt/);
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