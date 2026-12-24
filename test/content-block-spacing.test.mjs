import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const stylesheet = await readFile(new URL("../style.css", import.meta.url), "utf8");

test("home content sections keep a theme-aware minimum inset from their block edges", () => {
    assert.match(stylesheet, /\.home-important-section\s*\{[^}]*padding:\s*8px clamp\(16px, var\(--layout-card-padding, 16px\), 24px\)/s);
    assert.match(stylesheet, /\.home-activity-section\s*\{[^}]*padding:\s*16px clamp\(16px, var\(--layout-card-padding, 16px\), 24px\) 4px/s);
});