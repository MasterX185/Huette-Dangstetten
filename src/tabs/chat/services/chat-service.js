import { getAccessibleChatRooms } from '../chat-rooms.js';
import { findPrivateMediaReferences } from '../../../shared/media/media-reference-manager.js';

export function createChatService({
    repository,
    getCurrentUser,
    getProfile,
    getUsers,
    getTags,
    dispatchNotifications,
    mediaLifecycle
}) {
    function getRooms() {
        return getAccessibleChatRooms({
            currentUser: getCurrentUser(),
            profile: getProfile(),
            tags: getTags(),
            users: getUsers()
        });
    }

    function canAccessRoom(roomId) {
        return getRooms().some(room => room.id === roomId);
    }

    function canDeleteMessage() {
        return getProfile()?.role === 'admin';
    }

    function getRecipients(roomId) {
        const currentUser = getCurrentUser();
        if (!currentUser) return [];
        return getUsers()
            .filter(user => user.id !== currentUser.uid && (
                roomId === 'global' ||
                (roomId.startsWith('tag_') && (user.tags || []).includes(roomId.slice(4))) ||
                (roomId.startsWith('dm_') && roomId.includes(user.email))
            ))
            .map(user => user.id);
    }

    function getAssistantContext(messages) {
        if (getProfile()?.assistantChatContextEnabled !== true) return [];
        return messages
            .filter(message => !message.hasPendingWrites && typeof message.data?.text === 'string')
            .slice(-12)
            .map(message => ({
                sender: String(message.data.senderName || 'Nutzer').slice(0, 80),
                text: message.data.text.slice(0, 300)
            }));
    }

    async function sendMessage(roomId, payload, messageReference) {
        const currentUser = getCurrentUser();
        if (!currentUser || !canAccessRoom(roomId)) throw new Error('Für diesen Chatraum besteht kein Zugriff.');
        const profile = getProfile();
        const result = await repository.addMessage(roomId, {
            ...payload,
            senderUid: currentUser.uid,
            senderEmail: currentUser.email,
            senderName: profile?.name || currentUser.email,
            createdAt: payload.createdAt
        }, messageReference);

        const preview = payload.text || (payload.mediaUrl
            ? `hat ${String(payload.mediaType || '').startsWith('video/') ? 'ein Video' : 'eine Datei'} geteilt.`
            : 'hat ein Bild geteilt.');
        const body = `${profile?.name || currentUser.email}: ${preview}`;
        const dependsOnRequestId = result?.pendingOffline || result?.queued ? result.requestId : null;
        const notificationPromise = Promise.resolve().then(() => dispatchNotifications(
                currentUser,
                'chat',
                getRecipients(roomId),
                'Neue Chatnachricht',
                body,
                { roomId },
                null,
                dependsOnRequestId ? { dependsOnRequestId } : undefined
            )).then(notification => ({ notification }))
            .catch(notificationError => ({ notificationError }));
        return {
            reference: result,
            pendingOffline: Boolean(result?.pendingOffline || result?.queued),
            notificationPromise
        };
    }

    async function dispatchPollNotification(roomId, question) {
        const currentUser = getCurrentUser();
        if (!currentUser || !canAccessRoom(roomId)) throw new Error('Für diesen Chatraum besteht kein Zugriff.');
        return dispatchNotifications(
            currentUser,
            'chat',
            getRecipients(roomId),
            'Neue Chat-Abstimmung',
            question,
            { roomId, poll: true }
        );
    }

    async function deleteMessage(roomId, message) {
        const currentUser = getCurrentUser();
        if (!currentUser || !canDeleteMessage() || !canAccessRoom(roomId)) {
            throw new Error('Du darfst diese Nachricht nicht löschen.');
        }
        const mediaUrls = findPrivateMediaReferences(message);
        const result = await repository.deleteMessage(roomId, message.id);
        const cleanupErrors = [];
        if (result?.pendingOffline || result?.queued) {
            if (result.requestId && mediaUrls.length) {
                try {
                    await mediaLifecycle?.deferOrphanCleanup?.(currentUser.uid, result.requestId, mediaUrls);
                } catch (error) {
                    cleanupErrors.push(error);
                }
            }
            return { result, cleanupErrors, cleanupDeferred: true };
        }
        for (const mediaUrl of mediaUrls) {
            try {
                await mediaLifecycle?.deleteIfUnreferenced?.(mediaUrl);
            } catch (error) {
                cleanupErrors.push(error);
            }
        }
        return { result, cleanupErrors };
    }

    return {
        canAccessRoom,
        canDeleteMessage,
        canManageChannels: () => getProfile()?.role === 'admin',
        deleteMessage,
        dispatchPollNotification,
        getAssistantContext,
        getRecipients,
        getRooms,
        sendMessage
    };
}