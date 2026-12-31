export function getInitialPortalNavigation(search, historyState, supportedTabs) {
    const params = new URLSearchParams(typeof search === 'string' ? search : '');
    const isSupported = tab => supportedTabs instanceof Set
        ? supportedTabs.has(tab)
        : Array.isArray(supportedTabs) && supportedTabs.includes(tab);
    const requestedTab = params.get('tab');
    const tab = isSupported(requestedTab)
        ? requestedTab
        : historyState?.huettenPortal === true && isSupported(historyState.tab)
            ? historyState.tab
            : 'home';
    const requestedRoomId = params.get('roomId') || '';
    const roomId = tab === 'chat' && requestedRoomId.length <= 520 && !/[\/\u0000-\u001f]/.test(requestedRoomId)
        ? requestedRoomId
        : '';
    return { tab, roomId };
}