import assert from 'node:assert/strict';
import test from 'node:test';
import { createMemberAccessService } from '../src/admin/member-access.js';

function createFixture(profile = { role: 'admin' }) {
    const profiles = new Map();
    const firestore = {
        doc: (_db, collection, uid) => ({ path: `${collection}/${uid}`, uid }),
        async runTransaction(_db, callback) {
            const pending = [];
            const transaction = {
                async get(reference) {
                    return { exists: () => profiles.has(reference.uid) };
                },
                set(reference, data) {
                    pending.push([reference.uid, data]);
                }
            };
            const result = await callback(transaction);
            pending.forEach(([uid, data]) => profiles.set(uid, data));
            return result;
        }
    };
    return {
        profiles,
        service: createMemberAccessService({ db: {}, firestore, getProfile: () => profile })
    };
}

test('admin approval creates only a normal member profile with validated fields', async () => {
    const { profiles, service } = createFixture();
    const result = await service.approveMember({
        uid: 'firebase_User-1',
        name: 'Neue Person',
        email: 'NEU@example.test'
    });

    assert.deepEqual(result, {
        uid: 'firebase_User-1',
        name: 'Neue Person',
        email: 'neu@example.test',
        role: 'user'
    });
    assert.deepEqual(profiles.get('firebase_User-1'), {
        name: 'Neue Person',
        email: 'neu@example.test',
        role: 'user',
        tags: []
    });
});

test('member approval rejects non-admins, invalid identity and duplicate portal profiles', async () => {
    const nonAdmin = createFixture({ role: 'user' });
    await assert.rejects(() => nonAdmin.service.approveMember({
        uid: 'user-1', name: 'Person', email: 'person@example.test'
    }), /Nur Administratoren/);
    assert.equal(nonAdmin.profiles.size, 0);

    const { profiles, service } = createFixture();
    await assert.rejects(() => service.approveMember({ uid: '../other', name: 'Person', email: 'person@example.test' }), /gültige Firebase-UID/);
    await service.approveMember({ uid: 'user-1', name: 'Person', email: 'person@example.test' });
    await assert.rejects(() => service.approveMember({ uid: 'user-1', name: 'Anders', email: 'other@example.test' }), /existiert bereits/);
    assert.equal(profiles.get('user-1').name, 'Person');
});