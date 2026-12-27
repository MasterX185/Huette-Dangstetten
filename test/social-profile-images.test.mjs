import assert from "node:assert/strict";
import test from "node:test";
import {
    downloadGitHubAvatarFile,
    fetchGitHubProfileAvatar,
    getGitHubUsername,
    getSocialFaviconCandidates
} from "../src/shared/social-profile-images.mjs";
import { SOCIAL_PLATFORMS } from "../social-platforms.mjs";

function createStorage() {
    const values = new Map();
    return {
        getItem(key) { return values.get(key) || null; },
        setItem(key, value) { values.set(key, value); }
    };
}

test("GitHub usernames are extracted only from canonical public profile URLs", () => {
    assert.equal(getGitHubUsername("https://github.com/octocat"), "octocat");
    assert.equal(getGitHubUsername("https://github.com/octocat/repository"), "octocat");
    for (const value of ["http://github.com/octocat", "https://github.com/login", "https://evil.example/octocat", "javascript:alert(1)", "https://github.com/%2fadmin"]) {
        assert.equal(getGitHubUsername(value), "");
    }
});

test("public GitHub avatar lookup validates the host, omits credentials, and caches the result", async () => {
    const storage = createStorage();
    const username = `avatar-${Math.random().toString(36).slice(2, 10)}`;
    let calls = 0;
    let requestOptions;
    const fetchImpl = async (_url, options) => {
        calls += 1;
        requestOptions = options;
        return new Response(JSON.stringify({ avatar_url: "https://avatars.githubusercontent.com/u/1?v=4" }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
        });
    };
    const first = await fetchGitHubProfileAvatar(username, { fetchImpl, storage, budget: 20 });
    const second = await fetchGitHubProfileAvatar(username, { fetchImpl, storage, budget: 20 });
    assert.equal(first, "https://avatars.githubusercontent.com/u/1?v=4");
    assert.equal(second, first);
    assert.equal(calls, 1);
    assert.equal(requestOptions.credentials, "omit");
    assert.equal(requestOptions.redirect, "error");
});

test("GitHub lookup rejects arbitrary avatar hosts and respects its call budget", async () => {
    let calls = 0;
    const username = `invalid-${Math.random().toString(36).slice(2, 10)}`;
    const fetchImpl = async () => {
        calls += 1;
        return new Response(JSON.stringify({ avatar_url: "https://attacker.example/avatar.png" }), { status: 200 });
    };
    assert.equal(await fetchGitHubProfileAvatar(username, { fetchImpl, storage: createStorage(), budget: 20 }), null);
    assert.equal(await fetchGitHubProfileAvatar(`budget-${username}`, { fetchImpl, storage: createStorage(), budget: 0 }), null);
    assert.equal(calls, 1);
});

test("website icons use only the authenticated Worker proxy and reject internal hosts", () => {
    const website = SOCIAL_PLATFORMS.find(platform => platform.key === "website");
    const candidates = getSocialFaviconCandidates(website, "https://example.org/about");
    assert.equal(candidates.length, 1);
    assert.match(candidates[0], /\/social-favicon\?hostname=example.org$/);
    for (const value of ["https://localhost", "https://127.0.0.1", "https://192.168.1.1", "http://example.org"]) {
        assert.deepEqual(getSocialFaviconCandidates(website, value), []);
    }
});

test("all platform fallback marks are deterministic and non-emoji", () => {
    const marks = SOCIAL_PLATFORMS.map(platform => platform.icon);
    assert.equal(marks.length, 16);
    assert.ok(marks.every(mark => typeof mark === "string" && mark.length > 0));
    assert.ok(!marks.some(mark => /[\u{1F300}-\u{1FAFF}]/u.test(mark)));
    assert.ok(SOCIAL_PLATFORMS.every(platform => platform.key === "website" || platform.iconUrl.startsWith("https://")));
});

test("GitHub avatar file downloads accept only known image types, trusted hosts and bounded content", async () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const file = await downloadGitHubAvatarFile("https://avatars.githubusercontent.com/u/1?v=4", {
        fetchImpl: async () => new Response(bytes, { headers: { "Content-Type": "image/png", "Content-Length": "4" } })
    });
    assert.equal(file.type, "image/png");
    assert.equal(file.size, 4);
    await assert.rejects(() => downloadGitHubAvatarFile("https://attacker.example/image.png"), /nicht vertrauenswürdig/);
    await assert.rejects(() => downloadGitHubAvatarFile("https://avatars.githubusercontent.com/u/1", {
        fetchImpl: async () => new Response("<svg/>", { headers: { "Content-Type": "image/svg+xml" } })
    }), /nicht unterstütztes Bildformat/);
    await assert.rejects(() => downloadGitHubAvatarFile("https://avatars.githubusercontent.com/u/1", {
        maxBytes: 2,
        fetchImpl: async () => new Response(bytes, { headers: { "Content-Type": "image/png", "Content-Length": "4" } })
    }), /größer als 10 MB/);
    await assert.rejects(() => downloadGitHubAvatarFile("https://avatars.githubusercontent.com/u/1", {
        maxBytes: 2,
        fetchImpl: async () => new Response(bytes, { headers: { "Content-Type": "image/png" } })
    }), /größer als 10 MB/);
});