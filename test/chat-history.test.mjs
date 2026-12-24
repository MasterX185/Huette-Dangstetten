import assert from 'node:assert/strict';
import test from 'node:test';
import { getRestoredChatRoomId } from '../src/tabs/chat/chat-history.js';

test('browser back state restores the selected chat room after closing a chat image viewer', () => {
    assert.equal(getRestoredChatRoomId({ huettenPortal: true, tab: 'chat', overlay: 'chat-room', chatRoomId: 'dm_member@example.org_other@example.org' }), 'dm_member@example.org_other@example.org');
});

test('chat room history is ignored for unrelated, untrusted, or malformed app state', () => {
    assert.equal(getRestoredChatRoomId({ huettenPortal: true, tab: 'home', chatRoomId: 'global' }), '');
    assert.equal(getRestoredChatRoomId({ huettenPortal: false, tab: 'chat', chatRoomId: 'global' }), '');
    assert.equal(getRestoredChatRoomId({ huettenPortal: true, tab: 'chat', chatRoomId: 'dm_user/other' }), '');
});