const CREDENTIAL_TTL_SECONDS = 86_400;
const EXPRESSTURN_STUN_URL = "stun:stun.expressturn.com:3478";
const EXPRESSTURN_TURN_URLS = Object.freeze([
    "turn:free.expressturn.com:3478?transport=udp",
    "turn:free.expressturn.com:3478?transport=tcp"
]);

export async function createExpressturnIceServers({
    secret,
    username: accountUsername,
    password,
    now = Date.now,
    createNonce = () => crypto.randomUUID()
}) {
    let username = accountUsername;
    let credential = password;
    let expiresAt;
    if (typeof secret === "string" && secret.trim()) {
        if (typeof accountUsername !== "string" || !accountUsername.trim()) {
            throw Object.assign(new Error("Für Expressturn Shared-Secret-Authentifizierung muss EXPRESSTURN_USERNAME konfiguriert sein."), { statusCode: 503 });
        }
        expiresAt = Math.floor(now() / 1000) + CREDENTIAL_TTL_SECONDS;
        username = `${expiresAt}:${accountUsername}-${createNonce()}`;
        const key = await crypto.subtle.importKey(
            "raw",
            new TextEncoder().encode(secret),
            { name: "HMAC", hash: "SHA-1" },
            false,
            ["sign"]
        );
        const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(username)));
        let binarySignature = "";
        for (const byte of signature) binarySignature += String.fromCharCode(byte);
        credential = btoa(binarySignature);
    } else if (typeof username !== "string" || !username.trim() || typeof password !== "string" || !password) {
        throw Object.assign(new Error("Expressturn ist nicht konfiguriert. Hinterlege EXPRESSTURN_USERNAME und EXPRESSTURN_PASSWORD (Free) oder EXPRESSTURN_SECRET plus EXPRESSTURN_USERNAME (Premium)."), { statusCode: 503 });
    }

    return {
        iceServers: [
            { urls: EXPRESSTURN_STUN_URL },
            { urls: [...EXPRESSTURN_TURN_URLS], username, credential },
            { urls: "stun:stun.l.google.com:19302" }
        ],
        ...(expiresAt ? { expiresAt } : {})
    };
}