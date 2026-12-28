import assert from 'node:assert/strict';
import test from 'node:test';
import { webcrypto } from 'node:crypto';
import {
    createPushDeviceRecord,
    getCurrentPushDeviceStatus,
    getPushOptInPromptAction,
    getOrCreatePushInstallationId
} from '../src/core/push-devices.mjs';

function createStorage(values = {}) {
    const stored = new Map(Object.entries(values));
    return {
        getItem: key => stored.get(key) || null,
        setItem: (key, value) => stored.set(key, value)
    };
}

test('keeps one stable installation ID per local storage installation', () => {
    const storage = createStorage();
    const first = getOrCreatePushInstallationId(storage, webcrypto);

    assert.match(first, /^[0-9a-f-]{36}$/i);
    assert.equal(getOrCreatePushInstallationId(storage, webcrypto), first);
    assert.notEqual(getOrCreatePushInstallationId(createStorage(), webcrypto), first);
});

test('updates a push device token without changing the user opt-in or original creation time', () => {
    const existing = {
        installationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        platform: 'android',
        token: 'old-token',
        permissionState: 'granted',
        enabled: true,
        registered: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        lastRegisteredAt: '2026-01-01T00:00:00.000Z',
        lastSeenAt: '2026-01-01T00:00:00.000Z'
    };
    const next = createPushDeviceRecord({
        existing,
        installationId: existing.installationId,
        platform: 'android',
        token: 'rotated-token',
        permissionState: 'granted',
        now: '2026-02-01T00:00:00.000Z'
    });

    assert.equal(next.token, 'rotated-token');
    assert.equal(next.enabled, true);
    assert.equal(next.createdAt, existing.createdAt);
    assert.equal(next.lastRegisteredAt, '2026-02-01T00:00:00.000Z');
});

test('requires permission, device opt-in, and registration for an active current-device status', () => {
    const device = {
        token: 'current-token',
        permissionState: 'granted',
        enabled: true,
        registered: true
    };
    assert.deepEqual(getCurrentPushDeviceStatus(device), {
        permissionGranted: true,
        optedIn: true,
        registered: true,
        active: true
    });
    assert.equal(getCurrentPushDeviceStatus({ ...device, enabled: false }).active, false);
    assert.equal(getCurrentPushDeviceStatus({ ...device, permissionState: 'denied' }).active, false);
    assert.equal(getCurrentPushDeviceStatus({ ...device, registered: false }).active, false);
    assert.equal(getCurrentPushDeviceStatus(undefined).active, false);
});

test('registration opt-in appears once and respects existing permission or device state', () => {
    const activeStatus = getCurrentPushDeviceStatus({
        token: 'current-token',
        permissionState: 'granted',
        enabled: true,
        registered: true
    });

    assert.equal(getPushOptInPromptAction('pending', { active: false }, 'prompt'), 'prompt');
    assert.equal(getPushOptInPromptAction('later', { active: false }, 'prompt'), 'none');
    assert.equal(getPushOptInPromptAction('pending', activeStatus, 'granted'), 'enabled');
    assert.equal(getPushOptInPromptAction('pending', { active: false }, 'granted'), 'permission-granted');
    assert.equal(getPushOptInPromptAction('pending', { active: false }, 'unsupported'), 'dismissed');
});