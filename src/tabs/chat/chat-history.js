export function getRestoredChatRoomId(historyState) {
    if (historyState?.huettenPortal !== true || historyState.tab !== 'chat' ||
        typeof historyState.chatRoomId !== 'string' || /[\/\u0000-\u001f]/.test(historyState.chatRoomId)) {
        return '';
    }
    return historyState.chatRoomId;
}