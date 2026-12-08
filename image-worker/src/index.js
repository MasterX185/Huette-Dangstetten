import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT } from "jose";

const FIREBASE_ISSUER = (projectId) => `https://securetoken.google.com/${projectId}`;
const FIREBASE_KEYS = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));

function isOriginAllowed(request, env) {
    const origin = request.headers.get("Origin");
    if (!origin || origin === "null") return true;
    const allowedOrigins = (env.ALLOWED_ORIGIN || "")
        .split(",")
        .map(value => value.trim())
        .filter(Boolean);
    if (allowedOrigins.includes("*") || allowedOrigins.includes(origin)) return true;
    try {
        const url = new URL(origin);
        const host = url.hostname;
        if (
            host === "localhost" ||
            host === "127.0.0.1" ||
            host === "raspberrypi" ||
            host.endsWith(".local") ||
            host.endsWith(".github.io") ||
            /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
            /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
            /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host)
        ) {
            return true;
        }
    } catch {}
    return false;
}

function corsHeaders(request, env) {
    const origin = request.headers.get("Origin");
    const allowed = (origin && isOriginAllowed(request, env)) ? origin : (origin || "*");
    return {
        "Access-Control-Allow-Origin": allowed,
        "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Max-Age": "86400",
        "Vary": "Origin"
    };
}

function json(data, status, request, env, extraHeaders = {}) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(request, env), ...extraHeaders }
    });
}

async function authenticate(request, env) {
    const header = request.headers.get("Authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) throw new Error("missing-token");

    const { payload } = await jwtVerify(token, FIREBASE_KEYS, {
        issuer: FIREBASE_ISSUER(env.FIREBASE_PROJECT_ID),
        audience: env.FIREBASE_PROJECT_ID
    });
    return { payload, token };
}

async function isAdminFromFirestore(uid, token, env) {
    const documentUrl = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/users/${encodeURIComponent(uid)}`;
    const response = await fetch(documentUrl, {
        headers: { Authorization: `Bearer ${token}` }
    });
    if (!response.ok) return false;

    const document = await response.json();
    return document?.fields?.role?.stringValue === "admin";
}

function firestoreValue(value) {
    if (!value) return null;
    if (value.stringValue !== undefined) return value.stringValue;
    if (value.booleanValue !== undefined) return value.booleanValue;
    if (value.integerValue !== undefined) return Number(value.integerValue);
    if (value.doubleValue !== undefined) return value.doubleValue;
    if (value.arrayValue) return (value.arrayValue.values || []).map(firestoreValue);
    if (value.mapValue) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([key, field]) => [key, firestoreValue(field)]));
    return null;
}

function firestoreDocument(document) {
    return Object.fromEntries(Object.entries(document?.fields || {}).map(([key, value]) => [key, firestoreValue(value)]));
}

async function getGoogleAccessToken(env) {
    if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON fehlt");
    const serviceAccount = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
    const privateKey = await importPKCS8(serviceAccount.private_key, "RS256");
    const assertion = await new SignJWT({
        scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging"
    })
        .setProtectedHeader({ alg: "RS256", typ: "JWT" })
        .setIssuer(serviceAccount.client_email)
        .setAudience("https://oauth2.googleapis.com/token")
        .setIssuedAt()
        .setExpirationTime("1h")
        .sign(privateKey);
    const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion })
    });
    const result = await response.json();
    if (!response.ok || !result.access_token) throw new Error("Google-Zugriffstoken konnte nicht erstellt werden");
    return { token: result.access_token, serviceAccount };
}

async function getUserDocument(uid, accessToken, env) {
    const url = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/users/${encodeURIComponent(uid)}`;
    const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Firebase-Nutzerprofil konnte nicht geladen werden (HTTP ${response.status}).`);
    return firestoreDocument(await response.json());
}

async function githubApi(path, options, env) {
    if (!env.GITHUB_TOKEN) throw new Error("GITHUB_TOKEN ist im Worker nicht konfiguriert");
    const response = await fetch(`https://api.github.com/repos/MasterX185/huette-dangstetten-email${path}`, {
        ...options,
        headers: {
            Authorization: `Bearer ${env.GITHUB_TOKEN}`,
            "User-Agent": "HuetteDangstetten-Cloudflare-Worker",
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2026-03-10",
            "Content-Type": "application/json",
            ...(options.headers || {})
        }
    });
    const text = await response.text();
    let data = null;
    if (text) {
        try {
            data = JSON.parse(text);
        } catch {
            data = { message: text };
        }
    }
    return { response, data };
}

async function getEmailEnabled(env) {
    const { response, data } = await githubApi("/actions/variables/EMAIL_ENABLED", { method: "GET" }, env);
    if (response.status === 404) return false;
    if (!response.ok) throw new Error(data?.message || "E-Mail-Einstellung konnte nicht geladen werden");
    return String(data?.value).trim().toLowerCase() === "true";
}

function getEmailOverrideRecipients(env) {
    return new Set(
        String(env.EMAIL_ALWAYS_ALLOWED_RECIPIENTS || "")
            .split(/[,;\n]+/)
            .map(email => email.trim().toLowerCase())
            .filter(Boolean)
    );
}

async function setEmailEnabled(enabled, env) {
    const value = String(enabled);
    let { response, data } = await githubApi("/actions/variables/EMAIL_ENABLED", {
        method: "PATCH",
        body: JSON.stringify({ name: "EMAIL_ENABLED", value })
    }, env);
    if (response.status === 404) {
        ({ response, data } = await githubApi("/actions/variables", {
            method: "POST",
            body: JSON.stringify({ name: "EMAIL_ENABLED", value })
        }, env));
    }
    if (!response.ok) throw new Error(data?.message || "E-Mail-Einstellung konnte nicht gespeichert werden");
    return enabled;
}

function notificationPreference(user, type) {
    const preferences = user.notificationPreferences || {};
    return preferences[type] !== false && preferences.emailEnabled !== false;
}

function pushPreference(user, type) {
    const preferences = user.pushPreferences || {};
    return preferences.pushEnabled === true && preferences[type] !== false;
}

const WEB_PUSH_DEFAULT_LINK = "https://huette-dangstetten.vercel.app/";
const WEB_PUSH_ALLOWED_HOSTS = new Set(["huette-dangstetten.vercel.app", "masterx185.github.io"]);

function getWebPushLink(candidate) {
    try {
        const url = new URL(candidate || WEB_PUSH_DEFAULT_LINK);
        return url.protocol === "https:" && WEB_PUSH_ALLOWED_HOSTS.has(url.hostname)
            ? url.href
            : WEB_PUSH_DEFAULT_LINK;
    } catch {
        return WEB_PUSH_DEFAULT_LINK;
    }
}

async function sendFcmPushToTokens(tokens, title, body, data, accessToken, env) {
    if (!tokens.length) return { sent: 0, invalidTokens: [], errors: [] };
    if (!env.FIREBASE_PROJECT_ID) {
        return {
            sent: 0,
            invalidTokens: [],
            errors: [{ code: "missing-project-id", message: "FIREBASE_PROJECT_ID fehlt in der Worker-Konfiguration." }]
        };
    }
    const url = `https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`;
    const stringData = Object.fromEntries(
        Object.entries(data || {})
            .filter(([, value]) => value !== undefined && value !== null)
            .map(([key, value]) => [key, String(value)])
    );
    let sent = 0;
    const invalidTokens = [];
    const errors = [];
    for (const token of tokens) {
        try {
            const response = await fetch(url, {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    message: {
                        token,
                        notification: { title, body },
                        data: { title, body, ...stringData },
                        webpush: {
                            headers: {
                                Urgency: "high",
                                TTL: "86400"
                            },
                            fcm_options: {
                                link: getWebPushLink(stringData.url)
                            },
                            notification: {
                                title,
                                body,
                                icon: "/favicon_io/android-chrome-192x192.png",
                                badge: "/favicon_io/favicon-32x32.png"
                            }
                        }
                    }
                })
            });
            if (response.ok) {
                sent += 1;
            } else {
                const errData = await response.json().catch(() => null);
                const errCode = errData?.error?.details?.find(d => d.errorCode)?.errorCode || errData?.error?.status;
                if (errCode === "UNREGISTERED" || response.status === 404) {
                    invalidTokens.push(token);
                }
                errors.push({
                    code: errCode || `HTTP_${response.status}`,
                    message: String(errData?.error?.message || `FCM antwortete mit HTTP ${response.status}.`).slice(0, 300)
                });
            }
        } catch (err) {
            console.warn("FCM-Push fehlgeschlagen:", err);
            errors.push({
                code: "network-error",
                message: String(err?.message || "FCM konnte nicht erreicht werden.").slice(0, 300)
            });
        }
    }
    return { sent, invalidTokens, errors };
}

function base64Utf8(value) {
    const bytes = new TextEncoder().encode(value);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
}

function slugify(value) {
    return value.normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 48) || "nachricht";
}

async function archiveEmail(category, recipients, title, body, context, env, emailEnabled = null) {
    const overrideRecipients = getEmailOverrideRecipients(env);
    const hasOverrideRecipient = recipients.some(recipient =>
        overrideRecipients.has(String(recipient?.email || "").trim().toLowerCase())
    );
    if (emailEnabled === null ? !(await getEmailEnabled(env)) && !hasOverrideRecipient : !emailEnabled && !hasOverrideRecipient) {
        return false;
    }
    const validRecipients = recipients.filter(recipient =>
        recipient?.email && /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(recipient.email)
    );
    if (validRecipients.length !== recipients.length) throw new Error("Mindestens eine Empfänger-E-Mail-Adresse ist ungültig");
    if (!validRecipients.length) return false;

    const safeTitle = String(title || "Neuigkeiten aus der Hütte Dangstetten")
        .replace(/[\r\n]+/g, " ")
        .slice(0, 120);
    const safeBody = String(body || "").slice(0, 5000);
    const now = new Date();
    const filename = `${now.toISOString().slice(0, 10)}-${slugify(category)}-${now.getTime()}-${crypto.randomUUID().slice(0, 8)}-${slugify(safeTitle)}.md`;
    const markdownContent = [
        "---",
        `category: ${category}`,
        `notification_type: ${context?.notificationType || ""}`,
        `recipients: ${JSON.stringify(validRecipients.map(({ email, name }) => ({ email, name: name || "" })))}`,
        `context: ${JSON.stringify(context || {})}`,
        "---",
        `# ${safeTitle}`,
        "",
        safeBody,
        ""
    ].join("\n");
    const { response, data: error } = await githubApi(`/contents/issues/${encodeURIComponent(filename)}`, {
        method: "PUT",
        body: JSON.stringify({
            message: `Archive ${category}: ${safeTitle}`,
            content: base64Utf8(markdownContent),
            branch: "main"
        })
    }, env);
    if (!response.ok) {
        console.error("Email-Archiv konnte nicht geschrieben werden:", response.status, error?.message);
        throw new Error("E-Mail-Auftrag konnte nicht im Archiv gespeichert werden.");
    }
    return true;
}

async function sendNotifications(request, env, user) {
    let payload;
    try {
        payload = await request.json();
    } catch {
        throw new Error("Ungültige Benachrichtigungsdaten");
    }
    const allowedTypes = new Set(["blog", "chat", "invitations", "taskAssignments", "eventSummary", "achievementAwards", "test"]);
    if (!allowedTypes.has(payload.type) || !Array.isArray(payload.recipientUids) || payload.recipientUids.length > 100) {
        throw new Error("Ungültige Benachrichtigungsdaten");
    }
    if (["blog", "invitations", "taskAssignments", "eventSummary", "achievementAwards"].includes(payload.type) &&
        !(await isAdminFromFirestore(user.payload.sub, user.token, env))) {
        throw new Error("Nur Admins dürfen diese Benachrichtigungen auslösen");
    }
    let emailEnabled = false;
    const emailErrors = [];
    if (payload.type !== "test") {
        try {
            emailEnabled = await getEmailEnabled(env);
        } catch (error) {
            emailErrors.push(String(error?.message || "E-Mail-Einstellung konnte nicht geladen werden."));
            console.warn("E-Mail-Einstellung konnte nicht geladen werden:", error);
        }
    }
    const { token: accessToken } = await getGoogleAccessToken(env);
    const senderUser = await getUserDocument(user.payload.sub, accessToken, env);
    const senderName = senderUser?.name || senderUser?.email || "Dein Hütten-Team";

    const title = String(payload.title || "HüttenPortal").slice(0, 120);
    const body = String(payload.body || "Es gibt neue Aktivitäten.").slice(0, 500);
    const recipientUids = payload.type === "test"
        ? [user.payload.sub]
        : ["invitations", "taskAssignments", "eventSummary", "achievementAwards"].includes(payload.type)
        ? [...new Set(payload.recipientUids)]
        : [...new Set(payload.recipientUids)].filter(uid => uid !== user.payload.sub);

    const extraParams = {
        datetime: payload.data?.datetime || "",
        mapsUrl: payload.data?.mapsUrl || "",
        sender: senderName,
        ...(payload.data || {})
    };

    const recipients = [];
    const emailOverrideRecipients = getEmailOverrideRecipients(env);
    const pushTargets = [];
    let pushEnabledRecipients = 0;
    for (const uid of recipientUids) {
        const recipient = await getUserDocument(uid, accessToken, env);
        if (!recipient) continue;
        const shouldSendEmail = payload.type === "invitations"
            ? true
            : payload.type === "test"
                ? false
                : notificationPreference(recipient, payload.type);
        const hasEmailOverride = emailOverrideRecipients.has(String(recipient.email || "").trim().toLowerCase());
        if (shouldSendEmail && recipient.email && (emailEnabled || hasEmailOverride)) {
            recipients.push({ email: recipient.email, name: recipient.name || "" });
        }
        const shouldSendPush = payload.type === "test"
            ? recipient.pushPreferences?.pushEnabled === true
            : pushPreference(recipient, payload.type);
        if (shouldSendPush) {
            pushEnabledRecipients += 1;
            const tokens = Array.isArray(recipient.pushTokens)
                ? recipient.pushTokens.filter(token => typeof token === "string" && token)
                : [];
            if (tokens.length) {
                pushTargets.push({ uid, tokens });
            }
        }
    }

    let pushSent = 0;
    let pushErrors = [];
    for (const target of pushTargets) {
        const pushResult = await sendFcmPushToTokens(target.tokens, title, body, { type: payload.type, ...extraParams }, accessToken, env);
        pushSent += pushResult.sent;
        pushErrors = pushErrors.concat(pushResult.errors);
        if (pushResult.invalidTokens.length) {
            const remainingTokens = target.tokens.filter(t => !pushResult.invalidTokens.includes(t));
            await firestoreApi(`/users/${encodeURIComponent(target.uid)}?updateMask.fieldPaths=pushTokens`, {
                method: "PATCH",
                body: JSON.stringify({ fields: firestoreFields({ pushTokens: remainingTokens }) })
            }, accessToken, env).catch(() => {});
        }
    }

    const pushSummary = {
        push: pushSent,
        pushEnabledRecipients,
        pushTargets: pushTargets.reduce((count, target) => count + target.tokens.length, 0),
        pushErrors: pushErrors.slice(0, 5)
    };
    if (!recipients.length) return { email: 0, emailErrors, ...pushSummary, emailEnabled };

    const category = {
        blog: "Blogpost",
        invitations: "Einladung",
        taskAssignments: "Benachrichtigung",
        eventSummary: "Benachrichtigung",
        achievementAwards: "Auszeichnung",
        chat: "Benachrichtigung",
        test: "Test"
    }[payload.type];
    const mapsUrl = extraParams.mapsUrl || extraParams.maps_url || "";
    const context = {
        notificationType: payload.type,
        ...extraParams,
        maps_url: mapsUrl,
        status_url: extraParams.status_url || extraParams.statusUrl || "",
        maps_display: mapsUrl ? "inline-block" : "none",
        status_display: extraParams.status_url || extraParams.statusUrl ? "inline-block" : "none"
    };
    let archived = false;
    try {
        archived = await archiveEmail(category, recipients, title, body, context, env, emailEnabled);
    } catch (error) {
        emailErrors.push(String(error?.message || "E-Mail-Auftrag konnte nicht archiviert werden."));
        console.error("E-Mail-Auftrag konnte nicht archiviert werden:", error);
    }
    return {
        email: archived ? recipients.length : 0,
        emailErrors,
        ...pushSummary,
        emailEnabled
    };
}

async function handleEmailSettings(request, env, user) {
    if (!(await isAdminFromFirestore(user.payload.sub, user.token, env))) {
        throw new Error("Nur Admins dürfen den E-Mail-Versand steuern");
    }
    let payload;
    try {
        payload = await request.json();
    } catch {
        throw new Error("Ungültige E-Mail-Einstellung");
    }
    if (payload.action === "get") return { enabled: await getEmailEnabled(env) };
    if (payload.action !== "set" || typeof payload.enabled !== "boolean") {
        throw new Error("Ungültige E-Mail-Einstellung");
    }
    return { enabled: await setEmailEnabled(payload.enabled, env) };
}

function firestoreField(value) {
    if (typeof value === "string") return { stringValue: value };
    if (typeof value === "boolean") return { booleanValue: value };
    if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
    if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreField) } };
    if (value && typeof value === "object") return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, firestoreField(item)])) } };
    return { nullValue: null };
}

function firestoreFields(data) {
    return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, firestoreField(value)]));
}

function eventValue(value, maxLength = 1000) {
    return String(value || "").trim().slice(0, maxLength);
}

async function hashAccessKey(accessKey) {
    const bytes = new TextEncoder().encode(accessKey);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function createAccessKey() {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    return [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase().match(/.{1,6}/g).join("-");
}

function eventRequestId(document) {
    return document?.name?.split("/").pop() || "";
}

async function firestoreApi(path, options, accessToken, env) {
    const url = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents${path}`;
    const response = await fetch(url, {
        ...options,
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", ...(options.headers || {}) }
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data?.error?.message || "Firestore-Anfrage fehlgeschlagen");
    return data;
}

async function findEventRequest(accessKey, accessToken, env) {
    const keyHash = await hashAccessKey(eventValue(accessKey, 100));
    const result = await firestoreApi(":runQuery", {
        method: "POST",
        body: JSON.stringify({ structuredQuery: {
            from: [{ collectionId: "eventRequests" }],
            where: { fieldFilter: { field: { fieldPath: "accessKeyHash" }, op: "EQUAL", value: { stringValue: keyHash } } },
            limit: 1
        } })
    }, accessToken, env);
    const document = result.find(item => item.document)?.document;
    return document || null;
}

async function getAdminUsers(accessToken, env) {
    const result = await firestoreApi(":runQuery", {
        method: "POST",
        body: JSON.stringify({ structuredQuery: {
            from: [{ collectionId: "users" }],
            where: { fieldFilter: { field: { fieldPath: "role" }, op: "EQUAL", value: { stringValue: "admin" } } },
            limit: 100
        } })
    }, accessToken, env);
    return result.filter(item => item.document).map(item => firestoreDocument(item.document));
}

async function notifyEventAdmins(eventRequest, accessToken, env) {
    try {
        const admins = await getAdminUsers(accessToken, env);
        const subject = "Neue Event-Anfrage von {{sender}}";
        const body = "Hallo {{name}},\n\nes gibt eine neue Event-Anfrage von {{sender}} für den {{datetime}}:\n\n" + (eventRequest.details || "");
        const extraParams = {
            datetime: eventRequest.eventDate || "",
            sender: eventRequest.name || "Gast",
            name: eventRequest.name || "Gast"
        };
        const recipients = admins
            .filter(admin => admin.email && admin.notificationPreferences?.eventRequests !== false)
            .map(admin => ({ email: admin.email, name: admin.name || "" }));
        await archiveEmail("Event-Anfrage", recipients, subject, body, extraParams, env);
        for (const admin of admins) {
            if (pushPreference(admin, "eventRequests") && Array.isArray(admin.pushTokens) && admin.pushTokens.length) {
                await sendFcmPushToTokens(admin.pushTokens.filter(t => typeof t === "string" && t), subject, body, { type: "eventRequests", requestId: eventRequest.id }, accessToken, env);
            }
        }
    } catch (error) {
        console.warn("E-Mail-Archiv für Event-Anfrage fehlgeschlagen:", error);
    }
}

async function notifyEventRequester(eventRequest, subject, body, env) {
    try {
        if (eventRequest && eventRequest.email) {
            const extraParams = {
                datetime: eventRequest.eventDate || "",
                name: eventRequest.name || "Anfrager",
                sender: "Dein Hütten-Team"
            };
            await archiveEmail("Event-Anfrage", [{ email: eventRequest.email, name: eventRequest.name || "" }], subject, body, extraParams, env);
        }
    } catch (error) {
        console.warn("E-Mail-Archiv für Anfrager fehlgeschlagen:", error);
    }
}

async function getEventMessages(requestId, accessToken, env) {
    const result = await firestoreApi(`/eventRequests/${encodeURIComponent(requestId)}/messages?orderBy=createdAt&pageSize=100`, { method: "GET" }, accessToken, env);
    return (result.documents || []).map(document => ({ id: eventRequestId(document), ...firestoreDocument(document) }));
}

async function eventRequestResponse(document, accessToken, env) {
    const request = firestoreDocument(document);
    return {
        request: {
            id: eventRequestId(document),
            name: request.name,
            email: request.email,
            eventDate: request.eventDate,
            details: request.details,
            status: request.status || "neu",
            adminNote: request.adminNote || "",
            createdAt: request.createdAt
        },
        messages: await getEventMessages(eventRequestId(document), accessToken, env)
    };
}

async function createEventRequest(payload, env) {
    const name = eventValue(payload.name, 120);
    const email = eventValue(payload.email, 254);
    const eventDate = eventValue(payload.eventDate, 32);
    const details = eventValue(payload.details, 2000);
    if (!name || !email || !eventDate || !details || !/^\S+@\S+\.\S+$/.test(email)) throw new Error("Bitte fülle Name, E-Mail, Datum und Beschreibung aus.");
    const accessKey = createAccessKey();
    const id = crypto.randomUUID();
    const { token } = await getGoogleAccessToken(env);
    const document = await firestoreApi(`/eventRequests?documentId=${encodeURIComponent(id)}`, {
        method: "POST",
        body: JSON.stringify({ fields: firestoreFields({ name, email, eventDate, details, status: "neu", adminNote: "", accessKeyHash: await hashAccessKey(accessKey), createdAt: new Date().toISOString() }) })
    }, token, env);
    const response = await eventRequestResponse(document, token, env);
    await notifyEventAdmins(response.request, token, env);
    return { accessKey, ...response };
}

async function addEventMessage(requestId, sender, text, accessToken, env) {
    const cleanText = eventValue(text, 2000);
    if (!cleanText) throw new Error("Die Nachricht darf nicht leer sein.");
    await firestoreApi(`/eventRequests/${encodeURIComponent(requestId)}/messages`, {
        method: "POST",
        body: JSON.stringify({ fields: firestoreFields({ sender, text: cleanText, createdAt: new Date().toISOString() }) })
    }, accessToken, env);
}

async function handleEventRequest(request, env) {
    const payload = await request.json();
    if (payload.action === "create") return createEventRequest(payload, env);

    if (payload.action === "guest-status" || payload.action === "guest-message") {
        const { token } = await getGoogleAccessToken(env);
        const document = await findEventRequest(payload.accessKey, token, env);
        if (!document) throw new Error("Anfrage-Schlüssel nicht gefunden.");
        if (payload.action === "guest-message") await addEventMessage(eventRequestId(document), "guest", payload.text, token, env);
        return eventRequestResponse(document, token, env);
    }

    const user = await authenticate(request, env);
    if (!(await isAdminFromFirestore(user.payload.sub, user.token, env))) throw new Error("Nur Admins haben Zugriff auf Anfragen.");
    const { token } = await getGoogleAccessToken(env);
    if (payload.action === "admin-list") {
        const result = await firestoreApi("/eventRequests?orderBy=createdAt%20desc&pageSize=100", { method: "GET" }, token, env);
        return { requests: (result.documents || []).map(document => ({ id: eventRequestId(document), ...firestoreDocument(document) })) };
    }
    const requestId = eventValue(payload.requestId, 100);
    if (!requestId) throw new Error("Anfrage fehlt.");
    const document = await firestoreApi(`/eventRequests/${encodeURIComponent(requestId)}`, { method: "GET" }, token, env);
    if (payload.action === "admin-detail") return eventRequestResponse(document, token, env);
    if (payload.action === "admin-message") {
        await addEventMessage(requestId, "admin", payload.text, token, env);
        const eventRequest = firestoreDocument(document);
        await notifyEventRequester(eventRequest, "Neue Nachricht zu deiner Event-Anfrage", `Das HüttenPortal-Team schreibt:\n\n${eventValue(payload.text, 2000)}`, env);
        return eventRequestResponse(document, token, env);
    }
    if (payload.action === "admin-delete") {
        await firestoreApi(`/eventRequests/${encodeURIComponent(requestId)}`, { method: "DELETE" }, token, env);
        return { success: true };
    }
    if (payload.action === "admin-update") {
        const status = eventValue(payload.status, 40);
        if (!new Set(["neu", "in_pruefung", "angenommen", "abgelehnt"]).has(status)) throw new Error("Ungültiger Status.");
        await firestoreApi(`/eventRequests/${encodeURIComponent(requestId)}?updateMask.fieldPaths=status&updateMask.fieldPaths=adminNote`, {
            method: "PATCH",
            body: JSON.stringify({ fields: firestoreFields({ status, adminNote: eventValue(payload.adminNote, 2000) }) })
        }, token, env);
        const updatedDocument = await firestoreApi(`/eventRequests/${encodeURIComponent(requestId)}`, { method: "GET" }, token, env);
        const response = await eventRequestResponse(updatedDocument, token, env);
        await notifyEventRequester(response.request, "Status deiner Event-Anfrage wurde aktualisiert", `Neuer Status: ${response.request.status}${response.request.adminNote ? `\n\nNachricht vom Team:\n${response.request.adminNote}` : ""}`, env);
        return response;
    }
    throw new Error("Unbekannte Anfrage.");
}

export default {
    async fetch(request, env) {
        if (request.method === "OPTIONS") {
            return new Response(null, { status: 204, headers: corsHeaders(request, env) });
        }

        if (!isOriginAllowed(request, env)) {
            return json({ error: "Origin nicht erlaubt" }, 403, request, env);
        }

        const url = new URL(request.url);
        if (url.pathname === "/" && request.method === "GET") {
            return json({ status: "ok", service: "HüttenPortal Worker", upload: "/upload", notify: "/notify", emailSettings: "/email-settings", eventRequest: "/event-request" }, 200, request, env);
        }
        if (!["/upload", "/notify", "/email-settings", "/event-request"].includes(url.pathname) || request.method !== "POST") {
            return json({ error: "Not found" }, 404, request, env);
        }

        if (url.pathname === "/event-request") {
            try {
                return json(await handleEventRequest(request, env), 200, request, env);
            } catch (error) {
                return json({ error: error.message || "Anfrage konnte nicht verarbeitet werden" }, 400, request, env);
            }
        }

        let user;
        try {
            user = await authenticate(request, env);
        } catch {
            return json({ error: "Authentifizierung fehlgeschlagen" }, 401, request, env);
        }

        if (url.pathname === "/notify") {
            try {
                return json(await sendNotifications(request, env, user), 200, request, env);
            } catch (error) {
                return json({ error: error.message || "Benachrichtigungen konnten nicht versendet werden" }, 400, request, env);
            }
        }

        if (url.pathname === "/email-settings") {
            try {
                return json(await handleEmailSettings(request, env, user), 200, request, env);
            } catch (error) {
                return json({ error: error.message || "E-Mail-Einstellung konnte nicht verarbeitet werden" }, 400, request, env);
            }
        }

        const formData = await request.formData();
        const image = formData.get("image");
        const purpose = formData.get("purpose");

        if (!(image instanceof File) || !image.type.startsWith("image/")) {
            return json({ error: "Es muss eine Bilddatei hochgeladen werden" }, 400, request, env);
        }
        if (image.size > 10 * 1024 * 1024) {
            return json({ error: "Das Bild darf höchstens 10 MB groß sein" }, 413, request, env);
        }
        if (purpose === "blog" && !(await isAdminFromFirestore(user.payload.sub, user.token, env))) {
            return json({ error: "Nur Admins dürfen Blogbilder hochladen" }, 403, request, env);
        }
        if (!env.IMGBB_API_KEY) {
            return json({ error: "IMGBB_API_KEY ist im Worker nicht konfiguriert" }, 500, request, env);
        }

        const upload = new FormData();
        upload.append("key", env.IMGBB_API_KEY);
        upload.append("image", image, image.name || "upload-image");

        const response = await fetch("https://api.imgbb.com/1/upload", { method: "POST", body: upload });
        const result = await response.json();
        if (!response.ok || !result?.data?.url) {
            return json({ error: result?.error?.message || "ImgBB-Upload fehlgeschlagen" }, 502, request, env);
        }

        return json({ url: result.data.url, display_url: result.data.display_url || result.data.url }, 200, request, env);
    }
};
