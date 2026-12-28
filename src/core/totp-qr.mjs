import QRCode from "qrcode";

export function validateTotpUri(value) {
    if (typeof value !== "string" || value.length > 2048) {
        throw new TypeError("Die Authenticator-URI ist ungültig.");
    }
    let uri;
    try {
        uri = new URL(value);
    } catch {
        throw new TypeError("Die Authenticator-URI ist ungültig.");
    }
    if (uri.protocol !== "otpauth:" || uri.hostname !== "totp" || !uri.pathname || !uri.searchParams.get("secret")) {
        throw new TypeError("Die Authenticator-URI enthält keine gültige TOTP-Einrichtung.");
    }
    return uri.toString();
}

export function createTotpQrMatrix(value) {
    const uri = validateTotpUri(value);
    return QRCode.create(uri, { errorCorrectionLevel: "M" });
}

export async function renderTotpQrCode(canvas, value) {
    if (!canvas || typeof canvas.getContext !== "function") {
        throw new TypeError("Der QR-Code kann in diesem Browser nicht dargestellt werden.");
    }
    const uri = validateTotpUri(value);
    await QRCode.toCanvas(canvas, uri, {
        errorCorrectionLevel: "M",
        margin: 2,
        width: 224,
        color: { dark: "#111827", light: "#ffffff" }
    });
    return true;
}

export function clearTotpQrCode(canvas) {
    const context = canvas?.getContext?.("2d");
    if (context && canvas.width && canvas.height) context.clearRect(0, 0, canvas.width, canvas.height);
}