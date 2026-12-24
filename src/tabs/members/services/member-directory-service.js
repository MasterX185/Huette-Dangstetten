export function selectMemberDirectoryEntries(members = [], tags = [], awards = [], drinkEntries = [], searchTerm = '') {
    const tagNamesById = new Map(tags.map(tag => [tag.id, tag.name || tag.id]));
    const awardCounts = new Map();
    const drinkCounts = new Map();
    const normalizedSearch = String(searchTerm).trim().toLocaleLowerCase('de-DE');

    for (const award of awards) {
        awardCounts.set(award.userId, (awardCounts.get(award.userId) || 0) + 1);
    }
    for (const entry of drinkEntries) {
        if (entry.recordType !== 'drinkIssue' || entry.voidedAt) continue;
        drinkCounts.set(entry.userId, (drinkCounts.get(entry.userId) || 0) + 1);
    }

    return members
        .map(user => {
            const userTags = (user.tags || []).map(tagId => tagNamesById.get(tagId) || tagId);
            return {
                user,
                name: user.name || user.displayName || 'Nutzer',
                tags: userTags,
                drinkCount: drinkCounts.get(user.id) || 0,
                earnedCount: awardCounts.get(user.id) || 0
            };
        })
        .filter(entry => `${entry.name} ${entry.tags.join(' ')}`.toLocaleLowerCase('de-DE').includes(normalizedSearch))
        .sort((first, second) =>
            (first.user.name || first.user.displayName || '').localeCompare(
                second.user.name || second.user.displayName || '',
                'de-DE'
            )
        );
}