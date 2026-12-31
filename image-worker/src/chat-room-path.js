export function encodeChatRoomPathSegment(roomId) {
    if (typeof roomId !== "string" || !roomId) throw new TypeError("Ungültige Chatraum-ID.");
    return roomId.replaceAll("%", "%25").replaceAll("/", "%2F");
}

export function decodeChatRoomPathSegment(segment) {
    if (typeof segment !== "string") return null;
    try {
        return decodeURIComponent(segment);
    } catch {
        return null;
    }
}