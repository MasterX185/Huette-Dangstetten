export function getDMId(email1, email2) {
    return [email1, email2].sort().join('_');
}

export function getChatRoomPathSegment(roomId) {
    if (typeof roomId !== 'string' || !roomId) throw new TypeError('Ungültige Chatraum-ID.');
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
        if (profile?.role === 'admin' || userTags.includes(tag.name)) {
            rooms.push({ id: `tag_${tag.name}`, title: `# ${tag.name}` });
        }
    });
    users.forEach(user => {
        if (user.id !== currentUser.uid && user.email) {
            rooms.push({
                id: `dm_${getDMId(currentUser.email, user.email)}`,
                title: user.name || user.email
            });
        }
    });
    return rooms;
}