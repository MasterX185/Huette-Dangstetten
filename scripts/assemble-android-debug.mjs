import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const windows = process.platform === 'win32';
const root = resolve('.');
const firebaseConfig = resolve(root, 'android/app/google-services.json');
const hasDebugFirebaseApp = existsSync(firebaseConfig) &&
    JSON.parse(readFileSync(firebaseConfig, 'utf8')).client?.some(client =>
        client.client_info?.android_client_info?.package_name === 'de.huette.dangstetten.portal.debug'
    );
const run = (command, args, options = {}) => {
    const result = spawnSync(command, args, {
        cwd: root,
        stdio: 'inherit',
        shell: windows,
        ...options
    });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
};

try {
    const buildEnvironment = { ...process.env };
    if (!hasDebugFirebaseApp) buildEnvironment.VITE_DISABLE_NATIVE_PUSH = 'true';
    run('npm', ['run', 'build'], { env: buildEnvironment });
    run('npx', ['cap', 'sync', 'android']);
    run(windows ? 'gradlew.bat' : './gradlew', ['assembleDebug'], {
        cwd: resolve(root, 'android')
    });
} catch (error) {
    console.error(`Android-Debug-Build konnte nicht abgeschlossen werden: ${error.message}`);
    process.exitCode = 1;
}
