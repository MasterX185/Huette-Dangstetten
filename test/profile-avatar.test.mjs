import assert from 'node:assert/strict';
import test from 'node:test';
import {
    DEFAULT_PROFILE_AVATAR,
    isValidProfileAvatarConfig,
    PROFILE_AVATAR_COLOR_SWATCHES,
    PROFILE_AVATAR_SELECT_OPTIONS,
    renderProfileAvatar,
    shouldSyncProfileAvatarControls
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

test('preserves unsaved avatar edits during profile refreshes but resets drafts on account changes', () => {
    assert.equal(shouldSyncProfileAvatarControls(true, 'member-1', 'member-1'), false);
    assert.equal(shouldSyncProfileAvatarControls(false, 'member-1', 'member-1'), true);
    assert.equal(shouldSyncProfileAvatarControls(true, 'member-1', 'member-2'), true);
});

test('preserves an edited avatar draft even if its dirty flag was cleared', () => {
    const savedAvatar = { ...DEFAULT_PROFILE_AVATAR };
    const editedAvatar = { ...DEFAULT_PROFILE_AVATAR, hairstyle: 'curly' };

    assert.equal(shouldSyncProfileAvatarControls(false, 'member-1', 'member-1', editedAvatar, savedAvatar), false);
    assert.equal(shouldSyncProfileAvatarControls(false, 'member-1', 'member-1', savedAvatar, savedAvatar), true);
});

test('offers independent colors for every avatar detail', () => {
    for (const field of ['eyebrowColor', 'eyeColor', 'facialHairColor', 'accessoryColor', 'noseColor', 'mouthColor']) {
        assert.equal(PROFILE_AVATAR_COLOR_SWATCHES[field].length, 100, `${field} should have 100 color choices`);
    }

    const colorfulAvatar = {
        ...DEFAULT_PROFILE_AVATAR,
        eyebrowColor: '#ff00aa',
        eyeColor: '#00aaff',
        facialHairColor: '#00ff88',
        accessoryColor: '#ffaa00',
        noseColor: '#aabbcc',
        mouthColor: '#dd11ee'
    };
    assert.equal(isValidProfileAvatarConfig(colorfulAvatar), true);
    const markup = renderProfileAvatar({ ...colorfulAvatar, accessory: 'glasses', facialHair: 'beard' });
    for (const color of ['#ff00aa', '#00aaff', '#00ff88', '#ffaa00', '#aabbcc', '#dd11ee']) {
        assert.match(markup, new RegExp(color));
    }
});

test('supports detailed hairstyle, face, outfit and accessory options', () => {
    assert.ok(PROFILE_AVATAR_SELECT_OPTIONS.hairstyle.length >= 12);
    assert.ok(PROFILE_AVATAR_SELECT_OPTIONS.accessory.length >= 12);
    assert.ok(PROFILE_AVATAR_SELECT_OPTIONS.eyeStyle.length > 1);
    assert.ok(PROFILE_AVATAR_SELECT_OPTIONS.facialHair.length > 1);
    assert.ok(PROFILE_AVATAR_SELECT_OPTIONS.clothingStyle.length > 1);
    assert.ok(PROFILE_AVATAR_SELECT_OPTIONS.faceShape.length >= 5);
    assert.ok(PROFILE_AVATAR_SELECT_OPTIONS.eyebrowStyle.length >= 4);
    assert.ok(PROFILE_AVATAR_SELECT_OPTIONS.noseStyle.length >= 4);
    assert.ok(PROFILE_AVATAR_SELECT_OPTIONS.mouthStyle.length >= 5);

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