import { getChatRoomPathSegment } from '../chat-rooms.js';

export async function warmChatMessages({ uid, getCurrentUid, rooms, db, firestore }) {
    const { collection, getDocs, limit, orderBy, query } = firestore;
    const warmBatch = async roomsToWarm => {
        await Promise.all(roomsToWarm.map(room => getDocs(query(
            collection(db, `chats/${getChatRoomPathSegment(room.id)}/messages`),
            orderBy('createdAt', 'desc'),
            limit(50)
        )).catch(error => {
            if (getCurrentUid() === uid) {
                console.warn(`Chatverlauf für ${room.id} konnte nicht offline vorgeladen werden:`, error);
            }
        })));
    };

    for (let index = 0; index < rooms.length; index += 5) {
        if (getCurrentUid() !== uid) return;
        await warmBatch(rooms.slice(index, index + 5));
    }
}