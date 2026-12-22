import assert from "node:assert/strict";
import { test } from "node:test";
import {
    DEFAULT_BOTTOM_NAVIGATION_CAPACITY,
    getBottomNavigationLayout,
    normalizeNavigationPreferences
} from "../src/core/navigation-preferences.js";

const navigationItems = [
    { id: "home" },
    { id: "invite" },
    { id: "chat" },
    { id: "blog" },
    { id: "gallery" },
    { id: "leaderboard" },
    { id: "members" },
    { id: "profile" },
    { id: "hut-tasks" },
    { id: "event-requests", adminOnly: true },
    { id: "admin-panel", adminOnly: true },
    { id: "help" }
];

test("derives sidebar destinations for legacy profiles without resetting their bottom selection", () => {
    const preferences = normalizeNavigationPreferences({
        bottomNavigation: true,
        bottomNavigationItems: ["chat", "home", "blog"]
    }, navigationItems);

    assert.deepEqual(preferences.bottomNavigationItems, ["chat", "home", "blog"]);
    assert.deepEqual(preferences.sidebarNavigationItems, [
        "invite", "gallery", "leaderboard", "members", "profile", "hut-tasks",
        "event-requests", "admin-panel", "help"
    ]);
    assert.equal(preferences.bottomNavigationCapacity, DEFAULT_BOTTOM_NAVIGATION_CAPACITY);
});

test("normalizes malformed placements and ensures every destination remains reachable", () => {
    const preferences = normalizeNavigationPreferences({
        bottomNavigationItems: ["unknown", "home", "home"],
        sidebarNavigationItems: ["chat", "unknown", "chat"],
        bottomNavigationCapacity: 99
    }, navigationItems);
    const reachable = new Set([
        ...preferences.bottomNavigationItems,
        ...preferences.sidebarNavigationItems
    ]);

    assert.deepEqual(preferences.bottomNavigationItems, ["home"]);
    assert.deepEqual(preferences.sidebarNavigationItems, [
        "chat", "invite", "blog", "gallery", "leaderboard", "members", "profile",
        "hut-tasks", "event-requests", "admin-panel", "help"
    ]);
    assert.equal(preferences.bottomNavigationCapacity, 12);
    assert.deepEqual(reachable, new Set(navigationItems.map(item => item.id)));
});

test("uses defaults for empty or invalid legacy selections and clamps capacity bounds", () => {
    const emptySelection = normalizeNavigationPreferences({
        bottomNavigationItems: [],
        bottomNavigationCapacity: 0
    }, navigationItems);
    const invalidCapacity = normalizeNavigationPreferences({
        bottomNavigationItems: ["home"],
        bottomNavigationCapacity: "invalid"
    }, navigationItems);

    assert.deepEqual(emptySelection.bottomNavigationItems, [
        "home", "invite", "chat", "blog", "leaderboard", "members", "profile"
    ]);
    assert.equal(emptySelection.bottomNavigationCapacity, 1);
    assert.equal(invalidCapacity.bottomNavigationCapacity, DEFAULT_BOTTOM_NAVIGATION_CAPACITY);
});

test("shows More only for visible overflow and applies the admin role filter", () => {
    const profile = {
        bottomNavigationItems: ["home", "invite", "chat", "event-requests", "admin-panel"],
        bottomNavigationCapacity: 3,
        sidebarNavigationItems: ["blog", "gallery", "leaderboard", "members", "profile", "hut-tasks", "help"]
    };

    const memberLayout = getBottomNavigationLayout(profile, navigationItems, false);
    const adminLayout = getBottomNavigationLayout(profile, navigationItems, true);

    assert.deepEqual(memberLayout.directItems, ["home", "invite", "chat"]);
    assert.deepEqual(memberLayout.overflowItems, []);
    assert.equal(memberLayout.showMore, false);
    assert.deepEqual(adminLayout.directItems, ["home", "invite", "chat"]);
    assert.deepEqual(adminLayout.overflowItems, ["event-requests", "admin-panel"]);
    assert.equal(adminLayout.showMore, true);
});

test("keeps all selected destinations direct when the configured capacity is sufficient", () => {
    const layout = getBottomNavigationLayout({
        bottomNavigationItems: ["home", "chat", "help"],
        sidebarNavigationItems: [],
        bottomNavigationCapacity: 3
    }, navigationItems);

    assert.deepEqual(layout.directItems, ["home", "chat", "help"]);
    assert.deepEqual(layout.overflowItems, []);
    assert.equal(layout.showMore, false);
});

test("keeps a destination in both navigation surfaces and supports independent removal", () => {
    const profile = {
        bottomNavigationItems: ["home", "chat", "blog"],
        sidebarNavigationItems: ["home", "chat", "members"],
        bottomNavigationCapacity: 1
    };
    const layout = getBottomNavigationLayout(profile, navigationItems);

    assert.deepEqual(layout.directItems, ["home"]);
    assert.deepEqual(layout.overflowItems, ["chat", "blog"]);
    assert.equal(layout.showMore, true);
    assert.ok(layout.sidebarNavigationItems.includes("home"));
    assert.ok(layout.sidebarNavigationItems.includes("chat"));

    const sidebarOnly = normalizeNavigationPreferences({
        ...profile,
        bottomNavigationItems: profile.bottomNavigationItems.filter(item => item !== "chat")
    }, navigationItems);
    const bottomOnly = normalizeNavigationPreferences({
        ...profile,
        sidebarNavigationItems: profile.sidebarNavigationItems.filter(item => item !== "chat")
    }, navigationItems);

    assert.ok(!sidebarOnly.bottomNavigationItems.includes("chat"));
    assert.ok(sidebarOnly.sidebarNavigationItems.includes("chat"));
    assert.ok(bottomOnly.bottomNavigationItems.includes("chat"));
    assert.ok(!bottomOnly.sidebarNavigationItems.includes("chat"));
});