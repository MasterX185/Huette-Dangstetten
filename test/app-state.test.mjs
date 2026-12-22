import assert from "node:assert/strict";
import { test } from "node:test";
import { clearState, getState, subscribe, updateState } from "../src/core/app-state.js";

test("keeps profile settings and members scoped to the current account", () => {
    clearState();
    updateState({
        user: { uid: "first-user" },
        profile: { design: "forest", bottomNavigation: true },
        members: [{ id: "first-user" }]
    });

    assert.equal(getState().settings.design, "forest");
    assert.equal(getState().members.length, 1);

    updateState({ user: { uid: "second-user" } });

    assert.equal(getState().profile, null);
    assert.equal(getState().settings, null);
    assert.deepEqual(getState().members, []);
});

test("settings updates are reflected by the shared profile cache", () => {
    clearState();
    updateState({ user: { uid: "settings-user" }, profile: { design: "forest" } });

    updateState({ settings: {
        design: "slate",
        bottomNavigation: false,
        bottomNavigationCapacity: 3,
        sidebarNavigationItems: ["home", "chat"]
    } });

    assert.equal(getState().profile.design, "slate");
    assert.equal(getState().settings.bottomNavigation, false);
    assert.equal(getState().settings.bottomNavigationCapacity, 3);
    assert.deepEqual(getState().settings.sidebarNavigationItems, ["home", "chat"]);
});

test("notifies subscribers and stops notifying after unsubscribe", () => {
    clearState();
    let updates = 0;
    const unsubscribe = subscribe(() => { updates += 1; });

    updateState({ profile: { name: "Mitglied" } });
    unsubscribe();
    updateState({ profile: { name: "Aktualisiert" } });

    assert.equal(updates, 1);
});