import assert from 'node:assert/strict';
import test from 'node:test';
import { getInitialPortalNavigation } from '../src/core/notification-routing.mjs';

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