import { Capacitor, registerPlugin } from "@capacitor/core";

const RELEASE_ENDPOINT = "https://api.github.com/repos/MasterX185/huette-dangstetten/releases/latest";
export const LATEST_RELEASE_PAGE = "https://github.com/MasterX185/huette-dangstetten/releases/latest";
export const LATEST_APK_DOWNLOAD_URL = "https://github.com/MasterX185/Huette-Dangstetten/releases/latest/download/HuettenPortal.apk";
const APP_UPDATE_PLUGIN = registerPlugin("AppUpdater");
const RELEASE_APK_NAMES = new Set(["huettenportal.apk", "huttenportal.apk"]);
const RELEASE_ASSETS_PATH = /^\/repos\/masterx185\/huette-dangstetten\/releases\/\d+\/assets$/i;

export function parseReleaseVersion(value) {
    if (typeof value !== "string") return null;
    const match = value.trim().match(/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
    return match ? match.slice(1).map(Number) : null;
}

export function compareReleaseVersions(left, right) {
    const leftParts = parseReleaseVersion(left);
    const rightParts = parseReleaseVersion(right);
    if (!leftParts || !rightParts) return null;
    for (let index = 0; index < leftParts.length; index += 1) {
        if (leftParts[index] !== rightParts[index]) return leftParts[index] > rightParts[index] ? 1 : -1;
    }
    return 0;
}

export function getReleaseApk(release) {
    if (release?.draft || release?.prerelease) return null;
    const asset = Array.isArray(release?.assets)
        ? release.assets.find(item => RELEASE_APK_NAMES.has(String(item?.name || "").toLowerCase()) &&
            (item?.state === undefined || item.state === "uploaded"))
        : null;
    if (!asset?.browser_download_url) return null;

    try {
        const downloadUrl = new URL(asset.browser_download_url);
        const downloadFileName = decodeURIComponent(downloadUrl.pathname.split("/").at(-1) || "").toLowerCase();
        if (downloadUrl.protocol !== "https:" || downloadUrl.hostname !== "github.com" ||
            !downloadUrl.pathname.toLowerCase().startsWith("/masterx185/huette-dangstetten/releases/download/") ||
            downloadFileName !== asset.name.toLowerCase() || downloadUrl.search || downloadUrl.hash ||
            downloadUrl.username || downloadUrl.password) return null;
        return { version: release.tag_name, downloadUrl: downloadUrl.href, releaseUrl: LATEST_RELEASE_PAGE };
    } catch {
        return null;
    }
}

export function getAvailableAppUpdate(release, installedVersion) {
    if (compareReleaseVersions(release?.tag_name, installedVersion) !== 1) return null;
    return getReleaseApk(release);
}

async function fetchLatestRelease(fetchImpl) {
    const response = await fetchImpl(RELEASE_ENDPOINT, {
        headers: {
            Accept: "application/vnd.github+json",
            "Cache-Control": "no-cache"
        },
        cache: "no-store"
    });
    if (!response.ok) throw new Error(`GitHub antwortete mit HTTP ${response.status}.`);
    const release = await response.json();
    if (getReleaseApk(release) || release?.draft || release?.prerelease) return release;

    let assetsUrl;
    try {
        const url = new URL(release?.assets_url);
        if (url.protocol !== "https:" || url.hostname !== "api.github.com" ||
            !RELEASE_ASSETS_PATH.test(url.pathname) || url.search || url.hash ||
            url.username || url.password) return release;
        assetsUrl = url.href;
    } catch {
        return release;
    }

    const assetsResponse = await fetchImpl(assetsUrl, {
        headers: {
            Accept: "application/vnd.github+json",
            "Cache-Control": "no-cache"
        },
        cache: "no-store"
    });
    if (!assetsResponse.ok) throw new Error(`GitHub antwortete mit HTTP ${assetsResponse.status} beim Laden der Release-Dateien.`);
    const assets = await assetsResponse.json();
    return Array.isArray(assets) ? { ...release, assets } : release;
}

export async function getLatestAndroidApk({ fetchImpl = globalThis.fetch } = {}) {
    if (typeof fetchImpl !== "function") throw new Error("Der Android-Release kann ohne Netzwerk nicht geprüft werden.");
    return getReleaseApk(await fetchLatestRelease(fetchImpl));
}

export async function checkForNativeAppUpdate({
    installedVersion = typeof __HUETTENPORTAL_APP_VERSION__ === "string" ? __HUETTENPORTAL_APP_VERSION__ : "1.0.0",
    isNative = Capacitor.isNativePlatform(),
    getNativeRelease = Capacitor.getPlatform() === "android" && typeof APP_UPDATE_PLUGIN.getLatestRelease === "function"
        ? () => APP_UPDATE_PLUGIN.getLatestRelease()
        : null,
    fetchImpl = globalThis.fetch,
    confirmUpdate = message => globalThis.window?.confirm?.(message) === true,
    installUpdate = url => APP_UPDATE_PLUGIN.downloadAndInstall({ url }),
    fallbackToLatestDownload = false,
    onNoUpdate = () => {},
    onError = error => console.warn("HüttenPortal-Updateprüfung fehlgeschlagen:", error)
} = {}) {
    if (!isNative) return null;
    let installedAppVersion = installedVersion;
    try {
        let release;
        try {
            if (getNativeRelease) {
                const nativeRelease = await getNativeRelease();
                if (parseReleaseVersion(nativeRelease?.installedVersion)) {
                    installedAppVersion = nativeRelease.installedVersion;
                }
                release = {
                    tag_name: nativeRelease?.version,
                    draft: nativeRelease?.draft,
                    prerelease: nativeRelease?.prerelease,
                    assets: nativeRelease?.downloadUrl ? [{
                        name: nativeRelease.assetName || "HuettenPortal.apk",
                        state: "uploaded",
                        browser_download_url: nativeRelease.downloadUrl
                    }] : []
                };
            } else {
                if (typeof fetchImpl !== "function") throw new Error("Der Android-Release kann ohne Netzwerk nicht geprüft werden.");
                release = await fetchLatestRelease(fetchImpl);
            }
        } catch (error) {
            if (!fallbackToLatestDownload) throw error;
            if (!await confirmUpdate("Die neueste Version konnte nicht geprüft werden. Soll der APK-Download trotzdem direkt gestartet werden?")) {
                onNoUpdate({ reason: "release-check-failed", error, installedVersion });
                return null;
            }
            await installUpdate(LATEST_APK_DOWNLOAD_URL);
            return {
                version: null,
                downloadUrl: LATEST_APK_DOWNLOAD_URL,
                releaseUrl: LATEST_RELEASE_PAGE,
                downloadStarted: true,
                fallbackDownload: true
            };
        }
        const update = getAvailableAppUpdate(release, installedAppVersion);
        if (!update) {
            const comparison = compareReleaseVersions(release?.tag_name, installedAppVersion);
            onNoUpdate({
                reason: comparison === 1 && !getReleaseApk(release) ? "missing-apk" : "up-to-date",
                release,
                installedVersion: installedAppVersion
            });
            return null;
        }
        if (!await confirmUpdate(`HüttenPortal ${update.version} ist verfügbar. Jetzt herunterladen und installieren? Android fragt vor der Installation noch einmal nach.`)) {
            return update;
        }
        await installUpdate(update.downloadUrl);
        return { ...update, downloadStarted: true };
    } catch (error) {
        onError(error);
        return null;
    }
}