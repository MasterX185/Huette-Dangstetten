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

export function getNotificationActionUrl(targetUrl, data = {}) {
    const url = new URL(targetUrl);
    const action = data.notificationAction || '';

    if (data.type === 'calls') {
        const callAction = data.callAction || action;
        if (['answer', 'decline'].includes(callAction) && /^[A-Za-z0-9_-]{1,128}$/.test(String(data.callId || ''))) {
            url.searchParams.set('callAction', callAction);
            url.searchParams.set('callId', data.callId);
        }
    } else if (data.type === 'chat' && ['open', 'reply', 'read'].includes(action) &&
        typeof data.roomId === 'string' && data.roomId.length > 0 && data.roomId.length <= 520 &&
        !/[\/\u0000-\u001f]/.test(data.roomId)) {
        url.searchParams.set('tab', 'chat');
        url.searchParams.set('roomId', data.roomId);
        if (action === 'reply' && typeof data.replyText === 'string' && data.replyText.trim()) {
            url.searchParams.set('notificationReply', data.replyText.slice(0, 4000));
        } else if (action === 'read') {
            url.searchParams.set('notificationAction', 'read');
        }
    } else if (data.type === 'invitations' && ['rsvp_yes', 'rsvp_no'].includes(action) &&
        /^[A-Za-z0-9_-]{1,128}$/.test(String(data.invitationId || ''))) {
        url.searchParams.set('tab', 'invite');
        url.searchParams.set('invitationId', data.invitationId);
        url.searchParams.set('rsvp_inv', data.rsvp_inv || data.invitationId);
        url.searchParams.set('rsvp_status', data.rsvp_status || (action === 'rsvp_yes' ? 'yes' : 'no'));
    }

    return url.href;
}