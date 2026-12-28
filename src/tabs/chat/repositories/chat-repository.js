import { getChatRoomPathSegment } from '../chat-rooms.js';

export function createChatRepository({ db, firestore }) {
    const {
        addDoc,
        collection,
        deleteDoc,
        doc,
        getDoc,
        getDocs,
        limit,
        onSnapshot,
        orderBy,
        query,
        serverTimestamp,
        setDoc,
        startAfter,
        writeBatch
    } = firestore;

    const roomPath = roomId => `chats/${getChatRoomPathSegment(roomId)}`;
    const messages = roomId => collection(db, `${roomPath(roomId)}/messages`);
    const message = (roomId, messageId) => doc(db, `${roomPath(roomId)}/messages`, messageId);
    const readReceipts = roomId => collection(db, `${roomPath(roomId)}/readReceipts`);
    const messageReadBy = (roomId, messageId) => collection(db, `${roomPath(roomId)}/messages/${messageId}/readBy`);
    const reactions = (roomId, messageId) => collection(db, `${roomPath(roomId)}/messages/${messageId}/reactions`);
    const polls = roomId => collection(db, `${roomPath(roomId)}/polls`);
    const poll = (roomId, pollId) => doc(db, `${roomPath(roomId)}/polls`, pollId);
    const pollVotes = (roomId, pollId) => collection(db, `${roomPath(roomId)}/polls/${pollId}/pollVotes`);
    const pollVote = (roomId, pollId, uid) => doc(db, `${roomPath(roomId)}/polls/${pollId}/pollVotes`, uid);

    return {
        subscribeMessages(roomId, onNext, onError) {
            return onSnapshot(
                query(messages(roomId), orderBy('createdAt', 'desc'), limit(50)),
                onNext,
                onError
            );
        },
        async getOlderMessages(roomId, cursor) {
            return getDocs(query(messages(roomId), orderBy('createdAt', 'desc'), startAfter(cursor), limit(50)));
        },
        getMessage(roomId, messageId) {
            return getDoc(message(roomId, messageId));
        },
        createMessageReference(roomId) {
            return doc(messages(roomId));
        },
        async addMessage(roomId, data, reference) {
            const target = reference || doc(messages(roomId));
            const result = await setDoc(target, data);
            return { ...(result || {}), id: target.id, ref: target };
        },
        deleteMessage(roomId, messageId) {
            return deleteDoc(message(roomId, messageId));
        },
        subscribeReadReceipts(roomId, onNext, onError) {
            return onSnapshot(readReceipts(roomId), onNext, onError);
        },
        subscribeMessageReadBy(roomId, messageId, onNext, onError) {
            return onSnapshot(messageReadBy(roomId, messageId), onNext, onError);
        },
        subscribeReactions(roomId, messageId, onNext, onError) {
            return onSnapshot(reactions(roomId, messageId), onNext, onError);
        },
        subscribePolls(roomId, onNext, onError) {
            return onSnapshot(query(polls(roomId), orderBy('createdAt', 'desc'), limit(20)), onNext, onError);
        },
        subscribePollVotes(roomId, pollId, onNext, onError) {
            return onSnapshot(pollVotes(roomId, pollId), onNext, onError);
        },
        async setReadReceipt(roomId, uid, data) {
            return setDoc(doc(db, `${roomPath(roomId)}/readReceipts`, uid), data, { merge: true });
        },
        async setMessageReadBy(roomId, messageId, uid, data) {
            return setDoc(doc(db, `${roomPath(roomId)}/messages/${messageId}/readBy`, uid), data, { merge: true });
        },
        async setReaction(roomId, messageId, uid, data) {
            return setDoc(doc(db, `${roomPath(roomId)}/messages/${messageId}/reactions`, uid), data);
        },
        async deleteReaction(roomId, messageId, uid) {
            return deleteDoc(doc(db, `${roomPath(roomId)}/messages/${messageId}/reactions`, uid));
        },
        createPoll(roomId, data) {
            return addDoc(polls(roomId), data);
        },
        deletePoll(roomId, pollId) {
            return deleteDoc(poll(roomId, pollId));
        },
        async deletePollAndVotes(roomId, pollId) {
            const votesSnapshot = await getDocs(pollVotes(roomId, pollId));
            for (let offset = 0; offset < votesSnapshot.docs.length; offset += 450) {
                const batch = writeBatch(db);
                votesSnapshot.docs.slice(offset, offset + 450).forEach(vote => batch.delete(vote.ref));
                await batch.commit();
            }
            return this.deletePoll(roomId, pollId);
        },
        setPollVote(roomId, pollId, uid, data) {
            return setDoc(pollVote(roomId, pollId, uid), data);
        },
        deletePollVote(roomId, pollId, uid) {
            return deleteDoc(pollVote(roomId, pollId, uid));
        },
        addTag(data) {
            return addDoc(collection(db, 'tags'), { ...data, createdAt: serverTimestamp() });
        }
    };
}