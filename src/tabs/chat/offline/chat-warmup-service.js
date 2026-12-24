import { warmChatMessages } from './chat-warmup.js';

export function createChatWarmupService({ getCurrentUid, isReady, getRooms, db, firestore }) {
    let warmedUid = null;

    async function warm() {
        const uid = getCurrentUid();
        if (!uid || !isReady() || warmedUid === uid) return;
        warmedUid = uid;
        try {
            await warmChatMessages({ uid, getCurrentUid, rooms: getRooms(), db, firestore });
        } catch (error) {
            if (getCurrentUid() === uid) console.warn('Chatverlauf konnte nicht offline vorgeladen werden:', error);
        }
    }

    function reset() {
        warmedUid = null;
    }

    return { reset, warm };
}