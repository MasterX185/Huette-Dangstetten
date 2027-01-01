package de.huette.dangstetten.portal;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class OfflineSyncQueue {
    private static final String PREFERENCES = "huettenportal_offline_sync";
    private static final String STATE_KEY = "encrypted_state";
    private static final String KEY_ALIAS = "huettenportal_offline_sync_v1";
    private static final int MAX_PENDING_TASKS = 250;
    private static final int MAX_STATE_BYTES = 5 * 1024 * 1024;

    private OfflineSyncQueue() {}

    static synchronized void enqueue(Context context, JSONObject task) throws Exception {
        JSONObject state = readState(context);
        JSONArray tasks = state.optJSONArray("tasks");
        if (tasks == null) tasks = new JSONArray();
        String uid = task.getString("uid");
        String requestId = task.getString("requestId");
        boolean replaced = false;
        for (int index = 0; index < tasks.length(); index++) {
            JSONObject existing = tasks.getJSONObject(index);
            if (!uid.equals(existing.optString("uid")) || !requestId.equals(existing.optString("requestId"))) continue;
            existing.put("refreshToken", task.getString("refreshToken"));
            existing.put("apiKey", task.getString("apiKey"));
            existing.put("status", "pending");
            if (task.has("dependsOnRequestId")) existing.put("dependsOnRequestId", task.getString("dependsOnRequestId"));
            else existing.remove("dependsOnRequestId");
            existing.remove("lastStatus");
            tasks.put(index, existing);
            replaced = true;
            break;
        }
        if (!replaced) {
            if (tasks.length() >= MAX_PENDING_TASKS) throw new IllegalStateException("Die Android-Hintergrundqueue ist voll.");
            tasks.put(task);
        }
        state.put("tasks", tasks);
        writeState(context, state);
    }

    static synchronized JSONArray pendingTasks(Context context) throws Exception {
        JSONArray tasks = readState(context).optJSONArray("tasks");
        return tasks == null ? new JSONArray() : tasks;
    }

    static synchronized JSONArray pendingRequestIds(Context context, String uid) throws Exception {
        JSONArray result = new JSONArray();
        JSONObject state = readState(context);
        JSONArray tasks = state.optJSONArray("tasks");
        if (tasks == null) tasks = new JSONArray();
        for (int index = 0; index < tasks.length(); index++) {
            JSONObject task = tasks.getJSONObject(index);
            if (uid.equals(task.optString("uid")) && !"blocked".equals(task.optString("status"))) {
                result.put(task.optString("requestId"));
            }
        }
        JSONArray completed = state.optJSONArray("completed");
        if (completed != null) {
            for (int index = 0; index < completed.length(); index++) {
                JSONObject item = completed.getJSONObject(index);
                if (uid.equals(item.optString("uid"))) result.put(item.optString("requestId"));
            }
        }
        return result;
    }

    static synchronized JSONArray completedRequests(Context context, String uid) throws Exception {
        JSONArray completed = readState(context).optJSONArray("completed");
        JSONArray result = new JSONArray();
        if (completed == null) return result;
        for (int index = 0; index < completed.length(); index++) {
            JSONObject item = completed.getJSONObject(index);
            if (uid.equals(item.optString("uid"))) result.put(item);
        }
        return result;
    }

    static synchronized void acknowledgeCompleted(Context context, String uid, JSONArray requestIds) throws Exception {
        JSONObject state = readState(context);
        JSONArray completed = state.optJSONArray("completed");
        JSONArray remaining = new JSONArray();
        if (completed == null) completed = new JSONArray();
        for (int index = 0; index < completed.length(); index++) {
            JSONObject item = completed.getJSONObject(index);
            boolean acknowledged = false;
            for (int requestIndex = 0; requestIndex < requestIds.length(); requestIndex++) {
                if (item.optString("requestId").equals(requestIds.optString(requestIndex))) {
                    acknowledged = true;
                    break;
                }
            }
            if (!uid.equals(item.optString("uid")) || !acknowledged) remaining.put(item);
        }
        state.put("completed", remaining);
        writeState(context, state);
    }

    static synchronized void acknowledgeSynced(Context context, String uid, JSONArray requestIds) throws Exception {
        JSONObject state = readState(context);
        JSONArray tasks = state.optJSONArray("tasks");
        JSONArray remainingTasks = new JSONArray();
        if (tasks != null) {
            for (int index = 0; index < tasks.length(); index++) {
                JSONObject task = tasks.getJSONObject(index);
                if (!uid.equals(task.optString("uid")) || !containsRequestId(requestIds, task.optString("requestId"))) {
                    remainingTasks.put(task);
                }
            }
        }
        JSONArray completed = state.optJSONArray("completed");
        JSONArray remainingCompleted = new JSONArray();
        if (completed != null) {
            for (int index = 0; index < completed.length(); index++) {
                JSONObject item = completed.getJSONObject(index);
                if (!uid.equals(item.optString("uid")) || !containsRequestId(requestIds, item.optString("requestId"))) {
                    remainingCompleted.put(item);
                }
            }
        }
        state.put("tasks", remainingTasks);
        state.put("completed", remainingCompleted);
        writeState(context, state);
    }

    private static boolean containsRequestId(JSONArray requestIds, String requestId) {
        if (requestIds == null || requestId.isEmpty()) return false;
        for (int index = 0; index < requestIds.length(); index++) {
            if (requestId.equals(requestIds.optString(index))) return true;
        }
        return false;
    }

    static synchronized void updateRefreshToken(Context context, String uid, String refreshToken) throws Exception {
        JSONObject state = readState(context);
        JSONArray tasks = state.optJSONArray("tasks");
        if (tasks == null) return;
        for (int index = 0; index < tasks.length(); index++) {
            JSONObject task = tasks.getJSONObject(index);
            if (uid.equals(task.optString("uid"))) {
                task.put("refreshToken", refreshToken);
                tasks.put(index, task);
            }
        }
        state.put("tasks", tasks);
        writeState(context, state);
    }

    static synchronized String getRefreshToken(Context context, String uid, String fallback) throws Exception {
        JSONArray tasks = readState(context).optJSONArray("tasks");
        if (tasks == null) return fallback;
        for (int index = 0; index < tasks.length(); index++) {
            JSONObject task = tasks.getJSONObject(index);
            if (uid.equals(task.optString("uid")) && !task.optString("refreshToken").isEmpty()) {
                return task.getString("refreshToken");
            }
        }
        return fallback;
    }

    static synchronized void complete(Context context, String uid, String requestId, JSONObject receipt) throws Exception {
        JSONObject state = readState(context);
        JSONArray tasks = state.optJSONArray("tasks");
        JSONArray remaining = new JSONArray();
        if (tasks != null) {
            for (int index = 0; index < tasks.length(); index++) {
                JSONObject task = tasks.getJSONObject(index);
                if (!uid.equals(task.optString("uid")) || !requestId.equals(task.optString("requestId"))) remaining.put(task);
            }
        }
        JSONArray completed = state.optJSONArray("completed");
        if (completed == null) completed = new JSONArray();
        JSONObject completion = new JSONObject()
            .put("uid", uid)
            .put("requestId", requestId)
            .put("committed", receipt.optBoolean("committed"))
            .put("operationId", receipt.optString("operationId"))
            .put("status", receipt.optString("status"))
            .put("committedAt", receipt.optString("committedAt"));
        JSONArray persistedPaths = receipt.optJSONArray("persistedPaths");
        if (persistedPaths != null) completion.put("persistedPaths", persistedPaths);
        if (receipt.has("synced")) completion.put("synced", receipt.optBoolean("synced"));
        if (receipt.has("deleted")) completion.put("deleted", receipt.optBoolean("deleted"));
        completed.put(completion);
        while (completed.length() > 500) completed.remove(0);
        state.put("tasks", remaining);
        state.put("completed", completed);
        writeState(context, state);
    }

    static synchronized void markBlocked(Context context, String uid, String requestId, int status) throws Exception {
        JSONObject state = readState(context);
        JSONArray tasks = state.optJSONArray("tasks");
        if (tasks == null) return;
        for (int index = 0; index < tasks.length(); index++) {
            JSONObject task = tasks.getJSONObject(index);
            if (uid.equals(task.optString("uid")) && requestId.equals(task.optString("requestId"))) {
                task.put("status", "blocked");
                task.put("lastStatus", status);
                tasks.put(index, task);
                state.put("tasks", tasks);
                writeState(context, state);
                return;
            }
        }
    }

    private static JSONObject readState(Context context) throws Exception {
        String stored = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).getString(STATE_KEY, null);
        if (stored == null) return new JSONObject().put("tasks", new JSONArray()).put("completed", new JSONArray());
        JSONObject encrypted = new JSONObject(stored);
        byte[] iv = Base64.decode(encrypted.getString("iv"), Base64.NO_WRAP);
        byte[] ciphertext = Base64.decode(encrypted.getString("data"), Base64.NO_WRAP);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, getEncryptionKey(), new GCMParameterSpec(128, iv));
        byte[] plaintext = cipher.doFinal(ciphertext);
        return new JSONObject(new String(plaintext, StandardCharsets.UTF_8));
    }

    private static void writeState(Context context, JSONObject state) throws Exception {
        byte[] plaintext = state.toString().getBytes(StandardCharsets.UTF_8);
        if (plaintext.length > MAX_STATE_BYTES) throw new IllegalStateException("Die Android-Hintergrundqueue überschreitet die Speichergrenze.");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, getEncryptionKey());
        byte[] ciphertext = cipher.doFinal(plaintext);
        JSONObject encrypted = new JSONObject()
            .put("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
            .put("data", Base64.encodeToString(ciphertext, Base64.NO_WRAP));
        SharedPreferences preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
        if (!preferences.edit().putString(STATE_KEY, encrypted.toString()).commit()) {
            throw new IllegalStateException("Die verschlüsselte Android-Hintergrundqueue konnte nicht gespeichert werden.");
        }
    }

    private static SecretKey getEncryptionKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (!keyStore.containsAlias(KEY_ALIAS)) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build());
            generator.generateKey();
        }
        return (SecretKey) keyStore.getKey(KEY_ALIAS, null);
    }
}