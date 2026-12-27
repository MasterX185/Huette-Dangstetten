import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { initializeSocialLinkAvatars, renderSocialLinkAvatarMarkup } from "../src/shared/components/social-link-avatar.mjs";

test("social link avatars use the official local app mark as the initial fallback", async () => {
    const markup = renderSocialLinkAvatarMarkup("github");
    assert.match(markup, /data-social-avatar="github"/);
    assert.match(markup, /favicon_io\/huettenportal-mark\.svg/);
    assert.match(markup, /data-fallback-src=/);
    const logo = await readFile(new URL("../favicon_io/huettenportal-mark.svg", import.meta.url), "utf8");
    assert.match(logo, /<svg/);
});

test("GitHub avatars accept only the official CDN and revert to the app logo on image failure", async () => {
    const listeners = new Map();
    const wrapper = {
        dataset: { socialAvatar: "github" },
        classList: { toggle() {}, remove() {} },
        querySelector: () => image,
        closest: () => ({ href: "https://github.com/member" })
    };
    const image = {
        dataset: { fallbackSrc: "/favicon_io/huettenportal-mark.svg" },
        src: "/favicon_io/huettenportal-mark.svg",
        addEventListener: (name, callback) => listeners.set(name, callback)
    };
    const root = { querySelectorAll: () => [wrapper], contains: () => true };
    initializeSocialLinkAvatars(root, { fetchAvatar: async () => "https://avatars.githubusercontent.com/u/123?v=4" });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(image.src, "https://avatars.githubusercontent.com/u/123?v=4");
    listeners.get("error")();
    assert.equal(image.src, "/favicon_io/huettenportal-mark.svg");

    image.src = image.dataset.fallbackSrc;
    initializeSocialLinkAvatars({
        querySelectorAll: () => [{
            dataset: { socialAvatar: "github" },
            classList: { toggle() {}, remove() {} },
            querySelector: () => image,
            closest: () => ({ href: "https://github.com/member" })
        }],
        contains: () => true
    }, { fetchAvatar: async () => "https://untrusted.example/avatar.png" });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(image.src, "/favicon_io/huettenportal-mark.svg");
});

test("unsupported social platforms never trigger username-based external avatar lookups", async () => {
    let lookups = 0;
    const image = { dataset: { fallbackSrc: "/logo.svg" }, src: "/logo.svg", addEventListener() {} };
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
    assert.equal(image.src, "/logo.svg");
});