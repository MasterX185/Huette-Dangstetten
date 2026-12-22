import assert from "node:assert/strict";
import { test } from "node:test";
import { getCurrentUser, initializeAuth, isAuthInitialized } from "../src/core/auth.js";

test("waits for Firebase auth restoration once without installing another listener", async () => {
    const firstInitialization = initializeAuth();
    const secondInitialization = initializeAuth();

    assert.strictEqual(secondInitialization, firstInitialization);
    const user = await firstInitialization;

    assert.equal(getCurrentUser(), user);
    assert.equal(isAuthInitialized(), true);
});