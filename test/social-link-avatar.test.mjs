import assert from "node:assert/strict";
import test from "node:test";
import { initializeSocialLinkAvatars, renderSocialLinkAvatarMarkup } from "../src/shared/components/social-link-avatar.mjs";
import { renderSocialLinksMarkup } from "../src/shared/social-links.js";

test("optional social profile avatars do not use the HüttenPortal mark as a fallback", () => {
    const markup = renderSocialLinkAvatarMarkup("github");
    assert.match(markup, /data-social-avatar="github"/);
    assert.match(markup, /<img[^>]*data-social-avatar-image/);
    assert.match(markup, /hidden/);
    assert.doesNotMatch(markup, /huettenportal-mark\.svg|favicon\.ico/);
    assert.match(renderSocialLinksMarkup({ github: "https://github.com/member" }, "profile-social-links", {
        includeProfileAvatars: true
    }), /data-platform-icon="github"/);
});

test("GitHub profile images accept only the official CDN and hide the failed optional avatar", async () => {
    const listeners = new Map();
    const wrapper = {
        dataset: { socialAvatar: "github" },
        hidden: true,
        classList: { add() {}, remove() {} },
        querySelector: () => image,
        closest: () => ({ href: "https://github.com/member" })
    };
    const image = {
        dataset: {},
        hidden: true,
        src: "",
        addEventListener: (name, callback) => listeners.set(name, callback),
        removeAttribute(name) { if (name === "src") this.src = ""; }
    };
    const root = { querySelectorAll: () => [wrapper], contains: () => true };
    initializeSocialLinkAvatars(root, { fetchAvatar: async () => "https://avatars.githubusercontent.com/u/123?v=4" });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(image.src, "https://avatars.githubusercontent.com/u/123?v=4");
    assert.equal(wrapper.hidden, false);
    listeners.get("error")();
    assert.equal(image.src, "");
    assert.equal(image.hidden, true);
    assert.equal(wrapper.hidden, true);

    image.src = "";
    wrapper.hidden = true;
    image.hidden = true;
    wrapper.dataset.avatarHandlersReady = "false";
    initializeSocialLinkAvatars({
        querySelectorAll: () => [{
            dataset: { socialAvatar: "github" },
            hidden: true,
            classList: { add() {}, remove() {} },
            querySelector: () => image,
            closest: () => ({ href: "https://github.com/member" })
        }],
        contains: () => true
    }, { fetchAvatar: async () => "https://untrusted.example/avatar.png" });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(image.src, "");
});

test("unsupported social platforms never trigger username-based external avatar lookups", async () => {
    let lookups = 0;
    const image = { dataset: {}, src: "", hidden: true, addEventListener() {}, removeAttribute() {} };
    const wrapper = {
        dataset: { socialAvatar: "threads" },
        querySelector: () => image,
        closest: () => ({ href: "https://www.threads.net/@member" })
    };
    initializeSocialLinkAvatars({ querySelectorAll: () => [wrapper] }, {
        fetchAvatar: async () => { lookups++; return "https://untrusted.example/avatar.png"; }
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(lookups, 0);
    assert.equal(image.src, "");
    assert.equal(image.hidden, true);
});