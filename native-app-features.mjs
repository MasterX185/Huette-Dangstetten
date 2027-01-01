export function mergePushToken(existingTokens, token, maxTokens = 10) {
    if (typeof token !== 'string' || !token.trim()) return Array.isArray(existingTokens) ? existingTokens.slice(0, maxTokens) : [];
    const tokens = Array.isArray(existingTokens) ? existingTokens : [];
    return [token, ...tokens.filter(value => typeof value === 'string' && value !== token)].slice(0, maxTokens);
}

export function mergePushTokenForUser(currentUid, profileUid, existingTokens, token) {
    if (!currentUid || currentUid !== profileUid) return null;
    return mergePushToken(existingTokens, token);
}

export function removePushToken(existingTokens, token) {
    if (!Array.isArray(existingTokens) || typeof token !== 'string' || !token) return Array.isArray(existingTokens) ? existingTokens : [];
    return existingTokens.filter(value => value !== token);
}

export function shouldRegisterNativePushForUser(registeredUid, currentUid) {
    return Boolean(currentUid && registeredUid !== currentUid);
}

export function normalizeNativeBrandDesign(value) {
    return ['cabin', 'outline', 'mountain', 'alpine', 'lantern', 'pine', 'sunrise', 'badge', 'trail', 'campfire', 'lake', 'starlight', 'wildflower', 'ridge', 'hearth', 'compass', 'fern', 'summit', 'stream', 'moon', 'acorn', 'waypoint', 'sprout'].includes(value)
        ? value
        : 'cabin';
}

export async function setNativeAppIcon(plugin, logoDesign) {
    if (typeof plugin?.setIcon !== 'function') return false;
    await plugin.setIcon({ design: normalizeNativeBrandDesign(logoDesign) });
    return true;
}

let nativeAppBrandingPlugin;

export async function syncNativeAppIcon(logoDesign) {
    const { Capacitor, registerPlugin } = await import('@capacitor/core');
    if (Capacitor.getPlatform() !== 'android') return false;
    nativeAppBrandingPlugin ||= registerPlugin('AppBranding');
    return setNativeAppIcon(nativeAppBrandingPlugin, logoDesign);
}

let nativeGithubAuthPlugin;

export async function getNativeGithubAuthPlugin() {
    const { Capacitor, registerPlugin } = await import('@capacitor/core');
    if (Capacitor.getPlatform() !== 'android') return null;
    nativeGithubAuthPlugin ||= registerPlugin('NativeGithubAuth');
    return nativeGithubAuthPlugin;
}

export function isNativePushDisabledForBuild(environment = {}) {
    return environment.VITE_DISABLE_NATIVE_PUSH === 'true';
}

export function getAppBackAction({ appVisible, historyState, menuOpen, dialogOpen, currentTab, mobileChatOpen }) {
    if (historyState?.huettenPortal && historyState.overlay) return 'history';
    if (dialogOpen) return 'close-dialog';
    if (!appVisible) return 'delegate';
    if (menuOpen) return 'close-menu';
    if (currentTab !== 'home') return 'history';
    if (mobileChatOpen) return 'close-chat';
    return 'delegate';
}

export function getSafeNotificationUrl(path, baseHref) {
    try {
        const baseUrl = new URL(baseHref);
        const targetUrl = new URL(typeof path === 'string' ? path : '.', baseUrl);
        const supportedProtocol = ['http:', 'https:', 'capacitor:'].includes(targetUrl.protocol);
        const sameOrigin = targetUrl.protocol === baseUrl.protocol &&
            targetUrl.hostname === baseUrl.hostname &&
            targetUrl.port === baseUrl.port;
        if (!supportedProtocol || targetUrl.username || targetUrl.password) return null;
        if (sameOrigin) return targetUrl.href;
        const trustedNativeLink = baseUrl.protocol === 'capacitor:' &&
            targetUrl.protocol === 'https:' &&
            ['huette-dangstetten.vercel.app', 'masterx185.github.io'].includes(targetUrl.hostname) &&
            !targetUrl.port;
        return trustedNativeLink
            ? new URL(`${targetUrl.pathname}${targetUrl.search}${targetUrl.hash}`, baseUrl).href
            : null;
    } catch {
        return null;
    }
}

export async function ensureNativePushPermission(plugin, requestPermission = true) {
    let permission = await plugin.checkPermissions();
    if (permission?.receive !== 'granted' && requestPermission) {
        permission = await plugin.requestPermissions();
    }
    if (permission?.receive !== 'granted') {
        throw new Error('Push-Berechtigung wurde nicht erteilt.');
    }
    return permission;
}

export async function registerNativePushNotifications(plugin, handlers = {}, { requestPermission = true } = {}) {
    await ensureNativePushPermission(plugin, requestPermission);

    const listeners = [];
    try {
        for (const eventName of ['registration', 'registrationError', 'pushNotificationReceived', 'pushNotificationActionPerformed']) {
            if (typeof handlers[eventName] === 'function') {
                listeners.push(await plugin.addListener(eventName, handlers[eventName]));
            }
        }
        await plugin.register();
        return listeners;
    } catch (error) {
        await Promise.all(listeners.map(async listener => {
            try {
                await listener?.remove?.();
            } catch {
                // Preserve the registration error if listener cleanup fails.
            }
        }));
        throw error;
    }
}

export async function getNativeSpeechTranscript(plugin) {
    const permission = await plugin.requestPermissions();
    if (permission?.speechRecognition !== 'granted') {
        throw new Error('Mikrofonberechtigung wurde nicht erteilt.');
    }

    const availability = await plugin.available();
    if (!availability?.available) {
        throw new Error('Auf diesem Gerät ist kein Spracherkennungsdienst verfügbar.');
    }

    const result = await plugin.start({
        language: 'de-DE',
        maxResults: 1,
        partialResults: false,
        popup: true,
        prompt: 'Sprich deine Chatnachricht'
    });
    return typeof result?.matches?.[0] === 'string' ? result.matches[0].trim() : '';
}

let offlineSyncPlugin;
const nativeRequestEnqueues = new Map();

async function getOfflineSyncPlugin() {
    const { Capacitor, registerPlugin } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return null;
    offlineSyncPlugin ||= registerPlugin('OfflineSync');
    return offlineSyncPlugin;
}

export function enqueueNativeBackgroundRequest({ user, auth, endpoint, body, dependsOnRequestId = null }) {
    const requestKey = `${user?.uid || ""}:${body?.requestId || ""}`;
    const dependencyKey = dependsOnRequestId ? `${user?.uid || ""}:${dependsOnRequestId}` : "";
    const dependencyEnqueue = dependencyKey ? nativeRequestEnqueues.get(dependencyKey) : null;
    const enqueue = (async () => {
        if (dependencyEnqueue) await dependencyEnqueue;
        const queued = await enqueueNativeBackgroundRequestNow({ user, auth, endpoint, body, dependsOnRequestId });
        return queued;
    })();
    if (requestKey !== ":") {
        nativeRequestEnqueues.set(requestKey, enqueue);
        void enqueue.finally(() => {
            if (nativeRequestEnqueues.get(requestKey) === enqueue) nativeRequestEnqueues.delete(requestKey);
        }).catch(() => {});
    }
    return enqueue;
}

async function enqueueNativeBackgroundRequestNow({ user, auth, endpoint, body, dependsOnRequestId }) {
    const plugin = await getOfflineSyncPlugin();
    if (!plugin || !user?.uid || !body?.requestId) return false;
    const refreshToken = user.refreshToken;
    const apiKey = auth?.app?.options?.apiKey || user.auth?.app?.options?.apiKey;
    if (!refreshToken || !apiKey) return false;

    await plugin.enqueueRequest({
        uid: user.uid,
        requestId: body.requestId,
        endpoint,
        body,
        ...(dependsOnRequestId ? { dependsOnRequestId } : {}),
        refreshToken,
        apiKey
    });
    return true;
}

export async function getNativeCompletedRequests(uid) {
    const plugin = await getOfflineSyncPlugin();
    if (!plugin || !uid) return [];
    const result = await plugin.getCompletedRequests({ uid });
    return Array.isArray(result?.requests) ? result.requests : [];
}

export async function acknowledgeNativeCompletedRequests(uid, requestIds) {
    const plugin = await getOfflineSyncPlugin();
    if (!plugin || !uid || !requestIds?.length) return false;
    await plugin.acknowledgeCompleted({ uid, requestIds });
    return true;
}

export async function acknowledgeNativeSyncedRequests(uid, requestIds) {
    const plugin = await getOfflineSyncPlugin();
    if (!plugin || !uid || !requestIds?.length || typeof plugin.acknowledgeSynced !== "function") return false;
    await plugin.acknowledgeSynced({ uid, requestIds: [...new Set(requestIds)] });
    return true;
}

export async function writeTextToClipboard(text) {
    const value = String(text ?? "");
    const { Capacitor } = await import("@capacitor/core");
    if (Capacitor.isNativePlatform()) {
        const { Clipboard } = await import("@capacitor/clipboard");
        await Clipboard.write({ string: value });
        return;
    }
    if (!globalThis.navigator?.clipboard?.writeText) {
        throw new Error("Die Zwischenablage wird von diesem Browser nicht unterstützt.");
    }
    await globalThis.navigator.clipboard.writeText(value);
}

export async function getNativePendingRequestIds(uid) {
    const plugin = await getOfflineSyncPlugin();
    if (!plugin || !uid) return [];
    const result = await plugin.getPendingRequestIds({ uid });
    return Array.isArray(result?.requestIds) ? result.requestIds : [];
}