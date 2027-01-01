import assert from "node:assert/strict";
import { File } from "node:buffer";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { Readable } from "node:stream";
import test from "node:test";
import { exportJWK, exportPKCS8, generateKeyPair, SignJWT } from "jose";
import { createTestRateLimitStore, TEST_RATE_LIMIT_HASH_SECRET } from "../rate-limit-test-helper.js";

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

function makeEnvironment({ adminUids = [], adminProfiles = {}, documents = new Map(), rateLimitOverrides = {} } = {}) {
    const objects = { neon: new Map(), b2: new Map() };
    const metadata = new Map();
    const legacyInventory = new Map();
    const deletionJobs = new Map();
    const audits = [];
    const portalReads = [];
    const chatReports = new Map();
    const chatReportAudits = [];
    const contentReports = new Map();
    const contentReportAudits = [];
    const backend = provider => ({
        async uploadFile(key, bytes, options) { objects[provider].set(key, { bytes: new Uint8Array(bytes), options }); },
        async getFile(key, { range } = {}) {
            const object = objects[provider].get(key);
            if (!object) return null;
            const bytes = range ? object.bytes.slice(range.start, range.end + 1) : object.bytes;
            return { body: bytes, contentType: object.options.contentType, contentLength: bytes.length, etag: '"test-etag"' };
        },
        async listFiles({ continuationToken = null, limit = 1000 } = {}) {
            if (provider !== "b2") return { items: [], nextContinuationToken: null };
            const all = [...objects.b2.entries()].map(([key, object]) => ({
                key,
                size: object.bytes.length,
                lastModified: object.lastModified || "2026-12-01T10:00:00.000Z"
            }));
            const offset = Number(continuationToken || 0);
            const items = all.slice(offset, offset + limit);
            return {
                items,
                nextContinuationToken: offset + items.length < all.length ? String(offset + items.length) : null
            };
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
        __RATE_LIMIT_STORE: createTestRateLimitStore(),
        RATE_LIMIT_HASH_SECRET: TEST_RATE_LIMIT_HASH_SECRET,
        ...rateLimitOverrides,
        __MEDIA_STORAGE_BACKENDS: { neon: backend("neon"), b2: backend("b2") },
        __MEDIA_METADATA_STORE: {
            async getFileMetadata(path) { return metadata.get(path) || null; },
            async getFileMetadataById(id) { return [...metadata.values()].find(item => item.id === id) || null; },
            async upsertFileMetadata(row) { metadata.set(row.legacyPath, row); return row; },
            async deleteFileMetadata(path) {
                const row = metadata.get(path);
                if (!row) return false;
                row.deletedAt ||= new Date().toISOString();
                return true;
            }
        },
        __ADMIN_MEDIA_STORE: {
            async listMedia({ limit = 25, category = "", provider = "", status = "active", search = "" } = {}) {
                const registered = [...metadata.values()].map(item => ({
                    id: item.id,
                    storageProvider: item.storageProvider,
                    originalFilename: item.originalFilename,
                    mimeType: item.mimeType,
                    fileSize: item.fileSize,
                    ownerUid: item.ownerUid,
                    category: item.category,
                    canonicalPath: item.legacyPath,
                    createdAt: item.createdAt || new Date().toISOString(),
                    deletedAt: item.deletedAt || null,
                    deletionStatus: deletionJobs.get(item.legacyPath)?.status || (item.deletedAt ? "completed" : "active"),
                    deletionAttempts: deletionJobs.get(item.legacyPath)?.attempts || 0,
                    uploadDateKnown: true,
                    referenceCount: [...documents.values()].filter(document => JSON.stringify(document.data || {}).includes(item.legacyPath)).length
                }));
                const legacy = [...legacyInventory.values()].map(item => ({
                    id: item.id,
                    storageProvider: "github",
                    originalFilename: item.originalFilename,
                    mimeType: item.mimeType,
                    fileSize: item.fileSize,
                    ownerUid: item.ownerUid || null,
                    category: item.category,
                    canonicalPath: item.canonicalPath,
                    createdAt: item.uploadedAt || new Date().toISOString(),
                    deletedAt: item.deletedAt || null,
                    deletionStatus: deletionJobs.get(item.canonicalPath)?.status || (item.deletedAt ? "completed" : "active"),
                    deletionAttempts: deletionJobs.get(item.canonicalPath)?.attempts || 0,
                    uploadDateKnown: Boolean(item.uploadedAt),
                    isLegacy: true,
                    sourceKind: item.sourceKind,
                    referenceCount: [...documents.values()].filter(document => JSON.stringify(document.data || {}).includes(item.canonicalPath)).length
                }));
                return [...registered, ...legacy]
                    .filter(item => (!category || item.category === category) && (!provider || item.storageProvider === provider) &&
                        (status === "all" || (status === "deleted" ? Boolean(item.deletedAt) : !item.deletedAt)) &&
                        (!search || item.originalFilename.toLowerCase().includes(search.toLowerCase())))
                    .slice(0, limit + 1);
            },
            async getMediaById(id) {
                const item = [...metadata.values()].find(row => row.id === id);
                if (item) return item;
                const legacy = [...legacyInventory.values()].find(row => row.id === id);
                return legacy ? {
                    ...legacy,
                    storageProvider: "github",
                    legacyPath: legacy.canonicalPath,
                    createdAt: legacy.uploadedAt || new Date().toISOString(),
                    isLegacy: true,
                    deletionStatus: deletionJobs.get(legacy.canonicalPath)?.status || (legacy.deletedAt ? "completed" : "active"),
                    deletionAttempts: deletionJobs.get(legacy.canonicalPath)?.attempts || 0
                } : null;
            },
            async getLegacyMediaSource(id) {
                const item = [...legacyInventory.values()].find(row => row.id === id);
                return item ? { source: item.sourceKind, sourcePath: item.sourcePath, assetId: item.releaseAssetId } : null;
            },
            async getLegacyMediaByPath(canonicalPath) {
                const item = legacyInventory.get(canonicalPath);
                return item ? { source: item.sourceKind, sourcePath: item.sourcePath, assetId: item.releaseAssetId } : null;
            },
            async syncLegacyMedia(items) {
                let count = 0;
                for (const item of items) {
                    if (!legacyInventory.has(item.canonicalPath) && !metadata.has(item.canonicalPath)) count += 1;
                    if (!legacyInventory.get(item.canonicalPath)?.deletedAt) legacyInventory.set(item.canonicalPath, item);
                }
                return count;
            },
            async syncBackblazeMedia(items) {
                let count = 0;
                for (const item of items) {
                    if ([...metadata.values()].some(row => row.objectKey === item.objectKey)) continue;
                    const legacyPath = item.legacyPaths[0];
                    if (metadata.has(legacyPath)) continue;
                    metadata.set(legacyPath, {
                        ...item,
                        legacyPath,
                        storageProvider: "b2",
                        ownerUid: null,
                        createdAt: item.uploadedAt || new Date().toISOString()
                    });
                    count += 1;
                }
                return count;
            },
            async markLegacyDeleted(path) {
                const item = legacyInventory.get(path);
                if (item) item.deletedAt ||= new Date().toISOString();
            },
            async getReferences(canonicalPath, limit = 100) {
                return [...documents.entries()]
                    .filter(([, document]) => JSON.stringify(document.data || {}).includes(canonicalPath))
                    .slice(0, limit)
                    .map(([documentPath, document]) => ({
                        documentPath,
                        collectionPath: documentPath.split("/").slice(0, -1).join("/"),
                        documentId: documentPath.split("/").at(-1),
                        uploaderUid: document.data?.senderUid || document.data?.uploadedBy || null,
                        eventName: document.data?.eventName || null
                    }));
            },
            async getStats() {
                const rows = [...metadata.values(), ...legacyInventory.values()].filter(item => !item.deletedAt);
                const canonicalPath = item => item.legacyPath || item.canonicalPath;
                return {
                    totalCount: rows.length,
                    totalBytes: rows.reduce((total, item) => total + item.fileSize, 0),
                    imageCount: rows.filter(item => item.mimeType.startsWith("image/")).length,
                    videoCount: rows.filter(item => item.mimeType.startsWith("video/")).length,
                    otherCount: rows.filter(item => !item.mimeType.startsWith("image/") && !item.mimeType.startsWith("video/")).length,
                    sourceCounts: [...new Set(rows.map(item => item.category))].map(source => ({ source, count: rows.filter(item => item.category === source).length })),
                    pendingDeletionCount: [...deletionJobs.values()].filter(job => job.status === "pending" && !job.attempts).length,
                    failedDeletionCount: [...deletionJobs.values()].filter(job => job.status === "pending" && job.attempts > 0).length,
                    orphanCount: rows.filter(item => ![...documents.values()].some(document => JSON.stringify(document.data || {}).includes(canonicalPath(item)))).length
                };
            },
            async recordAudit(entry) { audits.push(entry); return entry.id; }
        },
        __CHAT_REPORT_STORE: {
            async createReport(report) {
                const existing = [...chatReports.values()].find(item => item.roomId === report.roomId && item.reporterUid === report.reporterUid && item.status === "open");
                const saved = existing ? { ...existing, reason: report.reason, updatedAt: new Date().toISOString() } : {
                    ...report, status: "open", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), reviewedAt: null, reviewedBy: null
                };
                chatReports.set(saved.id, saved);
                return saved;
            },
            async listReports({ limit = 25, offset = 0, status = "open" } = {}) {
                return [...chatReports.values()].filter(item => status === "all" || item.status === status)
                    .sort((left, right) => right.createdAt.localeCompare(left.createdAt)).slice(offset, offset + limit);
            },
            async getReport(id) { return chatReports.get(id) || null; },
            async markReviewed(id, adminUid) {
                const report = chatReports.get(id);
                if (!report) return null;
                report.status = "reviewed";
                report.reviewedAt ||= new Date().toISOString();
                report.reviewedBy ||= adminUid;
                return report;
            },
            async deleteReport(id, adminUid) {
                const report = chatReports.get(id);
                if (!report || report.status !== "reviewed") return false;
                chatReports.delete(id);
                chatReportAudits.push({ adminUid, reportId: id, action: "report_deleted" });
                return true;
            },
            async deleteReportedMessage({ reportId, messageId, adminUid }) {
                const report = chatReports.get(reportId);
                if (!report) return false;
                const path = `chats/${report.roomId}/messages/${messageId}`;
                if (!documents.delete(path)) return false;
                chatReportAudits.push({ adminUid, reportId, messageId, action: "message_deleted" });
                return true;
            },
            async recordAudit(entry) { chatReportAudits.push(entry); return entry.id; }
        },
        __CONTENT_REPORT_STORE: {
            async createReport(report) {
                const existing = [...contentReports.values()].find(item =>
                    item.reporterUid === report.reporterUid && item.targetPath === report.targetPath && item.status === "open");
                const saved = existing ? { ...existing, reason: report.reason, snapshot: report.snapshot, updatedAt: new Date().toISOString() } : {
                    ...report, status: "open", createdAt: new Date().toISOString(), reviewedAt: null, reviewedBy: null
                };
                contentReports.set(saved.id, saved);
                return saved;
            },
            async listReports({ limit = 25, offset = 0, status = "open" } = {}) {
                return [...contentReports.values()].filter(item => status === "all" || item.status === status)
                    .sort((left, right) => right.createdAt.localeCompare(left.createdAt)).slice(offset, offset + limit);
            },
            async getReport(id) { return contentReports.get(id) || null; },
            async markReviewed(id, adminUid, auditId) {
                const report = contentReports.get(id);
                if (!report) return null;
                report.status = "reviewed";
                report.reviewedAt ||= new Date().toISOString();
                report.reviewedBy ||= adminUid;
                contentReportAudits.push({ id: auditId, adminUid, reportId: id, action: "report_reviewed" });
                return report;
            },
            async deleteReport(id, adminUid) {
                const report = contentReports.get(id);
                if (!report || report.status !== "reviewed") return false;
                contentReports.delete(id);
                contentReportAudits.push({ adminUid, reportId: id, action: "report_deleted" });
                return true;
            },
            async recordAudit(entry) { contentReportAudits.push(entry); return entry.id; }
        },
        __MEDIA_LIFECYCLE_STORE: {
            async getDeletionJob(path) { return deletionJobs.get(path) || null; },
            async beginDeletion(path, requestedBy, scope) {
                const existing = deletionJobs.get(path);
                if (existing?.status === "completed") return existing;
                const job = existing || { canonicalPath: path, requestedBy, scope, status: "pending", attempts: 0 };
                if (scope === "global") job.scope = "global";
                deletionJobs.set(path, job);
                return job;
            },
            async completeDeletion(path) {
                const job = deletionJobs.get(path);
                if (job) job.status = "completed";
            },
            async recordDeletionFailure(path, error) {
                const job = deletionJobs.get(path);
                if (job) {
                    job.attempts += 1;
                    job.lastError = String(error?.message || error);
                }
            },
            async listPendingDeletions(limit = 25) {
                return [...deletionJobs.values()].filter(job => job.status === "pending").slice(0, limit);
            }
        },
        __PORTAL_STORE: {
            async get(path) {
                portalReads.push(path);
                if (path.startsWith("users/")) {
                    const uid = path.slice("users/".length);
                    return { data: { role: adminUids.includes(uid) ? "admin" : "user", ...(adminProfiles[uid] || {}) } };
                }
                return documents.get(path) || null;
            },
            async query(collectionPath) {
                if (collectionPath !== "users") return { documents: [] };
                return {
                    documents: adminUids.map(id => ({ id, data: { role: "admin", ...(adminProfiles[id] || {}) } }))
                };
            },
            async queryChatMessages(roomId, { limit = 51, cursor = null } = {}) {
                const prefix = `chats/${roomId}/messages/`;
                let rows = [...documents.entries()].filter(([path]) => path.startsWith(prefix)).map(([path, document]) => ({
                    id: path.slice(prefix.length), path, data: document.data
                })).sort((left, right) => String(right.data.createdAt).localeCompare(String(left.data.createdAt)) || right.id.localeCompare(left.id));
                if (cursor) rows = rows.filter(row => String(row.data.createdAt) < cursor.createdAt || (String(row.data.createdAt) === cursor.createdAt && row.id < cursor.id));
                return rows.slice(0, limit);
            },
            async findMediaReferences(canonicalPath, limit = 450) {
                return [...documents.entries()]
                    .filter(([, document]) => JSON.stringify(document.data || {}).includes(canonicalPath))
                    .slice(0, limit)
                    .map(([path, document]) => ({
                        path,
                        collectionPath: path.split("/").slice(0, -1).join("/"),
                        revision: document.revision || 1,
                        data: document.data
                    }));
            },
            async getCollectionRevision() { return 1; },
            async applyWrites(_expectedDocuments, _expectedCollections, writes) {
                writes.forEach(write => documents.set(write.path, {
                    data: write.data,
                    revision: (documents.get(write.path)?.revision || 1) + 1
                }));
                return true;
            }
        }
    };
    return { env, objects, metadata, legacyInventory, deletionJobs, portalReads, audits, chatReports, chatReportAudits, contentReports, contentReportAudits };
}

function authHeaders(token, extra = {}) {
    return { Authorization: `Bearer ${token}`, ...extra };
}

test("private Worker routes require an admin-provisioned portal member profile", async () => {
    const { env } = makeEnvironment();
    const getProfile = env.__PORTAL_STORE.get.bind(env.__PORTAL_STORE);
    env.__PORTAL_STORE.get = async path => path === "users/unapproved-user" ? null : getProfile(path);
    const outsiderToken = await tokenFor("unapproved-user");
    const outsiderResponse = await withFetch(async () => { throw new Error("Unexpected outbound request"); }, () => worker.fetch(
        new Request("https://worker.example/database", {
            method: "POST",
            headers: { ...authHeaders(outsiderToken), "Content-Type": "application/json" },
            body: JSON.stringify({ action: "query", collectionPath: "blogs" })
        }), env
    ));

    assert.equal(outsiderResponse.status, 403);
    assert.equal((await outsiderResponse.json()).code, "PORTAL_MEMBERSHIP_REQUIRED");

    const memberToken = await tokenFor("approved-user");
    const memberResponse = await withFetch(async () => { throw new Error("Unexpected outbound request"); }, () => worker.fetch(
        new Request("https://worker.example/database", {
            method: "POST",
            headers: { ...authHeaders(memberToken), "Content-Type": "application/json" },
            body: JSON.stringify({ action: "query", collectionPath: "blogs" })
        }), env
    ));
    assert.equal(memberResponse.status, 200, await memberResponse.clone().text());
});

function imageForm(imageBytes, purpose, assetId) {
    const form = new FormData();
    form.append("image", new File([imageBytes], "test.jpg", { type: "image/jpeg" }));
    form.append("purpose", purpose);
    if (assetId) form.append("assetId", assetId);
    return form;
}

test("photo uploads use Backblaze B2 and retain the controlled legacy photo URL", async () => {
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
        assert.equal(objects.b2.size, 1);
        assert.equal(metadata.get(new URL(result.url).pathname).storageProvider, "b2");

        const download = await worker.fetch(new Request(result.url, { headers: authHeaders(token) }), env);
        assert.equal(download.status, 200);
        assert.equal(download.headers.get("Cache-Control"), "private, max-age=300");
        assert.deepEqual(new Uint8Array(await download.arrayBuffer()), bytes);
    });
});

test("chat reports require room access; admins can inspect private B2 attachments and review reports", async () => {
    const roomId = "dm_member-1_other-user";
    const reportId = "691b13fb-9bbb-4c7f-bbfb-3bb6e97a8345";
    const mediaId = "4cb5dc3d-0aeb-4bc5-9d79-b95334408bad";
    const mediaUrl = `https://worker.example/media/chat/${mediaId}`;
    const documents = new Map([[`chats/${roomId}/messages/message-1`, {
        data: { senderUid: "member-1", senderName: "Mitglied", text: "Bitte prüfen", createdAt: "2026-12-01T10:00:00.000Z", mediaUrl, mediaName: "beleg.pdf", mediaType: "application/pdf" }
    }]]);
    const { env, metadata, chatReports, chatReportAudits } = makeEnvironment({ adminUids: ["admin-1"], documents });
    metadata.set(new URL(mediaUrl).pathname, {
        id: mediaId, storageProvider: "b2", objectKey: `chat/${mediaId}/private.pdf`, originalFilename: "beleg.pdf",
        mimeType: "application/pdf", fileSize: 1024, ownerUid: "member-1", category: "chat",
        legacyPath: new URL(mediaUrl).pathname, createdAt: "2026-12-01T10:00:00.000Z", deletedAt: null
    });
    chatReports.set(reportId, {
        id: reportId, roomId, reporterUid: "member-1", reason: "Bitte prüfen", status: "open",
        createdAt: "2026-12-01T10:01:00.000Z", updatedAt: "2026-12-01T10:01:00.000Z", reviewedAt: null, reviewedBy: null
    });
    const memberToken = await tokenFor("member-1");
    const strangerToken = await tokenFor("stranger");
    const adminToken = await tokenFor("admin-1");

    const submitted = await worker.fetch(new Request("https://worker.example/chat-reports", {
        method: "POST", headers: authHeaders(memberToken, { "Content-Type": "application/json" }),
        body: JSON.stringify({ roomId, reason: "Bitte prüfen" })
    }), env);
    assert.equal(submitted.status, 201);
    assert.equal([...chatReports.values()].some(report => report.reporterUid === "member-1"), true);

    const deniedReport = await worker.fetch(new Request("https://worker.example/chat-reports", {
        method: "POST", headers: authHeaders(strangerToken, { "Content-Type": "application/json" }),
        body: JSON.stringify({ roomId, reason: "fremder Chat" })
    }), env);
    assert.equal(deniedReport.status, 403);

    const deniedAdminPanel = await worker.fetch(new Request("https://worker.example/admin/chat-reports"), env);
    assert.equal(deniedAdminPanel.status, 401);
    const deniedList = await worker.fetch(new Request("https://worker.example/admin/chat-reports", { headers: authHeaders(memberToken) }), env);
    assert.equal(deniedList.status, 403);

    const reportList = await worker.fetch(new Request("https://worker.example/admin/chat-reports", {
        headers: authHeaders(adminToken)
    }), env);
    assert.equal(reportList.status, 200);
    const listResult = await reportList.json();
    assert.equal(listResult.items[0].roomLabel, "Privater Chat");
    assert.equal(Object.hasOwn(listResult.items[0], "roomId"), false);

    const details = await worker.fetch(new Request(`https://worker.example/admin/chat-reports/${reportId}`, {
        headers: authHeaders(adminToken)
    }), env);
    assert.equal(details.status, 200);
    const result = await details.json();
    assert.equal(result.report.roomLabel, "Privater Chat");
    assert.equal(Object.hasOwn(result.report, "roomId"), false);
    assert.equal(result.messages[0].text, "Bitte prüfen");
    assert.equal(result.messages[0].attachments[0].filename, "beleg.pdf");
    assert.match(result.messages[0].attachments[0].previewUrl, new RegExp(`/admin/media-preview/${mediaId}\\?expires=`));
    assert.equal(chatReportAudits.some(entry => entry.action === "report_opened" && entry.adminUid === "admin-1"), true);

    const prematureDelete = await worker.fetch(new Request(`https://worker.example/admin/chat-reports/${reportId}`, {
        method: "DELETE", headers: authHeaders(adminToken)
    }), env);
    assert.equal(prematureDelete.status, 409);

    const reviewed = await worker.fetch(new Request(`https://worker.example/admin/chat-reports/${reportId}/review`, {
        method: "POST", headers: authHeaders(adminToken, { "Content-Type": "application/json" }), body: "{}"
    }), env);
    assert.equal(reviewed.status, 200);
    assert.equal((await reviewed.json()).report.status, "reviewed");
    assert.equal(chatReportAudits.some(entry => entry.action === "report_reviewed"), true);

    const deniedDelete = await worker.fetch(new Request(`https://worker.example/admin/chat-reports/${reportId}`, {
        method: "DELETE", headers: authHeaders(memberToken)
    }), env);
    assert.equal(deniedDelete.status, 403);
    const deleted = await worker.fetch(new Request(`https://worker.example/admin/chat-reports/${reportId}`, {
        method: "DELETE", headers: authHeaders(adminToken)
    }), env);
    assert.equal(deleted.status, 200);
    assert.equal((await deleted.json()).deleted, true);
    assert.equal(chatReports.has(reportId), false);
    assert.equal(chatReportAudits.some(entry => entry.action === "report_deleted" && entry.adminUid === "admin-1"), true);
});

test("only admins can delete a specific message from its reported chat and the action is audited", async () => {
    const reportId = "a36d7d1a-079e-4bcc-b7fb-1d711d7864cd";
    const roomId = "global";
    const messageId = "message-1";
    const documents = new Map([
        [`chats/${roomId}/messages/${messageId}`, { data: { text: "zu entfernen" } }],
        [`chats/${roomId}/messages/message-2`, { data: { text: "bleibt bestehen" } }],
        ["chats/tag_private/messages/message-1", { data: { text: "anderer Raum" } }]
    ]);
    const { env, chatReports, chatReportAudits } = makeEnvironment({ adminUids: ["admin-1"], documents });
    chatReports.set(reportId, { id: reportId, roomId, status: "open", reporterUid: "member-1", reason: "Bitte prüfen" });
    const memberToken = await tokenFor("member-1");
    const adminToken = await tokenFor("admin-1");
    const path = `https://worker.example/admin/chat-reports/${reportId}/messages/${messageId}`;

    const denied = await worker.fetch(new Request(path, { method: "DELETE", headers: authHeaders(memberToken) }), env);
    assert.equal(denied.status, 403);
    assert.equal(documents.has(`chats/${roomId}/messages/${messageId}`), true);

    const response = await worker.fetch(new Request(path, { method: "DELETE", headers: authHeaders(adminToken) }), env);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).deleted, true);
    assert.equal(documents.has(`chats/${roomId}/messages/${messageId}`), false);
    assert.equal(documents.has(`chats/${roomId}/messages/message-2`), true);
    assert.equal(documents.has("chats/tag_private/messages/message-1"), true);
    assert.equal(chatReportAudits.some(entry => entry.action === "message_deleted" && entry.messageId === messageId), true);
});

test("admin media inventory discovers unregistered Backblaze objects and previews them through the Worker", async () => {
    const { env, objects, metadata } = makeEnvironment({ adminUids: ["b2-admin"] });
    const token = await tokenFor("b2-admin");
    const assetId = "a7e70944-2e96-4360-b177-bbdcff441e67";
    const uploadId = "3ea41217-2d60-482b-8db6-a85c0f7a20fd";
    const checksum = "a".repeat(64);
    const objectKey = `blog/${assetId}-${uploadId}/${checksum}.jpg`;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x11]);
    objects.b2.set(objectKey, { bytes, options: { contentType: "image/jpeg" } });

    const sync = await worker.fetch(new Request("https://worker.example/admin/media/sync-b2", {
        method: "POST",
        headers: authHeaders(token, { "Content-Type": "application/json" }),
        body: JSON.stringify({})
    }), env);
    assert.equal(sync.status, 200);
    assert.equal((await sync.json()).registeredCount, 1);
    const repeatedSync = await worker.fetch(new Request("https://worker.example/admin/media/sync-b2", {
        method: "POST",
        headers: authHeaders(token, { "Content-Type": "application/json" }),
        body: JSON.stringify({})
    }), env);
    assert.equal((await repeatedSync.json()).registeredCount, 0);
    const registered = metadata.get(`/photo/blog/${assetId}.jpg`);
    assert.equal(registered.objectKey, objectKey);
    assert.equal(registered.storageProvider, "b2");

    const listing = await worker.fetch(new Request("https://worker.example/admin/media?provider=b2", {
        headers: authHeaders(token)
    }), env);
    assert.equal(listing.status, 200);
    const page = await listing.json();
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0].storageProvider, "b2");
    assert.equal(page.items[0].canonicalPath, `/photo/blog/${assetId}.jpg`);

    const previewLink = await worker.fetch(new Request(`https://worker.example/admin/media/${registered.id}/preview`, {
        headers: authHeaders(token)
    }), env);
    const previewUrl = (await previewLink.json()).url;
    const preview = await worker.fetch(new Request(previewUrl), env);
    assert.equal(preview.status, 200);
    assert.deepEqual(new Uint8Array(await preview.arrayBuffer()), bytes);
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

test("voice messages use private audio storage and signed inline playback", async () => {
    const documents = new Map();
    const { env, objects, metadata } = makeEnvironment({ documents });
    const token = await tokenFor("member-1");
    const bytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]);

    await withFetch(async () => { throw new Error("Unexpected outbound request"); }, async () => {
        const upload = await worker.fetch(new Request("https://worker.example/media-upload", {
            method: "POST",
            headers: authHeaders(token, {
                "Content-Type": "audio/webm;codecs=opus",
                "X-Media-Purpose": "chat",
                "X-Media-Name": encodeURIComponent("sprachnachricht.weba"),
                "X-Media-Length": String(bytes.byteLength)
            }),
            body: bytes
        }), env);
        assert.equal(upload.status, 200, await upload.clone().text());
        const uploaded = await upload.json();
        const legacyPath = new URL(uploaded.url).pathname;
        assert.equal(uploaded.mediaType, "audio/webm");
        assert.equal(metadata.get(legacyPath).mimeType, "audio/webm");
        assert.equal(objects.b2.size, 1);

        const contextPath = "chats/global/messages/voice-message-1";
        documents.set(contextPath, { data: {
            senderUid: "member-1",
            mediaUrl: uploaded.url,
            mediaName: uploaded.name,
            mediaType: uploaded.mediaType,
            messageType: "voice",
            voiceDurationSeconds: 8
        } });
        const signedResponse = await worker.fetch(new Request("https://worker.example/media-url", {
            method: "POST",
            headers: authHeaders(token, { "Content-Type": "application/json" }),
            body: JSON.stringify({ path: legacyPath, contextPath })
        }), env);
        assert.equal(signedResponse.status, 200);
        const signed = await signedResponse.json();
        const download = await worker.fetch(new Request(signed.url), env);
        assert.equal(download.status, 200);
        assert.equal(download.headers.get("Content-Type"), "audio/webm");
        assert.match(download.headers.get("Content-Disposition"), /^inline; filename\*=UTF-8''sprachnachricht\.weba$/);
        assert.deepEqual(new Uint8Array(await download.arrayBuffer()), bytes);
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

        const oversizedAudio = await worker.fetch(new Request("https://worker.example/media-upload", {
            method: "POST",
            headers: authHeaders(token, {
                "Content-Type": "audio/webm",
                "X-Media-Purpose": "chat",
                "X-Media-Name": "voice.weba",
                "X-Media-Length": String(10 * 1024 * 1024 + 1)
            }),
            body: new Uint8Array([1])
        }), env);
        assert.equal(oversizedAudio.status, 413);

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

test("global asset deletion removes shared application references and the physical object", async () => {
    const mediaId = "a7e70944-2e96-4360-b177-bbdcff441e67";
    const documents = new Map();
    const { env, objects } = makeEnvironment({ documents });
    const ownerToken = await tokenFor("asset-owner");
    const otherToken = await tokenFor("other-member");
    const bytes = new TextEncoder().encode("shared attachment");

    await withFetch(async () => { throw new Error("Unexpected outbound request"); }, async () => {
        const upload = await worker.fetch(new Request("https://worker.example/media-upload", {
            method: "POST",
            headers: authHeaders(ownerToken, {
                "Content-Type": "application/pdf",
                "X-Media-Purpose": "chat",
                "X-Media-Name": encodeURIComponent("shared.pdf"),
                "X-Media-Length": String(bytes.byteLength)
            }),
            body: bytes
        }), env);
        const mediaUrl = (await upload.json()).url;
        documents.set("chats/global/messages/message-1", {
            data: { senderUid: "asset-owner", mediaUrl, text: `file ${mediaUrl}` }
        });
        documents.set("blogs/post-1", { data: { content: `![shared](${mediaUrl})` } });
        documents.set("users/asset-owner", { data: { photoURL: mediaUrl, displayName: "Owner" } });

        const denied = await worker.fetch(new Request(mediaUrl, {
            method: "DELETE",
            headers: authHeaders(otherToken)
        }), env);
        assert.equal(denied.status, 403);
        assert.equal(objects.b2.size, 1);

        const deleted = await worker.fetch(new Request(mediaUrl, {
            method: "DELETE",
            headers: authHeaders(ownerToken)
        }), env);
        assert.equal(deleted.status, 200);
        assert.equal((await deleted.json()).physicalDeleted, true);
        assert.equal(objects.b2.size, 0);
        assert.equal(JSON.stringify([...documents.values()]).includes(mediaUrl), false);
        const inaccessible = await worker.fetch(new Request(mediaUrl, { headers: authHeaders(ownerToken) }), env);
        assert.notEqual(inaccessible.status, 200);
    });
});

test("orphan cleanup waits for shared references and retries after offline message removal", async () => {
    const mediaId = "a7e70944-2e96-4360-b177-bbdcff441e67";
    const documents = new Map();
    const { env, objects, deletionJobs } = makeEnvironment({ documents });
    const ownerToken = await tokenFor("album-owner");
    const bytes = new TextEncoder().encode("still referenced");

    await withFetch(async () => { throw new Error("Unexpected outbound request"); }, async () => {
        const upload = await worker.fetch(new Request("https://worker.example/media-upload", {
            method: "POST",
            headers: authHeaders(ownerToken, {
                "Content-Type": "application/pdf",
                "X-Media-Purpose": "album",
                "X-Media-Id": mediaId,
                "X-Media-Name": encodeURIComponent("shared.pdf"),
                "X-Media-Length": String(bytes.byteLength)
            }),
            body: bytes
        }), env);
        const mediaUrl = (await upload.json()).url;
        documents.set(`galleryPhotos/${mediaId}`, {
            data: { uploadStatus: "ready", mediaUrl, uploadedBy: "album-owner" }
        });
        documents.set("chats/global/messages/offline-message", {
            data: { senderUid: "album-owner", mediaUrl }
        });

        const retained = await worker.fetch(new Request(`${mediaUrl}?scope=orphan`, {
            method: "DELETE",
            headers: authHeaders(ownerToken)
        }), env);
        assert.equal(retained.status, 200);
        assert.equal((await retained.json()).retained, true);
        assert.equal(objects.b2.size, 1);
        assert.equal(deletionJobs.get(`/media/album/${mediaId}`).status, "pending");

        documents.delete(`galleryPhotos/${mediaId}`);
        let scheduledTasks = [];
        await worker.scheduled({}, env, { waitUntil: promise => scheduledTasks.push(promise) });
        await Promise.all(scheduledTasks);
        assert.equal(objects.b2.size, 1);

        documents.delete("chats/global/messages/offline-message");
        scheduledTasks = [];
        await worker.scheduled({}, env, { waitUntil: promise => scheduledTasks.push(promise) });
        await Promise.all(scheduledTasks);
        assert.equal(objects.b2.size, 0);
        assert.equal(deletionJobs.get(`/media/album/${mediaId}`).status, "completed");
    });
});

test("failed physical deletion remains durable and scheduled retry finishes it", async () => {
    const { env, objects, deletionJobs } = makeEnvironment();
    const token = await tokenFor("retry-owner");
    const bytes = new TextEncoder().encode("retry this");
    let deleteAttempts = 0;
    const backend = env.__MEDIA_STORAGE_BACKENDS.b2;
    const originalDelete = backend.deleteFile;
    backend.deleteFile = async key => {
        deleteAttempts += 1;
        if (deleteAttempts === 1) throw new Error("temporary object storage failure");
        return originalDelete(key);
    };

    await withFetch(async () => { throw new Error("Unexpected outbound request"); }, async () => {
        const upload = await worker.fetch(new Request("https://worker.example/media-upload", {
            method: "POST",
            headers: authHeaders(token, {
                "Content-Type": "application/pdf",
                "X-Media-Purpose": "chat",
                "X-Media-Name": encodeURIComponent("retry.pdf"),
                "X-Media-Length": String(bytes.byteLength)
            }),
            body: bytes
        }), env);
        const mediaUrl = (await upload.json()).url;
        const deletion = await worker.fetch(new Request(mediaUrl, {
            method: "DELETE",
            headers: authHeaders(token)
        }), env);
        assert.equal(deletion.status, 502);
        const path = new URL(mediaUrl).pathname;
        assert.equal(deletionJobs.get(path).status, "pending");
        assert.equal(objects.b2.size, 1);

        const scheduledTasks = [];
        await worker.scheduled({}, env, { waitUntil: promise => scheduledTasks.push(promise) });
        await Promise.all(scheduledTasks);
        assert.equal(deleteAttempts, 2);
        assert.equal(objects.b2.size, 0);
        assert.equal(deletionJobs.get(path).status, "completed");
    });
});

test("photo uploads refuse to fall back to GitHub when Backblaze B2 is disabled", async () => {
    const { env, objects, metadata } = makeEnvironment({ adminUids: ["admin-1"] });
    env.MEDIA_STORAGE_ENABLED = "false";
    const token = await tokenFor("admin-1");
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x03]);
    await withFetch(async url => { throw new Error(`Unexpected outbound request: ${url}`); }, async () => {
        const upload = await worker.fetch(new Request("https://worker.example/upload", {
            method: "POST",
            headers: authHeaders(token),
            body: imageForm(bytes, "blog")
        }), env);
        assert.equal(upload.status, 503);
        assert.equal(objects.neon.size, 0);
        assert.equal(objects.b2.size, 0);
        assert.equal(metadata.size, 0);
    });
});

test("media uploads identify a missing media lifecycle migration", async () => {
    const { env, objects, metadata } = makeEnvironment();
    env.__MEDIA_LIFECYCLE_STORE.getDeletionJob = async () => {
        throw Object.assign(new Error('relation "media_deletion_jobs" does not exist'), { code: "42P01" });
    };
    const token = await tokenFor("member-1");
    const imageBytes = new Uint8Array([0xff, 0xd8, 0xff, 0x03]);
    const fileBytes = new TextEncoder().encode("private chat attachment");

    await withFetch(async url => { throw new Error(`Unexpected outbound request: ${url}`); }, async () => {
        const photoUpload = await worker.fetch(new Request("https://worker.example/upload", {
            method: "POST",
            headers: authHeaders(token),
            body: imageForm(imageBytes, "chat")
        }), env);
        assert.equal(photoUpload.status, 412);
        assert.match((await photoUpload.json()).error, /0008_media_lifecycle\.sql/);

        const mediaUpload = await worker.fetch(new Request("https://worker.example/media-upload", {
            method: "POST",
            headers: authHeaders(token, {
                "Content-Type": "application/pdf",
                "X-Media-Purpose": "chat",
                "X-Media-Name": encodeURIComponent("message.pdf"),
                "X-Media-Length": String(fileBytes.byteLength)
            }),
            body: fileBytes
        }), env);
        assert.equal(mediaUpload.status, 412);
        assert.match((await mediaUpload.json()).error, /0008_media_lifecycle\.sql/);
    });

    assert.equal(objects.b2.size, 0);
    assert.equal(metadata.size, 0);
});

test("generic media uploads refuse to fall back to GitHub when Backblaze B2 is disabled", async () => {
    const { env, objects, metadata } = makeEnvironment();
    env.MEDIA_STORAGE_ENABLED = "false";
    const token = await tokenFor("member-1");
    const bytes = new TextEncoder().encode("private chat attachment");
    await withFetch(async url => { throw new Error(`Unexpected outbound request: ${url}`); }, async () => {
        const upload = await worker.fetch(new Request("https://worker.example/media-upload", {
            method: "POST",
            headers: authHeaders(token, {
                "Content-Type": "application/pdf",
                "X-Media-Purpose": "chat",
                "X-Media-Name": encodeURIComponent("message.pdf"),
                "X-Media-Length": String(bytes.byteLength)
            }),
            body: bytes
        }), env);
        assert.equal(upload.status, 503);
        assert.equal(objects.neon.size, 0);
        assert.equal(objects.b2.size, 0);
        assert.equal(metadata.size, 0);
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
        assert.equal(result.results[0].storageProvider, "b2");
        assert.equal(objects.b2.size, 1);
        assert.equal(metadata.get(`/photo/blog/${filename}`).fileSize, bytes.byteLength);
        assert.equal(githubRequests.some(request => request.method === "DELETE"), false);
    });
});

test("admin media endpoints expose private-chat metadata to admins and delete only through audited reference-aware flow", async () => {
    const documents = new Map();
    const { env, objects, metadata, audits } = makeEnvironment({ adminUids: ["media-admin"], documents });
    const adminToken = await tokenFor("media-admin");
    const memberToken = await tokenFor("chat-member");
    const bytes = new TextEncoder().encode("private chat attachment");

    await withFetch(async () => { throw new Error("Unexpected outbound request"); }, async () => {
        const upload = await worker.fetch(new Request("https://worker.example/media-upload", {
            method: "POST",
            headers: authHeaders(memberToken, {
                "Content-Type": "application/pdf",
                "X-Media-Purpose": "chat",
                "X-Media-Name": encodeURIComponent("private-agenda.pdf"),
                "X-Media-Length": String(bytes.byteLength)
            }),
            body: bytes
        }), env);
        assert.equal(upload.status, 200);
        const mediaUrl = (await upload.json()).url;
        const canonicalPath = new URL(mediaUrl).pathname;
        const media = metadata.get(canonicalPath);
        documents.set("chats/private-room/messages/message-1", {
            data: { senderUid: "chat-member", mediaUrl, text: "Private conversation" },
            revision: 1
        });

        const denied = await worker.fetch(new Request("https://worker.example/admin/media"), env);
        assert.equal(denied.status, 401);
        const nonAdmin = await worker.fetch(new Request("https://worker.example/admin/media", {
            headers: authHeaders(memberToken)
        }), env);
        assert.equal(nonAdmin.status, 403);

        const inventory = await worker.fetch(new Request("https://worker.example/admin/media?source=chat" , {
            headers: authHeaders(adminToken)
        }), env);
        assert.equal(inventory.status, 200);
        const page = await inventory.json();
        assert.equal(page.items.length, 1);
        assert.equal(page.items[0].referenceCount, 1);
        assert.equal(page.items[0].storageProvider, "b2");
        assert.equal(Object.hasOwn(page.items[0], "objectKey"), false);

        const detailResponse = await worker.fetch(new Request(`https://worker.example/admin/media/${media.id}`, {
            headers: authHeaders(adminToken)
        }), env);
        assert.equal(detailResponse.status, 200);
        const detail = await detailResponse.json();
        assert.equal(detail.references[0].documentPath, "chats/private-room/messages/message-1");
        assert.equal(detail.references[0].uploaderUid, "chat-member");

        const previewResponse = await worker.fetch(new Request(`https://worker.example/admin/media/${media.id}/preview`, {
            headers: authHeaders(adminToken)
        }), env);
        assert.equal(previewResponse.status, 200);
        const previewUrl = (await previewResponse.json()).url;
        const preview = await worker.fetch(new Request(previewUrl), env);
        assert.equal(preview.status, 200);
        assert.match(preview.headers.get("Content-Disposition"), /^inline;/);
        assert.equal(preview.headers.get("X-Content-Type-Options"), "nosniff");
        assert.deepEqual(new Uint8Array(await preview.arrayBuffer()), bytes);

        const removedReference = await worker.fetch(new Request(`https://worker.example/admin/media/${media.id}/references/remove`, {
            method: "POST",
            headers: authHeaders(adminToken, { "Content-Type": "application/json" }),
            body: JSON.stringify({ documentPath: "chats/private-room/messages/message-1", reason: "Test cleanup" })
        }), env);
        assert.equal(removedReference.status, 200);
        assert.equal((await removedReference.json()).remainingReferences, 0);
        assert.equal(JSON.stringify(documents.get("chats/private-room/messages/message-1").data).includes(canonicalPath), false);
        assert.equal(objects.b2.size, 1);

        const deleted = await worker.fetch(new Request(`https://worker.example/admin/media/${media.id}`, {
            method: "DELETE",
            headers: authHeaders(adminToken, { "Content-Type": "application/json" }),
            body: JSON.stringify({ confirmGlobal: true, reason: "Test deletion" })
        }), env);
        assert.equal(deleted.status, 200);
        assert.equal((await deleted.json()).physicalDeleted, true);
        assert.equal(objects.b2.size, 0);
        assert.ok(audits.some(entry => entry.action === "preview" && entry.adminUid === "media-admin"));
        assert.ok(audits.some(entry => entry.action === "reference_removed"));
        assert.ok(audits.some(entry => entry.action === "delete_completed"));
    });
});

test("admin legacy inventory sync indexes GitHub media and uses server-side private previews and deletion", async () => {
    const { env, legacyInventory, audits } = makeEnvironment({ adminUids: ["legacy-admin"] });
    env.MEDIA_STORAGE_ENABLED = "false";
    const token = await tokenFor("legacy-admin");
    const mediaId = "a7e70944-2e96-4360-b177-bbdcff441e67";
    const fileName = `${mediaId}.jpg`;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x11, 0x12]);
    const githubRequests = [];

    await withFetch(async (url, options = {}) => {
        githubRequests.push({ url, method: options.method || "GET", accept: options.headers?.Accept });
        if (url.includes("/git/trees/main?recursive=1")) {
            return new Response(JSON.stringify({ tree: [{ type: "blob", path: `photos/blog/${fileName}`, size: bytes.byteLength }] }));
        }
        if (url.includes("/releases/tags/huettenportal-private-media")) {
            return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
        }
        if (url.includes(`/contents/photos/blog/${fileName}?ref=main`) && options.headers?.Accept === "application/vnd.github.raw+json") {
            return new Response(bytes);
        }
        if (url.includes(`/contents/photos/blog/${fileName}?ref=main`) && options.method === "GET") {
            return new Response(JSON.stringify({ sha: "github-blob-sha" }));
        }
        if (url.includes(`/contents/photos/blog/${fileName}`) && options.method === "DELETE") {
            return new Response(JSON.stringify({ content: null }));
        }
        throw new Error(`Unexpected GitHub request: ${url}`);
    }, async () => {
        const sync = await worker.fetch(new Request("https://worker.example/admin/media/sync-legacy", {
            method: "POST",
            headers: authHeaders(token, { "Content-Type": "application/json" }),
            body: JSON.stringify({})
        }), env);
        assert.equal(sync.status, 200);
        assert.equal((await sync.json()).syncedCount, 1);
        const legacy = legacyInventory.get(`/photo/blog/${fileName}`);
        assert.ok(legacy);
        assert.equal(legacy.sourceKind, "photo");

        const page = await worker.fetch(new Request("https://worker.example/admin/media?provider=github", {
            headers: authHeaders(token)
        }), env);
        assert.equal(page.status, 200);
        const media = (await page.json()).items[0];
        assert.equal(media.storageProvider, "github");
        assert.equal(media.uploadDateKnown, false);
        assert.equal(Object.hasOwn(media, "sourcePath"), false);

        const previewResponse = await worker.fetch(new Request(`https://worker.example/admin/media/${media.id}/preview`, {
            headers: authHeaders(token)
        }), env);
        const previewUrl = (await previewResponse.json()).url;
        const preview = await worker.fetch(new Request(previewUrl), env);
        assert.equal(preview.status, 200);
        assert.equal(preview.headers.get("Content-Type"), "image/jpeg");
        assert.deepEqual(new Uint8Array(await preview.arrayBuffer()), bytes);

        const deletion = await worker.fetch(new Request(`https://worker.example/admin/media/${media.id}`, {
            method: "DELETE",
            headers: authHeaders(token, { "Content-Type": "application/json" }),
            body: JSON.stringify({ confirmGlobal: true, reason: "Legacy cleanup" })
        }), env);
        assert.equal(deletion.status, 200);
        assert.equal(legacyInventory.get(`/photo/blog/${fileName}`).deletedAt !== null, true);
        assert.ok(githubRequests.some(request => request.method === "DELETE"));
        assert.ok(audits.some(entry => entry.action === "inventory_synced"));
    });
});

test("content reports resolve trusted Blog data, honor admin email preferences, and require admin access", async () => {
    const reportId = "1d755760-865b-4b33-a907-92cb869d22cd";
    const documents = new Map([
        ["blogs/post-1", {
            path: "blogs/post-1",
            data: { title: "Portal-Beitrag", author: "Mitglied", content: "Der echte Beitragstext", createdAt: "2026-12-01T10:00:00.000Z" }
        }],
        ["blogs/post-2", {
            path: "blogs/post-2",
            data: { title: "Zweiter Beitrag", author: "Mitglied", content: "Zweiter Inhalt", createdAt: "2026-12-02T10:00:00.000Z" }
        }]
    ]);
    const { privateKey: servicePrivateKey } = await generateKeyPair("RS256");
    const { env, contentReports, contentReportAudits } = makeEnvironment({
        adminUids: ["admin-on", "admin-off"],
        adminProfiles: {
            "admin-on": {
                email: "reports@example.test",
                name: "Admin aktiv",
                notificationPreferences: { emailEnabled: true, contentReports: true },
                pushPreferences: { pushEnabled: true, contentReports: true },
                pushDevices: {
                    "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa": {
                        token: "admin-device-token",
                        permissionState: "granted",
                        enabled: true,
                        registered: true
                    }
                }
            },
            "admin-off": { email: "muted@example.test", name: "Admin stumm", notificationPreferences: { emailEnabled: true, contentReports: false } }
        },
        documents
    });
    env.GITHUB_TOKEN = "isolated-test-token";
    env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
        client_email: "worker@example.test",
        private_key: await exportPKCS8(servicePrivateKey)
    });
    const memberToken = await tokenFor("member-1");
    const strangerToken = await tokenFor("stranger");
    const adminToken = await tokenFor("admin-on");
    const archivedEmails = [];
    const pushMessages = [];
    let failEmailArchive = false;

    await withFetch(async (url, options = {}) => {
        if (url === "https://oauth2.googleapis.com/token") {
            return new Response(JSON.stringify({ access_token: "google-access-token" }), { status: 200 });
        }
        if (url.startsWith(`https://fcm.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/messages:send`)) {
            pushMessages.push(JSON.parse(options.body).message);
            return new Response(JSON.stringify({ name: "projects/media-storage-test/messages/test-message" }), { status: 200 });
        }
        if (url.endsWith("/actions/variables/EMAIL_ENABLED")) {
            return new Response(JSON.stringify({ value: "true" }), { status: 200 });
        }
        if (url.includes("/contents/issues/") && options.method === "PUT") {
            if (failEmailArchive) {
                failEmailArchive = false;
                return new Response("archive unavailable", { status: 503 });
            }
            archivedEmails.push(JSON.parse(options.body));
            return new Response(JSON.stringify({ content: { path: "issues/report.md" } }), { status: 201 });
        }
        throw new Error(`Unexpected email repository request: ${url}`);
    }, async () => {
        const submission = await worker.fetch(new Request("https://worker.example/content-reports", {
            method: "POST",
            headers: authHeaders(memberToken, { "Content-Type": "application/json" }),
            body: JSON.stringify({
                targetType: "blog_post",
                targetId: "post-1",
                reason: "Bitte prüfen",
                snapshot: { content: "forged client content" }
            })
        }), env);
        assert.equal(submission.status, 201, await submission.clone().text());
        const submittedReport = await submission.json();
        assert.equal(submittedReport.notificationQueued, true);
        const stored = contentReports.get(submittedReport.report.id);
        assert.equal(stored.snapshot.content, "Der echte Beitragstext");
        assert.equal(stored.snapshot.content.includes("forged"), false);
        assert.equal(archivedEmails.length, 1);
        const emailArchive = Buffer.from(archivedEmails[0].content, "base64").toString("utf8");
        assert.match(emailArchive, /reports@example\.test/);
        assert.doesNotMatch(emailArchive, /muted@example\.test/);
        assert.match(emailArchive, /notification_type: contentReports/);
        assert.equal(pushMessages.length, 1);
        assert.equal(pushMessages[0].notification, undefined);
        assert.equal(pushMessages[0].data.body, "Ein Inhalt wurde zur Prüfung gemeldet. Öffne den Bereich Meldungen.");
        assert.match(pushMessages[0].data.url, /\/admin\.html\?view=chat-reports$/);
        assert.doesNotMatch(JSON.stringify(pushMessages[0]), /Bitte prüfen|Der echte Beitragstext/);

        const denied = await worker.fetch(new Request("https://worker.example/admin/content-reports", {
            headers: authHeaders(strangerToken)
        }), env);
        assert.equal(denied.status, 403);

        const list = await worker.fetch(new Request("https://worker.example/admin/content-reports?limit=1&status=open", {
            headers: authHeaders(adminToken)
        }), env);
        assert.equal(list.status, 200);
        assert.equal((await list.json()).items.length, 1);

        const details = await worker.fetch(new Request(`https://worker.example/admin/content-reports/${stored.id}`, {
            headers: authHeaders(adminToken)
        }), env);
        assert.equal(details.status, 200);
        assert.equal((await details.json()).report.snapshot.content, "Der echte Beitragstext");

        const openDelete = await worker.fetch(new Request(`https://worker.example/admin/content-reports/${stored.id}`, {
            method: "DELETE", headers: authHeaders(adminToken)
        }), env);
        assert.equal(openDelete.status, 409);
        assert.equal(contentReports.has(stored.id), true);

        const unauthorizedDelete = await worker.fetch(new Request(`https://worker.example/admin/content-reports/${stored.id}`, {
            method: "DELETE", headers: authHeaders(strangerToken)
        }), env);
        assert.equal(unauthorizedDelete.status, 403);
        assert.equal(contentReports.has(stored.id), true);

        const reviewed = await worker.fetch(new Request(`https://worker.example/admin/content-reports/${stored.id}/review`, {
            method: "POST", headers: authHeaders(adminToken)
        }), env);
        assert.equal(reviewed.status, 200);
        const removed = await worker.fetch(new Request(`https://worker.example/admin/content-reports/${stored.id}`, {
            method: "DELETE", headers: authHeaders(adminToken)
        }), env);
        assert.equal(removed.status, 200);
        assert.equal(contentReports.has(stored.id), false);
        assert.ok(contentReportAudits.some(entry => entry.action === "report_deleted" && entry.reportId === stored.id));

        failEmailArchive = true;
        const secondSubmission = await worker.fetch(new Request("https://worker.example/content-reports", {
            method: "POST",
            headers: authHeaders(memberToken, { "Content-Type": "application/json" }),
            body: JSON.stringify({ targetType: "blog_post", targetId: "post-2", reason: "Zweite Prüfung" })
        }), env);
        assert.equal(secondSubmission.status, 201, await secondSubmission.clone().text());
        assert.equal((await secondSubmission.json()).notificationQueued, true);
        assert.equal(archivedEmails.length, 1);
        assert.equal(pushMessages.length, 2);
    });
});

test("Worker CORS preflight accepts only explicitly configured origins, methods, and headers", async () => {
    const { env } = makeEnvironment();
    const allowedOrigin = "https://portal.example.test";
    const capacitorOrigin = "capacitor://localhost";
    env.ALLOWED_ORIGIN = `${allowedOrigin},${capacitorOrigin}`;

    const allowed = await worker.fetch(new Request("https://worker.example/admin/media", {
        method: "OPTIONS",
        headers: {
            Origin: allowedOrigin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization"
        }
    }), env);
    assert.equal(allowed.status, 204);
    assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), allowedOrigin);
    assert.match(allowed.headers.get("Access-Control-Allow-Methods"), /GET/);

    const capacitorAllowed = await worker.fetch(new Request("https://worker.example/email-settings", {
        method: "OPTIONS",
        headers: {
            Origin: capacitorOrigin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type"
        }
    }), env);
    assert.equal(capacitorAllowed.status, 204);
    assert.equal(capacitorAllowed.headers.get("Access-Control-Allow-Origin"), capacitorOrigin);

    const untrustedCapacitorOrigin = await worker.fetch(new Request("https://worker.example/email-settings", {
        method: "OPTIONS",
        headers: {
            Origin: "capacitor://localhost.evil.example",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type"
        }
    }), env);
    assert.equal(untrustedCapacitorOrigin.status, 403);
    assert.equal(untrustedCapacitorOrigin.headers.get("Access-Control-Allow-Origin"), null);

    const unlistedOrigin = await worker.fetch(new Request("https://worker.example/admin/media", {
        method: "OPTIONS",
        headers: {
            Origin: "https://unrelated-project.github.io",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization"
        }
    }), env);
    assert.equal(unlistedOrigin.status, 403);
    assert.equal(unlistedOrigin.headers.get("Access-Control-Allow-Origin"), null);

    const opaqueOrigin = await worker.fetch(new Request("https://worker.example/admin/media", {
        method: "OPTIONS",
        headers: {
            Origin: "null",
            "Access-Control-Request-Method": "GET"
        }
    }), env);
    assert.equal(opaqueOrigin.status, 403);
    assert.equal(opaqueOrigin.headers.get("Access-Control-Allow-Origin"), null);

    const directUnlistedOrigin = await worker.fetch(new Request("https://worker.example/admin/media", {
        headers: { Origin: "https://unrelated-project.github.io" }
    }), env);
    assert.equal(directUnlistedOrigin.status, 403);
    assert.equal(directUnlistedOrigin.headers.get("Access-Control-Allow-Origin"), null);

    const unlistedMethod = await worker.fetch(new Request("https://worker.example/admin/media", {
        method: "OPTIONS",
        headers: {
            Origin: allowedOrigin,
            "Access-Control-Request-Method": "PATCH"
        }
    }), env);
    assert.equal(unlistedMethod.status, 403);

    const unlistedHeader = await worker.fetch(new Request("https://worker.example/admin/media", {
        method: "OPTIONS",
        headers: {
            Origin: allowedOrigin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization,x-untrusted-header"
        }
    }), env);
    assert.equal(unlistedHeader.status, 403);
});

test("authenticated database requests receive a server-side 429 with Retry-After", async () => {
    const { env } = makeEnvironment({ rateLimitOverrides: { RATE_LIMIT_DATABASE_PER_MINUTE: "1" } });
    const token = await tokenFor("rate-limited-member");
    const request = () => new Request("https://worker.example/database", {
        method: "POST",
        headers: authHeaders(token, { "Content-Type": "application/json" }),
        body: "not-json"
    });

    const first = await worker.fetch(request(), env);
    assert.equal(first.status, 400);
    const second = await worker.fetch(request(), env);
    assert.equal(second.status, 429);
    assert.equal(second.headers.get("Retry-After")?.match(/^\d+$/)?.[0] !== undefined, true);
    assert.match((await second.json()).error, /Zu viele Anfragen/);
});

test("unauthenticated event-request limits use the Cloudflare edge IP and do not trust a forwarded header", async () => {
    const { env } = makeEnvironment({ rateLimitOverrides: { RATE_LIMIT_EVENT_REQUESTS_PER_10_MINUTES: "1" } });
    const request = (edgeIp, forwardedIp = "198.51.100.1") => new Request("https://worker.example/event-request", {
        method: "POST",
        headers: {
            "CF-Connecting-IP": edgeIp,
            "X-Forwarded-For": forwardedIp,
            "Content-Type": "application/json"
        },
        body: "not-json"
    });

    assert.equal((await worker.fetch(request("203.0.113.10"), env)).status, 400);
    const blocked = await worker.fetch(request("203.0.113.10", "203.0.113.99"), env);
    assert.equal(blocked.status, 429);
    assert.equal((await worker.fetch(request("203.0.113.11"), env)).status, 400);
});

test("failed bearer authentication is rate limited by Cloudflare edge IP", async () => {
    const { env } = makeEnvironment({ rateLimitOverrides: { RATE_LIMIT_AUTH_FAILURES_PER_MINUTE: "1" } });
    const request = edgeIp => new Request("https://worker.example/database", {
        method: "POST",
        headers: {
            Authorization: "Bearer invalid-token",
            "CF-Connecting-IP": edgeIp,
            "X-Forwarded-For": "198.51.100.99",
            "Content-Type": "application/json"
        },
        body: "{}"
    });

    assert.equal((await worker.fetch(request("203.0.113.20"), env)).status, 401);
    assert.equal((await worker.fetch(request("203.0.113.20"), env)).status, 429);
    assert.equal((await worker.fetch(request("203.0.113.21"), env)).status, 401);
});