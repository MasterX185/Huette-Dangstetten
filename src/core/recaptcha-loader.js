export function createRecaptchaLoader({ windowRef, documentRef, scriptUrl }) {
    let loadPromise = null;

    return function loadRecaptcha() {
        const existingRecaptcha = windowRef.grecaptcha;
        if (existingRecaptcha?.ready && existingRecaptcha?.execute) {
            return Promise.resolve(existingRecaptcha);
        }
        if (loadPromise) return loadPromise;

        loadPromise = new Promise((resolve, reject) => {
            const script = documentRef.createElement('script');
            script.async = true;
            script.defer = true;
            script.src = scriptUrl;
            script.dataset.registrationRecaptcha = 'true';
            script.onload = () => {
                const recaptcha = windowRef.grecaptcha;
                if (recaptcha?.ready && recaptcha?.execute) resolve(recaptcha);
                else reject(new Error('Die CAPTCHA-Sicherheitsprüfung konnte nicht initialisiert werden.'));
            };
            script.onerror = () => reject(new Error('Die CAPTCHA-Sicherheitsprüfung konnte nicht geladen werden.'));
            documentRef.head.append(script);
        }).catch(error => {
            loadPromise = null;
            documentRef.querySelector('script[data-registration-recaptcha]')?.remove();
            throw error;
        });

        return loadPromise;
    };
}