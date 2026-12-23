import assert from 'node:assert/strict';
import test from 'node:test';
import {
    achievementArtDataUri,
    AVATAR_ART_CATEGORIES,
    isValidAchievementRewardAsset,
    renderAchievementArtSvg
} from '../image-worker/src/achievement-art.js';
import { DEFAULT_PROFILE_AVATAR, isValidProfileAvatarConfig, renderProfileAvatar } from '../profile-avatar.mjs';

const validAsset = {
    type: 'appIcon',
    title: 'Waldstern',
    paths: [{ d: 'M64 18 76 52 110 64 76 76 64 110 52 76 18 64 52 52Z', fill: '#f5e9cf', stroke: 'none', strokeWidth: 0 }]
};

test('validates compact achievement artwork and rejects executable SVG content', () => {
    assert.equal(isValidAchievementRewardAsset(validAsset), true);
    assert.equal(isValidAchievementRewardAsset({ ...validAsset, paths: [{ ...validAsset.paths[0], d: 'M0 0"/><script>alert(1)</script>' }] }), false);
    assert.equal(isValidAchievementRewardAsset({ ...validAsset, paths: [{ ...validAsset.paths[0], fill: 'url(javascript:alert(1))' }] }), false);
});

test('accepts known avatar reward categories and rejects unknown or app-icon categories', () => {
    const avatarAsset = { ...validAsset, type: 'avatarPart', category: 'clothing' };
    assert.equal(isValidAchievementRewardAsset(avatarAsset), true);
    assert.equal(isValidAchievementRewardAsset({ ...avatarAsset, category: 'weapon' }), false);
    assert.equal(isValidAchievementRewardAsset({ ...validAsset, category: 'accessory' }), false);
    assert.deepEqual(AVATAR_ART_CATEGORIES.map(category => category.id), [
        'clothing', 'accessory', 'headwear', 'badge', 'other'
    ]);
    assert.equal(isValidAchievementRewardAsset({ ...validAsset, type: 'avatarPart' }), true);
});

test('renders validated app artwork as an escaped SVG and data URI', () => {
    assert.match(renderAchievementArtSvg(validAsset), /<rect[^>]+rx="28"/);
    assert.match(renderAchievementArtSvg(validAsset), /<path d="M64 18/);
    assert.match(achievementArtDataUri(validAsset), /^data:image\/svg\+xml;charset=utf-8,/);
});

test('renders avatar artwork without injecting an app-icon background', () => {
    const avatarAsset = { ...validAsset, type: 'avatarPart' };
    assert.equal(isValidAchievementRewardAsset(avatarAsset), true);
    assert.doesNotMatch(renderAchievementArtSvg(avatarAsset), /<rect/);
});

test('renders a selected earned avatar part as validated vector artwork', () => {
    const avatarConfig = { ...DEFAULT_PROFILE_AVATAR, achievementPartId: 'award-1' };
    const avatarAsset = { ...validAsset, type: 'avatarPart' };
    assert.equal(isValidProfileAvatarConfig(avatarConfig), true);
    assert.match(renderProfileAvatar(avatarConfig, avatarAsset), /<path d="M64 18/);
    assert.doesNotMatch(renderProfileAvatar(avatarConfig, {
        ...avatarAsset,
        paths: [{ ...avatarAsset.paths[0], d: 'M0 0"><script>alert(1)</script>' }]
    }), /<script/);
});