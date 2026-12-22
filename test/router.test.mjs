import assert from "node:assert/strict";
import { test } from "node:test";

test("loads existing tab adapters asynchronously and ignores superseded navigation", async () => {
    const containers = new Map();
    for (const id of ["tab-home-content", "tab-chat-content"]) {
        containers.set(id, {
            attributes: new Map(),
            setAttribute(name, value) { this.attributes.set(name, value); },
            removeAttribute(name) { this.attributes.delete(name); }
        });
    }
    globalThis.document = { getElementById: id => containers.get(id) || null };

    const { openTab, registerLegacyTabRenderer } = await import("../src/core/router.js");
    const renderedTabs = [];
    registerLegacyTabRenderer(tabName => renderedTabs.push(tabName));

    const homeRequest = openTab("home");
    const chatRequest = openTab("chat");
    const latestHomeRequest = openTab("home");
    const [homeResult, chatResult, latestHomeResult] = await Promise.all([
        homeRequest,
        chatRequest,
        latestHomeRequest
    ]);

    assert.equal(homeResult, false);
    assert.equal(chatResult, false);
    assert.equal(latestHomeResult, true);
    assert.deepEqual(renderedTabs, ["home"]);
    assert.equal(containers.get("tab-home-content").attributes.has("aria-busy"), false);
    assert.equal(containers.get("tab-chat-content").attributes.has("aria-busy"), false);

    delete globalThis.document;
});