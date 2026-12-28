import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import test from "node:test";
import { Readable } from "node:stream";
import { exportJWK, exportPKCS8, generateKeyPair, SignJWT } from "jose";
import { createTestRateLimitStore, TEST_RATE_LIMIT_HASH_SECRET } from "../rate-limit-test-helper.js";

const endpoint = "https://worker.example/calendar-events";
const origin = "https://portal.example.com";
const firebaseProjectId = "huette-dangstetten-3a737";

function assertCalendarReceipt(receipt, operationId = null) {
    assert.equal(receipt.committedAt !== "" && Number.isFinite(Date.parse(receipt.committedAt)), true);
    assert.equal(receipt.status, "committed");
    assert.equal(receipt.operationId, operationId);
}

test("calendar endpoint writes admin invitations to the shared calendar", async () => {
    const { privateKey: firebasePrivateKey, publicKey: firebasePublicKey } = await generateKeyPair("RS256");
    const firebaseJwk = { ...(await exportJWK(firebasePublicKey)), kid: "calendar-test-key", use: "sig", alg: "RS256" };
    const { privateKey: servicePrivateKey } = await generateKeyPair("RS256");
    const servicePrivateKeyPem = await exportPKCS8(servicePrivateKey);
    const tokenFor = uid => new SignJWT({})
        .setProtectedHeader({ alg: "RS256", kid: firebaseJwk.kid })
        .setIssuer(`https://securetoken.google.com/${firebaseProjectId}`)
        .setAudience(firebaseProjectId)
        .setSubject(uid)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(firebasePrivateKey);
    const adminToken = await tokenFor("calendar-admin");
    const memberToken = await tokenFor("calendar-member");
    const env = {
        ALLOWED_ORIGIN: origin,
        FIREBASE_PROJECT_ID: firebaseProjectId,
        FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
            client_email: "calendar-writer@example.iam.gserviceaccount.com",
            private_key: servicePrivateKeyPem
        }),
        GOOGLE_CALENDAR_ID: "huttenfest@example.group.calendar.google.com",
        __RATE_LIMIT_STORE: createTestRateLimitStore(),
        RATE_LIMIT_HASH_SECRET: TEST_RATE_LIMIT_HASH_SECRET,
        __PORTAL_STORE: {
            async get(path) {
                const uid = path.split("/").at(-1);
                return path.startsWith("users/")
                    ? { path, data: { role: uid === "calendar-admin" ? "admin" : "user" }, revision: 1 }
                    : null;
            }
        }
    };
    const originalFetch = globalThis.fetch;
    const originalHttpsGet = https.get;
    const calendarRequests = [];
    const storedEvents = new Map();
    let tokenRequest;
    let failCalendarInsert = false;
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
            tokenRequest = new URLSearchParams(options.body);
            return new Response(JSON.stringify({ access_token: "google-calendar-access-token" }), { status: 200 });
        }
        if (requestUrl.startsWith("https://www.googleapis.com/calendar/v3/")) {
            calendarRequests.push({ url: requestUrl, options });
            if (failCalendarInsert && options.method === "POST") {
                return new Response(JSON.stringify({ error: { message: "The user does not have permission to access this calendar." } }), { status: 403 });
            }
            const eventId = new URL(requestUrl).pathname.split("/").at(-1);
            if (options.method === "GET") {
                const existing = storedEvents.get(eventId);
                return existing
                    ? new Response(JSON.stringify(existing), { status: 200 })
                    : new Response("", { status: 404 });
            }
            if (options.method === "DELETE") {
                if (!storedEvents.has(eventId)) return new Response("", { status: 404 });
                storedEvents.delete(eventId);
                return new Response(null, { status: 204 });
            }
            const event = JSON.parse(options.body);
            const storedEventId = event.id || eventId;
            storedEvents.set(storedEventId, { ...event, id: storedEventId });
            return new Response(JSON.stringify({ id: storedEventId }), { status: 200 });
        }
        throw new Error(`Unexpected fetch: ${requestUrl}`);
    };

    try {
        const { default: worker } = await import("../src/index.js");
        const response = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                invitationId: "invitation-123",
                datetime: "21.06.2027 18:30",
                subject: "Sommerfest",
                details: "Bring gerne etwas mit.",
                mapsUrl: "https://www.google.com/maps?q=47.575,8.286"
            })
        }), env);

        assert.equal(response.status, 200);
        const responseReceipt = await response.json();
        assert.equal(responseReceipt.synced, true);
        assertCalendarReceipt(responseReceipt, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
        assert.equal(calendarRequests.length, 2);
        assert.equal(calendarRequests[0].options.method, "GET");
        assert.match(calendarRequests[0].url, /huttenfest%40example\.group\.calendar\.google\.com\/events\//);
        assert.equal(calendarRequests[1].options.method, "POST");
        const googleEvent = JSON.parse(calendarRequests[1].options.body);
        assert.equal(googleEvent.summary, "Sommerfest");
        assert.equal(googleEvent.visibility, "private");
        assert.equal(googleEvent.start.timeZone, "Europe/Zurich");
        assert.equal(googleEvent.end.timeZone, "Europe/Zurich");
        assert.equal(googleEvent.start.dateTime, "2027-06-21T16:30:00.000Z");
        assert.equal(Date.parse(googleEvent.end.dateTime) - Date.parse(googleEvent.start.dateTime), 4 * 60 * 60 * 1000);
        assert.match(googleEvent.description, /Bring gerne etwas mit\./);
        assert.match(googleEvent.description, /maps\?q=47\.575,8\.286/);
        assert.ok(tokenRequest);
        assert.equal(tokenRequest.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
        const serviceAssertion = JSON.parse(Buffer.from(tokenRequest.get("assertion").split(".")[1], "base64url").toString());
        assert.match(serviceAssertion.scope, /https:\/\/www\.googleapis\.com\/auth\/calendar\.events/);

        const updated = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                invitationId: "invitation-123",
                datetime: "21.06.2027 19:00",
                subject: "Sommerfest verschoben",
                details: "Neue Uhrzeit."
            })
        }), env);
        assert.equal(updated.status, 200);
        assert.equal(calendarRequests.length, 4);
        assert.equal(calendarRequests[3].options.method, "PATCH");
        assert.equal(JSON.parse(calendarRequests[3].options.body).summary, "Sommerfest verschoben");
        assert.equal(calendarRequests[3].url.split("/events/").at(-1).split("?")[0], googleEvent.id);

        const allDay = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({ invitationId: "all-day-123", datetime: "22.06.2027", subject: "Ganztags" })
        }), env);
        assert.equal(allDay.status, 200);
        assert.equal(calendarRequests.length, 6);
        const allDayEvent = JSON.parse(calendarRequests[5].options.body);
        assert.equal(allDayEvent.start.date, "2027-06-22");
        assert.equal(allDayEvent.end.date, "2027-06-23");

        const denied = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({ invitationId: "member-invite", datetime: "21.06.2027 18:30", subject: "Test" })
        }), env);
        assert.equal(denied.status, 403);
        assert.equal(calendarRequests.length, 6);

        const deniedIndependentEvent = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                eventType: "calendarEvent",
                eventId: "member-created-event",
                datetime: "21.06.2027 18:30",
                subject: "Test"
            })
        }), env);
        assert.equal(deniedIndependentEvent.status, 403);
        assert.equal(calendarRequests.length, 6);

        failCalendarInsert = true;
        const failedInsert = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({ invitationId: "permission-denied", datetime: "23.06.2027 18:30", subject: "Test" })
        }), env);
        assert.equal(failedInsert.status, 502);
        const calendarError = (await failedInsert.json()).error;
        assert.match(calendarError, /HTTP 403/);
        assert.match(calendarError, /The user does not have permission to access this calendar\./);

        const deniedDelete = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "delete", invitationId: "invitation-123" })
        }), env);
        assert.equal(deniedDelete.status, 403);
        assert.equal(calendarRequests.length, 8);

        const deleted = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "delete", invitationId: "invitation-123" })
        }), env);
        assert.equal(deleted.status, 200);
        const deletedReceipt = await deleted.json();
        assert.equal(deletedReceipt.deleted, true);
        assertCalendarReceipt(deletedReceipt);
        assert.equal(calendarRequests.at(-1).options.method, "DELETE");
        assert.equal(storedEvents.has(googleEvent.id), false);

        const repeatedDelete = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "delete", invitationId: "invitation-123" })
        }), env);
        assert.equal(repeatedDelete.status, 200);
        const repeatedDeleteReceipt = await repeatedDelete.json();
        assert.equal(repeatedDeleteReceipt.deleted, true);
        assertCalendarReceipt(repeatedDeleteReceipt);

        failCalendarInsert = false;
        const independentEvent = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                eventType: "calendarEvent",
                eventId: "calendar-event-123",
                datetime: "24.06.2027 18:30",
                endTime: "20:30",
                subject: "Helfertreffen",
                details: "Planung ohne Einladung.",
                location: "Hütte Dangstetten"
            })
        }), env);
        assert.equal(independentEvent.status, 200);
        const independentReceipt = await independentEvent.json();
        assert.equal(independentReceipt.synced, true);
        assertCalendarReceipt(independentReceipt);
        const standaloneEvent = [...storedEvents.values()].find(event => event.extendedProperties?.private?.calendarEventId === "calendar-event-123");
        assert.ok(standaloneEvent);
        assert.equal(standaloneEvent.summary, "Helfertreffen");
        assert.equal(standaloneEvent.start.dateTime, "2027-06-24T16:30:00.000Z");
        assert.equal(standaloneEvent.end.dateTime, "2027-06-24T18:30:00.000Z");
        assert.equal(standaloneEvent.location, "Hütte Dangstetten");
        assert.notEqual(standaloneEvent.id, googleEvent.id);

        const invalidEndTime = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                eventType: "calendarEvent",
                eventId: "invalid-end-time",
                datetime: "24.06.2027 18:30",
                endTime: "18:00",
                subject: "Ungültiger Termin"
            })
        }), env);
        assert.equal(invalidEndTime.status, 400);
        assert.equal(calendarRequests.length, 12);

        const deletedIndependentEvent = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "delete", eventType: "calendarEvent", eventId: "calendar-event-123" })
        }), env);
        assert.equal(deletedIndependentEvent.status, 200);
        const independentDeleteReceipt = await deletedIndependentEvent.json();
        assert.equal(independentDeleteReceipt.deleted, true);
        assertCalendarReceipt(independentDeleteReceipt);
        assert.equal(storedEvents.has(standaloneEvent.id), false);
    } finally {
        globalThis.fetch = originalFetch;
        https.get = originalHttpsGet;
        syncBuiltinESMExports();
    }
});