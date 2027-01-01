import assert from 'node:assert/strict';
import test from 'node:test';
import { getInitialPortalNavigation, getNotificationActionUrl } from '../src/core/notification-routing.mjs';

const supportedTabs = new Set(['home', 'chat', 'profile']);

test('notification deep links take priority over a stale in-app history tab', () => {
    const route = getInitialPortalNavigation(
        '?tab=chat&roomId=dm_alice%40example.com_bob%40example.com',
        { huettenPortal: true, tab: 'home' },
        supportedTabs
    );

    assert.deepEqual(route, {
        tab: 'chat',
        roomId: 'dm_alice@example.com_bob@example.com'
    });
});

test('navigation restores app history when the URL has no supported notification tab', () => {
    assert.deepEqual(
        getInitialPortalNavigation('', { huettenPortal: true, tab: 'profile' }, supportedTabs),
        { tab: 'profile', roomId: '' }
    );
});

test('unsafe notification room IDs are not passed to chat navigation', () => {
    assert.deepEqual(
        getInitialPortalNavigation('?tab=chat&roomId=bad%2Froom', null, supportedTabs),
        { tab: 'chat', roomId: '' }
    );
});

test('notification actions preserve the target chat and carry a bounded quick reply', () => {
    const target = getNotificationActionUrl('capacitor://localhost/?tab=chat&roomId=global', {
        type: 'chat',
        notificationAction: 'reply',
        roomId: 'dm_alice@example.com_bob@example.com',
        replyText: 'Bin gleich da.'
    });

    assert.equal(
        target,
        'capacitor://localhost/?tab=chat&roomId=dm_alice%40example.com_bob%40example.com&notificationReply=Bin+gleich+da.'
    );
});

test('mark-read notification actions open their target room and preserve the action', () => {
    const target = getNotificationActionUrl('capacitor://localhost/', {
        type: 'chat',
        notificationAction: 'read',
        roomId: 'dm_alice@example.com_bob@example.com'
    });

    assert.equal(
        target,
        'capacitor://localhost/?tab=chat&roomId=dm_alice%40example.com_bob%40example.com&notificationAction=read'
    );
});

test('opening a chat notification routes directly to its room', () => {
    const target = getNotificationActionUrl('capacitor://localhost/', {
        type: 'chat',
        notificationAction: 'open',
        roomId: 'dm_alice@example.com_bob@example.com'
    });

    assert.equal(
        target,
        'capacitor://localhost/?tab=chat&roomId=dm_alice%40example.com_bob%40example.com'
    );
});

test('notification actions route invitation responses and call controls explicitly', () => {
    assert.match(
        getNotificationActionUrl('capacitor://localhost/', {
            type: 'invitations',
            notificationAction: 'rsvp_no',
            invitationId: 'inv-42'
        }),
        /[?&]rsvp_inv=inv-42.*[?&]rsvp_status=no/
    );
    assert.match(
        getNotificationActionUrl('capacitor://localhost/?tab=chat', {
            type: 'calls',
            notificationAction: 'answer',
            callId: 'call-42'
        }),
        /callAction=answer.*callId=call-42/
    );
});