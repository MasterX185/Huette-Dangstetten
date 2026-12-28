import assert from "node:assert/strict";
import test from "node:test";
import { fetchSocialFavicon } from "../src/social-favicon.js";

const pngSignature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

function imageResponse(body = pngSignature, contentType = "image/png", extraHeaders = {}) {
    return new Response(body, { status: 200, headers: { "Content-Type": contentType, ...extraHeaders } });
}

test("only valid public website hostnames are fetched", async () => {
    let calls = 0;
    for (const host of ["localhost", "127.0.0.1", "192.168.1.1", "2130706433", "bad host", "example.test"]) {
        const response = await fetchSocialFavicon(host, { fetchImpl: async () => { calls += 1; return imageResponse(); }, cache: null });
        assert.equal(response.status, 400, host);
    }
    assert.equal(calls, 0);
});

test("favicon fetches use fixed HTTPS paths, no credentials and never follow redirects", async () => {
    const calls = [];
    const response = await fetchSocialFavicon("example.org", {
        cache: null,
        resolveHostPublic: async () => true,
        fetchImpl: async (url, options) => {
            calls.push({ url, options });
            return new Response(null, { status: 302, headers: { Location: "http://127.0.0.1/admin" } });
        }
    });
    assert.equal(response.status, 404);
    assert.deepEqual(calls.map(call => call.url), [
        "https://example.org/favicon.ico", "https://example.org/favicon.png", "https://example.org/apple-touch-icon.png"
    ]);
    assert.ok(calls.every(call => call.options.redirect === "manual" && call.options.credentials === "omit"));
});

test("valid image bytes are returned with safe caching headers", async () => {
    const calls = [];
    const cache = {
        match: async () => null,
        put: async (key, response) => calls.push({ key, response })
    };
    const response = await fetchSocialFavicon("example.org", { cache, resolveHostPublic: async () => true, fetchImpl: async () => imageResponse() });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/png");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.match(response.headers.get("cache-control"), /max-age=86400/);
    assert.equal(calls.length, 1);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), pngSignature);
});

test("redirects, HTML, and MIME-spoofed bodies are not served", async () => {
    const responses = [
        new Response(null, { status: 301, headers: { Location: "https://internal.example" } }),
        new Response("<html>not an icon</html>", { status: 200, headers: { "Content-Type": "text/html" } }),
        imageResponse(new TextEncoder().encode("<svg/>"), "image/png")
    ];
    const response = await fetchSocialFavicon("example.org", {
        cache: null,
        resolveHostPublic: async () => true,
        fetchImpl: async () => responses.shift() || new Response(null, { status: 404 })
    });
    assert.equal(response.status, 404);
});

test("declared and streamed oversized favicons are rejected", async () => {
    const declaredTooLarge = await fetchSocialFavicon("example.org", {
        cache: null,
        resolveHostPublic: async () => true,
        fetchImpl: async () => imageResponse(pngSignature, "image/png", { "Content-Length": "300000" })
    });
    assert.equal(declaredTooLarge.status, 404);

    const bytes = new Uint8Array(300_000);
    bytes.set(pngSignature);
    const streamedTooLarge = await fetchSocialFavicon("example.org", {
        cache: null,
        resolveHostPublic: async () => true,
        fetchImpl: async () => imageResponse(bytes)
    });
    assert.equal(streamedTooLarge.status, 404);
});

test("edge-cache failures do not break icon fetching", async () => {
    const response = await fetchSocialFavicon("example.org", {
        resolveHostPublic: async () => true,
        cache: { match: async () => { throw new Error("cache unavailable"); }, put: async () => { throw new Error("cache unavailable"); } },
        fetchImpl: async () => imageResponse()
    });
    assert.equal(response.status, 200);
});

test("DNS results resolving to private addresses are rejected before favicon fetching", async () => {
    let fetches = 0;
    const response = await fetchSocialFavicon("example.org", {
        resolveHostPublic: async () => false,
        fetchImpl: async () => { fetches += 1; return imageResponse(); },
        cache: null
    });
    assert.equal(response.status, 400);
    assert.equal(fetches, 0);
});