import assert from 'node:assert/strict';
import test from 'node:test';
import {
    checkForNativeAppUpdate,
    compareReleaseVersions,
    getAvailableAppUpdate,
    getLatestAndroidApk,
    getReleaseApk,
    LATEST_APK_DOWNLOAD_URL,
    parseReleaseVersion
} from '../app-updates.mjs';

const latestRelease = {
    tag_name: 'v1.4.0',
    html_url: 'https://github.com/MasterX185/Huette-Dangstetten/releases/tag/v1.4.0',
    assets: [{
        name: 'HuettenPortal.apk',
        state: 'uploaded',
        browser_download_url: 'https://github.com/MasterX185/Huette-Dangstetten/releases/download/v1.4.0/HuettenPortal.apk'
    }]
};

test('parses and compares stable GitHub release versions', () => {
    assert.deepEqual(parseReleaseVersion('v1.4.0'), [1, 4, 0]);
    assert.equal(compareReleaseVersions('v1.4.0', '1.3.9'), 1);
    assert.equal(compareReleaseVersions('1.4.0', 'v1.4.0'), 0);
    assert.equal(compareReleaseVersions('latest', '1.4.0'), null);
});

test('accepts only a newer release with the expected APK from this repository', () => {
    assert.equal(getAvailableAppUpdate(latestRelease, '1.3.9').version, 'v1.4.0');
    assert.equal(getAvailableAppUpdate(latestRelease, '1.4.0'), null);
    assert.equal(getAvailableAppUpdate({ ...latestRelease, assets: [{
        ...latestRelease.assets[0],
        browser_download_url: 'https://example.com/huettenportal.apk'
    }] }, '1.3.9'), null);
    assert.equal(getAvailableAppUpdate({ ...latestRelease, prerelease: true }, '1.3.9'), null);
});

test('finds the latest Android APK for browser downloads without requiring a newer installed version', async () => {
    assert.equal(LATEST_APK_DOWNLOAD_URL, 'https://github.com/MasterX185/Huette-Dangstetten/releases/latest/download/HuettenPortal.apk');
    assert.equal(getReleaseApk(latestRelease).version, 'v1.4.0');
    const apk = await getLatestAndroidApk({
        fetchImpl: async () => ({ ok: true, json: async () => latestRelease })
    });
    assert.equal(apk.downloadUrl, latestRelease.assets[0].browser_download_url);
    assert.equal(getReleaseApk({ ...latestRelease, assets: [{
        ...latestRelease.assets[0],
        browser_download_url: 'https://github.com/MasterX185/Huette-Dangstetten/releases/download/v1.4.0/other.apk'
    }] }), null);
});

test('loads APK assets from the release assets endpoint when latest metadata is stale', async () => {
    const calls = [];
    const apk = await getLatestAndroidApk({
        fetchImpl: async url => {
            calls.push(url);
            if (String(url).endsWith('/releases/123/assets')) {
                return { ok: true, json: async () => latestRelease.assets };
            }
            return {
                ok: true,
                json: async () => ({
                    ...latestRelease,
                    assets: [],
                    assets_url: 'https://api.github.com/repos/MasterX185/Huette-Dangstetten/releases/123/assets'
                })
            };
        }
    });

    assert.equal(apk.downloadUrl, latestRelease.assets[0].browser_download_url);
    assert.equal(calls.length, 2);
});

test('continues to recognize APKs published with the previous filename', () => {
    for (const name of ['HuttenPortal.apk', 'huettenportal.apk']) {
        const release = {
            ...latestRelease,
            assets: [{
                name,
                state: 'uploaded',
                browser_download_url: `https://github.com/MasterX185/Huette-Dangstetten/releases/download/v1.4.0/${name}`
            }]
        };
        assert.equal(getReleaseApk(release).downloadUrl.endsWith(`/${name}`), true);
    }
});

test('does not contact GitHub or prompt when running in a browser', async () => {
    let fetched = false;
    const result = await checkForNativeAppUpdate({
        isNative: false,
        fetchImpl: async () => { fetched = true; },
        confirmUpdate: () => assert.fail('Browser must not show an update prompt')
    });
    assert.equal(result, null);
    assert.equal(fetched, false);
});

test('prompts native installs and starts download only after user confirmation', async () => {
    let requestedUrl = '';
    let prompt = '';
    const result = await checkForNativeAppUpdate({
        installedVersion: '1.3.9',
        isNative: true,
        fetchImpl: async () => ({ ok: true, json: async () => latestRelease }),
        confirmUpdate: message => { prompt = message; return true; },
        installUpdate: async url => { requestedUrl = url; }
    });
    assert.equal(result.downloadStarted, true);
    assert.match(prompt, /1\.4\.0/);
    assert.equal(requestedUrl, latestRelease.assets[0].browser_download_url);
});

test('uses the Android native release lookup when available instead of WebView fetch', async () => {
    let fetched = false;
    let requestedUrl = '';
    const result = await checkForNativeAppUpdate({
        installedVersion: '6.2.1',
        isNative: true,
        getNativeRelease: async () => ({
            version: '7.0.0',
            downloadUrl: 'https://github.com/MasterX185/Huette-Dangstetten/releases/download/7.0.0/HuettenPortal.apk'
        }),
        fetchImpl: async () => { fetched = true; throw new Error('WebView-Netzwerk sollte hier nicht verwendet werden.'); },
        confirmUpdate: async () => true,
        installUpdate: async url => { requestedUrl = url; }
    });

    assert.equal(fetched, false);
    assert.equal(result.version, '7.0.0');
    assert.equal(result.downloadStarted, true);
    assert.equal(requestedUrl.endsWith('/7.0.0/HuettenPortal.apk'), true);
});

test('uses the installed Android package version instead of a stale bundled version', async () => {
    let promptRequested = false;
    let noUpdate;
    const result = await checkForNativeAppUpdate({
        installedVersion: '1.3.9',
        isNative: true,
        getNativeRelease: async () => ({
            version: '1.4.0',
            installedVersion: '1.4.0',
            downloadUrl: latestRelease.assets[0].browser_download_url
        }),
        confirmUpdate: () => { promptRequested = true; return false; },
        onNoUpdate: result => { noUpdate = result; }
    });

    assert.equal(result, null);
    assert.equal(promptRequested, false);
    assert.equal(noUpdate.reason, 'up-to-date');
    assert.equal(noUpdate.installedVersion, '1.4.0');
});

test('falls back to the stable APK URL in the native app when GitHub release metadata cannot be fetched', async () => {
    let requestedUrl = '';
    let prompt = '';
    const result = await checkForNativeAppUpdate({
        isNative: true,
        fallbackToLatestDownload: true,
        fetchImpl: async () => { throw new TypeError('Failed to fetch'); },
        confirmUpdate: message => { prompt = message; return true; },
        installUpdate: async url => { requestedUrl = url; }
    });

    assert.equal(result.downloadStarted, true);
    assert.equal(result.fallbackDownload, true);
    assert.match(prompt, /direkt/i);
    assert.equal(requestedUrl, LATEST_APK_DOWNLOAD_URL);

    let declinedReason = '';
    const declined = await checkForNativeAppUpdate({
        isNative: true,
        fallbackToLatestDownload: true,
        fetchImpl: async () => { throw new TypeError('Failed to fetch'); },
        confirmUpdate: () => false,
        installUpdate: async () => assert.fail('Download must not start without confirmation'),
        onNoUpdate: ({ reason }) => { declinedReason = reason; }
    });
    assert.equal(declined, null);
    assert.equal(declinedReason, 'release-check-failed');
});

test('reports when the latest release has no APK or no newer version', async () => {
    const reasons = [];
    await checkForNativeAppUpdate({
        installedVersion: '1.4.0',
        isNative: true,
        fetchImpl: async () => ({ ok: true, json: async () => latestRelease }),
        onNoUpdate: result => reasons.push(result.reason)
    });
    await checkForNativeAppUpdate({
        installedVersion: '1.3.9',
        isNative: true,
        fetchImpl: async () => ({ ok: true, json: async () => ({ ...latestRelease, assets: [] }) }),
        onNoUpdate: result => reasons.push(result.reason)
    });
    assert.deepEqual(reasons, ['up-to-date', 'missing-apk']);
});