export function isValidRegistrationRecaptchaResult(result, expectedHostname) {
    const hostname = String(expectedHostname || "").toLowerCase();
    return result?.success === true &&
        result.action === "register" &&
        Number.isFinite(result.score) &&
        result.score >= 0.5 &&
        hostname.length > 0 &&
        typeof result.hostname === "string" &&
        result.hostname.toLowerCase() === hostname;
}