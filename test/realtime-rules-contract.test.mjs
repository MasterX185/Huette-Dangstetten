import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const databaseRules = JSON.parse(await readFile(new URL('../database.rules.json', import.meta.url), 'utf8')).rules;

test('presence writes are restricted to the authenticated owner and server-time freshness', () => {
    const presence = databaseRules.status;
    assert.equal(presence['.read'], 'auth != null');
    assert.equal(presence.$uid['$connectionId']['.write'], 'auth != null && auth.uid === $uid');
    assert.match(presence.$uid.$connectionId['lastChanged']['.validate'], /newData\.val\(\) >= now - 120000/);
    assert.match(presence.$uid.$connectionId['lastChanged']['.validate'], /newData\.val\(\) <= now/);
    assert.equal(presence.$uid.$connectionId.$other['.validate'], false);
});

test('typing writes are owner-only and true-valued; room membership read isolation remains a known gap', () => {
    const typing = databaseRules.typing;
    assert.equal(typing.$roomId['.read'], 'auth != null');
    assert.equal(typing.$roomId.$uid['.write'], 'auth != null && auth.uid === $uid');
    assert.equal(typing.$roomId.$uid['.validate'], 'newData.val() === true');
});