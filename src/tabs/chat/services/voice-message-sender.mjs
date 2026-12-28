export function createVoiceMessageSendGuard(send) {
    let sending = false;

    return async (...args) => {
        if (sending) return false;
        sending = true;
        try {
            return await send(...args);
        } finally {
            sending = false;
        }
    };
}