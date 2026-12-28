export const CHAT_STICKER_CATEGORIES = Object.freeze([
    Object.freeze({
        id: 'huette',
        label: 'Hütte',
        stickers: Object.freeze([
            Object.freeze({ emoji: '🏡', label: 'Hütte' }),
            Object.freeze({ emoji: '🏔️', label: 'Berge' }),
            Object.freeze({ emoji: '🔥', label: 'Lagerfeuer' }),
            Object.freeze({ emoji: '🥾', label: 'Wandern' }),
            Object.freeze({ emoji: '🌲', label: 'Wald' }),
            Object.freeze({ emoji: '🍻', label: 'Prost' })
        ])
    }),
    Object.freeze({
        id: 'reaktionen',
        label: 'Reaktionen',
        stickers: Object.freeze([
            Object.freeze({ emoji: '❤️', label: 'Liebe' }),
            Object.freeze({ emoji: '😂', label: 'Lachen' }),
            Object.freeze({ emoji: '👏', label: 'Applaus' }),
            Object.freeze({ emoji: '🎉', label: 'Feiern' }),
            Object.freeze({ emoji: '🤔', label: 'Nachdenken' }),
            Object.freeze({ emoji: '👍', label: 'Daumen hoch' })
        ])
    }),
    Object.freeze({
        id: 'natur',
        label: 'Natur',
        stickers: Object.freeze([
            Object.freeze({ emoji: '🌞', label: 'Sonne' }),
            Object.freeze({ emoji: '🌧️', label: 'Regen' }),
            Object.freeze({ emoji: '❄️', label: 'Schnee' }),
            Object.freeze({ emoji: '🌈', label: 'Regenbogen' }),
            Object.freeze({ emoji: '🦌', label: 'Hirsch' }),
            Object.freeze({ emoji: '🐿️', label: 'Eichhörnchen' })
        ])
    })
]);

const stickerEmojis = new Set(CHAT_STICKER_CATEGORIES.flatMap(category => category.stickers.map(sticker => sticker.emoji)));

export function getChatStickersByCategory(categoryId) {
    return CHAT_STICKER_CATEGORIES.find(category => category.id === categoryId)?.stickers || [];
}

export function isChatStickerEmoji(value) {
    return typeof value === 'string' && stickerEmojis.has(value.trim());
}