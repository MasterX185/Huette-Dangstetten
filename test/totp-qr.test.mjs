import assert from "node:assert/strict";
import test from "node:test";
import { clearTotpQrCode, createTotpQrMatrix, validateTotpUri } from "../src/core/totp-qr.mjs";

const totpUri = "otpauth://totp/H%C3%BCttenPortal%3Auser%40example.org?secret=JBSWY3DPEHPK3PXP&issuer=H%C3%BCttenPortal";

test("creates a local QR matrix containing the complete TOTP enrollment URI", () => {
    const matrix = createTotpQrMatrix(totpUri);
    const encodedUri = matrix.segments.map(segment =>
        typeof segment.data === "string" ? segment.data : new TextDecoder().decode(segment.data)
    ).join("");

    assert.ok(matrix.modules.size > 0);
    assert.equal(encodedUri, totpUri);
    assert.equal(validateTotpUri(totpUri), new URL(totpUri).toString());
});

test("rejects non-TOTP and secret-free enrollment URIs", () => {
    assert.throws(() => createTotpQrMatrix("https://example.org/qr?secret=secret"), /TOTP/);
    assert.throws(() => createTotpQrMatrix("otpauth://totp/account?issuer=Portal"), /TOTP/);
});

test("clears the locally rendered QR canvas when enrollment is cancelled", () => {
    const cleared = [];
    const canvas = {
        width: 224,
        height: 224,
        getContext: () => ({ clearRect: (...args) => cleared.push(args) })
    };

    clearTotpQrCode(canvas);
    assert.deepEqual(cleared, [[0, 0, 224, 224]]);
});