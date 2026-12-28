const activeSendTargets = new WeakSet();

export function createVoiceMessageSendGuard(send, getLockTarget = () => null) {
    let sending = false;

    return async (...args) => {
        let target = null;
        try {
            target = getLockTarget?.();
        } catch {
            target = null;
        }
        const sharedTarget = target && (typeof target === 'object' || typeof target === 'function');
        if (sharedTarget ? activeSendTargets.has(target) : sending) return false;

        if (sharedTarget) activeSendTargets.add(target);
        else sending = true;
        try {
            return await send(...args);
        } finally {
            if (sharedTarget) activeSendTargets.delete(target);
            else sending = false;
        }
    };
}