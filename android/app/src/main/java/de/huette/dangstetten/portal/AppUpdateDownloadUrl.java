package de.huette.dangstetten.portal;

import java.util.Locale;

final class AppUpdateDownloadUrl {
    private AppUpdateDownloadUrl() {}

    static boolean isAllowedReleasePath(String path) {
        if (path == null) return false;
        String normalizedPath = path.toLowerCase(Locale.ROOT);
        return normalizedPath.equals("/masterx185/huette-dangstetten/releases/latest/download/huettenportal.apk") ||
            (normalizedPath.startsWith("/masterx185/huette-dangstetten/releases/download/") &&
                normalizedPath.endsWith(".apk"));
    }
}