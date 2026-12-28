export const PUSH_INSTALLATION_ID_STORAGE_KEY = 'huettenportal-push-installation-id';

const INSTALLATION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PUSH_DEVICE_PLATFORMS = new Set(['android', 'ios', 'web', 'unknown']);
const PUSH_PERMISSION_STATES = new Set(['granted', 'denied', 'prompt', 'unsupported', 'unknown']);

function createUuid(cryptoApi) {
    if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();
    if (typeof cryptoApi?.getRandomValues !== 'function') {
        throw new Error('Für die Gerätekennung ist eine sichere Zufallsquelle erforderlich.');
    }
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function getOrCreatePushInstallationId(storage, cryptoApi) {
    let targetStorage = storage;
    let secureCrypto = cryptoApi;
    try {
        targetStorage ||= globalThis.localStorage;
        secureCrypto ||= globalThis.crypto;
        const existing = targetStorage?.getItem(PUSH_INSTALLATION_ID_STORAGE_KEY);
        if (typeof existing === 'string' && INSTALLATION_ID_PATTERN.test(existing)) return existing;
        const installationId = createUuid(secureCrypto);
        targetStorage?.setItem(PUSH_INSTALLATION_ID_STORAGE_KEY, installationId);
        if (!targetStorage) throw new Error('Lokaler Gerätespeicher ist nicht verfügbar.');
        return installationId;
    } catch (error) {
        throw new Error(`Stabile Gerätekennung konnte nicht gespeichert werden: ${error?.message || 'Speicher nicht verfügbar'}`);
    }
}

export function createPushDeviceRecord({
    existing = null,
    installationId,
    platform = 'unknown',
    token = '',
    permissionState = 'unknown',
    enabled,
    now = new Date().toISOString(),
    appVersion = ''
}) {
    if (typeof installationId !== 'string' || !INSTALLATION_ID_PATTERN.test(installationId) ||
        !PUSH_DEVICE_PLATFORMS.has(platform) || !PUSH_PERMISSION_STATES.has(permissionState) ||
        typeof token !== 'string' || token.length > 4096 || typeof now !== 'string' || !Number.isFinite(Date.parse(now)) ||
        (typeof appVersion !== 'string' || appVersion.length > 32)) {
        throw new TypeError('Push-Geräteinformationen sind ungültig.');
    }
    if (existing?.installationId && existing.installationId !== installationId) {
        throw new TypeError('Push-Geräteinformationen gehören zu einer anderen Installation.');
    }

    const registered = Boolean(token && permissionState === 'granted');
    return {
        installationId,
        platform,
        token,
        permissionState,
        enabled: typeof enabled === 'boolean' ? enabled : existing?.enabled === true,
        registered,
        createdAt: existing?.createdAt || now,
        lastSeenAt: now,
        lastRegisteredAt: registered ? now : (existing?.lastRegisteredAt || null),
        ...(appVersion ? { appVersion } : {})
    };
}

export function getCurrentPushDeviceStatus(device) {
    const permissionGranted = device?.permissionState === 'granted';
    const optedIn = device?.enabled === true;
    const registered = device?.registered === true && typeof device?.token === 'string' && device.token.length > 0;
    return {
        permissionGranted,
        optedIn,
        registered,
        active: permissionGranted && optedIn && registered
    };
}

export function getPushOptInPromptAction(choice, deviceStatus, permissionState) {
    if (choice !== 'pending') return 'none';
    if (deviceStatus?.active) return 'enabled';
    if (permissionState === 'granted') return 'permission-granted';
    if (permissionState === 'unsupported') return 'dismissed';
    return 'prompt';
}