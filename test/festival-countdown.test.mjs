import assert from "node:assert/strict";
import { test } from "node:test";
import {
    findNextInvitedFestival,
    formatFestivalCountdown,
    isInvitationRecipient
} from "../src/core/festival-countdown.js";

const user = { uid: "member-1", email: "member@example.com" };

test("matches invitation recipients by UID, email, or all-members address", () => {
    assert.equal(isInvitationRecipient({ recipientIds: ["member-1"] }, user), true);
    assert.equal(isInvitationRecipient({ recipients: [" MEMBER@example.com "] }, user), true);
    assert.equal(isInvitationRecipient({ recipients: ["all"] }, user), true);
    assert.equal(isInvitationRecipient({ recipients: ["other@example.com"] }, user), false);
});

test("selects the next announced festival only for an invited, non-declined user", () => {
    const now = new Date(2026, 5, 1, 10, 0, 0);
    const selected = findNextInvitedFestival([
        { invitationId: "uninvited", invitation: { subject: "Hüttenfest", recipientIds: ["other"] }, date: new Date(2026, 5, 3) },
        { invitationId: "declined", invitation: { subject: "Hüttenfest", recipientIds: [user.uid] }, response: { status: "no" }, date: new Date(2026, 5, 2) },
        { invitationId: "ended", invitation: { subject: "Hüttenfest", recipientIds: [user.uid], endedAt: new Date() }, date: new Date(2026, 5, 2) },
        { invitationId: "other-event", invitation: { subject: "Mitgliederversammlung", recipientIds: [user.uid] }, date: new Date(2026, 5, 2) },
        { invitationId: "later", invitation: { subject: "Sommer-Hüttenfest", recipientIds: [user.uid] }, date: new Date(2026, 5, 4) },
        { invitationId: "next", invitation: { subject: "HÜTTENFEST", recipients: [user.email] }, date: new Date(2026, 5, 2, 18, 0) }
    ], user, now);

    assert.equal(selected?.invitationId, "next");
});

test("allows a pending invitation for all members but not an admin-only visible invitation", () => {
    const now = new Date(2026, 5, 1, 10, 0, 0);
    const events = [
        { invitationId: "admin-only", invitation: { subject: "Hüttenfest", recipientIds: ["other"] }, date: new Date(2026, 5, 2) },
        { invitationId: "everyone", invitation: { subject: "Hüttenfest", recipients: ["all"] }, date: new Date(2026, 5, 3) }
    ];

    assert.equal(findNextInvitedFestival(events, user, now)?.invitationId, "everyone");
    assert.equal(findNextInvitedFestival(events, { uid: "admin", email: "admin@example.com" }, now)?.invitationId, "everyone");
});

test("formats timed and all-day festival countdowns in local time", () => {
    const now = new Date(2026, 5, 1, 10, 0, 0);
    const timedEvent = {
        invitation: { datetime: "02.06.2026 13:04" },
        date: new Date(2026, 5, 2, 13, 4, 5)
    };
    const allDayEvent = {
        invitation: { datetime: "02.06.2026" },
        date: new Date(2026, 5, 2)
    };

    assert.equal(formatFestivalCountdown(timedEvent, now), "Noch 1 Tag · 03:04:05");
    assert.equal(formatFestivalCountdown(allDayEvent, now), "Noch 1 Tag · ganztägig");
    assert.equal(formatFestivalCountdown(allDayEvent, new Date(2026, 5, 2, 12)), "Heute · ganztägig");
    assert.equal(formatFestivalCountdown(timedEvent, timedEvent.date), "Das Hüttenfest beginnt jetzt");
});