const USER_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const MESSAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export function subscribeToChatRealtimeRefresh({ realtimeDb, realtime, uid, getCurrentRoom, refreshRoom, onError = () => {} }) {
    if (!realtimeDb || !realtime || !USER_ID_PATTERN.test(typeof uid === "string" ? uid : "") ||
        typeof realtime.ref !== "function" || typeof realtime.onValue !== "function" ||
        typeof getCurrentRoom !== "function" || typeof refreshRoom !== "function") return () => {};

    return realtime.onValue(realtime.ref(realtimeDb, `chatMessageEvents/${uid}/latest`), snapshot => {
        const event = snapshot?.val?.();
        if (!event || typeof event.roomId !== "string" || event.roomId.length > 512 ||
            /[\u0000-\u001f]/.test(event.roomId) || !MESSAGE_ID_PATTERN.test(event.messageId || "")) return;
        if (event.roomId === getCurrentRoom()) {
            console.info('[PortalChat] active-room refresh signal received');
            refreshRoom(event.roomId, event.messageId);
        }
    }, onError);
}