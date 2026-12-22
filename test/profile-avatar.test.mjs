import assert from 'node:assert/strict';
import test from 'node:test';
import {
    DEFAULT_PROFILE_AVATAR,
    isValidProfileAvatarConfig,
    PROFILE_AVATAR_COLOR_SWATCHES,
    PROFILE_AVATAR_SELECT_OPTIONS,
    renderProfileAvatar
} from '../profile-avatar.mjs';

test('default profile avatar is valid and renders an illustrated character', () => {
    assert.equal(isValidProfileAvatarConfig(DEFAULT_PROFILE_AVATAR), true);
    const markup = renderProfileAvatar(DEFAULT_PROFILE_AVATAR);
    assert.match(markup, /^<svg class="profile-avatar-art"/);
    assert.match(markup, /<ellipse/);
    assert.match(markup, /<path/);
});

test('profile avatar configuration rejects unsupported values and fields', () => {
    assert.equal(isValidProfileAvatarConfig({ ...DEFAULT_PROFILE_AVATAR, hairstyle: 'unknown' }), false);
    assert.equal(isValidProfileAvatarConfig({ ...DEFAULT_PROFILE_AVATAR, image: '<script>' }), false);
    assert.equal(isValidProfileAvatarConfig({ ...DEFAULT_PROFILE_AVATAR, hairColor: '</svg><script>' }), false);
});

test('profile avatar markup uses fixed palette values rather than user-provided SVG', () => {
    const markup = renderProfileAvatar({ ...DEFAULT_PROFILE_AVATAR, backgroundColor: 'sunset' });
    assert.match(markup, /#ffb366/);
    assert.doesNotMatch(markup, /sunset|undefined/);
});

test('offers one hundred distinct color swatches for every color feature', () => {
    for (const swatches of Object.values(PROFILE_AVATAR_COLOR_SWATCHES)) {
        assert.equal(swatches.length, 100);
        assert.equal(new Set(swatches.map(swatch => swatch.value)).size, 100);
        assert.ok(swatches.every(swatch => /^#[0-9a-f]{6}$/i.test(swatch.value)));
    }
});

test('supports detailed hairstyle, face, outfit and accessory options', () => {
    assert.ok(PROFILE_AVATAR_SELECT_OPTIONS.hairstyle.length >= 12);
    assert.ok(PROFILE_AVATAR_SELECT_OPTIONS.accessory.length >= 12);
    assert.ok(PROFILE_AVATAR_SELECT_OPTIONS.eyeStyle.length > 1);
    assert.ok(PROFILE_AVATAR_SELECT_OPTIONS.facialHair.length > 1);
    assert.ok(PROFILE_AVATAR_SELECT_OPTIONS.clothingStyle.length > 1);

    const detailedAvatar = {
        ...DEFAULT_PROFILE_AVATAR,
        hairstyle: 'braids',
        accessory: 'headphones',
        eyeStyle: 'wink',
        facialHair: 'beard',
        clothingStyle: 'jacket'
    };
    assert.equal(isValidProfileAvatarConfig(detailedAvatar), true);
    assert.match(renderProfileAvatar(detailedAvatar), /profile-avatar-art/);
});

test('every selectable style renders a distinct miniature avatar preview', () => {
    for (const [field, options] of Object.entries(PROFILE_AVATAR_SELECT_OPTIONS)) {
        const previews = options.map(option => renderProfileAvatar({ ...DEFAULT_PROFILE_AVATAR, [field]: option.value }));
        assert.equal(new Set(previews).size, options.length, `${field} options should have distinct previews`);
    }
});

test('keeps existing six-field avatar configurations compatible', () => {
    const legacyAvatar = {
        skinTone: 'warm',
        hairColor: 'brown',
        hairstyle: 'short',
        outfitColor: 'forest',
        backgroundColor: 'sunset',
        accessory: 'none'
    };
    assert.equal(isValidProfileAvatarConfig(legacyAvatar), true);
    assert.match(renderProfileAvatar(legacyAvatar), /#e2b392/);
});