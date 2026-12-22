export const DEFAULT_BOTTOM_NAVIGATION_CAPACITY = 4;
export const MIN_BOTTOM_NAVIGATION_CAPACITY = 1;
export const MAX_BOTTOM_NAVIGATION_CAPACITY = 12;

export const DEFAULT_BOTTOM_NAVIGATION_ITEMS = [
    "home", "invite", "chat", "blog", "leaderboard", "members", "profile"
];

export function normalizeNavigationCapacity(value) {
    const capacity = Number(value);
    if (value === null || value === "" || !Number.isFinite(capacity)) {
        return DEFAULT_BOTTOM_NAVIGATION_CAPACITY;
    }
    return Math.min(
        MAX_BOTTOM_NAVIGATION_CAPACITY,
        Math.max(MIN_BOTTOM_NAVIGATION_CAPACITY, Math.round(capacity))
    );
}

function normalizeItems(items, availableIds) {
    if (!Array.isArray(items)) return [];
    return [...new Set(items.filter(item => availableIds.has(item)))];
}

export function normalizeNavigationPreferences(profile, navigationItems) {
    const source = profile && typeof profile === "object" ? profile : {};
    const allItems = Array.isArray(navigationItems) ? navigationItems : [];
    const allIds = allItems.map(item => item.id);
    const availableIds = new Set(allIds);
    let bottomNavigationItems = normalizeItems(source.bottomNavigationItems, availableIds);

    if (!Array.isArray(source.bottomNavigationItems) || !bottomNavigationItems.length) {
        bottomNavigationItems = DEFAULT_BOTTOM_NAVIGATION_ITEMS.filter(item => availableIds.has(item));
    }
    if (!bottomNavigationItems.length && allIds.length) bottomNavigationItems = [allIds[0]];

    const sidebarNavigationItems = Array.isArray(source.sidebarNavigationItems)
        ? normalizeItems(source.sidebarNavigationItems, availableIds)
        : allIds.filter(item => !bottomNavigationItems.includes(item));

    for (const item of allIds) {
        if (!bottomNavigationItems.includes(item) && !sidebarNavigationItems.includes(item)) {
            sidebarNavigationItems.push(item);
        }
    }

    return {
        bottomNavigationItems,
        sidebarNavigationItems,
        bottomNavigationCapacity: normalizeNavigationCapacity(source.bottomNavigationCapacity)
    };
}

export function getBottomNavigationLayout(profile, navigationItems, isAdmin = false) {
    const preferences = normalizeNavigationPreferences(profile, navigationItems);
    const availableItems = (Array.isArray(navigationItems) ? navigationItems : [])
        .filter(item => !item.adminOnly || isAdmin)
        .map(item => item.id);
    let selectedItems = preferences.bottomNavigationItems.filter(item => availableItems.includes(item));

    if (!selectedItems.length && availableItems.length) selectedItems = [availableItems[0]];

    const directItems = selectedItems.slice(0, preferences.bottomNavigationCapacity);
    const overflowItems = selectedItems.slice(preferences.bottomNavigationCapacity);

    return {
        ...preferences,
        directItems,
        overflowItems,
        showMore: overflowItems.length > 0
    };
}