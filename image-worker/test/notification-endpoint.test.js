import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import test from "node:test";
import { Readable } from "node:stream";
import { decodeJwt, exportJWK, exportPKCS8, generateKeyPair, SignJWT } from "jose";
import { createTestRateLimitStore, TEST_RATE_LIMIT_HASH_SECRET } from "../rate-limit-test-helper.js";

const endpoint = "https://worker.example/notify";
const origin = "https://portal.example.com";
const firebaseProjectId = "huette-dangstetten-3a737";

test("calendar event notifications are admin-only and archive mail only for opted-in recipients", async () => {
    const { privateKey: firebasePrivateKey, publicKey: firebasePublicKey } = await generateKeyPair("RS256");
    const firebaseJwk = { ...(await exportJWK(firebasePublicKey)), kid: "calendar-notification-test-key", use: "sig", alg: "RS256" };
    const { privateKey: servicePrivateKey } = await generateKeyPair("RS256");
    const servicePrivateKeyPem = await exportPKCS8(servicePrivateKey);
    const tokenFor = uid => new SignJWT({ email: uid === "calendar-admin" ? "alice@example.com" : `${uid}@example.com` })
        .setProtectedHeader({ alg: "RS256", kid: firebaseJwk.kid })
        .setIssuer(`https://securetoken.google.com/${firebaseProjectId}`)
        .setAudience(firebaseProjectId)
        .setSubject(uid)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(firebasePrivateKey);
    const adminToken = await tokenFor("calendar-admin");
    const memberToken = await tokenFor("calendar-member");
    const notificationReceipts = new Map();
    const fcmRequests = [];
    const fcmMessages = [];
    const googleTokenScopes = [];
    const updatedPushTokens = [];
    const callRoomId = "dm_alice@example.com_bob@example.com";
    const callInvitation = {
        callerUid: "calendar-admin",
        callerEmail: "alice@example.com",
        calleeUid: "call-subscriber",
        calleeEmail: "bob@example.com",
        roomId: callRoomId,
        offer: { type: "offer", sdp: "m=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=msid:stream camera" },
        status: "ringing",
        expiresAt: Date.now() + 45_000,
        video: true
    };
    let failRetryablePush = true;
    let failCallInviteReadStatus = null;
    const env = {
        ALLOWED_ORIGIN: origin,
        FIREBASE_PROJECT_ID: firebaseProjectId,
        FIREBASE_DATABASE_URL: "https://huette-dangstetten-3a737-default-rtdb.europe-west1.firebasedatabase.app",
        FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
            client_email: "calendar-writer@example.iam.gserviceaccount.com",
            private_key: servicePrivateKeyPem
        }),
        GITHUB_TOKEN: "test-github-token",
        __RATE_LIMIT_STORE: createTestRateLimitStore(),
        RATE_LIMIT_HASH_SECRET: TEST_RATE_LIMIT_HASH_SECRET,
        __PORTAL_STORE: {
            async getMutationReceipt(ownerUid, requestId) {
                return notificationReceipts.get(`${ownerUid}:${requestId}`) || null;
            },
            async applyIdempotentWrites(ownerUid, requestId, requestHash) {
                const key = `${ownerUid}:${requestId}`;
                const existingHash = notificationReceipts.get(key);
                if (existingHash && existingHash !== requestHash) return "conflict";
                if (existingHash) return "duplicate";
                notificationReceipts.set(key, requestHash);
                return "committed";
            },
            async get(path) {
                if (!path.startsWith("users/")) return null;
                const uid = path.split("/").at(-1);
                const optedIn = uid === "calendar-subscriber";
                const retryableSubscriber = uid === "retryable-subscriber";
                const callSubscriber = uid === "call-subscriber";
                return {
                    path,
                    data: {
                        name: callSubscriber ? "Bob" : uid === "calendar-admin" ? "Alice" : uid,
                        email: uid === "calendar-admin" ? "alice@example.com" :
                            callSubscriber ? "bob@example.com" :
                                optedIn ? "member@example.com" : `${uid}@example.com`,
                        role: uid === "calendar-admin" ? "admin" : "member",
                        notificationPreferences: { emailEnabled: true, calendarEvents: optedIn, chat: true },
                        ...(uid === "calendar-subscriber" ? {
                            pushPreferences: { pushEnabled: true, calendarEvents: true },
                            pushTokens: ["valid-fcm-token", "expired-fcm-token"]
                        } : retryableSubscriber ? {
                            pushPreferences: { pushEnabled: true, chat: true },
                            pushTokens: ["retryable-fcm-token"]
                        } : callSubscriber ? {
                            pushPreferences: { pushEnabled: true, calls: true },
                            pushTokens: ["call-fcm-token"]
                        } : {})
                    },
                    revision: 1
                };
            },
            async getCollectionRevision() {
                return 1;
            },
            async applyWrites(_documents, _collections, writes) {
                for (const write of writes) {
                    if (write.path === "users/calendar-subscriber" && write.type === "update") {
                        updatedPushTokens.push(write.data.pushTokens);
                    }
                }
            }
        }
    };
    const originalFetch = globalThis.fetch;
    const originalHttpsGet = https.get;
    const archivedRequests = [];
    const archivedFiles = new Map();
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
            const assertion = new URLSearchParams(options.body).get("assertion");
            googleTokenScopes.push(String(decodeJwt(assertion).scope || "").split(" "));
            return new Response(JSON.stringify({ access_token: "google-access-token" }), { status: 200 });
        }
        if (requestUrl.startsWith(`${env.FIREBASE_DATABASE_URL}/callInvites/call-subscriber/call-test-1.json`)) {
            return new Response(JSON.stringify(callInvitation), { status: 200 });
        }
        if (requestUrl.startsWith(`${env.FIREBASE_DATABASE_URL}/callInvites/`)) {
            if (failCallInviteReadStatus) {
                return new Response(JSON.stringify({ error: "Permission denied" }), { status: failCallInviteReadStatus });
            }
            return new Response("null", { status: 200 });
        }
        if (requestUrl.startsWith(`https://fcm.googleapis.com/v1/projects/${firebaseProjectId}/messages:send`)) {
            const message = JSON.parse(options.body).message;
            assert.equal(options.headers.Authorization, "Bearer google-access-token");
            fcmRequests.push(message.token);
            fcmMessages.push(message);
            if (message.token === "expired-fcm-token") {
                return new Response(JSON.stringify({ error: { status: "UNREGISTERED", message: "Token is no longer registered." } }), { status: 404 });
            }
            if (message.token === "retryable-fcm-token" && failRetryablePush) {
                failRetryablePush = false;
                return new Response(JSON.stringify({ error: { status: "UNAVAILABLE", message: "Temporarily unavailable." } }), { status: 503 });
            }
            return new Response(JSON.stringify({ name: `projects/${firebaseProjectId}/messages/test-message` }), { status: 200 });
        }
        if (requestUrl.endsWith("/actions/variables/EMAIL_ENABLED")) {
            return new Response(JSON.stringify({ value: "true" }), { status: 200 });
        }
        if (requestUrl.includes("/contents/issues/") && options.method === "GET") {
            return archivedFiles.has(requestUrl)
                ? new Response(JSON.stringify({ content: { path: "issues/member-email.md" } }), { status: 200 })
                : new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
        }
        if (requestUrl.includes("/contents/issues/") && options.method === "PUT") {
            archivedRequests.push(JSON.parse(options.body));
            archivedFiles.set(requestUrl, true);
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
                requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                type: "calendarEvents",
                recipientUids: ["calendar-subscriber", "calendar-opted-out"],
                title: "Neuer Termin: Helfertreffen",
                body: "22.06.2027 18:00\n\nTreffpunkt an der Hütte.",
                data: { calendarEventId: "event-1", datetime: "22.06.2027 18:00" }
            })
        }), env);

        assert.equal(response.status, 200);
        const notificationReceipt = await response.json();
        assert.deepEqual({
            email: notificationReceipt.email,
            emailErrors: notificationReceipt.emailErrors,
            push: notificationReceipt.push,
            pushEnabledRecipients: notificationReceipt.pushEnabledRecipients,
            pushTargets: notificationReceipt.pushTargets,
            pushErrors: notificationReceipt.pushErrors,
            emailEnabled: notificationReceipt.emailEnabled
        }, {
            email: 1,
            emailErrors: [],
            push: 1,
            pushEnabledRecipients: 1,
            pushTargets: 2,
            pushErrors: [],
            emailEnabled: true
        });
        assert.equal(notificationReceipt.committed, true);
        assert.equal(notificationReceipt.operationId, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
        assert.equal(notificationReceipt.status, "committed");
        assert.equal(Number.isFinite(Date.parse(notificationReceipt.committedAt)), true);
        assert.deepEqual(fcmRequests, ["valid-fcm-token", "expired-fcm-token"]);
        assert.equal(fcmMessages[0].notification, undefined);
        assert.equal(fcmMessages[0].data.title, "Neuer Termin: Helfertreffen");
        assert.match(fcmMessages[0].data.body, /Treffpunkt an der Hütte/);
        assert.match(fcmMessages[0].data.url, /\?tab=home&calendarEventId=event-1$/);
        assert.deepEqual(updatedPushTokens, [["valid-fcm-token"]]);
        assert.equal(archivedRequests.length, 1);
        const archivedContent = Buffer.from(archivedRequests[0].content, "base64").toString("utf8");
        assert.match(archivedContent, /category: Benachrichtigung/);
        assert.match(archivedContent, /notification_type: calendarEvents/);
        assert.match(archivedContent, /member@example\.com/);
        assert.doesNotMatch(archivedContent, /calendar-opted-out@example\.com/);
        assert.match(archivedContent, /Treffpunkt an der Hütte\./);

        const retryResponse = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                type: "calendarEvents",
                recipientUids: ["calendar-subscriber", "calendar-opted-out"],
                title: "Neuer Termin: Helfertreffen",
                body: "22.06.2027 18:00\n\nTreffpunkt an der Hütte.",
                data: { calendarEventId: "event-1", datetime: "22.06.2027 18:00" }
            })
        }), env);
        assert.equal(retryResponse.status, 200);
        assert.equal((await retryResponse.json()).duplicate, true);
        assert.equal(archivedRequests.length, 1);
        assert.equal(fcmRequests.length, 2);

        const chatResponse = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                requestId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
                type: "chat",
                recipientUids: ["calendar-subscriber"],
                title: "Neue Chatnachricht",
                body: "Geheimer Text der privaten Nachricht.",
                data: { roomId: "dm_calendar-admin_calendar-subscriber", preview: "Private body" }
            })
        }), env);
        assert.equal(chatResponse.status, 200);
        assert.equal(fcmMessages[2].notification, undefined);
        assert.equal(fcmMessages[2].data.title, "HüttenPortal");
        assert.equal(fcmMessages[2].data.body, "Du hast eine neue Chatnachricht.");
        assert.equal(fcmMessages[3].data.body, "Du hast eine neue Chatnachricht.");
        assert.doesNotMatch(JSON.stringify(fcmMessages.slice(2)), /Geheimer Text der privaten Nachricht/);
        assert.doesNotMatch(JSON.stringify(fcmMessages.slice(2)), /Private body/);

        const unauthorizedChat = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                type: "chat",
                recipientUids: ["calendar-opted-out"],
                title: "Unberechtigter Empfänger",
                body: "Dieser Inhalt darf nicht gesendet werden.",
                data: { roomId: "dm_calendar-admin_calendar-subscriber" }
            })
        }), env);
        assert.equal(unauthorizedChat.status, 403);
        assert.equal(fcmRequests.length, 4);

        const partialFailurePayload = {
            requestId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            type: "chat",
            recipientUids: ["retryable-subscriber"],
            title: "Private Nachricht",
            body: "Vertraulicher Inhalt.",
            data: { roomId: "dm_calendar-admin_retryable-subscriber" }
        };
        const partialFailure = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify(partialFailurePayload)
        }), env);
        assert.equal(partialFailure.status, 502);
        assert.equal(archivedRequests.length, 3);

        const recoveredDelivery = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify(partialFailurePayload)
        }), env);
        assert.equal(recoveredDelivery.status, 200);
        assert.equal(archivedRequests.length, 3);
        assert.equal(fcmRequests.filter(token => token === "retryable-fcm-token").length, 2);

        const conflictingResponse = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                type: "calendarEvents",
                recipientUids: ["calendar-subscriber"],
                title: "Anderer Termin",
                body: "Darf nicht erneut zugestellt werden.",
                data: { calendarEventId: "event-1" }
            })
        }), env);
        assert.equal(conflictingResponse.status, 409);
        assert.match((await conflictingResponse.json()).error, /mit anderen Daten/);
        assert.equal(archivedRequests.length, 3);

        const callResponse = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                requestId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
                type: "calls",
                recipientUids: ["call-subscriber"],
                title: "Untrusted title must be ignored",
                body: "Untrusted private call data must be ignored",
                data: { callId: "call-test-1", roomId: callRoomId }
            })
        }), env);
        assert.equal(callResponse.status, 200);
        const callReceipt = await callResponse.json();
        assert.equal(callReceipt.email, 0);
        assert.equal(callReceipt.push, 1);
        assert.equal(callReceipt.emailEnabled, false);
        assert.equal(archivedRequests.length, 3);
        const callMessage = fcmMessages.at(-1);
        assert.equal(callMessage.notification, undefined);
        assert.equal(callMessage.android.priority, "high");
        assert.equal(callMessage.data.title, "Eingehender Videoanruf");
        assert.equal(callMessage.data.body, "Alice ruft dich an.");
        const callTtlSeconds = Number(callMessage.webpush.headers.TTL);
        assert.ok(callTtlSeconds > 0 && callTtlSeconds <= 45);
        assert.equal(callMessage.android.ttl, `${callTtlSeconds}s`);
        assert.equal(callMessage.data.type, "calls");
        assert.equal(callMessage.data.callId, "call-test-1");
        assert.equal(callMessage.data.roomId, callRoomId);
        assert.equal(callMessage.data.video, "true");
        assert.match(callMessage.data.url, /\?tab=chat&roomId=dm_alice%40example.com_bob%40example.com$/);
        assert.ok(googleTokenScopes.some(scopes =>
            scopes.includes("https://www.googleapis.com/auth/firebase.database") &&
            scopes.includes("https://www.googleapis.com/auth/userinfo.email")
        ));

        callInvitation.offer.sdp = "m=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=video 9 UDP/TLS/RTP/SAVPF 96";
        const voiceCallResponse = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                requestId: "12121212-1212-4121-8121-121212121212",
                type: "calls",
                recipientUids: ["call-subscriber"],
                data: { callId: "call-test-1", roomId: callRoomId }
            })
        }), env);
        assert.equal(voiceCallResponse.status, 200);
        assert.equal(fcmMessages.at(-1).data.title, "Eingehender Sprachanruf");
        assert.equal(fcmMessages.at(-1).data.video, "false");

        const unverifiedCall = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                type: "calls",
                recipientUids: ["call-subscriber"],
                data: { callId: "missing-call", roomId: callRoomId }
            })
        }), env);
        assert.equal(unverifiedCall.status, 403);
        assert.equal(fcmRequests.at(-1), "call-fcm-token");
        assert.equal(fcmRequests.filter(token => token === "call-fcm-token").length, 2);

        failCallInviteReadStatus = 403;
        const inaccessibleCallInvite = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                type: "calls",
                recipientUids: ["call-subscriber"],
                data: { callId: "call-test-no-database-access", roomId: callRoomId }
            })
        }), env);
        assert.equal(inaccessibleCallInvite.status, 502);
        assert.match((await inaccessibleCallInvite.json()).error, /Realtime Database HTTP 403.*Leseberechtigung/);
        failCallInviteReadStatus = null;

        failCallInviteReadStatus = 401;
        const rejectedCallInviteToken = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                type: "calls",
                recipientUids: ["call-subscriber"],
                data: { callId: "call-test-rejected-database-token", roomId: callRoomId }
            })
        }), env);
        assert.equal(rejectedCallInviteToken.status, 502);
        assert.match((await rejectedCallInviteToken.json()).error, /Realtime Database HTTP 401.*Zugriffstoken wurde abgelehnt.*Firebase meldet: Permission denied/);
        failCallInviteReadStatus = null;

        const eventSummary = await worker.fetch(new Request(endpoint, {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                requestId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
                type: "eventSummary",
                recipientUids: ["calendar-subscriber"],
                title: "Deine Event-Zusammenfassung",
                body: "Danke fürs Helfen.",
                data: { invitationId: "event-summary-1" }
            })
        }), env);
        assert.equal(eventSummary.status, 200);
        assert.match(fcmMessages.at(-1).data.url, /\?tab=invite&invitationId=event-summary-1$/);

        const memberEmailPayload = {
            recipientUid: "call-subscriber",
            title: "Hinweis zu deinem Konto",
            body: "Bitte melde dich beim Hüttenteam.",
            requestId: "ffffffff-ffff-4fff-8fff-ffffffffffff"
        };
        const deniedMemberEmail = await worker.fetch(new Request("https://worker.example/member-email", {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${memberToken}`, "Content-Type": "application/json" },
            body: JSON.stringify(memberEmailPayload)
        }), env);
        assert.equal(deniedMemberEmail.status, 403);

        const archivedBeforeMemberEmail = archivedRequests.length;
        const memberEmailResponse = await worker.fetch(new Request("https://worker.example/member-email", {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify(memberEmailPayload)
        }), env);
        assert.equal(memberEmailResponse.status, 200);
        assert.deepEqual(await memberEmailResponse.json(), { success: true, recipientCount: 1 });
        assert.equal(archivedRequests.length, archivedBeforeMemberEmail + 1);
        const memberEmailContent = Buffer.from(archivedRequests.at(-1).content, "base64").toString("utf8");
        assert.match(memberEmailContent, /category: Direktnachricht/);
        assert.match(memberEmailContent, /bob@example\.com/);
        assert.doesNotMatch(memberEmailContent, /member@example\.com/);

        const duplicateMemberEmail = await worker.fetch(new Request("https://worker.example/member-email", {
            method: "POST",
            headers: { Origin: origin, Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
            body: JSON.stringify(memberEmailPayload)
        }), env);
        assert.equal(duplicateMemberEmail.status, 200);
        assert.equal(archivedRequests.length, archivedBeforeMemberEmail + 1);
    } finally {
        globalThis.fetch = originalFetch;
        https.get = originalHttpsGet;
        syncBuiltinESMExports();
    }
});