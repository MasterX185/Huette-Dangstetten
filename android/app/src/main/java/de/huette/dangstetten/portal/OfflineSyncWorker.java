package de.huette.dangstetten.portal;

import android.content.Context;
import android.net.Uri;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;

public class OfflineSyncWorker extends Worker {
    private static final String UNIQUE_WORK_NAME = "huettenportal-offline-sync";
    private static final int NETWORK_TIMEOUT_MS = 20000;

    public OfflineSyncWorker(@NonNull Context context, @NonNull WorkerParameters parameters) {
        super(context, parameters);
    }

    public static void enqueue(Context context) {
        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(OfflineSyncWorker.class)
            .setConstraints(constraints)
            .build();
        WorkManager.getInstance(context).beginUniqueWork(
            UNIQUE_WORK_NAME,
            ExistingWorkPolicy.APPEND_OR_REPLACE,
            request
        ).enqueue();
    }

    @NonNull
    @Override
    public Result doWork() {
        try {
            JSONArray tasks = OfflineSyncQueue.pendingTasks(getApplicationContext());
            Set<String> blockedUsers = new HashSet<>();
            for (int index = 0; index < tasks.length(); index++) {
                JSONObject task = tasks.getJSONObject(index);
                if ("blocked".equals(task.optString("status"))) blockedUsers.add(task.optString("uid"));
            }
            for (int index = 0; index < tasks.length(); index++) {
                JSONObject task = tasks.getJSONObject(index);
                String uid = task.optString("uid");
                if ("blocked".equals(task.optString("status")) || blockedUsers.contains(uid)) continue;
                try {
                    String accessToken = refreshAccessToken(task);
                    JSONObject requestBody = new JSONObject(task.getString("body"));
                    int responseCode = sendRequest(task.getString("endpoint"), accessToken, requestBody);
                    if (responseCode >= 200 && responseCode < 300) {
                        OfflineSyncQueue.complete(getApplicationContext(), uid, task.getString("requestId"));
                    } else if (responseCode == 408 || responseCode == 429 || responseCode >= 500) {
                        return Result.retry();
                    } else {
                        OfflineSyncQueue.markBlocked(getApplicationContext(), uid, task.getString("requestId"), responseCode);
                        blockedUsers.add(uid);
                    }
                } catch (PermanentSyncException error) {
                    OfflineSyncQueue.markBlocked(getApplicationContext(), uid, task.getString("requestId"), error.statusCode);
                    blockedUsers.add(uid);
                } catch (IOException error) {
                    return Result.retry();
                }
            }
            return Result.success();
        } catch (Exception error) {
            return Result.retry();
        }
    }

    private String refreshAccessToken(JSONObject task) throws IOException, PermanentSyncException {
        String apiKey = task.optString("apiKey");
        String refreshToken = task.optString("refreshToken");
        if (apiKey.isEmpty() || refreshToken.isEmpty()) throw new PermanentSyncException(401);
        String requestUrl = "https://securetoken.googleapis.com/v1/token?key=" + Uri.encode(apiKey);
        String body = "grant_type=refresh_token&refresh_token=" + URLEncoder.encode(refreshToken, StandardCharsets.UTF_8);
        HttpResult response = request(requestUrl, "application/x-www-form-urlencoded", body, null);
        if (response.status < 200 || response.status >= 300) {
            if (response.status == 408 || response.status == 429 || response.status >= 500) {
                throw new IOException("Firebase-Token konnte vorübergehend nicht erneuert werden.");
            }
            throw new PermanentSyncException(response.status);
        }
        JSONObject tokenResponse;
        try {
            tokenResponse = new JSONObject(response.body);
        } catch (Exception error) {
            throw new IOException("Firebase-Tokenantwort ist ungültig.", error);
        }
        String idToken = tokenResponse.optString("id_token");
        String newRefreshToken = tokenResponse.optString("refresh_token", refreshToken);
        if (idToken.isEmpty()) throw new IOException("Firebase hat kein Zugriffstoken geliefert.");
        try {
            OfflineSyncQueue.updateRefreshToken(getApplicationContext(), task.optString("uid"), newRefreshToken);
        } catch (Exception error) {
            throw new IOException("Firebase-Refresh-Token konnte nicht lokal aktualisiert werden.", error);
        }
        return idToken;
    }

    private int sendRequest(String endpoint, String accessToken, JSONObject requestBody) throws IOException, PermanentSyncException {
        Uri uri = Uri.parse(endpoint);
        if (!"https".equals(uri.getScheme()) || !"huettenportal-image-worker.j-s-schulze.workers.dev".equals(uri.getHost()) ||
            !("/database".equals(uri.getPath()) || "/notify".equals(uri.getPath()) || "/calendar-events".equals(uri.getPath()))) {
            throw new PermanentSyncException(400);
        }
        HttpResult response = request(endpoint, "application/json", requestBody.toString(), accessToken);
        return response.status;
    }

    private HttpResult request(String endpoint, String contentType, String body, String accessToken) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(endpoint).openConnection();
        connection.setRequestMethod("POST");
        connection.setConnectTimeout(NETWORK_TIMEOUT_MS);
        connection.setReadTimeout(NETWORK_TIMEOUT_MS);
        connection.setDoOutput(true);
        connection.setRequestProperty("Content-Type", contentType);
        if (accessToken != null) connection.setRequestProperty("Authorization", "Bearer " + accessToken);
        byte[] requestBytes = body.getBytes(StandardCharsets.UTF_8);
        connection.setFixedLengthStreamingMode(requestBytes.length);
        try (OutputStream output = connection.getOutputStream()) {
            output.write(requestBytes);
        }
        int status = connection.getResponseCode();
        InputStream input = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
        String responseBody = input == null ? "" : new String(readAll(input), StandardCharsets.UTF_8);
        connection.disconnect();
        return new HttpResult(status, responseBody);
    }

    private byte[] readAll(InputStream input) throws IOException {
        try (InputStream stream = input; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = stream.read(buffer)) != -1) output.write(buffer, 0, count);
            return output.toByteArray();
        }
    }

    private static class HttpResult {
        final int status;
        final String body;

        HttpResult(int status, String body) {
            this.status = status;
            this.body = body;
        }
    }

    private static class PermanentSyncException extends Exception {
        final int statusCode;

        PermanentSyncException(int statusCode) {
            this.statusCode = statusCode;
        }
    }
}