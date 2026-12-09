const { applicationDefault, cert, initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const projectId = process.env.GCLOUD_PROJECT || 'huette-dangstetten-3a737';
const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
const credential = serviceAccountPath
    ? cert(JSON.parse(readFileSync(resolve(serviceAccountPath), 'utf8')))
    : applicationDefault();

initializeApp({ credential, projectId });

async function enableTotpMfa() {
    await getAuth().projectConfigManager().updateProjectConfig({
        multiFactorConfig: {
            providerConfigs: [{
                state: 'ENABLED',
                totpProviderConfig: {
                    adjacentIntervals: 5
                }
            }]
        }
    });

    console.log(`TOTP-Zwei-Faktor-Authentifizierung ist für ${projectId} aktiviert.`);
}

enableTotpMfa().catch(error => {
    console.error(`TOTP konnte nicht aktiviert werden: ${error.message}`);
    process.exitCode = 1;
});
