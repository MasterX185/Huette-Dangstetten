import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createSocialLinksRepository } from "../src/shared/repositories/social-links-repository.js";
import { mountHomeHutSocialLinks } from "../src/tabs/home/hut-social-links.js";
import { isValidSocialLink, normalizeSocialLinks, renderSocialLinksMarkup, SOCIAL_PLATFORMS } from "../src/shared/social-links.js";

test("supports every requested personal social platform and a custom website", () => {
    assert.deepEqual(SOCIAL_PLATFORMS.map(({ key }) => key), [
        "instagram", "tiktok", "x", "facebook", "discord", "reddit", "twitch", "steam",
        "youtube", "snapchat", "telegram", "linkedin", "spotify", "threads", "github", "website"
    ]);

    const links = {
        instagram: "https://www.instagram.com/member",
        tiktok: "https://www.tiktok.com/@member",
        x: "https://x.com/member",
        facebook: "https://www.facebook.com/member",
        discord: "https://discord.gg/member",
        reddit: "https://www.reddit.com/user/member",
        twitch: "https://www.twitch.tv/member",
        steam: "https://steamcommunity.com/id/member",
        youtube: "https://www.youtube.com/@member",
        snapchat: "https://www.snapchat.com/add/member",
        telegram: "https://t.me/member",
        linkedin: "https://www.linkedin.com/in/member",
        spotify: "https://open.spotify.com/user/member",
        threads: "https://www.threads.net/@member",
        github: "https://github.com/member",
        website: "https://member.example.org/"
    };

    assert.deepEqual(normalizeSocialLinks(links), links);
    const markup = renderSocialLinksMarkup(links);
    for (const { key } of SOCIAL_PLATFORMS) assert.match(markup, new RegExp(`data-social-link="${key}"`));
    assert.match(markup, /data-platform-icon="discord"/);
});

test("renders local platform SVGs without text or HüttenPortal favicon fallbacks", () => {
    const links = Object.fromEntries(SOCIAL_PLATFORMS.map(platform => [platform.key, platform.example]));
    const markup = renderSocialLinksMarkup(links, "profile-social-links", { includeProfileAvatars: true });

    for (const { key } of SOCIAL_PLATFORMS) {
        assert.match(markup, new RegExp(`<svg[^>]*data-platform-icon="${key}"`));
        assert.match(markup, new RegExp(`<svg[^>]*data-platform-icon="${key}"[^>]*viewBox="0 0 24 24"`));
    }
    assert.doesNotMatch(markup, /social-link-mark|huettenportal-mark\.svg|favicon\.ico/);
    assert.match(markup, /data-platform-icon="discord"/);
    assert.match(markup, /data-platform-icon="snapchat"/);
    assert.match(markup, /data-platform-icon="github"/);
});

test("validates platform domains and requires safe HTTPS URLs", () => {
    assert.equal(isValidSocialLink("instagram", "https://www.instagram.com/huette/"), true);
    assert.equal(isValidSocialLink("youtube", "https://youtu.be/huette"), true);
    assert.equal(isValidSocialLink("instagram", "https://instagram.com.evil.example/"), false);
    assert.equal(isValidSocialLink("website", "http://huette.example.org"), false);
    assert.equal(isValidSocialLink("website", "https://user:pass@huette.example.org"), false);
    assert.equal(isValidSocialLink("website", "https://localhost"), false);
    assert.equal(isValidSocialLink("website", "https://127.0.0.1"), false);
    assert.equal(isValidSocialLink("website", "https://2130706433"), false);
    assert.equal(isValidSocialLink("website", "https://portal.internal"), false);
    assert.equal(isValidSocialLink("website", "https://member.example.org:8443"), false);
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
    assert.match(markup, /data-social-link/);
    assert.equal(renderSocialLinksMarkup({ instagram: "javascript:alert(1)" }), "");
});

test("member profile links separate local platform icons from optional public profile avatars", () => {
    const links = {
        github: "https://github.com/member",
        instagram: "https://instagram.com/member",
        website: "https://member.example.org"
    };
    const profileMarkup = renderSocialLinksMarkup(links, "profile-social-links", { includeProfileAvatars: true });
    const regularMarkup = renderSocialLinksMarkup(links);

    assert.equal((profileMarkup.match(/data-social-avatar=/g) || []).length, 3);
    assert.match(profileMarkup, /data-social-avatar="github"/);
    assert.match(profileMarkup, /data-platform-icon="github"/);
    assert.doesNotMatch(profileMarkup, /huettenportal-mark\.svg|favicon\.ico/);
    assert.doesNotMatch(regularMarkup, /data-social-avatar=/);
    assert.doesNotMatch(profileMarkup, /data-favicon-candidates=/);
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

test("home renders the configured hut social links", async () => {
    const container = {
        innerHTML: "",
        textContent: "",
        replaceChildren() { this.innerHTML = ""; }
    };
    const dependencies = {
        db: {},
        firestore: {
            doc: (_db, collection, id) => ({ collection, id }),
            getDoc: async () => ({
                exists: () => true,
                data: () => ({ links: { instagram: "https://instagram.com/huette" } })
            }),
            setDoc: async () => {},
            updateDoc: async () => {}
        }
    };

    const unmount = mountHomeHutSocialLinks(container, dependencies);
    await new Promise(resolve => setImmediate(resolve));

    assert.match(container.innerHTML, /Instagram/);
    assert.match(container.innerHTML, /https:\/\/instagram\.com\/huette/);
    unmount();
    assert.equal(container.innerHTML, "");
});

test("GitHub avatar import previews and confirms before using the protected media pipeline", async () => {
    const [page, app] = await Promise.all([
        readFile(new URL("../index.html", import.meta.url), "utf8"),
        readFile(new URL("../app.js", import.meta.url), "utf8")
    ]);

    assert.match(page, /id="sync-social-profile-image-btn"/);
    assert.match(page, /id="use-social-profile-image-btn"/);
    assert.match(app, /pendingSocialAvatar = \{ avatarUrl, profileUrl, uid: user\.uid, username \}/);
    assert.match(app, /auth\.currentUser\?\.uid !== pending\.uid \|\| currentUserData\?\.socialLinks\?\.github !== pending\.profileUrl/);
    assert.match(app, /if \(!await showAppConfirmDialog\(replacesExisting[\s\S]*?\)\) return;/);
    assert.match(app, /const file = await downloadGitHubAvatarFile\(pending\.avatarUrl\);\s*await saveProfileImageFile\(file, \{ statusElement: socialAvatarStatus \}\);/);
});

test("Hüttensocials are displayed in profile settings but managed only in the admin panel", async () => {
    const [page, profileModule] = await Promise.all([
        readFile(new URL("../index.html", import.meta.url), "utf8"),
        readFile(new URL("../src/tabs/profile/social-links.js", import.meta.url), "utf8")
    ]);

    assert.match(page, /id="hut-social-links-preview"/);
    assert.doesNotMatch(page, /id="profile-hut-socials-admin"|id="hut-socials-editor"/);
    assert.doesNotMatch(profileModule, /mountAdminHutSocials|profile-hut-socials-admin/);
});