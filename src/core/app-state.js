const settingsFields = [
    "design",
    "bottomNavigation",
    "bottomNavigationItems",
    "bottomNavigationCapacity",
    "sidebarNavigationItems",
    "assistantChatContextEnabled",
    "assistantPortalContextEnabled",
    "notificationPreferences",
    "pushPreferences"
];

const state = {
    user: null,
    profile: null,
    members: []
};

Object.defineProperty(state, "settings", {
    enumerable: true,
    get() {
        if (!state.profile) return null;
        return Object.fromEntries(settingsFields
            .filter(field => Object.hasOwn(state.profile, field))
            .map(field => [field, state.profile[field]]));
    }
});

const listeners = new Set();

function notifyListeners() {
    for (const listener of listeners) listener(state);
}

export function getState() {
    return state;
}

export function updateState(updates) {
    if (!updates || typeof updates !== "object") {
        throw new TypeError("State updates must be an object");
    }

    if (Object.hasOwn(updates, "user")) {
        const currentUid = state.user?.uid || null;
        const nextUid = updates.user?.uid || null;
        if (currentUid !== nextUid) {
            state.profile = null;
            state.members = [];
        }
    }

    const { settings, ...stateUpdates } = updates;
    Object.assign(state, stateUpdates);
    if (settings && typeof settings === "object") {
        state.profile ||= {};
        Object.assign(state.profile, settings);
    }
    notifyListeners();
    return state;
}

export function clearState() {
    state.user = null;
    state.profile = null;
    state.members = [];
    notifyListeners();
}

export function subscribe(listener) {
    if (typeof listener !== "function") {
        throw new TypeError("State listener must be a function");
    }
    listeners.add(listener);
    return () => listeners.delete(listener);
}