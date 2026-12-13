import assert from "node:assert/strict";
import test from "node:test";
import { isValidRegistrationRecaptchaResult } from "../src/recaptcha-validation.js";

const validResult = {
    success: true,
    action: "register",
    score: 0.9,
    hostname: "portal.example.com"
};

test("accepts a successful registration assessment for the requesting host", () => {
    assert.equal(isValidRegistrationRecaptchaResult(validResult, "portal.example.com"), true);
});

test("rejects failed, low-score, wrong-action, or wrong-host assessments", () => {
    assert.equal(isValidRegistrationRecaptchaResult({ ...validResult, success: false }, "portal.example.com"), false);
    assert.equal(isValidRegistrationRecaptchaResult({ ...validResult, score: 0.49 }, "portal.example.com"), false);
    assert.equal(isValidRegistrationRecaptchaResult({ ...validResult, action: "login" }, "portal.example.com"), false);
    assert.equal(isValidRegistrationRecaptchaResult({ ...validResult, hostname: "attacker.example" }, "portal.example.com"), false);
});

test("requires a numeric score and an expected hostname", () => {
    assert.equal(isValidRegistrationRecaptchaResult({ ...validResult, score: "0.9" }, "portal.example.com"), false);
    assert.equal(isValidRegistrationRecaptchaResult(validResult, ""), false);
});