export function getDMId(email1, email2) {
    return [email1, email2].sort().join('_');
}

export function isValidChatChannelName(name) {
    return typeof name === 'string' && name.trim().length > 0 && name.length <= 120 && !/[\u0000-\u001f]/.test(name);
}

export function isValidChatRoomId(roomId) {
    if (typeof roomId !== 'string' || roomId.length > 512 || /[\u0000-\u001f]/.test(roomId)) return false;
    if (roomId === 'global') return true;
    if (roomId.startsWith('tag_')) return isValidChatChannelName(roomId.slice(4));
    return roomId.startsWith('dm_') && roomId.length >= 6 && roomId.length <= 503 && !roomId.includes('/');
}

export function isValidChatDocumentId(id) {
    return typeof id === 'string' && id.length > 0 && !/[\u0000-\u001f/]/.test(id);
}

export function getChatRoomPathSegment(roomId) {
    if (!isValidChatRoomId(roomId)) throw new TypeError('Ungültige Chatraum-ID.');
    return roomId.replaceAll('%', '%25').replaceAll('/', '%2F');
}

export function getInitialChatRoom(rooms, requestedRoomId) {
    if (!requestedRoomId) return null;
    return rooms.find(room => room.id === requestedRoomId) || null;
}

export function getAccessibleChatRooms({ currentUser, profile, tags = [], users = [] }) {
    if (!currentUser) return [];

    const rooms = [{ id: 'global', title: 'Hütten-Hauptchat' }];
    const userTags = profile?.tags || [];
    tags.forEach(tag => {
        const roomId = `tag_${tag.name}`;
        if ((profile?.role === 'admin' || userTags.includes(tag.name)) && isValidChatRoomId(roomId)) {
            rooms.push({ id: roomId, title: `# ${tag.name}` });
        }
    });
    users.forEach(user => {
        if (user.id !== currentUser.uid && currentUser.email && user.email) {
            const roomId = `dm_${getDMId(currentUser.email, user.email)}`;
            if (!isValidChatRoomId(roomId)) return;
            rooms.push({
                id: roomId,
                title: user.name || user.email
            });
        }
    });
    return rooms;
}