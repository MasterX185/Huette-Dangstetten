import assert from "node:assert/strict";
import test from "node:test";
import {
    canUseAiAdminContext,
    inferAiSettingAction,
    isValidAiInvitationDate,
    validateAiInvitationAction
} from "../src/ai-assistant-validation.js";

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

test("provides inventory context to admins independently of chat-context consent", () => {
    assert.equal(canUseAiAdminContext({ role: "admin", assistantChatContextEnabled: false }), true);
    assert.equal(canUseAiAdminContext({ role: "user", assistantChatContextEnabled: true }), false);
});

test("infers confirmation actions only for available designs", () => {
    assert.deepEqual(inferAiSettingAction("Bitte ändere mein Design auf Wald"), {
        type: "set_setting",
        setting: "design",
        value: "forest"
    });
    assert.equal(inferAiSettingAction("Wechsle mein Design von Forest auf Slate")?.value, "slate");
    assert.equal(inferAiSettingAction("Bitte ändere mein Design auf Liquid Glass"), null);
    assert.equal(inferAiSettingAction("Wie ändere ich mein Design?"), null);
    assert.equal(inferAiSettingAction("Ändere mein Design"), null);
});