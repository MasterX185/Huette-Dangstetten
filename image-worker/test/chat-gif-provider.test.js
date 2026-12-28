import assert from "node:assert/strict";
import test from "node:test";
import { searchChatGifProvider } from "../src/chat-gif-provider.js";

test("GIPHY provider chooses trending or search endpoints and returns only safe media URLs", async () => {
    const requests = [];
    const fetchImpl = async input => {
        requests.push(new URL(input));
        return new Response(JSON.stringify({ data: [
            {
                id: "safe-id",
                title: "Wanderung",
                images: {
                    fixed_width: { url: "https://media1.giphy.com/media/safe/200w.gif" },
                    fixed_width_small: { url: "https://i.giphy.com/safe-small.gif" }
                },
                analytics: {
                    onload: { url: "https://giphy-analytics.giphy.com/v2/pingback_simple?analytics_response_payload=seen&action_type=SEEN" },
                    onclick: { url: "https://attacker.example/track" },
                    onsent: { url: "https://giphy-analytics.giphy.com/v2/pingback_simple?analytics_response_payload=sent&action_type=SENT" }
                }
            },
            {
                id: "unsafe-id",
                images: {
                    fixed_width: { url: "https://attacker.example/file.gif" },
                    fixed_width_small: { url: "https://media2.giphy.com/preview.gif" }
                }
            }
        ] }), { status: 200 });
    };

    const trending = await searchChatGifProvider({ type: "gif", env: { GIPHY_API_KEY: "secret" }, fetchImpl });
    assert.equal(requests[0].pathname, "/v1/gifs/trending");
    assert.equal(requests[0].searchParams.get("rating"), "g");
    assert.equal(trending.items.length, 1);
    assert.equal(trending.items[0].id, "safe-id");
    assert.equal(trending.items[0].analytics.onload.includes("action_type=SEEN"), true);
    assert.equal(trending.items[0].analytics.onclick, "");
    assert.equal(trending.items[0].analytics.onsent.includes("action_type=SENT"), true);

    await searchChatGifProvider({ type: "sticker", query: "Berge", env: { GIPHY_API_KEY: "secret" }, fetchImpl });
    assert.equal(requests[1].pathname, "/v1/stickers/search");
    assert.equal(requests[1].searchParams.get("q"), "Berge");
});

test("GIPHY provider scopes cached results by region when proxying search", async () => {
    const countries = [];
    const fetchImpl = async input => {
        countries.push(new URL(input).searchParams.get("country_code"));
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
    };
    const base = { type: "gif", query: "regional-cache-test", env: { GIPHY_API_KEY: "secret" }, fetchImpl };
    await searchChatGifProvider({ ...base, countryCode: "DE" });
    await searchChatGifProvider({ ...base, countryCode: "FR" });
    assert.deepEqual(countries, ["DE", "FR"]);
});

test("GIPHY provider rejects unsupported types and reports missing credentials without a fake result", async () => {
    await assert.rejects(
        searchChatGifProvider({ type: "gif", env: {} }),
        error => error.statusCode === 503 && /API-Schlüssel/.test(error.message)
    );
    await assert.rejects(
        searchChatGifProvider({ type: "emoji", env: { GIPHY_API_KEY: "secret" } }),
        error => error.statusCode === 400
    );
});

test("GIPHY provider converts upstream rate-limit failures to a helpful error", async () => {
    await assert.rejects(
        searchChatGifProvider({
            type: "gif",
            query: "rate-limit-test",
            env: { GIPHY_API_KEY: "secret" },
            fetchImpl: async () => new Response("{}", { status: 429 })
        }),
        error => error.statusCode === 429 && /ausgelastet/.test(error.message)
    );
});

test("GIPHY provider caches public results briefly to reduce upstream API calls", async () => {
    let requestCount = 0;
    const fetchImpl = async () => {
        requestCount += 1;
        return new Response(JSON.stringify({ data: [{
            id: "cached-id",
            images: {
                fixed_width: { url: "https://media1.giphy.com/cached.gif" },
                fixed_width_small: { url: "https://media1.giphy.com/cached-small.gif" }
            }
        }] }), { status: 200 });
    };
    const options = { type: "gif", query: "cached-result-test", env: { GIPHY_API_KEY: "secret" }, fetchImpl };

    await searchChatGifProvider(options);
    await searchChatGifProvider(options);
    assert.equal(requestCount, 1);
});