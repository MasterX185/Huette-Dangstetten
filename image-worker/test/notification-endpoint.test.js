import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import test from "node:test";
import { Readable } from "node:stream";
import { exportJWK, exportPKCS8, generateKeyPair, SignJWT } from "jose";

const endpoint = "https://worker.example/notify";
const origin = "https://portal.example.com";
const firebaseProjectId = "huette-dangstetten-3a737";

test("calendar event notifications are admin-only and archive mail only for opted-in recipients", async () => {
    const { privateKey: firebasePrivateKey, publicKey: firebasePublicKey } = await generateKeyPair("RS256");
    const firebaseJwk = { ...(await exportJWK(firebasePublicKey)), kid: "calendar-notification-test-key", use: "sig", alg: "RS256" };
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
        GITHUB_TOKEN: "test-github-token"
    };
    const originalFetch = globalThis.fetch;
    const originalHttpsGet = https.get;
    const archivedRequests = [];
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
        if (requestUrl.includes("firestore.googleapis.com") && requestUrl.includes("/documents/users/")) {
            const uid = decodeURIComponent(new URL(requestUrl).pathname.split("/").at(-1));
            const optedIn = uid === "calendar-subscriber";
            return new Response(JSON.stringify({ fields: {
                name: { stringValue: uid },
                email: { stringValue: optedIn ? "member@example.com" : `${uid}@example.com` },
                role: { stringValue: uid === "calendar-admin" ? "admin" : "member" },
                notificationPreferences: { mapValue: { fields: {
                    emailEnabled: { booleanValue: true },
                    calendarEvents: { booleanValue: optedIn }
                } } }
            } }), { status: 200 });
        }
        if (requestUrl === "https://oauth2.googleapis.com/token") {
            return new Response(JSON.stringify({ access_token: "google-access-token" }), { status: 200 });
        }
        if (requestUrl.endsWith("/actions/variables/EMAIL_ENABLED")) {
            return new Response(JSON.stringify({ value: "true" }), { status: 200 });
        }
        if (requestUrl.includes("/contents/issues/") && options.method === "PUT") {
            archivedRequests.push(JSON.parse(options.body));
            return new Response(JSON.stringify({ content: { path: "issues/calendar-notification.md" } }), { status: 201 });
        }
        throw new Error(`Unexpected fetch: ${requestUrl}`);
    };

    try {
        const { default: worker } = await import("../src/index.js");
        const deniedResponse = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({ type: "calendarEvents", recipientUids: ["calendar-subscriber"], title: "Neuer Termin" })
        }), env);
        assert.equal(deniedResponse.status, 400);
        assert.match((await deniedResponse.json()).error, /Nur Admins/);
        assert.equal(archivedRequests.length, 0);

        const response = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                type: "calendarEvents",
                recipientUids: ["calendar-subscriber", "calendar-opted-out"],
                title: "Neuer Termin: Helfertreffen",
                body: "22.06.2027 18:00\n\nTreffpunkt an der Hütte.",
                data: { calendarEventId: "event-1", datetime: "22.06.2027 18:00" }
            })
        }), env);

        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), {
            email: 1,
            emailErrors: [],
            push: 0,
            pushEnabledRecipients: 0,
            pushTargets: 0,
            pushErrors: [],
            emailEnabled: true
        });
        assert.equal(archivedRequests.length, 1);
        const archivedContent = Buffer.from(archivedRequests[0].content, "base64").toString("utf8");
        assert.match(archivedContent, /category: Benachrichtigung/);
        assert.match(archivedContent, /notification_type: calendarEvents/);
        assert.match(archivedContent, /member@example\.com/);
        assert.doesNotMatch(archivedContent, /calendar-opted-out@example\.com/);
        assert.match(archivedContent, /Treffpunkt an der Hütte\./);
    } finally {
        globalThis.fetch = originalFetch;
        https.get = originalHttpsGet;
        syncBuiltinESMExports();
    }
});