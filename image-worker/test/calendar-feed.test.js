import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import test from "node:test";
import { Readable } from "node:stream";
import { exportJWK, exportPKCS8, generateKeyPair, SignJWT } from "jose";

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

test("member calendar feed link is private and includes only invitations visible to that member", async () => {
    const { privateKey: firebasePrivateKey, publicKey: firebasePublicKey } = await generateKeyPair("RS256");
    const firebaseJwk = { ...(await exportJWK(firebasePublicKey)), kid: "calendar-feed-test-key", use: "sig", alg: "RS256" };
    const { privateKey: servicePrivateKey } = await generateKeyPair("RS256");
    const servicePrivateKeyPem = await exportPKCS8(servicePrivateKey);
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
            subject: "Arbeitseinsatz",
            details: "Gemeinsame Vorbereitung",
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
            subject: "Planungstreffen",
            details: "Offen für alle Mitglieder"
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
    const env = {
        ALLOWED_ORIGIN: origin,
        FIREBASE_PROJECT_ID: firebaseProjectId,
        FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
            client_email: "calendar-feed@example.iam.gserviceaccount.com",
            private_key: servicePrivateKeyPem
        })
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
    globalThis.fetch = async (url, options = {}) => {
        const requestUrl = String(url);
        if (requestUrl === "https://oauth2.googleapis.com/token") {
            return new Response(JSON.stringify({ access_token: "firestore-service-token" }), { status: 200 });
        }
        const firestoreUrl = new URL(requestUrl);
        if (firestoreUrl.pathname.includes("/documents/users/")) {
            const uid = decodeURIComponent(firestoreUrl.pathname.split("/").pop());
            const profile = userProfiles.get(uid);
            return profile
                ? new Response(JSON.stringify(document(`users/${uid}`, profile)), { status: 200 })
                : new Response(JSON.stringify({ error: { message: "Not found" } }), { status: 404 });
        }
        if (firestoreUrl.pathname.includes("/documents/calendarFeedTokens/") && options.method === "GET") {
            const uid = decodeURIComponent(firestoreUrl.pathname.split("/").pop());
            const tokenDocument = storedFeedTokens.get(uid);
            return tokenDocument
                ? new Response(JSON.stringify(tokenDocument), { status: 200 })
                : new Response(JSON.stringify({ error: { message: "Not found" } }), { status: 404 });
        }
        if (requestUrl.includes("/documents/calendarFeedTokens?") && options.method === "POST") {
            const tokenDocument = JSON.parse(options.body);
            const uid = firestoreUrl.searchParams.get("documentId");
            storedFeedTokens.set(uid, {
                name: `projects/project/databases/(default)/documents/calendarFeedTokens/${uid}`,
                fields: tokenDocument.fields
            });
            return new Response(JSON.stringify(storedFeedTokens.get(uid)), { status: 200 });
        }
        if (firestoreUrl.pathname.endsWith("/documents/invitations") && options.method === "GET") {
            return new Response(JSON.stringify({ documents: invitations }), { status: 200 });
        }
        if (firestoreUrl.pathname.endsWith("/documents/calendarEvents") && options.method === "GET") {
            return new Response(JSON.stringify({ documents: calendarEvents }), { status: 200 });
        }
        if (firestoreUrl.pathname.endsWith("/documents/targetedCalendarEvents") && options.method === "GET") {
            return new Response(JSON.stringify({ documents: targetedCalendarEvents }), { status: 200 });
        }
        if (requestUrl.endsWith("/documents:runQuery")) {
            const body = JSON.parse(options.body);
            const collectionId = body.structuredQuery.from[0].collectionId;
            const filter = body.structuredQuery.where.fieldFilter;
            const expected = filter.value.stringValue;
            const source = collectionId === "targetedCalendarEvents" ? targetedCalendarEvents : invitations;
            const matches = source.filter(invitation => {
                const values = invitation.fields[filter.field.fieldPath]?.arrayValue?.values || [];
                return values.some(value => value.stringValue === expected);
            });
            return new Response(JSON.stringify(matches.map(invitation => ({ document: invitation }))), { status: 200 });
        }
        throw new Error(`Unexpected fetch: ${requestUrl}`);
    };

    try {
        const { default: worker } = await import("../src/index.js");
        const linkResponse = await worker.fetch(new Request(`${endpoint}/calendar-feed-link`, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({})
        }), env);
        assert.equal(linkResponse.status, 200);
        assert.equal(linkResponse.headers.get("cache-control"), "no-store");
        const { url: feedUrl } = await linkResponse.json();
        const parsedFeedUrl = new URL(feedUrl);
        assert.equal(parsedFeedUrl.pathname, "/calendar-feed");
        assert.equal(parsedFeedUrl.searchParams.get("uid"), memberUid);
        const storedHash = storedFeedTokens.get(memberUid).fields.tokenHash.stringValue;
        assert.notEqual(storedHash, parsedFeedUrl.searchParams.get("token"));

        const feedResponse = await worker.fetch(new Request(feedUrl), env);
        assert.equal(feedResponse.status, 200);
        assert.match(feedResponse.headers.get("content-type"), /text\/calendar/);
        const calendar = await feedResponse.text();
        assert.match(calendar, /SUMMARY:Arbeitseinsatz/);
        assert.match(calendar, /SUMMARY:Planungstreffen/);
        assert.match(calendar, /SUMMARY:Termin für Mitglied/);
        assert.match(calendar, /DTSTART:20270623T170000Z/);
        assert.match(calendar, /DTSTART:20270621T163000Z/);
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