import assert from "node:assert/strict";
import test from "node:test";
import { createSocialLinksRepository } from "../src/shared/repositories/social-links-repository.js";
import { isValidSocialLink, normalizeSocialLinks, renderSocialLinksMarkup } from "../src/shared/social-links.js";

test("validates platform domains and requires safe HTTPS URLs", () => {
    assert.equal(isValidSocialLink("instagram", "https://www.instagram.com/huette/"), true);
    assert.equal(isValidSocialLink("youtube", "https://youtu.be/huette"), true);
    assert.equal(isValidSocialLink("instagram", "https://instagram.com.evil.example/"), false);
    assert.equal(isValidSocialLink("website", "http://huette.example.org"), false);
    assert.equal(isValidSocialLink("website", "https://user:pass@huette.example.org"), false);
    assert.equal(isValidSocialLink("website", "https://localhost"), false);
});

test("normalizes valid links and rejects unknown platforms or unsafe values", () => {
    assert.deepEqual(normalizeSocialLinks({ instagram: "  https://instagram.com/huette  " }), {
        instagram: "https://instagram.com/huette"
    });
    assert.throws(() => normalizeSocialLinks({ unknown: "https://example.org" }), /Unbekannte Social-Plattform/);
    assert.throws(() => normalizeSocialLinks({ website: "javascript:alert(1)" }), /sichere HTTPS-Adresse/);
});

test("social link markup escapes href data and opens links without opener access", () => {
    const markup = renderSocialLinksMarkup({ website: "https://example.org/path?a=1&b=2" });
    assert.match(markup, /href="https:\/\/example\.org\/path\?a=1&amp;b=2"/);
    assert.match(markup, /rel="noopener noreferrer"/);
    assert.equal(renderSocialLinksMarkup({ instagram: "javascript:alert(1)" }), "");
});

test("repository stores hut links separately from member profile links", async () => {
    const calls = [];
    const db = {};
    const firestore = {
        doc: (_db, collection, id) => ({ collection, id }),
        getDoc: async reference => ({
            exists: () => reference.collection === "appConfig",
            data: () => ({ links: { instagram: "https://instagram.com/huette" } })
        }),
        setDoc: async (...args) => calls.push(["set", ...args]),
        updateDoc: async (...args) => calls.push(["update", ...args])
    };
    const repository = createSocialLinksRepository({ db, firestore });

    assert.deepEqual(await repository.getHutLinks(), { instagram: "https://instagram.com/huette" });
    await repository.saveHutLinks({ youtube: "https://youtu.be/huette" });
    await repository.saveMemberLinks("member-1", { website: "https://member.example.org" });
    assert.equal(calls[0][1].collection, "appConfig");
    assert.equal(calls[1][1].collection, "users");
    await assert.rejects(() => repository.saveMemberLinks("../other", {}), /Ungültige Mitglieder-ID/);
});