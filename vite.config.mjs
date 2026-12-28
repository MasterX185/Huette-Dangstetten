import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const projectRoot = dirname(fileURLToPath(import.meta.url));
const packageMetadata = JSON.parse(await readFile(resolve(projectRoot, "package.json"), "utf8"));
const appVersion = process.env.HUETTENPORTAL_APP_VERSION || packageMetadata.version;

async function emitDirectory(context, sourceDirectory, outputDirectory, emittedFiles = []) {
    for (const entry of await readdir(sourceDirectory, { withFileTypes: true })) {
        const sourcePath = join(sourceDirectory, entry.name);
        const outputPath = join(outputDirectory, entry.name);
        if (entry.isDirectory()) {
            await emitDirectory(context, sourcePath, outputPath, emittedFiles);
            continue;
        }
        context.emitFile({
            type: "asset",
            fileName: outputPath.split(sep).join("/"),
            source: await readFile(sourcePath)
        });
        emittedFiles.push(outputPath.split(sep).join("/"));
    }
    return emittedFiles;
}

function staticPortalAssets() {
    return {
        name: "huettenportal-static-assets",
        apply: "build",
        async generateBundle(_options, bundle) {
            const staticFiles = await emitDirectory(this, resolve(projectRoot, "favicon_io"), "favicon_io");
            for (const filename of ["favicon.ico", "firebase-messaging-sw.js", "manifest.json", "registration-voucher.jpeg"]) {
                const source = await readFile(resolve(projectRoot, filename));
                this.emitFile({
                    type: "asset",
                    fileName: filename,
                    source: filename === "firebase-messaging-sw.js"
                        ? source.toString("utf8").replaceAll("__PORTAL_VERSION__", appVersion)
                        : source
                });
                staticFiles.push(filename);
            }
            const bundledFiles = Object.values(bundle)
                .filter(item => item.type === "chunk" || item.type === "asset")
                .map(item => item.fileName)
                .filter(filename => !/\.html?$/i.test(filename) && filename !== "firebase-messaging-sw.js");
            this.emitFile({
                type: "asset",
                fileName: "portal-shell-assets.json",
                source: JSON.stringify({
                    version: appVersion,
                    assets: [...new Set([...bundledFiles, ...staticFiles])]
                })
            });
        }
    };
}

export default defineConfig({
    base: "./",
    publicDir: false,
    define: {
        __HUETTENPORTAL_APP_VERSION__: JSON.stringify(appVersion)
    },
    plugins: [staticPortalAssets()],
    build: {
        outDir: "dist",
        emptyOutDir: true,
        rollupOptions: {
            input: {
                main: resolve(projectRoot, "index.html"),
                admin: resolve(projectRoot, "admin.html"),
                impressum: resolve(projectRoot, "impressum.html"),
                datenschutz: resolve(projectRoot, "datenschutz.html")
            }
        }
    }
});