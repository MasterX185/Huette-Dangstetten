import assert from 'node:assert/strict';
import test from 'node:test';
import { CHAT_STICKER_CATEGORIES, getChatStickersByCategory, isChatStickerEmoji } from '../src/tabs/chat/services/chat-stickers.mjs';

test('sticker categories provide non-empty, labeled selections and recognize only shipped sticker emoji', () => {
    assert.ok(CHAT_STICKER_CATEGORIES.length >= 3);
    assert.equal(new Set(CHAT_STICKER_CATEGORIES.map(category => category.id)).size, CHAT_STICKER_CATEGORIES.length);
    for (const category of CHAT_STICKER_CATEGORIES) {
        assert.ok(category.stickers.length > 0);
        assert.ok(category.stickers.every(sticker => sticker.emoji && sticker.label));
        assert.equal(getChatStickersByCategory(category.id), category.stickers);
    }
    assert.equal(getChatStickersByCategory('missing').length, 0);
    assert.equal(isChatStickerEmoji('🏡'), true);
    assert.equal(isChatStickerEmoji('🏡 '), true);
    assert.equal(isChatStickerEmoji('not-a-sticker'), false);
});