export const DEFAULT_BOTTOM_NAVIGATION_CAPACITY = 4;
export const MIN_BOTTOM_NAVIGATION_CAPACITY = 1;
export const MAX_BOTTOM_NAVIGATION_CAPACITY = 12;

export const DEFAULT_BOTTOM_NAVIGATION_ITEMS = [
    "home", "invite", "chat", "blog", "leaderboard", "members", "profile"
];
export const NAVIGATION_PREFERENCES_VERSION = 2;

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
    const hasCurrentPreferences = Number(source.navigationPreferencesVersion) >= NAVIGATION_PREFERENCES_VERSION;
    let bottomNavigationItems = normalizeItems(source.bottomNavigationItems, availableIds);

    if (!Array.isArray(source.bottomNavigationItems) || (!hasCurrentPreferences && !bottomNavigationItems.length)) {
        bottomNavigationItems = DEFAULT_BOTTOM_NAVIGATION_ITEMS.filter(item => availableIds.has(item));
    }

    let sidebarNavigationItems = Array.isArray(source.sidebarNavigationItems)
        ? normalizeItems(source.sidebarNavigationItems, availableIds)
        : source.bottomNavigation === false
            ? [...allIds]
            : allIds.filter(item => !bottomNavigationItems.includes(item));

    if (!hasCurrentPreferences) {
        if (source.bottomNavigation === false) sidebarNavigationItems = [...allIds];
        for (const item of allIds) {
            if (!bottomNavigationItems.includes(item) && !sidebarNavigationItems.includes(item)) {
                sidebarNavigationItems.push(item);
            }
        }
    }

    return {
        bottomNavigationItems,
        sidebarNavigationItems,
        bottomNavigationCapacity: normalizeNavigationCapacity(source.bottomNavigationCapacity),
        navigationPreferencesVersion: NAVIGATION_PREFERENCES_VERSION
    };
}

export function getBottomNavigationLayout(profile, navigationItems, isAdmin = false) {
    const preferences = normalizeNavigationPreferences(profile, navigationItems);
    const availableItems = (Array.isArray(navigationItems) ? navigationItems : [])
        .filter(item => !item.adminOnly || isAdmin)
        .map(item => item.id);
    const selectedItems = preferences.bottomNavigationItems.filter(item => availableItems.includes(item));

    const directItems = selectedItems.slice(0, preferences.bottomNavigationCapacity);
    const overflowItems = selectedItems.slice(preferences.bottomNavigationCapacity);

    return {
        ...preferences,
        directItems,
        overflowItems,
        showMore: overflowItems.length > 0
    };
}

export function moveNavigationItem(items, itemId, direction) {
    const orderedItems = Array.isArray(items) ? [...items] : [];
    const currentIndex = orderedItems.indexOf(itemId);
    const nextIndex = direction === "up" ? currentIndex - 1 : direction === "down" ? currentIndex + 1 : currentIndex;
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= orderedItems.length || nextIndex === currentIndex) {
        return orderedItems;
    }
    [orderedItems[currentIndex], orderedItems[nextIndex]] = [orderedItems[nextIndex], orderedItems[currentIndex]];
    return orderedItems;
}

export function placeNavigationItemsInOrder(container, items, reference = null) {
    if (!container) return;
    for (const item of items) {
        if (item) container.insertBefore(item, reference);
    }
}