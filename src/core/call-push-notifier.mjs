export function createCallPushNotifier({ getCurrentUser, dispatchNotifications, onResult = () => {}, onError = () => {} }) {
    return async ({ callId, calleeUid, roomId, video = false } = {}) => {
        const user = getCurrentUser?.();
        if (!user?.uid) throw new Error('Für den Anruf-Push ist ein angemeldeter Anrufer erforderlich.');
        if (typeof dispatchNotifications !== 'function' || !callId || !calleeUid || !roomId) {
            throw new TypeError('Anrufinformationen für die Push-Benachrichtigung sind unvollständig.');
        }

        try {
            const result = await dispatchNotifications(user, 'calls', [calleeUid], '', '', {
                callId,
                roomId,
                video: video === true
            });
            onResult(result);
            return result;
        } catch (error) {
            onError(error);
            throw error;
        }
    };
}