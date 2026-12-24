import assert from 'node:assert/strict';
import test from 'node:test';
import { getInitialChatRoom } from '../src/tabs/chat/chat-rooms.js';
import { createChatView } from '../src/tabs/chat/ui/chat-view.js';

test('Chat has no implicitly selected room, but honors an explicit valid notification room', () => {
    const rooms = [{ id: 'global' }, { id: 'dm_member@example.com_other@example.com' }];
    assert.equal(getInitialChatRoom(rooms, ''), null);
    assert.equal(getInitialChatRoom(rooms, 'unknown'), null);
    assert.equal(getInitialChatRoom(rooms, 'global'), rooms[0]);
});

test('Chat view switches to the overview state without selecting a conversation', () => {
    const classes = new Set();
    let messagesCleared = false;
    const root = {
        querySelector: selector => {
            if (selector === '#chat-container') return { classList: { add: className => classes.add(className) } };
            if (selector === '#chat-messages') return { replaceChildren: () => { messagesCleared = true; }, scrollTop: 20 };
            return null;
        }
    };
    const view = createChatView({ root });
    view.showOverview();
    assert.equal(classes.has('chat-overview-open'), true);
    assert.equal(messagesCleared, true);
});

test('Chat presence updates keep an unknown user distinct from a confirmed offline user', () => {
    const dotClasses = new Set();
    const dot = {
        classList: {
            add: value => dotClasses.add(value),
            remove: (...values) => values.forEach(value => dotClasses.delete(value))
        }
    };
    const subtitle = { textContent: '' };
    const roomItem = {
        dataset: { presenceUid: 'member-2' },
        querySelector: selector => selector === '.presence-dot' ? dot : subtitle
    };
    const rooms = { querySelectorAll: () => [roomItem] };
    const status = { textContent: '' };
    const typing = { textContent: '' };
    const banner = { innerHTML: '', classList: { toggle: () => {} } };
    const root = { querySelector: selector => ({
        '#chat-presence-status': status,
        '#chat-typing-status': typing,
        '#chat-typing-banner': banner,
        '#chat-rooms-list': rooms
    })[selector] || null };
    const presenceMap = new Map();
    let presenceState = 'unknown';
    const presence = {
        getConnectionState: () => 'online',
        getPresenceLabel: () => presenceState === 'offline' ? 'Zuletzt online gestern' : 'Online-Status unbekannt',
        getPresenceMap: () => presenceMap,
        getPresenceState: () => presenceState
    };
    const view = createChatView({ root });
    const state = {
        users: [{ id: 'member-2', email: 'member@example.com', role: 'member' }],
        currentUser: { uid: 'member-1' },
        currentRoom: 'global',
        presence,
        typingUserIds: new Set()
    };

    view.renderPresence(state);
    assert.equal(dotClasses.has('unknown'), true);
    assert.equal(dotClasses.has('offline'), false);

    presenceState = 'offline';
    presenceMap.set('member-2', { isOnline: false, lastSeen: 1 });
    view.renderPresence(state);
    assert.equal(dotClasses.has('offline'), true);
    assert.equal(dotClasses.has('unknown'), false);
});