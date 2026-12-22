package de.huette.dangstetten.portal;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class AppUpdateDownloadUrlTest {
    @Test
    public void acceptsVersionedReleaseApkPath() {
        assertTrue(AppUpdateDownloadUrl.isAllowedReleasePath(
            "/MasterX185/Huette-Dangstetten/releases/download/v6.2.6/HuettenPortal.apk"));
    }

    @Test
    public void acceptsStableLatestApkPath() {
        assertTrue(AppUpdateDownloadUrl.isAllowedReleasePath(
            "/MasterX185/Huette-Dangstetten/releases/latest/download/HuettenPortal.apk"));
    }

    @Test
    public void rejectsOtherLatestReleaseFiles() {
        assertFalse(AppUpdateDownloadUrl.isAllowedReleasePath(
            "/MasterX185/Huette-Dangstetten/releases/latest/download/other.apk"));
        assertFalse(AppUpdateDownloadUrl.isAllowedReleasePath(
            "/other-owner/other-repository/releases/latest/download/HuettenPortal.apk"));
    }
}