export function indexReadReceiptsByMessageIndex(messageIndexById, messageReadByReaders) {
    return Array.from(messageReadByReaders, ([messageId, readers]) => ({
        messageIndex: messageIndexById.get(messageId),
        readers
    })).filter(entry => Number.isInteger(entry.messageIndex));
}

export function forEachLaterMessageReader(messageIndex, indexedReadReceipts, callback) {
    indexedReadReceipts.forEach(entry => {
        if (entry.messageIndex < messageIndex) return;
        entry.readers.forEach(callback);
    });
}