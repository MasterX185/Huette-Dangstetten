import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import test from "node:test";
import { Readable } from "node:stream";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { createTestRateLimitStore, TEST_RATE_LIMIT_HASH_SECRET } from "../rate-limit-test-helper.js";

const endpoint = "https://worker.example";
const origin = "https://portal.example.com";
const firebaseProjectId = "huette-dangstetten-3a737";

function encodeFields(fields) {
    return Object.fromEntries(Object.entries(fields).map(([key, value]) => {
        if (typeof value === "string") return [key, { stringValue: value }];
        if (Array.isArray(value)) return [key, { arrayValue: { values: value.map(item => ({ stringValue: item })) } }];
        return [key, { booleanValue: value }];
    }));
}

function document(name, fields) {
    return { name, fields: encodeFields(fields) };
}

function decodeField(value) {
    if (value.stringValue !== undefined) return value.stringValue;
    if (value.booleanValue !== undefined) return value.booleanValue;
    if (value.arrayValue) return (value.arrayValue.values || []).map(decodeField);
    return null;
}

function portalDocument(document) {
    const path = document.name.split("/documents/").at(-1);
    return {
        path,
        collectionPath: path.split("/").slice(0, -1).join("/"),
        id: path.split("/").at(-1),
        data: Object.fromEntries(Object.entries(document.fields).map(([key, value]) => [key, decodeField(value)])),
        revision: 1
    };
}

test("member calendar feed link is private and includes only invitations visible to that member", async () => {
    const { privateKey: firebasePrivateKey, publicKey: firebasePublicKey } = await generateKeyPair("RS256");
    const firebaseJwk = { ...(await exportJWK(firebasePublicKey)), kid: "calendar-feed-test-key", use: "sig", alg: "RS256" };
    const memberUid = "calendar-member:2026";
    const adminUid = "calendar-admin";
    const makeFirebaseToken = uid => new SignJWT({})
        .setProtectedHeader({ alg: "RS256", kid: firebaseJwk.kid })
        .setIssuer(`https://securetoken.google.com/${firebaseProjectId}`)
        .setAudience(firebaseProjectId)
        .setSubject(uid)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(firebasePrivateKey);
    const memberToken = await makeFirebaseToken(memberUid);
    const adminToken = await makeFirebaseToken(adminUid);
    const invitations = [
        document("projects/project/databases/(default)/documents/invitations/invited-event", {
            recipientIds: [memberUid],
            datetime: "21.06.2027 18:30",
            endTime: "19:30",
            subject: "Arbeitseinsatz",
            details: "Gemeinsame Vorbereitung",
            location: "Versammlungsraum",
            mapsUrl: "https://www.google.com/maps?q=47.575,8.286"
        }),
        document("projects/project/databases/(default)/documents/invitations/invited-all-day", {
            recipientIds: [memberUid],
            datetime: "22.06.2027",
            subject: "Ganztägiger Termin"
        }),
        document("projects/project/databases/(default)/documents/invitations/other-event", {
            recipientIds: ["another-member"],
            datetime: "22.06.2027",
            subject: "Nicht sichtbar",
            details: "Privater Termin"
        })
    ];
    const calendarEvents = [
        document("projects/project/databases/(default)/documents/calendarEvents/shared-planning", {
            datetime: "23.06.2027 19:00",
            endTime: "21:30",
            subject: "Planungstreffen",
            details: "Offen für alle Mitglieder",
            location: "Hütte Dangstetten"
        })
    ];
    const targetedCalendarEvents = [
        document("projects/project/databases/(default)/documents/targetedCalendarEvents/member-event", {
            datetime: "24.06.2027 18:00",
            subject: "Termin für Mitglied",
            audienceUserIds: [memberUid]
        }),
        document("projects/project/databases/(default)/documents/targetedCalendarEvents/other-member-event", {
            datetime: "25.06.2027 18:00",
            subject: "Termin für anderes Mitglied",
            audienceUserIds: ["another-member"]
        })
    ];
    const storedFeedTokens = new Map();
    const userProfiles = new Map([
        [memberUid, { role: "user", email: "member@example.com" }],
        [adminUid, { role: "admin", email: "admin@example.com" }]
    ]);
    const portalDocuments = new Map([
        ...[...invitations, ...calendarEvents, ...targetedCalendarEvents].map(value => {
            const parsed = portalDocument(value);
            return [parsed.path, parsed];
        }),
        ...[...userProfiles].map(([uid, data]) => {
            const path = `users/${uid}`;
            return [path, { path, collectionPath: "users", id: uid, data, revision: 1 }];
        })
    ]);
    const portalStore = {
        async get(path) {
            if (path.startsWith("calendarFeedTokens/")) return storedFeedTokens.get(path.split("/").at(-1)) || null;
            return portalDocuments.get(path) || null;
        },
        async put(path, data) {
            const document = { path, collectionPath: path.split("/").slice(0, -1).join("/"), id: path.split("/").at(-1), data, revision: 1 };
            if (path.startsWith("calendarFeedTokens/")) storedFeedTokens.set(document.id, document);
            else portalDocuments.set(path, document);
            return document;
        },
        async getCollectionRevision() { return 1; },
        async query(collectionPath, { filters = [], orderBy = [], limit = 1000, cursor = null } = {}) {
            let documents = [...portalDocuments.values()].filter(document => document.collectionPath === collectionPath);
            documents = documents.filter(document => filters.every(filter => {
                const actual = document.data[filter.field];
                if (filter.op === "array-contains") return Array.isArray(actual) && actual.includes(filter.value);
                return actual === filter.value;
            }));
            if (orderBy.length) {
                const { field, direction } = orderBy[0];
                documents.sort((left, right) => (left.data[field] || "").localeCompare(right.data[field] || "") * (direction === "desc" ? -1 : 1));
            } else {
                documents.sort((left, right) => left.id.localeCompare(right.id));
            }
            if (cursor) {
                const index = documents.findIndex(document => document.path === cursor.path);
                if (index >= 0) documents = documents.slice(index + 1);
            }
            return { documents: documents.slice(0, limit), collectionRevision: 1 };
        }
    };
    const env = {
        ALLOWED_ORIGIN: origin,
        FIREBASE_PROJECT_ID: firebaseProjectId,
        __RATE_LIMIT_STORE: createTestRateLimitStore(),
        RATE_LIMIT_HASH_SECRET: TEST_RATE_LIMIT_HASH_SECRET,
        __PORTAL_STORE: portalStore
    };
    const originalFetch = globalThis.fetch;
    const originalHttpsGet = https.get;
    https.get = url => {
        assert.equal(String(url), "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
        const request = new EventEmitter();
        request.destroy = () => {};
        queueMicrotask(() => {
            const response = Readable.from([Buffer.from(JSON.stringify({ keys: [firebaseJwk] }))]);
            response.statusCode = 200;
            request.emit("response", response);
        });
        return request;
    };
    syncBuiltinESMExports();
    globalThis.fetch = async url => { throw new Error(`Unexpected network fetch: ${url}`); };

    try {
        const { default: worker } = await import("../src/index.js");
        const linkResponse = await worker.fetch(new Request(`${endpoint}/calendar-feed-link`, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({})
        }), env);
        assert.equal(linkResponse.status, 200, await linkResponse.clone().text());
        assert.equal(linkResponse.headers.get("cache-control"), "no-store");
        const { url: feedUrl } = await linkResponse.json();
        const parsedFeedUrl = new URL(feedUrl);
        assert.equal(parsedFeedUrl.pathname, "/calendar-feed");
        assert.equal(parsedFeedUrl.searchParams.get("uid"), memberUid);
        const storedHash = storedFeedTokens.get(memberUid).data.tokenHash;
        assert.notEqual(storedHash, parsedFeedUrl.searchParams.get("token"));

        const feedResponse = await worker.fetch(new Request(feedUrl), env);
        assert.equal(feedResponse.status, 200);
        assert.match(feedResponse.headers.get("content-type"), /text\/calendar/);
        const calendar = await feedResponse.text();
        assert.match(calendar, /REFRESH-INTERVAL;VALUE=DURATION:PT15M/);
        assert.match(calendar, /SUMMARY:Arbeitseinsatz/);
        assert.match(calendar, /SUMMARY:Planungstreffen/);
        assert.match(calendar, /SUMMARY:Termin für Mitglied/);
        assert.match(calendar, /DTSTART:20270623T170000Z/);
        assert.match(calendar, /DTEND:20270623T193000Z/);
        assert.match(calendar, /LOCATION:Hütte Dangstetten/);
        assert.match(calendar, /DTSTART:20270621T163000Z/);
        assert.match(calendar, /DTEND:20270621T173000Z/);
        assert.match(calendar, /LOCATION:Versammlungsraum/);
        assert.ok(calendar.includes('DESCRIPTION:Gemeinsame Vorbereitung\\n\\nKartenlink:'));
        assert.match(calendar, /SUMMARY:Ganztägiger Termin/);
        assert.match(calendar, /DTSTART;VALUE=DATE:20270622/);
        assert.match(calendar, /DTEND;VALUE=DATE:20270623/);
        assert.match(calendar, /URL:https:\/\/www\.google\.com\/maps\?q=47\.575,8\.286/);
        assert.doesNotMatch(calendar, /Nicht sichtbar|Privater Termin|Termin für anderes Mitglied/);
        for (const line of calendar.split("\r\n")) {
            assert.ok(new TextEncoder().encode(line).length <= 75, `iCalendar line exceeds 75 octets: ${line}`);
        }

        const invalidFeedResponse = await worker.fetch(new Request(`${endpoint}/calendar-feed?uid=${memberUid}&token=invalid`), env);
        assert.equal(invalidFeedResponse.status, 404);

        const adminLinkResponse = await worker.fetch(new Request(`${endpoint}/calendar-feed-link`, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}` }
        }), env);
        assert.equal(adminLinkResponse.status, 200);
        const { url: adminFeedUrl } = await adminLinkResponse.json();
        const adminFeedResponse = await worker.fetch(new Request(adminFeedUrl), env);
        assert.equal(adminFeedResponse.status, 200);
        const adminCalendar = await adminFeedResponse.text();
        assert.match(adminCalendar, /SUMMARY:Nicht sichtbar/);
        assert.match(adminCalendar, /SUMMARY:Termin für Mitglied/);
        assert.match(adminCalendar, /SUMMARY:Termin für anderes Mitglied/);
    } finally {
        globalThis.fetch = originalFetch;
        https.get = originalHttpsGet;
        syncBuiltinESMExports();
    }
});