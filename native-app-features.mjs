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
let nativeScreenCapturePlugin;

export async function getNativeGithubAuthPlugin() {
    const { Capacitor, registerPlugin } = await import('@capacitor/core');
    if (Capacitor.getPlatform() !== 'android') return null;
    nativeGithubAuthPlugin ||= registerPlugin('NativeGithubAuth');
    return nativeGithubAuthPlugin;
}

export async function getNativeScreenCaptureStream() {
    const { Capacitor, registerPlugin } = await import("@capacitor/core");
    if (Capacitor.getPlatform() !== "android") {
        throw new Error("Native Bildschirmfreigabe ist nur auf Android verfügbar.");
    }
    if (typeof HTMLCanvasElement === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function") {
        throw new Error("Die Android-WebView unterstützt keine lokale Videoübertragung für die Bildschirmfreigabe.");
    }
    nativeScreenCapturePlugin ||= registerPlugin("ScreenCapture");
    const plugin = nativeScreenCapturePlugin;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Die Bildschirmfreigabe konnte nicht vorbereitet werden.");
    const stream = canvas.captureStream(5);
    const track = stream.getVideoTracks()[0];
    if (!track) throw new Error("Die Bildschirmfreigabe konnte keine Videospur erstellen.");

    let frameInProgress = false;
    let listenersRemoved = false;
    let firstFrameTimeout;
    let resolveFirstFrame;
    let rejectFirstFrame;
    const firstFrame = new Promise((resolve, reject) => {
        resolveFirstFrame = resolve;
        rejectFirstFrame = reject;
    });
    const removeListeners = async () => {
        if (listenersRemoved) return;
        listenersRemoved = true;
        await Promise.all([frameListener?.remove(), stoppedListener?.remove(), errorListener?.remove()]);
    };
    const stopTrack = track.stop.bind(track);
    const frameListener = await plugin.addListener("frame", async frame => {
        if (frameInProgress || !frame?.jpegBase64 || !Number.isInteger(frame.width) || !Number.isInteger(frame.height)) return;
        frameInProgress = true;
        try {
            const binary = atob(frame.jpegBase64);
            const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
            const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
            if (track.readyState !== "ended") {
                if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
                    canvas.width = bitmap.width;
                    canvas.height = bitmap.height;
                }
                context.drawImage(bitmap, 0, 0);
                resolveFirstFrame();
            }
            bitmap.close();
        } catch (error) {
            rejectFirstFrame(new Error(`Bildschirmbild konnte nicht verarbeitet werden: ${error.message}`));
        } finally {
            frameInProgress = false;
        }
    });
    const stoppedListener = await plugin.addListener("stopped", () => {
        stopTrack();
        void removeListeners();
    });
    const errorListener = await plugin.addListener("error", error => {
        rejectFirstFrame(new Error(error?.message || "Android konnte den Bildschirm nicht erfassen."));
    });
    track.stop = () => {
        if (track.readyState === "ended") return;
        void plugin.stop().catch(error => {
            console.warn("Android-Bildschirmfreigabe konnte nicht beendet werden:", error);
        });
        stopTrack();
        void removeListeners();
    };

    try {
        await plugin.start();
        await Promise.race([firstFrame, new Promise((_, reject) => {
            firstFrameTimeout = globalThis.setTimeout(
                () => reject(new Error("Android hat kein Bildschirmbild bereitgestellt.")),
                12_000
            );
        })]);
        return stream;
    } catch (error) {
        track.stop();
        throw error;
    } finally {
        globalThis.clearTimeout(firstFrameTimeout);
    }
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
        const trustedAppHost = ['huette-dangstetten.vercel.app', 'masterx185.github.io'].includes(targetUrl.hostname);
        const trustedAppOrigin = baseUrl.protocol === 'capacitor:' && baseUrl.hostname === 'localhost' ||
            ['http:', 'https:'].includes(baseUrl.protocol) &&
            ['localhost', '127.0.0.1', '[::1]', 'huette-dangstetten.vercel.app', 'masterx185.github.io'].includes(baseUrl.hostname) &&
            (!['huette-dangstetten.vercel.app', 'masterx185.github.io'].includes(baseUrl.hostname) || !baseUrl.port);
        return trustedAppOrigin && targetUrl.protocol === 'https:' && trustedAppHost && !targetUrl.port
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

export function getFirebaseRefreshTokenForBackgroundSync(user) {
    if (typeof user?.refreshToken === "string" && user.refreshToken) return user.refreshToken;
    const serializedRefreshToken = user?.toJSON?.()?.stsTokenManager?.refreshToken;
    return typeof serializedRefreshToken === "string" ? serializedRefreshToken : "";
}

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
    const refreshToken = getFirebaseRefreshTokenForBackgroundSync(user);
    const apiKey = auth?.app?.options?.apiKey || user.auth?.app?.options?.apiKey;
    if (!refreshToken || !apiKey) {
        throw new Error("Firebase-Anmeldedaten konnten nicht für die Android-Hintergrundsynchronisierung gelesen werden.");
    }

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