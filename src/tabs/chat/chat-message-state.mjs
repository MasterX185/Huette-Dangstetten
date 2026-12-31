export function mergeChatMessagesById(existingMessages, incomingMessages) {
    const byId = new Map();
    for (const message of [...existingMessages, ...incomingMessages]) {
        if (typeof message?.id !== 'string' || !message.id) continue;
        const previous = byId.get(message.id);
        if (!previous || previous.hasPendingWrites === true && message.hasPendingWrites !== true ||
            previous.hasPendingWrites === message.hasPendingWrites) {
            byId.set(message.id, message);
        }
    }
    return [...byId.values()];
}

export function markChatMessagesCommitted(messages, roomId, paths) {
    if (typeof roomId !== 'string' || !Array.isArray(paths)) return messages;
    const prefix = `chats/${roomId}/messages/`;
    const committedIds = new Set(paths
        .filter(path => typeof path === 'string' && path.startsWith(prefix))
        .map(path => path.slice(prefix.length))
        .filter(id => id && !id.includes('/')));
    if (!committedIds.size) return messages;

    let changed = false;
    const next = messages.map(message => {
        if (!message.hasPendingWrites || !committedIds.has(message.id)) return message;
        changed = true;
        return { ...message, hasPendingWrites: false };
    });
    return changed ? next : messages;
}