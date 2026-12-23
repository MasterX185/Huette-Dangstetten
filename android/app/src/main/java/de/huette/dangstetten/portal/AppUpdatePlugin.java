package de.huette.dangstetten.portal;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.database.Cursor;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdatePlugin extends Plugin {
    private static final String PREFERENCES = "huettenportal_app_updates";
    private static final String DOWNLOAD_ID = "download_id";
    private static final String INSTALL_ID = "install_id";
    private boolean activityResumed;
    private boolean awaitingInstallPermissionReturn;

    private final BroadcastReceiver downloadReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (!DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) return;
            long completedId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
            if (completedId == preferences().getLong(DOWNLOAD_ID, -2)) {
                installDownloadedApk(completedId);
            }
        }
    };

    @Override
    public void load() {
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        ContextCompat.registerReceiver(getContext(), downloadReceiver, filter, ContextCompat.RECEIVER_EXPORTED);
        long downloadId = preferences().getLong(DOWNLOAD_ID, -1);
        if (downloadId > 0 && isDownloadSuccessful(downloadId)) installDownloadedApk(downloadId);
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String rawUrl = call.getString("url", "");
        Uri uri = Uri.parse(rawUrl);
        String path = uri.getPath();
        if (!"https".equals(uri.getScheme()) || !"github.com".equals(uri.getHost()) ||
            !AppUpdateDownloadUrl.isAllowedReleasePath(path) || uri.getUserInfo() != null || uri.getPort() != -1 ||
            uri.getQuery() != null || uri.getFragment() != null) {
            call.reject("Ungültiger HüttenPortal-Release-Download.");
            return;
        }

        DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        if (manager == null) {
            call.reject("Android kann den APK-Download nicht starten.");
            return;
        }

        try {
            DownloadManager.Request request = new DownloadManager.Request(uri)
                .setTitle("HüttenPortal-Update")
                .setDescription("Die neue Version wird heruntergeladen.")
                .setMimeType("application/vnd.android.package-archive")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setAllowedOverRoaming(false)
                .setDestinationInExternalFilesDir(getContext(), Environment.DIRECTORY_DOWNLOADS,
                    "huettenportal-update-" + System.currentTimeMillis() + ".apk");
            long downloadId = manager.enqueue(request);
            preferences().edit().putLong(DOWNLOAD_ID, downloadId).apply();
            JSObject result = new JSObject();
            result.put("downloadId", downloadId);
            call.resolve(result);
        } catch (RuntimeException error) {
            call.reject("Der APK-Download konnte nicht gestartet werden.", error);
        }
    }

    @PluginMethod
    public void getLatestRelease(PluginCall call) {
        new Thread(() -> {
            HttpURLConnection connection = null;
            try {
                URL url = new URL("https://api.github.com/repos/MasterX185/huette-dangstetten/releases/latest");
                connection = (HttpURLConnection) url.openConnection();
                connection.setRequestMethod("GET");
                connection.setConnectTimeout(12000);
                connection.setReadTimeout(12000);
                connection.setInstanceFollowRedirects(false);
                connection.setRequestProperty("Accept", "application/vnd.github+json");
                connection.setRequestProperty("User-Agent", "HuettenPortal-Android");

                int responseCode = connection.getResponseCode();
                if (responseCode != HttpURLConnection.HTTP_OK) {
                    throw new java.io.IOException("GitHub antwortete mit HTTP " + responseCode + ".");
                }

                StringBuilder responseBody = new StringBuilder();
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                    connection.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) responseBody.append(line);
                }

                JSONObject release = new JSONObject(responseBody.toString());
                JSObject result = new JSObject();
                result.put("version", release.optString("tag_name", ""));
                result.put("installedVersion", getContext().getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0).versionName);
                result.put("draft", release.optBoolean("draft", false));
                result.put("prerelease", release.optBoolean("prerelease", false));
                result.put("releaseUrl", "https://github.com/MasterX185/huette-dangstetten/releases/latest");

                String downloadUrl = findReleaseApk(release.optJSONArray("assets"));
                if (downloadUrl == null) {
                    result.put("downloadUrl", JSONObject.NULL);
                    result.put("assetName", JSONObject.NULL);
                } else {
                    result.put("downloadUrl", downloadUrl);
                    result.put("assetName", "HuettenPortal.apk");
                }
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Die veröffentlichte Android-Version konnte nicht geprüft werden.", error);
            } finally {
                if (connection != null) connection.disconnect();
            }
        }).start();
    }

    private String findReleaseApk(JSONArray assets) {
        if (assets == null) return null;
        for (int index = 0; index < assets.length(); index++) {
            JSONObject asset = assets.optJSONObject(index);
            if (asset == null) continue;
            String name = asset.optString("name", "");
            if (!"huettenportal.apk".equalsIgnoreCase(name) && !"huttenportal.apk".equalsIgnoreCase(name)) continue;
            if (!"uploaded".equals(asset.optString("state", "uploaded"))) continue;

            String rawUrl = asset.optString("browser_download_url", "");
            Uri uri = Uri.parse(rawUrl);
            if ("https".equals(uri.getScheme()) && "github.com".equals(uri.getHost()) &&
                uri.getUserInfo() == null && uri.getPort() == -1 && uri.getQuery() == null && uri.getFragment() == null &&
                AppUpdateDownloadUrl.isAllowedReleasePath(uri.getPath())) return rawUrl;
        }
        return null;
    }

    @Override
    protected void handleOnResume() {
        activityResumed = true;
        long installId = preferences().getLong(INSTALL_ID, -1);
        if (installId > 0) {
            if (awaitingInstallPermissionReturn) {
                awaitingInstallPermissionReturn = false;
                if (canInstallPackages()) installDownloadedApk(installId);
            } else {
                installDownloadedApk(installId);
            }
        } else {
            long downloadId = preferences().getLong(DOWNLOAD_ID, -1);
            if (downloadId > 0 && isDownloadSuccessful(downloadId)) installDownloadedApk(downloadId);
        }
    }

    @Override
    protected void handleOnPause() {
        activityResumed = false;
    }

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
    }

    private boolean canInstallPackages() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
            getContext().getPackageManager().canRequestPackageInstalls();
    }

    private boolean isDownloadSuccessful(long downloadId) {
        DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        if (manager == null) return false;
        try (Cursor cursor = manager.query(new DownloadManager.Query().setFilterById(downloadId))) {
            return cursor != null && cursor.moveToFirst() &&
                cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL;
        } catch (RuntimeException error) {
            return false;
        }
    }

    private void installDownloadedApk(long downloadId) {
        if (!isDownloadSuccessful(downloadId)) return;
        if (!activityResumed || getActivity() == null) {
            preferences().edit().putLong(INSTALL_ID, downloadId).apply();
            return;
        }
        if (!canInstallPackages()) {
            preferences().edit().putLong(INSTALL_ID, downloadId).apply();
            awaitingInstallPermissionReturn = true;
            Intent settingsIntent = new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName()));
            settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(settingsIntent);
            return;
        }

        DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        Uri apkUri = manager == null ? null : manager.getUriForDownloadedFile(downloadId);
        if (apkUri == null) return;
        preferences().edit().remove(INSTALL_ID).remove(DOWNLOAD_ID).apply();
        Intent installerIntent = new Intent(Intent.ACTION_VIEW);
        installerIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
        installerIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        getActivity().startActivity(installerIntent);
    }
}