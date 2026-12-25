import assert from "node:assert/strict";
import test from "node:test";
import { createSocialLinkClickHandler, openInAppBrowser } from "../src/shared/in-app-browser.js";

test("social links open in the native in-app browser and prevent external navigation", async () => {
    const calls = [];
    const opened = [];
    const handler = createSocialLinkClickHandler({
        isNativePlatform: () => true,
        openUrl: async url => opened.push(url)
    });
    const event = {
        target: { closest: selector => selector === "a[data-social-link]" ? { href: "https://instagram.com/huette" } : null },
        preventDefault() { calls.push("preventDefault"); }
    };

    handler(event);
    await new Promise(resolve => setImmediate(resolve));

    assert.deepEqual(calls, ["preventDefault"]);
    assert.deepEqual(opened, ["https://instagram.com/huette"]);
});

test("web social links retain normal browser navigation", () => {
    const event = {
        target: { closest: () => ({ href: "https://instagram.com/huette" }) },
        preventDefault() { throw new Error("web navigation should not be intercepted"); }
    };
    createSocialLinkClickHandler({ isNativePlatform: () => false, openUrl: async () => {} })(event);
});

test("in-app browser uses the same fullscreen presentation as the landing page", async () => {
    const calls = [];
    const opened = await openInAppBrowser("https://example.org", {
        isNativePlatform: () => true,
        loadBrowser: async () => ({ Browser: { open: async options => calls.push(options) } })
    });

    assert.equal(opened, true);
    assert.deepEqual(calls, [{ url: "https://example.org", presentationStyle: "fullscreen" }]);
});