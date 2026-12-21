import assert from "node:assert/strict";
import { File } from "node:buffer";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { Readable } from "node:stream";
import test from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const FIREBASE_PROJECT_ID = "media-storage-test";
const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const { privateKey, publicKey } = await generateKeyPair("RS256");
const publicJwk = { ...await exportJWK(publicKey), kid: "media-storage-test-key", use: "sig", alg: "RS256" };
const initialHttpsGet = https.get;
https.get = (url, options, callback) => {
    if (String(url) !== FIREBASE_JWKS_URL) return initialHttpsGet(url, options, callback);
    const request = new EventEmitter();
    request.destroy = () => {};
    queueMicrotask(() => {
        const response = Readable.from([Buffer.from(JSON.stringify({ keys: [publicJwk] }))]);
        response.statusCode = 200;
        request.emit("response", response);
    });
    return request;
};
syncBuiltinESMExports();
const { default: worker } = await import("../src/index.js");

async function tokenFor(uid) {
    return new SignJWT({ auth_time: Math.floor(Date.now() / 1000) })
        .setProtectedHeader({ alg: "RS256", kid: publicJwk.kid })
        .setIssuer(`https://securetoken.google.com/${FIREBASE_PROJECT_ID}`)
        .setAudience(FIREBASE_PROJECT_ID)
        .setSubject(uid)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey);
}

async function withFetch(mockFetch, action) {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, options) => {
        const requestUrl = typeof input === "string" || input instanceof URL ? String(input) : input.url;
        if (requestUrl === FIREBASE_JWKS_URL) {
            return new Response(JSON.stringify({ keys: [publicJwk] }), {
                headers: { "Content-Type": "application/json" }
            });
        }
        return mockFetch(requestUrl, options);
    };
    try {
        return await action();
    } finally {
        globalThis.fetch = originalFetch;
    }
}

function makeEnvironment({ adminUids = [], documents = new Map() } = {}) {
    const objects = { neon: new Map(), b2: new Map() };
    const metadata = new Map();
    const portalReads = [];
    const backend = provider => ({
        async uploadFile(key, bytes, options) { objects[provider].set(key, { bytes: new Uint8Array(bytes), options }); },
        async getFile(key, { range } = {}) {
            const object = objects[provider].get(key);
            if (!object) return null;
            const bytes = range ? object.bytes.slice(range.start, range.end + 1) : object.bytes;
            return { body: bytes, contentType: object.options.contentType, contentLength: bytes.length, etag: '"test-etag"' };
        },
        async fileExists(key) { return objects[provider].has(key); },
        async deleteFile(key) { return objects[provider].delete(key); }
    });
    const env = {
        FIREBASE_PROJECT_ID,
        WORKER_BASE_URL: "https://worker.example",
        MEDIA_STORAGE_ENABLED: "true",
        MEDIA_SIGNING_SECRET: "test-signing-secret-not-for-production",
        GITHUB_PHOTOS_TOKEN: "test-github-token",
        __MEDIA_STORAGE_BACKENDS: { neon: backend("neon"), b2: backend("b2") },
        __MEDIA_METADATA_STORE: {
            async getFileMetadata(path) { return metadata.get(path) || null; },
            async upsertFileMetadata(row) { metadata.set(row.legacyPath, row); return row; },
            async deleteFileMetadata(path) {
                const row = metadata.get(path);
                if (!row) return false;
                row.deletedAt ||= new Date().toISOString();
                return true;
            }
        },
        __PORTAL_STORE: {
            async get(path) {
                portalReads.push(path);
                if (path.startsWith("users/")) {
                    const uid = path.slice("users/".length);
                    return { data: { role: adminUids.includes(uid) ? "admin" : "user" } };
                }
                return documents.get(path) || null;
            }
        }
    };
    return { env, objects, metadata, portalReads };
}

function authHeaders(token, extra = {}) {
    return { Authorization: `Bearer ${token}`, ...extra };
}

function imageForm(imageBytes, purpose, assetId) {
    const form = new FormData();
    form.append("image", new File([imageBytes], "test.jpg", { type: "image/jpeg" }));
    form.append("purpose", purpose);
    if (assetId) form.append("assetId", assetId);
    return form;
}

test("photo uploads use Neon and retain the controlled legacy photo URL", async () => {
    const { env, objects, metadata } = makeEnvironment({ adminUids: ["admin-1"] });
    const token = await tokenFor("admin-1");
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x00]);

    await withFetch(async () => { throw new Error("Unexpected outbound request"); }, async () => {
        const upload = await worker.fetch(new Request("https://worker.example/upload", {
            method: "POST",
            headers: authHeaders(token),
            body: imageForm(bytes, "blog")
        }), env);
        assert.equal(upload.status, 200, await upload.clone().text());
        const result = await upload.json();
        assert.match(result.url, /^https:\/\/worker\.example\/photo\/blog\/[0-9a-f-]+\.jpg$/);
        assert.equal(objects.neon.size, 1);
        assert.equal(metadata.get(new URL(result.url).pathname).storageProvider, "neon");

        const download = await worker.fetch(new Request(result.url, { headers: authHeaders(token) }), env);
        assert.equal(download.status, 200);
        assert.equal(download.headers.get("Cache-Control"), "private, max-age=300");
        assert.deepEqual(new Uint8Array(await download.arrayBuffer()), bytes);
    });
});

test("chat attachments use Backblaze B2 and are downloaded only through a signed Worker URL", async () => {
    const documents = new Map();
    const { env, objects, metadata, portalReads } = makeEnvironment({ documents });
    const token = await tokenFor("member-1");
    const bytes = new TextEncoder().encode("private attachment");
    await withFetch(async () => { throw new Error("Unexpected outbound request"); }, async () => {
        const upload = await worker.fetch(new Request("https://worker.example/media-upload", {
            method: "POST",
            headers: authHeaders(token, {
                "Content-Type": "application/pdf",
                "X-Media-Purpose": "chat",
                "X-Media-Name": encodeURIComponent("agenda.pdf"),
                "X-Media-Length": String(bytes.byteLength)
            }),
            body: bytes
        }), env);
        assert.equal(upload.status, 200);
        const uploaded = await upload.json();
        const legacyPath = new URL(uploaded.url).pathname;
        assert.equal(objects.b2.size, 1);
        assert.equal(metadata.get(legacyPath).storageProvider, "b2");

        const contextPath = "chats/global/messages/chat-message-1";
        documents.set(contextPath, { data: { mediaUrl: uploaded.url } });
        const missingContext = await worker.fetch(new Request("https://worker.example/media-url", {
            method: "POST",
            headers: authHeaders(token, { "Content-Type": "application/json" }),
            body: JSON.stringify({ path: legacyPath })
        }), env);
        assert.equal(missingContext.status, 404);
        const signedResponse = await worker.fetch(new Request("https://worker.example/media-url", {
            method: "POST",
            headers: authHeaders(token, { "Content-Type": "application/json" }),
            body: JSON.stringify({ path: legacyPath, contextPath })
        }), env);
        assert.equal(signedResponse.status, 200);
        assert.ok(portalReads.includes(contextPath));
        const signed = await signedResponse.json();
        assert.match(signed.url, /[?&]signature=[0-9a-f]{64}$/);

        const download = await worker.fetch(new Request(signed.url), env);
        assert.equal(download.status, 200);
        assert.equal(download.headers.get("Content-Disposition"), "attachment; filename*=UTF-8''agenda.pdf");
        assert.equal(download.headers.get("Cache-Control"), "private, max-age=300");
        assert.deepEqual(new Uint8Array(await download.arrayBuffer()), bytes);

        const forbiddenContext = "chats/dm-unrelated-member1/messages/other-message";
        documents.set(forbiddenContext, { data: { mediaUrl: uploaded.url } });
        const deniedLink = await worker.fetch(new Request("https://worker.example/media-url", {
            method: "POST",
            headers: authHeaders(token, { "Content-Type": "application/json" }),
            body: JSON.stringify({ path: legacyPath, contextPath: forbiddenContext })
        }), env);
        assert.equal(deniedLink.status, 404);

        const partial = await worker.fetch(new Request(signed.url, { headers: { Range: "bytes=0-4" } }), env);
        assert.equal(partial.status, 206);
        assert.equal(partial.headers.get("Content-Range"), `bytes 0-4/${bytes.byteLength}`);
        assert.deepEqual(new Uint8Array(await partial.arrayBuffer()), bytes.slice(0, 5));
        const denied = await worker.fetch(new Request(uploaded.url), env);
        assert.equal(denied.status, 403);
    });
});

test("chat images require a readable message context on each Worker download", async () => {
    const documents = new Map();
    const { env, objects, portalReads } = makeEnvironment({ documents });
    const memberToken = await tokenFor("member-1");
    const otherToken = await tokenFor("other-member");
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x02]);

    await withFetch(async () => { throw new Error("Unexpected outbound request"); }, async () => {
        const upload = await worker.fetch(new Request("https://worker.example/upload", {
            method: "POST",
            headers: authHeaders(memberToken),
            body: imageForm(bytes, "chat")
        }), env);
        assert.equal(upload.status, 200);
        const result = await upload.json();
        const contextPath = "chats/dm_member-1_unrelated-user/messages/image-message-1";
        documents.set(contextPath, { data: { imageUrl: result.url } });

        const imageUrl = new URL(result.url);
        imageUrl.searchParams.set("contextPath", contextPath);
        const allowed = await worker.fetch(new Request(imageUrl, { headers: authHeaders(memberToken) }), env);
        assert.equal(allowed.status, 200);
        assert.deepEqual(new Uint8Array(await allowed.arrayBuffer()), bytes);

        const missingContext = await worker.fetch(new Request(result.url, { headers: authHeaders(memberToken) }), env);
        assert.equal(missingContext.status, 404);
        const forbidden = await worker.fetch(new Request(imageUrl, { headers: authHeaders(otherToken) }), env);
        assert.equal(forbidden.status, 404);
        assert.ok(portalReads.includes(contextPath));
        assert.equal(objects.b2.size, 1);
    });
});

test("media uploads fail closed for missing authentication, bad types, size limits, and admin-only purposes", async () => {
    const { env } = makeEnvironment();
    await withFetch(async () => { throw new Error("Unexpected outbound request"); }, async () => {
        const unauthenticated = await worker.fetch(new Request("https://worker.example/media-upload", { method: "POST" }), env);
        assert.equal(unauthenticated.status, 401);

        const token = await tokenFor("member-1");
        const invalidType = await worker.fetch(new Request("https://worker.example/media-upload", {
            method: "POST",
            headers: authHeaders(token, {
                "Content-Type": "application/x-msdownload",
                "X-Media-Purpose": "chat",
                "X-Media-Name": "virus.exe",
                "X-Media-Length": "4"
            }),
            body: new Uint8Array([1, 2, 3, 4])
        }), env);
        assert.equal(invalidType.status, 415);

        const oversizedVideo = await worker.fetch(new Request("https://worker.example/media-upload", {
            method: "POST",
            headers: authHeaders(token, {
                "Content-Type": "video/mp4",
                "X-Media-Purpose": "profile",
                "X-Media-Name": "profile.mp4",
                "X-Media-Length": String(50 * 1024 * 1024 + 1)
            }),
            body: new Uint8Array([1])
        }), env);
        assert.equal(oversizedVideo.status, 413);

        const deniedBlogUpload = await worker.fetch(new Request("https://worker.example/upload", {
            method: "POST",
            headers: authHeaders(token),
            body: imageForm(new Uint8Array([1, 2, 3]), "blog")
        }), env);
        assert.equal(deniedBlogUpload.status, 403);
    });
});

test("only the uploading album member or an admin can delete a Backblaze B2 media object", async () => {
    const mediaId = "a7e70944-2e96-4360-b177-bbdcff441e67";
    const documents = new Map();
    const { env, objects, metadata } = makeEnvironment({ documents });
    const ownerToken = await tokenFor("album-owner");
    const otherToken = await tokenFor("other-member");
    const bytes = new TextEncoder().encode("album attachment");

    await withFetch(async () => { throw new Error("Unexpected outbound request"); }, async () => {
        const upload = await worker.fetch(new Request("https://worker.example/media-upload", {
            method: "POST",
            headers: authHeaders(ownerToken, {
                "Content-Type": "application/pdf",
                "X-Media-Purpose": "album",
                "X-Media-Id": mediaId,
                "X-Media-Name": encodeURIComponent("album.pdf"),
                "X-Media-Length": String(bytes.byteLength)
            }),
            body: bytes
        }), env);
        assert.equal(upload.status, 200);
        const mediaUrl = (await upload.json()).url;
        documents.set(`galleryPhotos/${mediaId}`, {
            data: {
                uploadStatus: "ready",
                mediaUrl,
                uploadedBy: "album-owner"
            }
        });

        const denied = await worker.fetch(new Request(mediaUrl, {
            method: "DELETE",
            headers: authHeaders(otherToken)
        }), env);
        assert.equal(denied.status, 403);
        assert.equal(objects.b2.size, 1);
        assert.equal(metadata.size, 1);

        const deleted = await worker.fetch(new Request(mediaUrl, {
            method: "DELETE",
            headers: authHeaders(ownerToken)
        }), env);
        assert.equal(deleted.status, 200);
        assert.equal(objects.b2.size, 0);
        assert.equal(metadata.size, 1);
        assert.ok(metadata.get(`/media/album/${mediaId}`).deletedAt);

        const noLongerResolvable = await worker.fetch(new Request("https://worker.example/media-url", {
            method: "POST",
            headers: authHeaders(ownerToken, { "Content-Type": "application/json" }),
            body: JSON.stringify({ path: `/media/album/${mediaId}` })
        }), env);
        assert.equal(noLongerResolvable.status, 404);
    });
});

test("GitHub remains a working fallback while both object-storage providers are disabled", async () => {
    const { env, objects, metadata } = makeEnvironment({ adminUids: ["admin-1"] });
    env.MEDIA_STORAGE_ENABLED = "false";
    const token = await tokenFor("admin-1");
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x03]);
    const githubMethods = [];

    await withFetch(async (url, options = {}) => {
        githubMethods.push(options.method || "GET");
        if (url.includes("/contents/photos/blog/")) {
            if (options.method === "PUT") {
                const payload = JSON.parse(options.body);
                assert.equal(Buffer.from(payload.content, "base64").byteLength, bytes.byteLength);
                return new Response(JSON.stringify({ content: { path: "photos/blog/photo.jpg" } }), { status: 201 });
            }
            return new Response(bytes);
        }
        throw new Error(`Unexpected outbound request: ${url}`);
    }, async () => {
        const upload = await worker.fetch(new Request("https://worker.example/upload", {
            method: "POST",
            headers: authHeaders(token),
            body: imageForm(bytes, "blog")
        }), env);
        assert.equal(upload.status, 200);
        const result = await upload.json();
        assert.equal(objects.neon.size, 0);
        assert.equal(objects.b2.size, 0);
        assert.equal(metadata.size, 0);

        const download = await worker.fetch(new Request(result.url, { headers: authHeaders(token) }), env);
        assert.equal(download.status, 200);
        assert.deepEqual(new Uint8Array(await download.arrayBuffer()), bytes);
        assert.deepEqual(githubMethods, ["PUT", "GET"]);
    });
});

test("admin migration verifies a GitHub photo before recording metadata and never deletes the source", async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x01, 0x02]);
    const filename = "a7e70944-2e96-4360-b177-bbdcff441e67.jpg";
    const { env, objects, metadata } = makeEnvironment({ adminUids: ["admin-1"] });
    const token = await tokenFor("admin-1");
    const githubRequests = [];

    await withFetch(async (url, options = {}) => {
        githubRequests.push({ url, method: options.method || "GET" });
        if (url.includes("/git/trees/main?recursive=1")) {
            return new Response(JSON.stringify({
                tree: [{ type: "blob", path: `photos/blog/${filename}`, size: bytes.byteLength }],
                truncated: false
            }));
        }
        if (url.includes("/releases/tags/huettenportal-private-media")) {
            return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
        }
        if (url.includes(`/contents/photos/blog/${filename}?ref=main`)) return new Response(bytes);
        throw new Error(`Unexpected GitHub request: ${url}`);
    }, async () => {
        const response = await worker.fetch(new Request("https://worker.example/media-migrate", {
            method: "POST",
            headers: authHeaders(token, { "Content-Type": "application/json" }),
            body: JSON.stringify({ action: "migrate", dryRun: false, limit: 5 })
        }), env);
        assert.equal(response.status, 200);
        const result = await response.json();
        assert.equal(result.results[0].status, "migrated");
        assert.equal(result.results[0].storageProvider, "neon");
        assert.equal(objects.neon.size, 1);
        assert.equal(metadata.get(`/photo/blog/${filename}`).fileSize, bytes.byteLength);
        assert.equal(githubRequests.some(request => request.method === "DELETE"), false);
    });
});