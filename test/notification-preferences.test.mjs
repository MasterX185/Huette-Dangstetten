import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const app = await readFile(new URL('../app.js', import.meta.url), 'utf8');

test('autosaves changes for every email notification preference', () => {
    assert.match(
        app,
        /Object\.entries\(notificationPreferenceFields\)\.forEach\(\(\[key, id\]\) => \{\s*document\.getElementById\(id\)\?\.addEventListener\('change'/
    );
});

test('autosaves every push topic while reserving the master toggle for permission handling', () => {
    assert.match(
        app,
        /Object\.entries\(pushPreferenceFields\)\.forEach\(\(\[key, id\]\) => \{\s*if \(key === 'pushEnabled'\) return;\s*document\.getElementById\(id\)\?\.addEventListener\('change', savePushPreferences\)/
    );
});

test('serializes email preference writes so older states cannot overwrite newer ones', () => {
    const saveFunction = app.match(/async function saveNotificationPreferences\(\) \{([\s\S]*?)\n\}/)?.[1] || '';
    const persistenceFunction = app.match(/function persistNotificationPreferenceChanges\(userRef, preferences\) \{([\s\S]*?)\n\}/)?.[1] || '';
    assert.match(saveFunction, /persistNotificationPreferenceChanges/);
    assert.match(persistenceFunction, /notificationPreferencesSaveQueue\.catch\(\(\) => \{\}\)[\s\S]*?\.then\(/);
    assert.match(persistenceFunction, /notificationPreferences\.\$\{key\}/);
});

test('serializes push preference writes and updates only the changed preference fields', () => {
    const saveFunction = app.match(/async function savePushPreferences\([^)]*\) \{([\s\S]*?)\n\}/)?.[1] || '';
    const persistenceFunction = app.match(/function persistPushPreferenceChanges\(userRef, preferences\) \{([\s\S]*?)\n\}/)?.[1] || '';
    assert.match(saveFunction, /persistPushPreferenceChanges/);
    assert.match(persistenceFunction, /pushPreferencesSaveQueue\.catch\(\(\) => \{\}\)[\s\S]*?\.then\(/);
    assert.match(persistenceFunction, /pushPreferences\.\$\{key\}/);
});

test('reenables the global email setting control when loading its state fails', () => {
    const loadFunction = app.match(/async function loadAdminEmailSetting\(\) \{([\s\S]*?)\n\}/)?.[1] || '';
    assert.match(loadFunction, /finally\s*\{[\s\S]*?checkbox\.disabled = false/);
});