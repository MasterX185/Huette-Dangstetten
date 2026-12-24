import assert from "node:assert/strict";
import test from "node:test";
import {
    AI_AVATAR_OPTION_VALUES,
    canUseAiAdminContext,
    inferAiSettingAction,
    isValidAiInvitationDate,
    validateAiInvitationAction,
    validateAiSettingAction,
    validateAiStatistics
} from "../src/ai-assistant-validation.js";
import { DEFAULT_PROFILE_AVATAR } from "../../profile-avatar.mjs";

const validInvitation = {
    type: "create_invitation",
    datetime: " 21.06.2027 18:30 ",
    subject: " Sommerfest ",
    details: " Bring gerne etwas mit. ",
    locationName: " Hütte ",
    recipientNames: [" Anna Beispiel "]
};

test("accepts German and ISO invitation dates while rejecting impossible dates", () => {
    assert.equal(isValidAiInvitationDate("21.06.2027 18:30"), true);
    assert.equal(isValidAiInvitationDate("2027-06-21T18:30"), true);
    assert.equal(isValidAiInvitationDate("31.02.2027 18:30"), false);
    assert.equal(isValidAiInvitationDate("21.06.2027 25:30"), false);
    assert.equal(isValidAiInvitationDate("am Samstag"), false);
});

test("normalizes a complete invitation action for an admin", () => {
    assert.deepEqual(validateAiInvitationAction(validInvitation, true), {
        type: "create_invitation",
        datetime: "21.06.2027 18:30",
        subject: "Sommerfest",
        details: "Bring gerne etwas mit.",
        locationName: "Hütte",
        recipientNames: ["Anna Beispiel"]
    });
});

test("rejects invitations for non-admins and incomplete or oversized actions", () => {
    assert.equal(validateAiInvitationAction(validInvitation, false), null);
    assert.equal(validateAiInvitationAction({ ...validInvitation, recipientNames: [] }, true), null);
    assert.equal(validateAiInvitationAction({ ...validInvitation, datetime: "31.02.2027" }, true), null);
    assert.equal(validateAiInvitationAction({ ...validInvitation, details: "x".repeat(2001) }, true), null);
});

test("provides inventory context only to admins with portal-database consent", () => {
    assert.equal(canUseAiAdminContext({ role: "admin", assistantChatContextEnabled: false, assistantPortalContextEnabled: true }), true);
    assert.equal(canUseAiAdminContext({ role: "admin", assistantChatContextEnabled: true, assistantPortalContextEnabled: false }), false);
    assert.equal(canUseAiAdminContext({ role: "user", assistantPortalContextEnabled: true }), false);
});

test("infers confirmation actions only for available designs", () => {
    assert.deepEqual(inferAiSettingAction("Bitte ändere mein Design auf Wald"), {
        type: "set_setting",
        setting: "design",
        value: "forest"
    });
    assert.equal(inferAiSettingAction("Wechsle mein Design von Forest auf Slate")?.value, "slate");
    assert.deepEqual(inferAiSettingAction("Bitte ändere mein Design auf Glas"), {
        type: "set_setting",
        setting: "design",
        value: "glass"
    });
    assert.equal(inferAiSettingAction("Bitte ändere mein Design auf Liquid Glass"), null);
    assert.equal(inferAiSettingAction("Wie ändere ich mein Design?"), null);
    assert.equal(inferAiSettingAction("Ändere mein Design"), null);
});

test("allows the assistant to propose only valid personal avatar settings", () => {
    const avatar = { ...DEFAULT_PROFILE_AVATAR, hairstyle: "braids", accessory: "flower-crown" };
    assert.deepEqual(validateAiSettingAction("avatarConfig", avatar, false), {
        setting: "avatarConfig",
        value: avatar
    });
    assert.equal(AI_AVATAR_OPTION_VALUES.hairstyle.includes("braids"), true);
    assert.equal(validateAiSettingAction("avatarConfig", { ...avatar, hairstyle: "not-a-hairstyle" }, false), null);
    assert.equal(validateAiSettingAction("avatarConfig", { ...avatar, email: "other@example.com" }, false), null);
});

const validStatistics = {
    personal: {
        spentCents: 3200,
        discountCents: 200,
        drinkCount: 6,
        singleCount: 3,
        flatRateDrinkCount: 2,
        giftCount: 1,
        flatRatePurchaseCount: 1,
        nonAlcoholicDrinkCount: 2,
        achievementsEarned: 3,
        achievementsAvailable: 8
    },
    portal: { memberCount: 12, drinkCount: 250, spentCents: 128000, eventCount: 4 },
    events: [{ name: "Sommerfest", drinkCount: 4, spentCents: 1800, discountCents: 200 }],
    topMembers: [{ name: "Mitglied A", drinkCount: 18, spentCents: 9200 }]
};

test("accepts bounded statistics and only forwards member rankings for admins", () => {
    const userStatistics = validateAiStatistics(validStatistics, false);
    assert.ok(userStatistics);
    assert.equal("topMembers" in userStatistics, false);
    assert.deepEqual(validateAiStatistics(validStatistics, true).topMembers, validStatistics.topMembers);
});

test("rejects malformed or privacy-leaking statistics", () => {
    assert.equal(validateAiStatistics({
        ...validStatistics,
        personal: { ...validStatistics.personal, email: "member@example.com" }
    }, false), null);
    assert.equal(validateAiStatistics({
        ...validStatistics,
        personal: { ...validStatistics.personal, drinkCount: -1 }
    }, false), null);
    assert.equal(validateAiStatistics({
        ...validStatistics,
        events: Array(13).fill(validStatistics.events[0])
    }, false), null);
    assert.equal(validateAiStatistics({
        ...validStatistics,
        topMembers: [{ ...validStatistics.topMembers[0], email: "member@example.com" }]
    }, true), null);
});