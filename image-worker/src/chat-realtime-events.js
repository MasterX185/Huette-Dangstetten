import { decodeChatRoomPathSegment } from "./chat-room-path.js";

const USER_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const CHAT_CHANGE_PATH_PATTERN = /^chats\/([^/]+)\/(?:messages|readReceipts)\/([A-Za-z0-9_-]{1,128})$/;
const MEMBER_ROLES = new Set(["user", "member", "admin"]);
const DEFAULT_FIREBASE_DATABASE_URL = "https://huette-dangstetten-3a737-default-rtdb.europe-west1.firebasedatabase.app";

function getDatabaseRoot(env) {
    const rawUrl = env?.FIREBASE_DATABASE_URL || DEFAULT_FIREBASE_DATABASE_URL;
    let url;
    try {
        url = new URL(rawUrl);
    } catch {
        throw new TypeError("FIREBASE_DATABASE_URL ist ungültig.");
    }
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
        url.pathname !== "/" || !/(?:\.firebaseio\.com|\.firebasedatabase\.app)$/i.test(url.hostname)) {
        throw new TypeError("FIREBASE_DATABASE_URL muss auf eine HTTPS-Firebase-Realtime-Database zeigen.");
    }
    return url.origin;
}

export async function publishChatRealtimeEvents({
    store,
    writes,
    env,
    getAccessToken,
    canAccessRoom,
    fetchImpl = globalThis.fetch,
    now = Date.now()
}) {
    if (!Array.isArray(writes)) return 0;
    const changedRooms = new Map();
    for (const write of writes) {
        const match = typeof write?.path === "string" ? write.path.match(CHAT_CHANGE_PATH_PATTERN) : null;
        if (!match || !["set", "update", "delete"].includes(write.type)) continue;
        const roomId = decodeChatRoomPathSegment(match[1]);
        if (roomId !== null) changedRooms.set(roomId, match[2]);
    }
    if (!changedRooms.size) return 0;
    if (!store || typeof store.list !== "function" || typeof canAccessRoom !== "function" ||
        typeof getAccessToken !== "function" || typeof fetchImpl !== "function") {
        throw new TypeError("Chat-Echtzeitbenachrichtigung ist unvollständig konfiguriert.");
    }

    const databaseRoot = getDatabaseRoot(env);
    const users = await store.list("users", 5000);
    const recipientsByRoom = new Map();
    for (const [roomId] of changedRooms) {
        const recipients = [];
        for (const profile of users) {
            if (!USER_ID_PATTERN.test(profile?.id || "") || !MEMBER_ROLES.has(profile?.data?.role)) continue;
            const user = { uid: profile.id, payload: { email: profile.data.email || "" } };
            if (await canAccessRoom(store, roomId, user)) recipients.push(profile.id);
        }
        recipientsByRoom.set(roomId, recipients);
    }

    const recipientCount = [...recipientsByRoom.values()].reduce((total, recipients) => total + recipients.length, 0);
    if (!recipientCount) return 0;
    const tokenResult = await getAccessToken(env, ["https://www.googleapis.com/auth/firebase.database"]);
    const accessToken = typeof tokenResult === "string" ? tokenResult : tokenResult?.token;
    if (typeof accessToken !== "string" || !accessToken) {
        throw new Error("Firebase hat kein RTDB-Zugriffstoken zurückgegeben.");
    }

    const updatedAt = new Date(now).toISOString();
    let published = 0;
    for (const [roomId, messageId] of changedRooms) {
        const recipients = recipientsByRoom.get(roomId) || [];
        const updates = Object.fromEntries(recipients.map(uid => [`${uid}/latest`, { roomId, messageId, updatedAt }]));
        if (!Object.keys(updates).length) continue;
        const response = await fetchImpl(new URL("/chatMessageEvents.json", databaseRoot), {
            method: "PATCH",
            headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
            body: JSON.stringify(updates)
        });
        if (!response.ok) throw new Error(`Firebase-RTDB-Ereignis konnte nicht geschrieben werden (HTTP ${response.status}).`);
        published += recipients.length;
    }
    return published;
}