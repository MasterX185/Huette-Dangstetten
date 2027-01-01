package de.huette.dangstetten.portal;

import android.content.Context;
import android.net.Uri;
import android.util.Log;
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
    private static final String TAG = "PortalOfflineSync";
    private static final String UNIQUE_WORK_NAME = "huettenportal-offline-sync";
    private static final int NETWORK_TIMEOUT_MS = 20000;
    private static final int MAX_AUTOMATIC_ATTEMPTS = 8;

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
            Log.i(TAG, "Worker started with " + tasks.length() + " queued task(s), attempt " + getRunAttemptCount());
            Set<String> pendingRequestIds = new HashSet<>();
            Set<String> completedRequestIds = new HashSet<>();
            Set<String> blockedRequestIds = new HashSet<>();
            Set<String> deferredRequestIds = new HashSet<>();
            for (int index = 0; index < tasks.length(); index++) {
                JSONObject task = tasks.getJSONObject(index);
                pendingRequestIds.add(task.optString("uid") + ":" + task.optString("requestId"));
            }
            Set<String> loadedCompletedUsers = new HashSet<>();
            for (int index = 0; index < tasks.length(); index++) {
                JSONObject task = tasks.getJSONObject(index);
                String uid = task.optString("uid");
                if (!loadedCompletedUsers.add(uid)) continue;
                JSONArray completed = OfflineSyncQueue.completedRequests(getApplicationContext(), uid);
                for (int completedIndex = 0; completedIndex < completed.length(); completedIndex++) {
                    JSONObject completedRequest = completed.optJSONObject(completedIndex);
                    if (completedRequest != null) {
                        completedRequestIds.add(uid + ":" + completedRequest.optString("requestId"));
                    }
                }
            }
            for (int index = 0; index < tasks.length(); index++) {
                JSONObject task = tasks.getJSONObject(index);
                if ("blocked".equals(task.optString("status"))) {
                    blockedRequestIds.add(task.optString("uid") + ":" + task.optString("requestId"));
                }
            }
            for (int index = 0; index < tasks.length(); index++) {
                JSONObject task = tasks.getJSONObject(index);
                String uid = task.optString("uid");
                if ("blocked".equals(task.optString("status"))) continue;
                String dependsOnRequestId = task.optString("dependsOnRequestId");
                String dependencyKey = uid + ":" + dependsOnRequestId;
                String taskKey = uid + ":" + task.optString("requestId");
                if (!dependsOnRequestId.isEmpty() && blockedRequestIds.contains(dependencyKey)) {
                    OfflineSyncQueue.markBlocked(getApplicationContext(), uid, task.getString("requestId"), 409);
                    blockedRequestIds.add(taskKey);
                    continue;
                }
                if (!dependsOnRequestId.isEmpty() && !completedRequestIds.contains(dependencyKey) &&
                    pendingRequestIds.contains(dependencyKey)) {
                    deferredRequestIds.add(taskKey);
                    continue;
                }
                try {
                    String accessToken = refreshAccessToken(task);
                    JSONObject requestBody = new JSONObject(task.getString("body"));
                    String endpoint = task.getString("endpoint");
                    HttpResult response = sendRequest(endpoint, accessToken, requestBody);
                    int responseCode = response.status;
                    if (responseCode >= 200 && responseCode < 300) {
                        JSONObject receipt;
                        try {
                            receipt = new JSONObject(response.body);
                        } catch (Exception error) {
                            receipt = new JSONObject();
                        }
                        if (!hasConfirmedOperation(endpoint, requestBody, receipt)) {
                            Log.w(TAG, "Worker receipt was incomplete for " + Uri.parse(endpoint).getPath() +
                                "; scheduling retry " + (getRunAttemptCount() + 1));
                            return Result.retry();
                        }
                        OfflineSyncQueue.complete(getApplicationContext(), uid, task.getString("requestId"), receipt);
                        completedRequestIds.add(uid + ":" + task.getString("requestId"));
                        Log.i(TAG, "Synced task through " + Uri.parse(endpoint).getPath());
                    } else if (responseCode == 408 || responseCode == 429 || responseCode >= 500) {
                        Log.w(TAG, "Temporary HTTP " + responseCode + " from " +
                            Uri.parse(endpoint).getPath() + "; scheduling retry " + (getRunAttemptCount() + 1));
                        return Result.retry();
                    } else {
                        OfflineSyncQueue.markBlocked(getApplicationContext(), uid, task.getString("requestId"), responseCode);
                        Log.e(TAG, "Task blocked after HTTP " + responseCode + " from " + Uri.parse(endpoint).getPath());
                        blockedRequestIds.add(taskKey);
                    }
                } catch (PermanentSyncException error) {
                    OfflineSyncQueue.markBlocked(getApplicationContext(), uid, task.getString("requestId"), error.statusCode);
                    Log.e(TAG, "Task blocked by a permanent HTTP " + error.statusCode + " response");
                    blockedRequestIds.add(taskKey);
                } catch (IOException error) {
                    Log.w(TAG, "Temporary " + error.getClass().getSimpleName() +
                        "; scheduling retry " + (getRunAttemptCount() + 1));
                    return Result.retry();
                }
            }
            for (int index = 0; index < tasks.length(); index++) {
                JSONObject task = tasks.getJSONObject(index);
                String uid = task.optString("uid");
                String taskKey = uid + ":" + task.optString("requestId");
                String dependencyKey = uid + ":" + task.optString("dependsOnRequestId");
                if (deferredRequestIds.contains(taskKey) && blockedRequestIds.contains(dependencyKey)) {
                    OfflineSyncQueue.markBlocked(getApplicationContext(), uid, task.getString("requestId"), 409);
                    blockedRequestIds.add(taskKey);
                    deferredRequestIds.remove(taskKey);
                }
            }
            if (!deferredRequestIds.isEmpty()) {
                Log.i(TAG, "Retrying " + deferredRequestIds.size() + " task(s) after their dependencies finish");
                return Result.retry();
            }
            Log.i(TAG, "Worker finished; completed " + completedRequestIds.size() + " task(s)");
            return Result.success();
        } catch (Exception error) {
            Log.e(TAG, "Worker failed with " + error.getClass().getSimpleName());
            return canRetryAutomatically() ? Result.retry() : Result.failure();
        }
    }

    private boolean canRetryAutomatically() {
        return getRunAttemptCount() + 1 < MAX_AUTOMATIC_ATTEMPTS;
    }

    private boolean hasConfirmedOperation(String endpoint, JSONObject requestBody, JSONObject receipt) {
        String requestId = requestBody.optString("requestId");
        if (!receipt.optBoolean("committed") || requestId.isEmpty() || !requestId.equals(receipt.optString("operationId")) ||
            !("committed".equals(receipt.optString("status")) || "duplicate".equals(receipt.optString("status"))) ||
            receipt.optString("committedAt").isEmpty()) return false;
        String path = Uri.parse(endpoint).getPath();
        if ("/database".equals(path)) {
            JSONArray persistedPaths = receipt.optJSONArray("persistedPaths");
            if (persistedPaths == null) return false;
            JSONArray writes = "write".equals(requestBody.optString("action"))
                ? new JSONArray().put(requestBody.optJSONObject("write"))
                : requestBody.optJSONArray("writes");
            if (writes == null) return false;
            for (int index = 0; index < writes.length(); index++) {
                JSONObject write = writes.optJSONObject(index);
                if (write == null || !containsPath(persistedPaths, write.optString("path"))) return false;
            }
            return true;
        }
        if ("/notify".equals(path)) return true;
        if ("/calendar-events".equals(path)) {
            return "committed".equals(receipt.optString("status")) &&
                ("delete".equals(requestBody.optString("action")) ? receipt.optBoolean("deleted") : receipt.optBoolean("synced"));
        }
        return false;
    }

    private boolean containsPath(JSONArray paths, String expected) {
        if (expected.isEmpty()) return false;
        for (int index = 0; index < paths.length(); index++) {
            if (expected.equals(paths.optString(index))) return true;
        }
        return false;
    }

    private String refreshAccessToken(JSONObject task) throws IOException, PermanentSyncException {
        String apiKey = task.optString("apiKey");
        String refreshToken;
        try {
            refreshToken = OfflineSyncQueue.getRefreshToken(
                getApplicationContext(),
                task.optString("uid"),
                task.optString("refreshToken")
            );
        } catch (Exception error) {
            throw new IOException("Firebase-Refresh-Token konnte nicht aus der Android-Queue gelesen werden.", error);
        }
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

    private HttpResult sendRequest(String endpoint, String accessToken, JSONObject requestBody) throws IOException, PermanentSyncException {
        Uri uri = Uri.parse(endpoint);
        if (!"https".equals(uri.getScheme()) || !"huettenportal-image-worker.j-s-schulze.workers.dev".equals(uri.getHost()) ||
            !("/database".equals(uri.getPath()) || "/notify".equals(uri.getPath()) || "/calendar-events".equals(uri.getPath()))) {
            throw new PermanentSyncException(400);
        }
        HttpResult response = request(endpoint, "application/json", requestBody.toString(), accessToken);
        return response;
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