export async function openInAppBrowser(url, {
    isNativePlatform = () => false,
    loadBrowser = () => import('@capacitor/browser')
} = {}) {
    if (!isNativePlatform()) return false;
    const { Browser } = await loadBrowser();
    await Browser.open({ url, presentationStyle: 'fullscreen' });
    return true;
}

export function createSocialLinkClickHandler({ isNativePlatform, openUrl, onError = error => console.warn('Social-Link konnte nicht im App-Browser geöffnet werden:', error) }) {
    if (typeof isNativePlatform !== 'function' || typeof openUrl !== 'function' || typeof onError !== 'function') {
        throw new TypeError('Social-Links benötigen Plattform- und Browserfunktionen.');
    }
    return event => {
        const link = event.target?.closest?.('a[data-social-link]');
        if (!link || !isNativePlatform()) return;
        event.preventDefault();
        Promise.resolve(openUrl(link.href)).catch(error => {
            onError(link.href, error);
        });
    };
}