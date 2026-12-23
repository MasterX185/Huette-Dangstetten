const ART_TYPES = new Set(["avatarPart", "appIcon"]);
export const AVATAR_ART_CATEGORIES = Object.freeze([
    Object.freeze({ id: "clothing", label: "Kleidung" }),
    Object.freeze({ id: "accessory", label: "Accessoire" }),
    Object.freeze({ id: "headwear", label: "Kopfbedeckung" }),
    Object.freeze({ id: "badge", label: "Abzeichen" }),
    Object.freeze({ id: "other", label: "Sonstiges" })
]);
const AVATAR_ART_CATEGORY_IDS = new Set(AVATAR_ART_CATEGORIES.map(category => category.id));
const SVG_PATH_DATA = /^[-MmLlHhVvCcSsQqTtAaZz0-9.,\s]+$/;
const ART_COLOR = /^(?:none|#[0-9a-f]{6})$/i;

function hasExactKeys(value, keys) {
    return value !== null && typeof value === "object" && !Array.isArray(value) &&
        Object.keys(value).length === keys.length && Object.keys(value).every(key => keys.includes(key));
}

export function isValidAchievementRewardAsset(asset) {
    const keys = ["type", "title", "paths"];
    if (asset && Object.hasOwn(asset, "category")) keys.push("category");
    if (!hasExactKeys(asset, keys) || !ART_TYPES.has(asset.type) ||
        (Object.hasOwn(asset, "category") && (asset.type !== "avatarPart" || !AVATAR_ART_CATEGORY_IDS.has(asset.category))) ||
        typeof asset.title !== "string" || !asset.title.trim() || asset.title.length > 60 ||
        !Array.isArray(asset.paths) || asset.paths.length < 1 || asset.paths.length > 8) return false;

    let pathDataLength = 0;
    for (const path of asset.paths) {
        if (!hasExactKeys(path, ["d", "fill", "stroke", "strokeWidth"]) ||
            typeof path.d !== "string" || path.d.length < 1 || path.d.length > 1200 || !SVG_PATH_DATA.test(path.d) ||
            [...path.d.matchAll(/-?\d+(?:\.\d+)?/g)].some(match => Math.abs(Number(match[0])) > 256) ||
            typeof path.fill !== "string" || !ART_COLOR.test(path.fill) ||
            typeof path.stroke !== "string" || !ART_COLOR.test(path.stroke) ||
            typeof path.strokeWidth !== "number" || !Number.isFinite(path.strokeWidth) ||
            path.strokeWidth < 0 || path.strokeWidth > 12) return false;
        pathDataLength += path.d.length;
    }
    return pathDataLength <= 6000;
}

function escapeXml(value) {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

function renderPaths(paths) {
    return paths.map(path => `<path d="${path.d}" fill="${path.fill}" stroke="${path.stroke}" stroke-width="${path.strokeWidth}"/>`).join("");
}

export function renderAchievementArtPaths(asset) {
    if (!isValidAchievementRewardAsset(asset) || asset.type !== "avatarPart") return "";
    return `<g transform="scale(0.9375)">${renderPaths(asset.paths)}</g>`;
}

export function renderAchievementArtSvg(asset) {
    if (!isValidAchievementRewardAsset(asset)) return "";
    const background = asset.type === "appIcon"
        ? '<rect width="128" height="128" rx="28" fill="#17382f"/>'
        : "";
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" role="img" aria-label="${escapeXml(asset.title)}"><title>${escapeXml(asset.title)}</title>${background}${renderPaths(asset.paths)}</svg>`;
}

export function achievementArtDataUri(asset) {
    const svg = renderAchievementArtSvg(asset);
    return svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : "";
}