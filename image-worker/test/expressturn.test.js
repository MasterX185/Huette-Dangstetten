import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { createExpressturnIceServers } from "../src/expressturn.js";

test("creates expiring ExpressTURN ICE credentials using the configured shared secret", async () => {
    const now = Date.parse("2026-01-01T00:00:00.000Z");
    const result = await createExpressturnIceServers({
        secret: "test-shared-secret",
        username: "portal-user",
        now: () => now,
        createNonce: () => "test-session"
    });
    const username = `${Math.floor(now / 1000) + 86_400}:portal-user-test-session`;
    const expectedCredential = createHmac("sha1", "test-shared-secret").update(username).digest("base64");

    assert.equal(result.expiresAt, Math.floor(now / 1000) + 86_400);
    assert.deepEqual(result.iceServers, [
        { urls: "stun:stun.expressturn.com:3478" },
        {
            urls: [
                "turn:free.expressturn.com:3478?transport=udp",
                "turn:free.expressturn.com:3478?transport=tcp"
            ],
            username,
            credential: expectedCredential
        },
        { urls: "stun:stun.l.google.com:19302" }
    ]);
    assert.equal(JSON.stringify(result).includes("test-shared-secret"), false);
});

test("requires an ExpressTURN shared secret", async () => {
    await assert.rejects(createExpressturnIceServers({}), error => error.statusCode === 503);
});

test("supports static dashboard credentials for free ExpressTURN accounts", async () => {
    const result = await createExpressturnIceServers({ username: "free-user", password: "dashboard-password" });

    assert.deepEqual(result.iceServers[1], {
        urls: [
            "turn:free.expressturn.com:3478?transport=udp",
            "turn:free.expressturn.com:3478?transport=tcp"
        ],
        username: "free-user",
        credential: "dashboard-password"
    });
    assert.equal("expiresAt" in result, false);
});