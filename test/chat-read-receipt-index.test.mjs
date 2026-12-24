import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
    forEachLaterMessageReader,
    indexReadReceiptsByMessageIndex
} from '../src/tabs/chat/read-receipt-index.js';

const chatView = await readFile(new URL('../src/tabs/chat/ui/chat-view.js', import.meta.url), 'utf8');

test('indexes only read receipts belonging to loaded chat messages', () => {
    const messageIndexById = new Map([['first', 0], ['current', 1], ['later', 2]]);
    const messageReadByReaders = new Map([
        ['missing', new Map([['ignored-user', {}]])],
        ['first', new Map([['earlier-user', {}]])],
        ['current', new Map([['current-user', {}]])],
        ['later', new Map([['later-user', {}]])]
    ]);

    const indexed = indexReadReceiptsByMessageIndex(messageIndexById, messageReadByReaders);
    const actualReaders = [];
    forEachLaterMessageReader(1, indexed, (receipt, uid) => actualReaders.push(uid));

    assert.deepEqual(actualReaders, ['current-user', 'later-user']);
    assert.equal(indexed.length, 3);
});

test('read-state rendering scans the bounded read-receipt index, not the full chat history per message', () => {
    const readStateFunction = chatView.match(/function getMessageReadStateHtml\([\s\S]*?\n    }/)?.[0];

    assert.ok(readStateFunction, 'chat read-state renderer exists');
    assert.match(readStateFunction, /forEachLaterMessageReader\(/);
    assert.doesNotMatch(readStateFunction, /i < activeChatMessages\.length/);
    assert.match(chatView, /indexReadReceiptsByMessageIndex\(/);
});