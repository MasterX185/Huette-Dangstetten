import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecaptchaLoader } from "../src/core/recaptcha-loader.js";

function createFakeRecaptchaDom() {
    const scripts = [];
    const windowRef = {};
    const documentRef = {
        createElement: tagName => ({ tagName, dataset: {}, remove() { this.removed = true; } }),
        head: { append: script => scripts.push(script) },
        querySelector: () => scripts.find(script => !script.removed)
    };
    return { documentRef, scripts, windowRef };
}

test("loads registration reCAPTCHA only on demand and shares concurrent script requests", async () => {
    const { documentRef, scripts, windowRef } = createFakeRecaptchaDom();
    const loadRecaptcha = createRecaptchaLoader({
        windowRef,
        documentRef,
        scriptUrl: "https://www.google.com/recaptcha/api.js?render=test-key"
    });
    const firstLoad = loadRecaptcha();
    const concurrentLoad = loadRecaptcha();

    assert.equal(scripts.length, 1);
    assert.equal(scripts[0].async, true);
    assert.equal(scripts[0].defer, true);
    assert.equal(scripts[0].src, "https://www.google.com/recaptcha/api.js?render=test-key");
    assert.equal(firstLoad, concurrentLoad);

    windowRef.grecaptcha = { ready() {}, execute() {} };
    scripts[0].onload();
    assert.equal(await firstLoad, windowRef.grecaptcha);
    assert.equal(await loadRecaptcha(), windowRef.grecaptcha);
    assert.equal(scripts.length, 1);
});

test("allows the security script to retry after a load error", async () => {
    const { documentRef, scripts, windowRef } = createFakeRecaptchaDom();
    const loadRecaptcha = createRecaptchaLoader({ windowRef, documentRef, scriptUrl: "https://captcha.test/api.js" });

    const firstLoad = loadRecaptcha();
    scripts[0].onerror();
    await assert.rejects(firstLoad, /Sicherheitsprüfung konnte nicht geladen werden/);
    assert.equal(scripts[0].removed, true);

    const retry = loadRecaptcha();
    assert.equal(scripts.length, 2);
    windowRef.grecaptcha = { ready() {}, execute() {} };
    scripts[1].onload();
    assert.equal(await retry, windowRef.grecaptcha);
});