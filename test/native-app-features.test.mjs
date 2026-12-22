import assert from 'node:assert/strict';
import test from 'node:test';
import {
    getAppBackAction,
    getNativeSpeechTranscript,
    getSafeNotificationUrl,
    mergePushToken,
    registerNativePushNotifications
} from '../native-app-features.mjs';

test('uses browser history when Android back is pressed from a non-home tab', () => {
    assert.equal(getAppBackAction({
        appVisible: true,
        historyState: { huettenPortal: true, tab: 'chat', overlay: null },
        currentTab: 'chat'
    }), 'history');
});

test('delegates Android back to the native activity when the app has nothing to close', () => {
    assert.equal(getAppBackAction({
        appVisible: true,
        historyState: { huettenPortal: true, tab: 'home', overlay: null },
        currentTab: 'home'
    }), 'delegate');
});

test('closes a dialog before leaving an unauthenticated screen', () => {
    assert.equal(getAppBackAction({
        appVisible: false,
        dialogOpen: true
    }), 'close-dialog');
});

test('merges push tokens without duplicates and keeps the newest tokens', () => {
    assert.deepEqual(mergePushToken(['old', 'current'], 'current'), ['current', 'old']);
    assert.deepEqual(mergePushToken(['one', 'two'], 'new', 2), ['new', 'one']);
    assert.deepEqual(mergePushToken(['old'], ''), ['old']);
});

test('allows same-origin notification targets and rejects external destinations', () => {
    const baseHref = 'capacitor://localhost/index.html';
    assert.equal(getSafeNotificationUrl('/?tab=chat', baseHref), 'capacitor://localhost/?tab=chat');
    assert.equal(getSafeNotificationUrl('https://example.com/phishing', baseHref), null);
    assert.equal(getSafeNotificationUrl('javascript:alert(1)', baseHref), null);
});

test('requests native push permission and installs listeners before registering', async () => {
    const registeredEvents = [];
    let permissionRequested = false;
    let registrationStarted = false;
    const plugin = {
        checkPermissions: async () => ({ receive: 'prompt' }),
        requestPermissions: async () => {
            permissionRequested = true;
            return { receive: 'granted' };
        },
        addListener: async (eventName, handler) => {
            assert.equal(registrationStarted, false);
            registeredEvents.push(eventName);
            return { handler, remove: async () => {} };
        },
        register: async () => {
            registrationStarted = true;
        }
    };

    const listeners = await registerNativePushNotifications(plugin, {
        registration: () => {},
        registrationError: () => {},
        pushNotificationReceived: () => {},
        pushNotificationActionPerformed: () => {}
    });

    assert.equal(permissionRequested, true);
    assert.equal(registrationStarted, true);
    assert.deepEqual(registeredEvents, [
        'registration',
        'registrationError',
        'pushNotificationReceived',
        'pushNotificationActionPerformed'
    ]);
    assert.equal(listeners.length, 4);
});

test('does not request push permission during automatic startup when permission is not granted', async () => {
    let registrationStarted = false;
    const plugin = {
        checkPermissions: async () => ({ receive: 'prompt' }),
        requestPermissions: async () => assert.fail('Permission prompt must be user initiated'),
        addListener: async () => ({ remove: async () => {} }),
        register: async () => {
            registrationStarted = true;
        }
    };

    await assert.rejects(
        registerNativePushNotifications(plugin, {}, { requestPermission: false }),
        /Push-Berechtigung/
    );
    assert.equal(registrationStarted, false);
});

test('native speech requests permission, verifies availability, and returns German transcript', async () => {
    let startOptions;
    const plugin = {
        requestPermissions: async () => ({ speechRecognition: 'granted' }),
        available: async () => ({ available: true }),
        start: async options => {
            startOptions = options;
            return { matches: ['  Hallo HüttenPortal  '] };
        }
    };

    assert.equal(await getNativeSpeechTranscript(plugin), 'Hallo HüttenPortal');
    assert.equal(startOptions.language, 'de-DE');
});

test('native speech stops if permission is denied or no recognition service is available', async () => {
    const deniedPlugin = {
        requestPermissions: async () => ({ speechRecognition: 'denied' }),
        available: async () => assert.fail('Availability must not be checked without permission'),
        start: async () => assert.fail('Recognition must not start without permission')
    };
    await assert.rejects(getNativeSpeechTranscript(deniedPlugin), /Mikrofonberechtigung/);

    const unavailablePlugin = {
        requestPermissions: async () => ({ speechRecognition: 'granted' }),
        available: async () => ({ available: false }),
        start: async () => assert.fail('Recognition must not start when unavailable')
    };
    await assert.rejects(getNativeSpeechTranscript(unavailablePlugin), /kein Spracherkennungsdienst/);
});