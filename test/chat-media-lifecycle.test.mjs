import assert from 'node:assert/strict';
import test from 'node:test';
import { createChatService } from '../src/tabs/chat/services/chat-service.js';

const mediaUrl = 'https://huettenportal-image-worker.j-s-schulze.workers.dev/media/chat/123e4567-e89b-12d3-a456-426614174000';

function makeService({ profile = { role: 'admin' }, queued = false } = {}) {
    const calls = [];
    const service = createChatService({
        repository: {
            async deleteMessage(roomId, messageId) {
                calls.push(['delete-message', roomId, messageId]);
                return { queued };
            }
        },
        getCurrentUser: () => ({ uid: 'user-1', email: 'member@example.com' }),
        getProfile: () => profile,
        getUsers: () => [],
        getTags: () => [],
        dispatchNotifications: async () => ({}),
        mediaLifecycle: {
            async deleteIfUnreferenced(url) {
                calls.push(['delete-media', url]);
                return { deleted: true, retained: true };
            }
        }
    });
    return { service, calls };
}

test('Chat deletion preserves offline queued message semantics and records orphan cleanup', async () => {
    const { service, calls } = makeService({ queued: true });
    const result = await service.deleteMessage('global', {
        id: 'message-1',
        mediaUrl,
        text: `attachment ${mediaUrl}`
    });

    assert.equal(result.result.queued, true);
    assert.deepEqual(calls, [
        ['delete-message', 'global', 'message-1'],
        ['delete-media', mediaUrl]
    ]);
});

test('Chat deletion rejects unauthorized members before changing a message or its media', async () => {
    const { service, calls } = makeService({ profile: { role: 'member' } });
    await assert.rejects(
        service.deleteMessage('global', { id: 'message-1', mediaUrl }),
        /nicht löschen/
    );
    assert.deepEqual(calls, []);
});