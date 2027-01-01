import { getChatRoomPathSegment } from '../chat-rooms.js';

function getTimestampParts(timestamp) {
    if (typeof timestamp?.seconds === 'number' && typeof timestamp?.nanoseconds === 'number') {
        return [timestamp.seconds, timestamp.nanoseconds];
    }
    const date = timestamp?.toDate
        ? timestamp.toDate()
        : timestamp instanceof Date
            ? timestamp
            : typeof timestamp === 'string' || typeof timestamp === 'number'
                ? new Date(timestamp)
                : null;
    if (!date || Number.isNaN(date.getTime())) return null;
    const milliseconds = date.getTime();
    return [Math.floor(milliseconds / 1000), (milliseconds % 1000) * 1_000_000];
}

function toDate(timestamp) {
    if (timestamp?.toDate) return timestamp.toDate();
    if (timestamp instanceof Date) return timestamp;
    if (typeof timestamp === 'string' || typeof timestamp === 'number') {
        const date = new Date(timestamp);
        return Number.isNaN(date.getTime()) ? null : date;
    }
    return null;
}

function normalizeTimestamp(timestamp) {
    if (timestamp?.toDate) return timestamp;
    return toDate(timestamp);
}

function isTimestampAfter(value, reference) {
    const first = getTimestampParts(value);
    const second = getTimestampParts(reference);
    if (!first || !second) return false;
    if (first[0] !== second[0]) return first[0] > second[0];
    return first[1] > second[1];
}

export function createChatUnreadService({
    db,
    firestore,
    getCurrentUser,
    getRooms,
    counts = new Map(),
    errors = new Map(),
    onChange = () => {},
    refreshIntervalMs = 60_000,
    readAtCacheMs = 300_000,
    now = Date.now
}) {
    const readAtByRoom = new Map();
    const readAtFetchedAt = new Map();
    const refreshAt = new Map();
    const loading = new Set();
    const readVersionByRoom = new Map();
    let hasLoaded = false;
    let generation = 0;

    function notify() {
        onChange({ counts, errors, hasLoaded });
    }

    async function readUnreadCount(room, uid, requestGeneration) {
        loading.add(room.id);
        const readVersion = readVersionByRoom.get(room.id) || 0;
        try {
            const roomPathSegment = getChatRoomPathSegment(room.id);
            const readRef = firestore.doc(db, `users/${uid}/chatReads/${roomPathSegment}`);
            const hasCachedReadAt = readAtByRoom.has(room.id) &&
                now() - (readAtFetchedAt.get(room.id) || 0) < readAtCacheMs;
            const readSnapshot = hasCachedReadAt ? null : await firestore.getDoc(readRef);
            if (getCurrentUser()?.uid !== uid || requestGeneration !== generation) return;

            const savedReadAtValue = hasCachedReadAt
                ? readAtByRoom.get(room.id)
                : readSnapshot.exists() ? readSnapshot.data().readAt : null;
            const savedReadAt = normalizeTimestamp(savedReadAtValue);
            const pendingReadAt = normalizeTimestamp(readAtByRoom.get(room.id));
            let readAt = savedReadAt || pendingReadAt || new Date(now());
            if (pendingReadAt && isTimestampAfter(pendingReadAt, readAt)) readAt = pendingReadAt;
            if (!getRooms().some(item => item.id === room.id)) return;
            if (!savedReadAt || (pendingReadAt && isTimestampAfter(pendingReadAt, savedReadAt))) {
                await firestore.setDoc(readRef, { readAt });
            }
            if (getCurrentUser()?.uid !== uid || requestGeneration !== generation) return;

            readAtByRoom.set(room.id, readAt);
            readAtFetchedAt.set(room.id, now());
            const messagesQuery = firestore.query(
                firestore.collection(db, `chats/${roomPathSegment}/messages`),
                firestore.where('createdAt', '>', readAt)
            );
            const countSnapshot = await firestore.getCountFromServer(messagesQuery);
            if (getCurrentUser()?.uid !== uid || requestGeneration !== generation) return;
            if ((readVersionByRoom.get(room.id) || 0) !== readVersion) return;
            errors.delete(room.id);
            counts.set(room.id, countSnapshot.data().count);
        } catch (error) {
            if (getCurrentUser()?.uid !== uid || requestGeneration !== generation) return;
            console.error(`Ungelesene Nachrichten in ${room.id} konnten nicht gezählt werden:`, error);
            errors.set(room.id, 'Nachrichten konnten nicht gezählt werden.');
        } finally {
            if (requestGeneration === generation) {
                loading.delete(room.id);
                if (getCurrentUser()?.uid === uid && !loading.size) hasLoaded = true;
                notify();
            }
        }
    }

    function refresh({ force = false } = {}) {
        const user = getCurrentUser();
        if (!user || !getRooms) return;
        const rooms = getRooms();
        const roomIds = new Set(rooms.map(room => room.id));
        counts.forEach((_, roomId) => {
            if (roomIds.has(roomId)) return;
            counts.delete(roomId);
            readAtByRoom.delete(roomId);
            readAtFetchedAt.delete(roomId);
            refreshAt.delete(roomId);
            readVersionByRoom.delete(roomId);
            errors.delete(roomId);
        });
        if (!rooms.length) {
            hasLoaded = true;
            notify();
            return Promise.resolve();
        }
        const timestamp = now();
        const roomsToRefresh = rooms.filter(room =>
            !loading.has(room.id) && (force || timestamp - (refreshAt.get(room.id) || 0) >= refreshIntervalMs)
        );
        if (!roomsToRefresh.length) return Promise.resolve();
        hasLoaded = false;
        notify();
        const requestGeneration = generation;
        return Promise.all(roomsToRefresh.map(room => {
            refreshAt.set(room.id, timestamp);
            return readUnreadCount(room, user.uid, requestGeneration);
        }));
    }

    function markRead(roomId, readAt) {
        const user = getCurrentUser();
        if (!user || !getRooms().some(room => room.id === roomId)) return;
        const timestamp = toDate(readAt);
        if (!timestamp) return;
        const previousReadAt = readAtByRoom.get(roomId);
        if (previousReadAt && !isTimestampAfter(readAt, previousReadAt)) return;

        const storedReadAt = readAt?.toDate ? readAt : timestamp;
        const requestGeneration = generation;
        readVersionByRoom.set(roomId, (readVersionByRoom.get(roomId) || 0) + 1);
        readAtByRoom.set(roomId, storedReadAt);
        counts.set(roomId, 0);
        notify();
        firestore.setDoc(firestore.doc(db, `users/${user.uid}/chatReads/${getChatRoomPathSegment(roomId)}`), { readAt: storedReadAt })
            .then(() => {
                if (getCurrentUser()?.uid === user.uid && requestGeneration === generation) {
                    readAtFetchedAt.set(roomId, now());
                }
            })
            .catch(error => {
                if (getCurrentUser()?.uid !== user.uid || requestGeneration !== generation) return;
                console.error('Chat-Lesezeit konnte nicht gespeichert werden:', error);
                errors.set(roomId, 'Der Lesestatus konnte nicht synchronisiert werden.');
                notify();
            });
    }

    function clear({ notifyChange = true } = {}) {
        generation += 1;
        counts.clear();
        errors.clear();
        readAtByRoom.clear();
        readAtFetchedAt.clear();
        refreshAt.clear();
        readVersionByRoom.clear();
        loading.clear();
        hasLoaded = false;
        if (notifyChange) notify();
    }

    return { clear, markRead, refresh, get hasLoaded() { return hasLoaded; } };
}