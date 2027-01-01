import assert from 'node:assert/strict';
import test from 'node:test';
import { BRAND_DESIGNS } from '../brand-designs.mjs';
import {
    getAppBackAction,
    ensureNativePushPermission,
    getFirebaseRefreshTokenForBackgroundSync,
    getNativeSpeechTranscript,
    getSafeNotificationUrl,
    isNativePushDisabledForBuild,
    mergePushToken,
    mergePushTokenForUser,
    normalizeNativeBrandDesign,
    removePushToken,
    registerNativePushNotifications,
    setNativeAppIcon,
    shouldRegisterNativePushForUser,
    writeTextToClipboard
} from '../native-app-features.mjs';

test('reads Firebase refresh tokens from the serialized SDK user for Android sync', () => {
    assert.equal(getFirebaseRefreshTokenForBackgroundSync({
        toJSON: () => ({ stsTokenManager: { refreshToken: 'serialized-refresh-token' } })
    }), 'serialized-refresh-token');
    assert.equal(getFirebaseRefreshTokenForBackgroundSync({ refreshToken: 'legacy-refresh-token' }), 'legacy-refresh-token');
    assert.equal(getFirebaseRefreshTokenForBackgroundSync({ toJSON: () => ({}) }), '');
});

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

test('keeps native tokens scoped to the current account and removes them on logout', () => {
    assert.deepEqual(mergePushTokenForUser('user-a', 'user-a', ['old'], 'new'), ['new', 'old']);
    assert.equal(mergePushTokenForUser('user-b', 'user-a', ['user-a-token'], 'user-b-token'), null);
    assert.deepEqual(removePushToken(['native-token', 'web-token', 'native-token'], 'native-token'), ['web-token']);
    assert.equal(shouldRegisterNativePushForUser('user-a', 'user-b'), true);
    assert.equal(shouldRegisterNativePushForUser('user-b', 'user-b'), false);
});

test('disables native push for an unregistered debug build only', () => {
    assert.equal(isNativePushDisabledForBuild({}), false);
    assert.equal(isNativePushDisabledForBuild({ VITE_DISABLE_NATIVE_PUSH: 'false' }), false);
    assert.equal(isNativePushDisabledForBuild({ VITE_DISABLE_NATIVE_PUSH: 'true' }), true);
});

test('maps selected hut designs to supported native launcher icon choices', async () => {
    const iconCalls = [];
    const plugin = { setIcon: async options => iconCalls.push(options) };

    for (const design of BRAND_DESIGNS) {
        assert.equal(normalizeNativeBrandDesign(design.id), design.id);
        await setNativeAppIcon(plugin, design.id);
    }
    assert.equal(normalizeNativeBrandDesign('unknown'), 'cabin');
    assert.equal(await setNativeAppIcon({}, 'outline'), false);
    assert.deepEqual(iconCalls, BRAND_DESIGNS.map(({ id }) => ({ design: id })));
});

test('allows same-origin notification targets and rejects external destinations', () => {
    const baseHref = 'capacitor://localhost/index.html';
    assert.equal(getSafeNotificationUrl('/?tab=chat', baseHref), 'capacitor://localhost/?tab=chat');
    assert.equal(
        getSafeNotificationUrl('https://huette-dangstetten.vercel.app/?tab=home&calendarEventId=event-1', baseHref),
        'capacitor://localhost/?tab=home&calendarEventId=event-1'
    );
    assert.equal(getSafeNotificationUrl('https://example.com/phishing', baseHref), null);
    assert.equal(getSafeNotificationUrl('javascript:alert(1)', baseHref), null);
});

test('maps trusted push links to the Android WebView origin', () => {
    assert.equal(
        getSafeNotificationUrl('https://huette-dangstetten.vercel.app/?tab=chat&roomId=global', 'https://localhost/'),
        'https://localhost/?tab=chat&roomId=global'
    );
    assert.equal(
        getSafeNotificationUrl('https://masterx185.github.io/huette-dangstetten/?tab=invite', 'http://localhost:5173/'),
        'http://localhost:5173/huette-dangstetten/?tab=invite'
    );
    assert.equal(
        getSafeNotificationUrl('https://huette-dangstetten.vercel.app/', 'https://example.com/'),
        null
    );
});

test('requests native push permission and installs listeners before registering', async () => {
    const registeredEvents = [];
    const registeredHandlers = new Map();
    let permissionRequested = false;
    let registrationStarted = false;
    let foregroundNotification = null;
    let openedNotification = null;
    const plugin = {
        checkPermissions: async () => ({ receive: 'prompt' }),
        requestPermissions: async () => {
            permissionRequested = true;
            return { receive: 'granted' };
        },
        addListener: async (eventName, handler) => {
            assert.equal(registrationStarted, false);
            registeredEvents.push(eventName);
            registeredHandlers.set(eventName, handler);
            return { handler, remove: async () => {} };
        },
        register: async () => {
            registrationStarted = true;
        }
    };

    const listeners = await registerNativePushNotifications(plugin, {
        registration: () => {},
        registrationError: () => {},
        pushNotificationReceived: notification => {
            foregroundNotification = notification;
        },
        pushNotificationActionPerformed: action => {
            openedNotification = action;
        }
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
    const notification = { title: 'Neuer Termin' };
    const action = { notification };
    await registeredHandlers.get('pushNotificationReceived')(notification);
    await registeredHandlers.get('pushNotificationActionPerformed')(action);
    assert.equal(foregroundNotification, notification);
    assert.equal(openedNotification, action);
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

test('checks permission again before registering native push for a switched account', async () => {
    let permissionRequested = false;
    const plugin = {
        checkPermissions: async () => ({ receive: 'prompt' }),
        requestPermissions: async () => {
            permissionRequested = true;
            return { receive: 'granted' };
        }
    };
    assert.deepEqual(await ensureNativePushPermission(plugin, true), { receive: 'granted' });
    assert.equal(permissionRequested, true);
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

test('writes copied text through the browser clipboard fallback', async () => {
    const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    let copiedText = '';
    Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { clipboard: { writeText: async value => { copiedText = value; } } }
    });
    try {
        await writeTextToClipboard('https://example.test/calendar.ics');
        assert.equal(copiedText, 'https://example.test/calendar.ics');
    } finally {
        if (previousNavigator) Object.defineProperty(globalThis, 'navigator', previousNavigator);
        else delete globalThis.navigator;
    }
});
