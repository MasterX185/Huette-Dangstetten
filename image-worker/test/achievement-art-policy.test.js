import assert from "node:assert/strict";
import test from "node:test";
import { authorizePortalWrite } from "../src/portal-policy.js";

const member = { uid: "member-1", payload: { email: "member@example.com" } };
const timestamp = "2026-01-01T00:00:00.000Z";
const appIconAsset = {
    type: "appIcon",
    title: "Waldstern",
    paths: [{ d: "M64 18 76 52 110 64 76 76 64 110 52 76 18 64 52 52Z", fill: "#f5e9cf", stroke: "none", strokeWidth: 0 }]
};
const avatarPartAsset = {
    ...appIconAsset,
    type: "avatarPart",
    category: "clothing"
};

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

function achievement(rewardAsset) {
    return {
        name: "Hüttenfreund",
        description: "Ein Testabzeichen",
        goalType: "drinks",
        drinkIds: ["drink-1"],
        targetCount: 1,
        countIssueTypes: ["single"],
        rewardType: "message",
        active: true,
        createdAt: timestamp,
        updatedAt: timestamp,
        rewardAsset
    };
}

test("admins can attach a validated artwork reward to an achievement", async () => {
    const store = createStore({
        "users/admin-1": { role: "admin" }
    });
    await authorizePortalWrite(store, { uid: "admin-1", payload: {} }, {
        type: "set",
        path: "achievements/achievement-1",
        data: achievement(avatarPartAsset)
    }, null);

    await assert.rejects(() => authorizePortalWrite(store, { uid: "admin-1", payload: {} }, {
        type: "set",
        path: "achievements/invalid-category",
        data: achievement({ ...avatarPartAsset, category: "weapon" })
    }, null), /Berechtigung/);
});

test("members can select earned reward art but cannot use unearned or wrong-kind art", async () => {
    const profile = {
        role: "user",
        avatarConfig: {
            skinTone: "fair",
            hairColor: "black",
            hairstyle: "short",
            outfitColor: "forest",
            backgroundColor: "sky",
            accessory: "none"
        },
        logoDesign: "cabin"
    };
    const store = createStore({
        "users/member-1": profile,
        "userAchievements/award-1": { userId: "member-1", achievementId: "avatar-achievement" },
        "userAchievements/award-2": { userId: "member-1", achievementId: "icon-achievement" },
        "achievements/avatar-achievement": achievement(avatarPartAsset),
        "achievements/icon-achievement": achievement(appIconAsset)
    });

    await authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: {
            ...profile,
            avatarConfig: { ...profile.avatarConfig, achievementPartId: "avatar-achievement" },
            logoAchievementId: "icon-achievement",
            logoDesign: "pine"
        }
    }, { data: profile });

    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: { ...profile, logoAchievementId: "avatar-achievement" }
    }, { data: profile }), /Berechtigung/);

    await assert.rejects(() => authorizePortalWrite(store, member, {
        type: "update",
        path: "users/member-1",
        data: {
            ...profile,
            avatarConfig: { ...profile.avatarConfig, achievementPartId: "icon-achievement" }
        }
    }, { data: profile }), /Berechtigung/);
});