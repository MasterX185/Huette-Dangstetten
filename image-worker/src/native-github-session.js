import { importPKCS8, SignJWT } from "jose";

const FIREBASE_CUSTOM_TOKEN_AUDIENCE = "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit";
const MAX_AUTH_AGE_SECONDS = 5 * 60;
const CLOCK_SKEW_SECONDS = 30;
const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function authError(statusCode, message) {
    return Object.assign(new Error(message), { statusCode });
}

export function resolveFreshGithubUid(payload, now = Date.now()) {
    const uid = typeof payload?.sub === "string" ? payload.sub : "";
    if (!UID_PATTERN.test(uid)) throw authError(401, "GitHub-Authentifizierung ist ungültig.");
    if (payload?.firebase?.sign_in_provider !== "github.com") {
        throw authError(403, "Für die Sitzung wird eine aktuelle GitHub-Anmeldung benötigt.");
    }
    const authTime = Number(payload.auth_time);
    const nowSeconds = Math.floor(now / 1000);
    if (!Number.isSafeInteger(authTime) || authTime > nowSeconds + CLOCK_SKEW_SECONDS ||
        nowSeconds - authTime > MAX_AUTH_AGE_SECONDS) {
        throw authError(401, "Die GitHub-Anmeldung ist abgelaufen. Bitte starte sie erneut.");
    }
    return uid;
}

export async function createFirebaseCustomToken(uid, env, now = Date.now()) {
    if (!UID_PATTERN.test(typeof uid === "string" ? uid : "")) throw authError(400, "Firebase-Nutzer-ID ist ungültig.");
    if (!env?.FIREBASE_PROJECT_ID || !env?.FIREBASE_SERVICE_ACCOUNT_JSON) {
        throw authError(503, "Die sichere Firebase-Sitzungsübergabe ist nicht konfiguriert.");
    }

    let serviceAccount;
    try {
        serviceAccount = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
    } catch {
        throw authError(503, "Die sichere Firebase-Sitzungsübergabe ist nicht konfiguriert.");
    }
    if (serviceAccount.project_id !== env.FIREBASE_PROJECT_ID || typeof serviceAccount.client_email !== "string" ||
        typeof serviceAccount.private_key !== "string" || !serviceAccount.private_key.includes("PRIVATE KEY")) {
        throw authError(503, "Die sichere Firebase-Sitzungsübergabe ist nicht korrekt konfiguriert.");
    }

    let privateKey;
    try {
        privateKey = await importPKCS8(serviceAccount.private_key, "RS256");
    } catch {
        throw authError(503, "Die sichere Firebase-Sitzungsübergabe ist nicht korrekt konfiguriert.");
    }
    const issuedAt = Math.floor(now / 1000);
    return new SignJWT({ uid })
        .setProtectedHeader({ alg: "RS256", typ: "JWT" })
        .setIssuer(serviceAccount.client_email)
        .setSubject(serviceAccount.client_email)
        .setAudience(FIREBASE_CUSTOM_TOKEN_AUDIENCE)
        .setIssuedAt(issuedAt)
        .setExpirationTime(issuedAt + 5 * 60)
        .sign(privateKey);
}