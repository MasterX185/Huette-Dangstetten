import assert from 'node:assert/strict';
import test from 'node:test';
import { extractPrivateMediaPaths, removePrivateMediaReference } from '../src/media-lifecycle.js';

const firstUrl = 'https://worker.example/media/chat/123e4567-e89b-12d3-a456-426614174000?expires=123';
const secondUrl = 'https://worker.example/photo/profile/123e4567-e89b-12d3-a456-426614174001.jpg';

test('media reference scan extracts only validated private media paths', () => {
    assert.deepEqual(extractPrivateMediaPaths({
        first: firstUrl,
        second: secondUrl,
        untrusted: 'https://other.example/photo/profile/../secret.jpg'
    }), [
        '/media/chat/123e4567-e89b-12d3-a456-426614174000',
        '/photo/profile/123e4567-e89b-12d3-a456-426614174001.jpg'
    ]);
});

test('global media cleanup removes matching object, markdown, array references but preserves other assets', () => {
    const data = {
        mediaUrl: firstUrl,
        body: `See this ![private](${firstUrl}) and ${secondUrl}`,
        attachments: [firstUrl, secondUrl]
    };
    const cleaned = removePrivateMediaReference(data, '/media/chat/123e4567-e89b-12d3-a456-426614174000');

    assert.equal('mediaUrl' in cleaned, false);
    assert.equal(cleaned.body.includes(firstUrl), false);
    assert.equal(cleaned.body.includes(secondUrl), true);
    assert.deepEqual(cleaned.attachments, [secondUrl]);
    assert.equal(data.mediaUrl, firstUrl);
});

test('media cleanup rejects noncanonical and traversal paths', () => {
    assert.throws(() => removePrivateMediaReference({}, '/media/../secret'), /canonical/);
});