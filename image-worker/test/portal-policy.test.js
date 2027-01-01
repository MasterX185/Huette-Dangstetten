import assert from "node:assert/strict";
import test from "node:test";
import { authorizePortalWrite, canReadPortalDocument } from "../src/portal-policy.js";

function createStore(documents = {}) {
    return {
        async get(path) {
            const data = documents[path];
            return data ? { path, data, revision: 1 } : null;
        },
        async query(collectionPath, { filters = [], limit = 5000 } = {}) {
            const collectionDepth = collectionPath.split("/").length + 1;
            const matches = Object.entries(documents)
                .filter(([path]) => path.startsWith(`${collectionPath}/`) && path.split("/").length === collectionDepth)
                .map(([path, data]) => ({ path, data, revision: 1 }))
                .filter(document => filters.every(filter => filter.op === "==" && document.data[filter.field] === filter.value));
            return { documents: matches.slice(0, limit), collectionRevision: 1 };
        }
    };
}

const member = { uid: "member-1", payload: { email: "member@example.com" } };
const admin = { uid: "admin-1", payload: { email: "admin@example.com" } };

test("allows authenticated profile reads and denies private admin collections", async () => {
    const store = createStore({ "users/admin-1": { role: "admin" } });
    assert.equal(await canReadPortalDocument(store, "users/member-1", { data: {} }, member), true);
    assert.equal(await canReadPortalDocument(store, "cashGuests/guest_1", { data: {} }, member), false);
    assert.equal(await canReadPortalDocument(store, "cashGuests/guest_1", { data: {} }, admin), true);
});

test("only admins can provision a new portal profile and new profiles cannot grant admin roles", async () => {
    const store = createStore({ "users/admin-1": { role: "admin" } });
    const profile = { name: "Neues Mitglied", email: "member@example.com", role: "user", tags: [] };

    await authorizePortalWrite(store, admin, {
        type: "create",
        path: "users/member-2",
        data: profile
    }, null);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "create",
        path: "users/member-3",
        data: profile
    }, null), /Berechtigung/);
    await assert.rejects(() => authorizePortalWrite(store, admin, {
        type: "create",
        path: "users/member-4",
        data: { ...profile, role: "admin" }
    }, null), /Berechtigung/);
});

test("members may only save well-formed push installations on their own profile", async () => {
    const installationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const device = {
        installationId,
        platform: "android",
        token: "fcm-token",
        permissionState: "granted",
        enabled: true,
        registered: true,
        createdAt: "2026-01-01T00:00:00.000Z",
        lastRegisteredAt: "2026-01-01T00:00:00.000Z",
        lastSeenAt: "2026-01-01T00:00:00.000Z"
    };
    const before = { data: { role: "user", pushDevices: {} } };
    const store = createStore({ "users/member-1": before.data });

    await authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { ...before.data, pushDevices: { [installationId]: device } }
    }, before);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { ...before.data, pushDevices: { [installationId]: { ...device, permissionState: "denied" } } }
    }, before), /Berechtigung/);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/another-member",
        data: { role: "user", pushDevices: { [installationId]: device } }
    }, { data: { role: "user", pushDevices: {} } }), /Berechtigung/);
});

test("allows admins to rename and delete cash guest profiles while retaining booking history", async () => {
    const guestId = "guest_12345678-1234-1234-1234-123456789abc";
    const guest = {
        name: "Alter Name",
        createdAt: "2026-01-01T00:00:00.000Z",
        createdBy: admin.uid,
        createdByName: "Admin"
    };
    const store = createStore({
        "users/admin-1": { role: "admin" },
        [`cashGuests/${guestId}`]: guest
    });

    await authorizePortalWrite(store, admin, {
        type: "update",
        path: `cashGuests/${guestId}`,
        data: { ...guest, name: "Neuer Name" }
    }, { data: guest });
    await authorizePortalWrite(store, admin, {
        type: "delete",
        path: `cashGuests/${guestId}`
    }, { data: guest });

    const bookedStore = createStore({
        "users/admin-1": { role: "admin" },
        [`cashGuests/${guestId}`]: guest,
        "drinkEntries/entry-1": { userId: guestId, invitationId: "festival-2024" }
    });
    await authorizePortalWrite(bookedStore, admin, {
        type: "delete",
        path: `cashGuests/${guestId}`
    }, { data: guest });
    await assert.rejects(() => authorizePortalWrite(bookedStore, member, {
        type: "delete",
        path: `cashGuests/${guestId}`
    }, { data: guest }), /Berechtigung/);
});

test("allows transferring a guest's ledger entries from different festivals to one account", async () => {
    const guestId = "guest_12345678-1234-1234-1234-123456789abc";
    const targetUserId = "member-1";
    const guest = { name: "Gast", linkingTo: targetUserId };
    const store = createStore({
        "users/admin-1": { role: "admin" },
        [`cashGuests/${guestId}`]: guest,
        [`users/${targetUserId}`]: { name: "Mitglied" }
    });

    for (const [entryId, invitationId] of [["entry-1", "festival-2024"], ["entry-2", "festival-2025"]]) {
        const before = { userId: guestId, userName: "Gast", invitationId };
        await authorizePortalWrite(store, admin, {
            type: "update",
            path: `drinkEntries/${entryId}`,
            data: { ...before, userId: targetUserId, userName: "Mitglied" }
        }, { data: before });
    }

    const legacyGuestId = "abcdef0123456789abcd";
    const legacyStore = createStore({
        "users/admin-1": { role: "admin" },
        [`cashGuests/${legacyGuestId}`]: { name: "Altgast", linkingTo: targetUserId },
        [`users/${targetUserId}`]: { name: "Mitglied" }
    });
    const legacyEntry = { userId: legacyGuestId, userName: "Altgast", invitationId: "festival-2023" };
    await authorizePortalWrite(legacyStore, admin, {
        type: "update",
        path: "drinkEntries/legacy-entry",
        data: { ...legacyEntry, userId: targetUserId, userName: "Mitglied" }
    }, { data: legacyEntry });
});

test("restricts invitations and targeted calendar events to recipients", async () => {
    const store = createStore({
        "users/admin-1": { role: "admin" },
        "invitations/invite-1": { recipients: ["member-1"] }
    });
    assert.equal(await canReadPortalDocument(store, "invitations/invite-1", { data: { recipients: ["member-1"] } }, member), true);
    assert.equal(await canReadPortalDocument(store, "invitations/invite-1", { data: { recipients: ["member-1"] } }, { uid: "other", payload: {} }), false);
    assert.equal(await canReadPortalDocument(store, "targetedCalendarEvents/event-1", { data: { audienceUserIds: ["member-1"] } }, member), true);
    assert.equal(await canReadPortalDocument(store, "targetedCalendarEvents/event-1", { data: { audienceUserIds: ["member-1"] } }, { uid: "other", payload: {} }), false);
});

test("allows members to change safe fields on their own profiles only", async () => {
    const store = createStore({ "users/member-1": { role: "user" } });
    await authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", name: "Neuer Anzeigename" }
    }, { data: { role: "user" } });
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", name: " ".repeat(121) }
    }, { data: { role: "user" } }), /Berechtigung/);
    await authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", notificationPreferences: { email: true } }
    }, { data: { role: "user", notificationPreferences: {} } });
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "admin" }
    }, { data: { role: "user" } }), /Berechtigung/);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/other-user",
        data: { name: "changed" }
    }, { data: { name: "other" } }), /Berechtigung/);
});

test("members may save only validated social links on their own profile", async () => {
    const store = createStore({
        "users/admin-1": { role: "admin" },
        "users/member-1": { role: "user", socialLinks: {} },
        "users/other-user": { role: "user", socialLinks: {} }
    });
    const before = { data: { role: "user", socialLinks: {} } };

    await authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", socialLinks: { instagram: "https://www.instagram.com/huette/", website: "" } }
    }, before);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", socialLinks: { instagram: "javascript:alert(1)" } }
    }, before), /Berechtigung/);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", socialLinks: { website: "https://127.0.0.1" } }
    }, before), /Berechtigung/);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", socialLinks: { website: "https://member.example.org:8443" } }
    }, before), /Berechtigung/);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/other-user",
        data: { role: "user", socialLinks: { instagram: "https://instagram.com/member" } }
    }, { data: { role: "user", socialLinks: {} } }), /Berechtigung/);
});

test("members may save every platform in the shared social-link catalog", async () => {
    const { SOCIAL_PLATFORMS } = await import("../../social-platforms.mjs");
    const links = Object.fromEntries(SOCIAL_PLATFORMS.map(({ key, hosts }) => [
        key,
        hosts ? `https://${hosts[0]}/profile` : "https://member.example.org"
    ]));
    const store = createStore({ "users/member-1": { role: "user", socialLinks: {} } });

    await authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", socialLinks: links }
    }, { data: { role: "user", socialLinks: {} } });
});

test("hut social links are member-readable but admin-writable and validated server-side", async () => {
    const store = createStore({
        "users/admin-1": { role: "admin" },
        "users/member-1": { role: "user" },
        "appConfig/hutSocialLinks": { links: { youtube: "https://youtu.be/example" } }
    });
    const document = { data: { links: { youtube: "https://youtu.be/example" } } };

    assert.equal(await canReadPortalDocument(store, "appConfig/hutSocialLinks", document, member), true);
    await authorizePortalWrite(store, admin, {
        type: "set",
        path: "appConfig/hutSocialLinks",
        data: { links: { instagram: "https://instagram.com/huette", website: "https://huette.example.org" } }
    }, document);
    await assert.rejects(() => authorizePortalWrite(store, admin, {
        type: "set",
        path: "appConfig/hutSocialLinks",
        data: { links: { instagram: "https://evil.example/impersonation" } }
    }, document), /Berechtigung/);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "set",
        path: "appConfig/hutSocialLinks",
        data: { links: { instagram: "https://instagram.com/attacker" } }
    }, document), /Berechtigung/);
});

test("allows database-context consent changes only on the signed-in member's own profile", async () => {
    const store = createStore({ "users/member-1": { role: "user" } });
    await authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", assistantPortalContextEnabled: true }
    }, { data: { role: "user", assistantPortalContextEnabled: false } });
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", assistantPortalContextEnabled: "yes" }
    }, { data: { role: "user", assistantPortalContextEnabled: false } }), /Berechtigung/);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/other-user",
        data: { role: "user", assistantPortalContextEnabled: true }
    }, { data: { role: "user", assistantPortalContextEnabled: false } }), /Berechtigung/);
});

test("allows saved Glass and platform themes including Liquid Glass", async () => {
    const store = createStore({ "users/member-1": { role: "user" } });
    for (const design of ["glass", "nothingos", "oneui", "ios", "liquidglass"]) {
        await authorizePortalWrite(store, member, {
            type: "update",
            path: "users/member-1",
            data: { role: "user", design }
        }, { data: { role: "user", design: "forest" } });
    }
});

test("allows validated customizable avatars on a member's own profile", async () => {
    const store = createStore({ "users/member-1": { role: "user" } });
    const avatarConfig = {
        skinTone: "warm",
        hairColor: "brown",
        hairstyle: "curly",
        outfitColor: "forest",
        backgroundColor: "sunset",
        accessory: "glasses"
    };

    await authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", avatarConfig }
    }, { data: { role: "user" } });
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", avatarConfig: { ...avatarConfig, hairstyle: "<script>" } }
    }, { data: { role: "user" } }), /Berechtigung/);

    const detailedAvatarConfig = {
        skinTone: "#f5d6bd",
        hairColor: "#9b59b6",
        eyebrowColor: "#ff00aa",
        eyeColor: "#00aaff",
        facialHairColor: "#00ff88",
        hairstyle: "braids",
        outfitColor: "#28745f",
        accessoryColor: "#ffaa00",
        backgroundColor: "#ffb366",
        noseColor: "#aabbcc",
        mouthColor: "#dd11ee",
        accessory: "headphones",
        eyeStyle: "wink",
        facialHair: "beard",
        clothingStyle: "jacket",
        faceShape: "heart",
        eyebrowStyle: "arched",
        noseStyle: "button",
        mouthStyle: "grin"
    };
    await authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", avatarConfig: detailedAvatarConfig }
    }, { data: { role: "user" } });
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", avatarConfig: { ...detailedAvatarConfig, skinTone: "<script>" } }
    }, { data: { role: "user" } }), /Berechtigung/);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", avatarConfig: { ...detailedAvatarConfig, skinTone: { hex: "#f5d6bd" } } }
    }, { data: { role: "user" } }), /Berechtigung/);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { role: "user", avatarConfig: { ...detailedAvatarConfig, faceShape: "unknown" } }
    }, { data: { role: "user" } }), /Berechtigung/);
});

test("only admins can change protected catalog data", async () => {
    const store = createStore({ "users/admin-1": { role: "admin" } });
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "set",
        path: "drinks/drink-1",
        data: { name: "Drink" }
    }, null), /Berechtigung/);
    await authorizePortalWrite(store, admin, {
        type: "set",
        path: "drinks/drink-1",
        data: { name: "Drink", priceCents: 100, active: true }
    }, null);
});

test("allows admin profile management except onboarding-state changes", async () => {
    const store = createStore({ "users/admin-1": { role: "admin" } });
    await authorizePortalWrite(store, admin, {
        type: "update",
        path: "users/member-1",
        data: { role: "admin" }
    }, { data: { role: "user" } });
    await assert.rejects(() => authorizePortalWrite(store, admin, {
        type: "update",
        path: "users/member-1",
        data: { role: "admin", onboardingCompleted: true }
    }, { data: { role: "user", onboardingCompleted: false } }), /Berechtigung/);
    await authorizePortalWrite(store, admin, {
        type: "delete",
        path: "users/member-1"
    }, { data: { role: "user" } });
});

test("allows announcement updates when exported timestamps normalize to UTC", async () => {
    const store = createStore({ "users/admin-1": { role: "admin" } });
    const commitTime = "2026-01-01T01:00:00.000Z";
    const before = {
        data: {
            title: "Hinweis",
            message: "Alt",
            type: "info",
            active: true,
            createdAt: "2026-01-01T00:00:00.000+00:00",
            updatedAt: "2026-01-01T00:00:00.000+00:00"
        }
    };
    await authorizePortalWrite(store, admin, {
        type: "set",
        path: "announcements/current",
        commitTime,
        data: {
            ...before.data,
            message: "Neu",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: commitTime
        }
    }, before);
});

test("only administrators can provision member profiles; a signup voucher is not membership approval", async () => {
    const store = createStore({ "users/admin-1": { role: "admin" } });
    const memberWrite = {
        type: "set",
        path: "users/new-member",
        data: { name: "Neues Mitglied", email: "new@example.com", role: "user", tags: [] }
    };
    const voucherWrite = {
        type: "set",
        path: "registrationVouchers/new-member",
        data: {
            userId: "new-member",
            promoType: "signupBuyTenGetOne",
            status: "available",
            createdAt: "2026-01-01T00:00:00.000Z"
        }
    };

    await assert.rejects(() => authorizePortalWrite(store, member, memberWrite, null, [memberWrite, voucherWrite]), /Berechtigung/);
    await assert.rejects(() => authorizePortalWrite(store, member, voucherWrite, null, [memberWrite, voucherWrite]), /Berechtigung/);
    await authorizePortalWrite(store, admin, memberWrite, null, [memberWrite]);
});

test("validates drink ledger entries against the current catalog and invitation", async () => {
    const store = createStore({
        "users/admin-1": { role: "admin" },
        "users/member-1": { role: "user", name: "Member" },
        "invitations/event-1": { subject: "Summer event" },
        "drinks/drink-1": { name: "Soda", priceCents: 250, active: true }
    });
    const entry = {
        recordType: "drinkIssue",
        invitationId: "event-1",
        eventName: "Summer event",
        userId: "member-1",
        userName: "Member",
        drinkId: "drink-1",
        drinkName: "Soda",
        drinkPriceCents: 250,
        issueType: "single",
        chargedCents: 250,
        flatRatePurchaseId: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        recordedBy: "admin-1",
        recordedByName: "Admin"
    };

    await authorizePortalWrite(store, admin, {
        type: "set", path: "drinkEntries/entry-1", data: entry
    }, null, []);
    await assert.rejects(() => authorizePortalWrite(store, admin, {
        type: "set", path: "drinkEntries/entry-2", data: { ...entry, drinkPriceCents: 1 }
    }, null, []), /Berechtigung/);
});

test("members cannot post to private chat rooms they do not belong to", async () => {
    const store = createStore({ "users/member-1": { role: "user", tags: [] } });
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "set",
        path: "chats/private-user/messages/message-1",
        data: { text: "hello", senderUid: "member-1" }
    }, null), /Berechtigung/);
    await authorizePortalWrite(store, member, {
        type: "set",
        path: "chats/global/messages/message-2",
        data: { text: "hello", senderUid: "member-1" }
    }, null);
});

test("voice messages require a private audio attachment with a bounded duration", async () => {
    const store = createStore({ "users/member-1": { role: "user", tags: [] } });
    const voiceMessage = {
        senderUid: member.uid,
        text: "",
        mediaUrl: "https://huettenportal-image-worker.j-s-schulze.workers.dev/media/chat/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        mediaName: "sprachnachricht.webm",
        mediaType: "audio/webm",
        messageType: "voice",
        voiceDurationSeconds: 37
    };

    await authorizePortalWrite(store, member, {
        type: "set", path: "chats/global/messages/voice-1", data: voiceMessage
    }, null);
    for (const invalidData of [
        { ...voiceMessage, voiceDurationSeconds: 0 },
        { ...voiceMessage, voiceDurationSeconds: 121 },
        { ...voiceMessage, mediaType: "application/pdf" },
        { ...voiceMessage, mediaUrl: "https://attacker.example/audio.webm" },
        { senderUid: member.uid, text: "text", voiceDurationSeconds: 10 }
    ]) {
        await assert.rejects(() => authorizePortalWrite(store, member, {
            type: "set", path: `chats/global/messages/voice-invalid-${Math.random()}`, data: invalidData
        }, null), /Berechtigung/);
    }
});

test("denies private chat content and read metadata to non-members", async () => {
    const outsider = { uid: "outsider", payload: { email: "outsider@example.com" } };
    const store = createStore({ "users/outsider": { role: "user", tags: [] } });
    const roomId = "dm_alice@example.com_bob@example.com";
    const paths = [
        `chats/${roomId}/messages/message-1`,
        `chats/${roomId}/messages/message-1/readBy/alice`,
        `chats/${roomId}/messages/message-1/reactions/alice`,
        `chats/${roomId}/readReceipts/alice`,
        `chats/${roomId}/polls/poll-1`,
        `chats/${roomId}/polls/poll-1/pollVotes/alice`,
        "chats/tag_outsider-volunteers/messages/message-2",
        "users/another-user/readBy/outsider"
    ];

    for (const path of paths) {
        assert.equal(await canReadPortalDocument(store, path, { data: {} }, outsider), false, path);
    }
});

test("allows chat reads only in global, joined direct-message, and assigned tag rooms", async () => {
    const member = { uid: "alice", payload: { email: "alice@example.com" } };
    const store = createStore({ "users/alice": { role: "user", tags: ["volunteers"] } });
    const document = { data: {} };

    assert.equal(await canReadPortalDocument(store, "chats/global/messages/message-1", document, member), true);
    assert.equal(await canReadPortalDocument(store, "chats/dm_alice@example.com_bob@example.com/messages/message-1", document, member), true);
    assert.equal(await canReadPortalDocument(store, "chats/dm_alice@example.com_bob@example.com/messages/message-1/readBy/alice", document, member), true);
    assert.equal(await canReadPortalDocument(store, "chats/dm_alice@example.com_bob@example.com/readReceipts/alice", document, member), true);
    assert.equal(await canReadPortalDocument(store, "chats/tag_volunteers/messages/message-1", document, member), true);
    assert.equal(await canReadPortalDocument(store, "chats/tag_admins/messages/message-1", document, member), false);
});

test("decodes escaped slash characters in authorized chat room path segments", async () => {
    const path = "chats/tag_Helfer%2FSchicht 1/messages/message-1";
    const store = createStore({ "users/member-1": { role: "user", tags: ["Helfer/Schicht 1"] } });
    const write = { type: "set", path, data: { text: "Hallo" } };

    assert.equal(await canReadPortalDocument(store, path, { data: {} }, member), true);
    await authorizePortalWrite(store, member, write, null, [write]);
});

test("restricts support tickets and their messages to the owner and admins", async () => {
    const ticket = {
        ownerUid: "member-1",
        subject: "Anmeldung funktioniert nicht",
        category: "question",
        initialMessage: "Ich kann mich nicht anmelden.",
        status: "open"
    };
    const store = createStore({
        "users/member-1": { role: "user", name: "Mitglied" },
        "users/admin-1": { role: "admin", name: "Admin" },
        "supportTickets/ticket-1": ticket
    });
    const outsider = { uid: "other-member", payload: {} };

    assert.equal(await canReadPortalDocument(store, "supportTickets/ticket-1", { data: ticket }, member), true);
    assert.equal(await canReadPortalDocument(store, "supportTickets/ticket-1", { data: ticket }, outsider), false);
    assert.equal(await canReadPortalDocument(store, "supportTickets/ticket-1", { data: ticket }, admin), true);
    assert.equal(await canReadPortalDocument(store, "supportTickets/ticket-1/messages/message-1", { data: {} }, member), true);
    assert.equal(await canReadPortalDocument(store, "supportTickets/ticket-1/messages/message-1", { data: {} }, outsider), false);
});

test("validates support ticket creation, replies, and admin-only status changes", async () => {
    const commitTime = "2026-01-01T00:00:00.000Z";
    const ticket = {
        ownerUid: member.uid,
        ownerName: "Mitglied",
        subject: "Anmeldung funktioniert nicht",
        category: "question",
        initialMessage: "Ich kann mich nicht anmelden.",
        status: "open",
        createdAt: commitTime,
        updatedAt: commitTime,
        notificationRequestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    };
    const store = createStore({
        "users/member-1": { role: "user", name: "Mitglied" },
        "users/admin-1": { role: "admin", name: "Admin" },
        "supportTickets/ticket-1": ticket
    });
    const createTicket = { type: "set", path: "supportTickets/ticket-new", commitTime, data: ticket };
    await authorizePortalWrite(store, member, createTicket, null, [createTicket]);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        ...createTicket,
        path: "supportTickets/ticket-invalid",
        data: { ...ticket, ownerUid: "other-member" }
    }, null), /Berechtigung/);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        ...createTicket,
        path: "supportTickets/ticket-invalid-notification",
        data: { ...ticket, notificationRequestId: "not-a-uuid" }
    }, null), /Berechtigung/);

    const memberMessage = {
        type: "set",
        path: "supportTickets/ticket-1/messages/message-1",
        commitTime,
        data: {
            ownerUid: member.uid, authorUid: member.uid, authorName: "Mitglied", text: "Noch eine Information",
            createdAt: commitTime, notificationRequestId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
        }
    };
    const reopenTicket = {
        type: "update",
        path: "supportTickets/ticket-1",
        commitTime,
        data: { ...ticket, status: "open", updatedAt: commitTime }
    };
    await authorizePortalWrite(store, member, memberMessage, null, [memberMessage, reopenTicket]);
    await authorizePortalWrite(store, member, reopenTicket, { data: ticket }, [memberMessage, reopenTicket]);

    await assert.rejects(() => authorizePortalWrite(store, member, {
        ...reopenTicket,
        data: { ...ticket, status: "closed", updatedAt: commitTime }
    }, { data: ticket }), /Berechtigung/);
    const closeTicket = {
        type: "update",
        path: "supportTickets/ticket-1",
        commitTime,
        data: { ...ticket, status: "closed", updatedAt: commitTime }
    };
    await authorizePortalWrite(store, admin, closeTicket, { data: ticket }, [closeTicket]);
});

test("allows only admins to delete support tickets and their messages", async () => {
    const ticket = { ownerUid: member.uid, status: "closed" };
    const message = { ownerUid: member.uid, authorUid: member.uid, text: "Noch eine Information" };
    const ticketPath = "supportTickets/ticket-1";
    const messagePath = `${ticketPath}/messages/message-1`;
    const store = createStore({
        "users/member-1": { role: "user" },
        "users/admin-1": { role: "admin" },
        [ticketPath]: ticket,
        [messagePath]: message
    });

    await authorizePortalWrite(store, admin, { type: "delete", path: ticketPath }, { data: ticket });
    await authorizePortalWrite(store, admin, { type: "delete", path: messagePath }, { data: message });
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "delete",
        path: ticketPath
    }, { data: ticket }), /Berechtigung/);
    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "delete",
        path: messagePath
    }, { data: message }), /Berechtigung/);
});