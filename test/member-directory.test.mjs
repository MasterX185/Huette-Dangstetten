import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMemberDirectory, selectMemberDirectoryEntries } from '../src/tabs/members/index.js';

const members = [
    { id: 'b', name: 'Änne', tags: ['team'], socialLinks: { github: 'https://github.com/member' } },
    { id: 'a', displayName: 'Zora', tags: ['missing'] },
    { id: 'c', name: '<img src=x>', tags: [] }
];
const tags = [{ id: 'team', name: 'Vorstand' }];
const awards = [{ userId: 'b' }, { userId: 'b' }, { userId: 'a' }];
const drinkEntries = [
    { userId: 'b', recordType: 'drinkIssue', issueType: 'gift' },
    { userId: 'b', recordType: 'drinkIssue', issueType: 'flatRate' },
    { userId: 'b', recordType: 'drinkIssue', issueType: 'single', voidedAt: 'voided' },
    { userId: 'b', recordType: 'flatRatePurchase' },
    { userId: 'a', recordType: 'drinkIssue', issueType: 'single' }
];

test('member directory search resolves tags, sorts German names and counts only non-voided drink issues', () => {
    const result = selectMemberDirectoryEntries(members, tags, awards, drinkEntries);

    assert.deepEqual(result.map(entry => entry.user.id), ['c', 'b', 'a']);
    assert.deepEqual(result.find(entry => entry.user.id === 'b'), {
        user: members[0], name: 'Änne', tags: ['Vorstand'], drinkCount: 2, earnedCount: 2
    });
    assert.deepEqual(result.find(entry => entry.user.id === 'a'), {
        user: members[1], name: 'Zora', tags: ['missing'], drinkCount: 1, earnedCount: 1
    });
    assert.deepEqual(selectMemberDirectoryEntries(members, tags, awards, drinkEntries, 'vorstand').map(entry => entry.user.id), ['b']);
    assert.deepEqual(members.map(member => member.id), ['b', 'a', 'c']);
});

test('member cards escape identity and labels while reusing the supplied avatar renderer', () => {
    const container = { innerHTML: '' };
    const escapeHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

    renderMemberDirectory(container, {
        members,
        tags,
        awards,
        drinkEntries,
        renderAvatar: user => `<span class="avatar">${escapeHtml(user.id)}</span>`,
        escapeHtml
    });

    assert.match(container.innerHTML, /data-user-profile="c"/);
    assert.match(container.innerHTML, /&lt;img src=x&gt;/);
    assert.doesNotMatch(container.innerHTML, /<strong><img/);
    assert.match(container.innerHTML, /Vorstand/);
    assert.match(container.innerHTML, /2 Getränke · 2 Auszeichnungen/);
    assert.doesNotMatch(container.innerHTML, /member-social-links/);
});

test('member directory displays the existing empty state when no search results match', () => {
    const container = { innerHTML: '' };
    renderMemberDirectory(container, { members, searchTerm: 'no match' });
    assert.match(container.innerHTML, /Keine Nutzer gefunden/);
});