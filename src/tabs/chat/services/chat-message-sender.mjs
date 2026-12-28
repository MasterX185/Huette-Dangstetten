const sharedLocks = new WeakMap();

export function createChatMessageSendGuard(send) {
    let lock = { inFlight: null };

    return (...args) => {
        if (lock.inFlight) return Promise.resolve(false);
        const request = Promise.resolve().then(() => send(...args));
        lock.inFlight = request;
        return request.finally(() => {
            if (lock.inFlight === request) lock.inFlight = null;
        });
    };
}

export function createSharedChatMessageSendGuard(send, lockTarget) {
    if (!lockTarget || (typeof lockTarget !== 'object' && typeof lockTarget !== 'function')) {
        return createChatMessageSendGuard(send);
    }
    let lock = sharedLocks.get(lockTarget);
    if (!lock) {
        lock = { inFlight: null };
        sharedLocks.set(lockTarget, lock);
    }

    return (...args) => {
        if (lock.inFlight) return Promise.resolve(false);
        const request = Promise.resolve().then(() => send(...args));
        lock.inFlight = request;
        return request.finally(() => {
            if (lock.inFlight === request) lock.inFlight = null;
        });
    };
}