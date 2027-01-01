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

test('call invites and ICE signals are scoped to their authenticated participants and call lifecycle', () => {
    const invites = databaseRules.callInvites;
    const signals = databaseRules.callSignals;
    assert.equal(invites.$calleeUid['.read'], 'auth != null && auth.uid === $calleeUid');
    assert.match(invites.$calleeUid.$callId['.read'], /auth\.uid === \$calleeUid \|\| data\.child\('callerUid'\)\.val\(\) === auth\.uid/);
    assert.match(invites.$calleeUid.$callId['.write'], /auth\.uid === newData\.child\('callerUid'\)\.val\(\)/);
    assert.match(invites.$calleeUid.$callId['.write'], /newData\.child\('status'\)\.val\(\) === 'ringing'/);
    assert.match(
        invites.$calleeUid.$callId['.write'],
        /auth\.uid === \$calleeUid && data\.child\('status'\)\.val\(\) === 'accepted' && newData\.child\('status'\)\.val\(\) === 'ended'/
    );
    assert.equal(invites.$calleeUid.$callId.$other['.validate'], false);
    assert.match(signals.$calleeUid.$callId['.read'], /status'\)\.val\(\) === 'accepted'/);
    assert.match(signals.$calleeUid.$callId.$senderUid.$candidateId['.write'], /auth\.uid === \$senderUid/);
    assert.equal(signals.$calleeUid.$callId.$senderUid.$candidateId.$other['.validate'], false);
    assert.doesNotMatch(JSON.stringify(databaseRules), /getChildren\(\)|"\.read":\s*true|"\.write":\s*true/);
});