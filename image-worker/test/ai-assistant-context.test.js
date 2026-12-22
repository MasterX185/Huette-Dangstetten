import assert from "node:assert/strict";
import test from "node:test";
import { collectAiDatabaseContext } from "../src/ai-assistant-context.js";

const member = { uid: "member-1", payload: { email: "member@example.com" } };

function createStore(documents) {
    return {
        getCalls: [],
        async get(path) {
            this.getCalls.push(path);
            return documents.find(document => document.path === path) || null;
        },
        async list(collectionPath) {
            return documents.filter(document => document.collectionPath === collectionPath);
        },
        async listSubcollectionDocuments(rootCollection, subcollection) {
            return documents.filter(document => {
                const parts = document.collectionPath.split("/");
                return parts.length === 3 && parts[0] === rootCollection && parts[2] === subcollection;
            });
        }
    };
}

test("searches the full readable portal database while filtering private and inaccessible records", async () => {
    const documents = [
        { path: "users/member-1", collectionPath: "users", id: "member-1", data: { role: "user" } },
        { path: "users/member-2", collectionPath: "users", id: "member-2", data: { name: "Mitglied", tags: ["Sommerfest"], email: "private@example.com" } },
        {
            path: "blogs/blog-1",
            collectionPath: "blogs",
            id: "blog-1",
            data: {
                title: "Sommerfest",
                text: "Das Sommerfest beginnt um 18 Uhr. Rückfragen unter +49 151 12345678.",
                authorEmail: "secret@example.com",
                pushToken: "secret-token",
                apiKey: "secret-api-key"
            }
        },
        {
            path: "blogs/blog-1/comments/comment-1",
            collectionPath: "blogs/blog-1/comments",
            id: "comment-1",
            data: { text: "Im Sommerfest-Beitrag steht mehr zur Planung." }
        },
        { path: "cashGuests/guest-1", collectionPath: "cashGuests", id: "guest-1", data: { name: "Privater Gast", details: "Sommerfest" } },
        { path: "drinks/drink-1", collectionPath: "drinks", id: "drink-1", data: { name: "Apfelschorle" } }
    ];
    const store = createStore(documents);
    const context = await collectAiDatabaseContext({
        store,
        user: member,
        message: "Was steht zum Sommerfest?"
    });

    assert.ok(context.some(document => document.data.title === "Sommerfest"));
    assert.ok(context.some(document => document.collection === "blogs/…/comments"));
    assert.ok(context.some(document => document.collection === "users"));
    assert.equal(context.some(document => document.data.name === "Privater Gast"), false);
    assert.equal(JSON.stringify(context).includes("private@example.com"), false);
    assert.equal(JSON.stringify(context).includes("secret@example.com"), false);
    assert.equal(JSON.stringify(context).includes("secret-token"), false);
    assert.equal(JSON.stringify(context).includes("secret-api-key"), false);
    assert.equal(JSON.stringify(context).includes("+49"), false);
    assert.deepEqual(store.getCalls, []);
});

test("only includes accessible invitations when the separate chat and invitation permission is enabled", async () => {
    const documents = [
        { path: "users/member-1", collectionPath: "users", id: "member-1", data: { role: "user" } },
        { path: "invitations/own", collectionPath: "invitations", id: "own", data: { subject: "Sommerfest", recipients: ["member-1"] } },
        { path: "invitations/other", collectionPath: "invitations", id: "other", data: { subject: "Privattermin", recipients: ["another-user"] } }
    ];
    const store = createStore(documents);
    const deniedContext = await collectAiDatabaseContext({ store, user: member, message: "Sommerfest" });
    const allowedContext = await collectAiDatabaseContext({
        store,
        user: member,
        message: "Sommerfest",
        includeInvitations: true
    });

    assert.equal(deniedContext.some(document => document.collection === "invitations"), false);
    assert.ok(allowedContext.some(document => document.data.subject === "Sommerfest"));
    assert.equal(allowedContext.some(document => document.data.subject === "Privattermin"), false);
});