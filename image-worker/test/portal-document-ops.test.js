import assert from "node:assert/strict";
import test from "node:test";
import { applyPortalWrite } from "../src/portal-document-ops.js";

const timestamp = value => ({ __neonFieldTransform: "serverTimestamp", value });

test("applies recursive merge, deletes, and server timestamps", () => {
    const result = applyPortalWrite({
        type: "set",
        merge: true,
        data: {
            settings: { theme: "dark" },
            obsolete: { __neonFieldTransform: "deleteField" },
            updatedAt: timestamp()
        }
    }, { settings: { language: "de", theme: "light" }, obsolete: true }, "2026-01-01T00:00:00.000Z");

    assert.deepEqual(result, {
        settings: { language: "de", theme: "dark" },
        updatedAt: "2026-01-01T00:00:00.000Z"
    });
});

test("applies increments, array operations, and dotted update paths", () => {
    const result = applyPortalWrite({
        type: "update",
        data: {
            "stats.count": { __neonFieldTransform: "increment", amount: 2 },
            tags: { __neonFieldTransform: "arrayUnion", values: ["new", "old"] },
            removed: { __neonFieldTransform: "arrayRemove", values: ["remove"] }
        }
    }, { stats: { count: 3 }, tags: ["old"], removed: ["keep", "remove"] });

    assert.deepEqual(result, { stats: { count: 5 }, tags: ["old", "new"], removed: ["keep"] });
});

test("rejects updates against missing documents and deleteField in arrays", () => {
    assert.throws(() => applyPortalWrite({ type: "update", data: { name: "Member" } }, null), /existiert nicht/);
    assert.throws(() => applyPortalWrite({
        type: "set",
        data: { values: [{ __neonFieldTransform: "deleteField" }] }
    }, null), /Array/);
});