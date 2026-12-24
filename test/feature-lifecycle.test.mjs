import assert from "node:assert/strict";
import { test } from "node:test";
import { createFeatureLifecycle } from "../src/core/lifecycle.js";

test("aborts a feature signal and runs cleanup callbacks once in reverse order", async () => {
    const lifecycle = createFeatureLifecycle();
    const cleanupOrder = [];

    lifecycle.registerCleanup(() => cleanupOrder.push("first"));
    lifecycle.registerCleanup(async () => {
        await Promise.resolve();
        cleanupOrder.push("second");
    });

    assert.equal(lifecycle.signal.aborted, false);

    await lifecycle.destroy();
    await lifecycle.destroy();

    assert.equal(lifecycle.signal.aborted, true);
    assert.deepEqual(cleanupOrder, ["second", "first"]);
});

test("runs cleanup registered after destruction immediately", async () => {
    const lifecycle = createFeatureLifecycle();
    let cleaned = false;

    await lifecycle.destroy();
    lifecycle.registerCleanup(() => { cleaned = true; });

    assert.equal(cleaned, true);
});

test("waits for asynchronous cleanup registered after destruction", async () => {
    const lifecycle = createFeatureLifecycle();
    let cleaned = false;

    await lifecycle.destroy();
    lifecycle.registerCleanup(async () => {
        await Promise.resolve();
        cleaned = true;
    });
    await lifecycle.destroy();

    assert.equal(cleaned, true);
});

test("continues cleanup when one callback fails and reports collected failures", async () => {
    const lifecycle = createFeatureLifecycle();
    const cleanupOrder = [];

    lifecycle.registerCleanup(() => cleanupOrder.push("first"));
    lifecycle.registerCleanup(() => { throw new Error("cleanup failed"); });

    await assert.rejects(lifecycle.destroy(), AggregateError);
    assert.deepEqual(cleanupOrder, ["first"]);
    assert.equal(lifecycle.signal.aborted, true);
});

test("rejects invalid cleanup callbacks", () => {
    const lifecycle = createFeatureLifecycle();

    assert.throws(() => lifecycle.registerCleanup(null), TypeError);
});