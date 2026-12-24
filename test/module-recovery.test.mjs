import assert from "node:assert/strict";
import test from "node:test";
import { createModuleLoadRecovery, isRecoverableModuleLoadError } from "../src/core/module-recovery.js";

function createBrowser(href = "https://portal.example/index.html?tab=chat") {
    const listeners = new Map();
    const values = new Map();
    const replacements = [];
    const historyCalls = [];
    const location = {
        href,
        pathname: new URL(href).pathname,
        replace(url) {
            replacements.push(url);
            location.href = url;
        }
    };
    return {
        listeners,
        values,
        replacements,
        historyCalls,
        windowRef: {
            location,
            sessionStorage: {
                getItem: key => values.get(key) || null,
                setItem: (key, value) => values.set(key, value),
                removeItem: key => values.delete(key)
            },
            addEventListener: (name, listener) => listeners.set(name, listener),
            removeEventListener: name => listeners.delete(name),
            history: {
                state: null,
                replaceState: (...args) => historyCalls.push(args)
            }
        }
    };
}

test("recognizes Vite stale dynamic-import failures but not unrelated errors", () => {
    assert.equal(isRecoverableModuleLoadError(new TypeError("Failed to fetch dynamically imported module")), true);
    assert.equal(isRecoverableModuleLoadError(new Error("request rejected by the server")), false);
});

test("refreshes the app once for a stale chunk and prevents a reload loop", () => {
    const browser = createBrowser();
    const recovery = createModuleLoadRecovery({ windowRef: browser.windowRef });
    const staleChunkError = new TypeError("Failed to fetch dynamically imported module");

    assert.equal(recovery.reloadOnce(staleChunkError), true);
    assert.equal(browser.replacements.length, 1);
    assert.match(browser.replacements[0], /__portal_module_refresh=/);
    assert.equal(recovery.reloadOnce(staleChunkError), true);
    assert.equal(browser.replacements.length, 1);

    recovery.markHealthy();
    assert.equal(browser.values.size, 0);
    assert.equal(browser.historyCalls.length, 1);
    assert.doesNotMatch(browser.historyCalls[0][2], /__portal_module_refresh/);
});

test("handles Vite preload errors and cleans up its event listener", () => {
    const browser = createBrowser("https://portal.example/index.html");
    const recovery = createModuleLoadRecovery({ windowRef: browser.windowRef });
    let prevented = false;
    browser.listeners.get("vite:preloadError")({
        payload: new Error("Unable to preload CSS for /assets/app-old.js"),
        preventDefault() { prevented = true; }
    });

    assert.equal(prevented, true);
    assert.equal(browser.replacements.length, 1);
    recovery.destroy();
    assert.equal(browser.listeners.has("vite:preloadError"), false);
});

test("does not refresh the page for ordinary application errors", () => {
    const browser = createBrowser();
    const recovery = createModuleLoadRecovery({ windowRef: browser.windowRef });
    assert.equal(recovery.reloadOnce(new Error("Neon request failed")), false);
    assert.equal(browser.replacements.length, 0);
});