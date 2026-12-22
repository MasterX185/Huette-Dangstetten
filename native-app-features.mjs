export function mergePushToken(existingTokens, token, maxTokens = 10) {
    if (typeof token !== 'string' || !token.trim()) return Array.isArray(existingTokens) ? existingTokens.slice(0, maxTokens) : [];
    const tokens = Array.isArray(existingTokens) ? existingTokens : [];
    return [token, ...tokens.filter(value => typeof value === 'string' && value !== token)].slice(0, maxTokens);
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
        return supportedProtocol && sameOrigin && !targetUrl.username && !targetUrl.password
            ? targetUrl.href
            : null;
    } catch {
        return null;
    }
}

export async function registerNativePushNotifications(plugin, handlers = {}, { requestPermission = true } = {}) {
    let permission = await plugin.checkPermissions();
    if (permission?.receive !== 'granted' && requestPermission) {
        permission = await plugin.requestPermissions();
    }
    if (permission?.receive !== 'granted') {
        throw new Error('Push-Berechtigung wurde nicht erteilt.');
    }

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