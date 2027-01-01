package de.huette.dangstetten.portal;

import android.net.Uri;
import android.util.Log;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "OfflineSync")
public class OfflineSyncPlugin extends Plugin {
    private static final String TAG = "PortalOfflineSync";

    @Override
    public void load() {
        OfflineSyncWorker.enqueue(getContext());
    }

    @PluginMethod
    public void enqueueRequest(PluginCall call) {
        try {
            String uid = call.getString("uid", "");
            String requestId = call.getString("requestId", "");
            String endpoint = call.getString("endpoint", "");
            String dependsOnRequestId = call.getString("dependsOnRequestId", "");
            String refreshToken = call.getString("refreshToken", "");
            String apiKey = call.getString("apiKey", "");
            JSObject body = call.getObject("body");
            if (uid.isEmpty() || !requestId.matches("[0-9a-fA-F-]{36}") || refreshToken.isEmpty() || apiKey.isEmpty() || body == null ||
                !requestId.equals(body.optString("requestId")) || !isAllowedEndpoint(endpoint)) {
                call.reject("Ungültiger Offline-Auftrag für die Android-Hintergrundqueue.");
                return;
            }
            JSONObject task = new JSONObject()
                .put("uid", uid)
                .put("requestId", requestId)
                .put("endpoint", endpoint)
                .put("body", body.toString())
                .put("refreshToken", refreshToken)
                .put("apiKey", apiKey)
                .put("status", "pending");
            if (!dependsOnRequestId.isEmpty()) {
                if (!dependsOnRequestId.matches("[0-9a-fA-F-]{36}")) {
                    call.reject("Ungültige Abhängigkeit für den Android-Hintergrundauftrag.");
                    return;
                }
                task.put("dependsOnRequestId", dependsOnRequestId);
            }
            OfflineSyncQueue.enqueue(getContext(), task);
            OfflineSyncWorker.enqueue(getContext());
            Log.i(TAG, "Enqueued offline task for " + Uri.parse(endpoint).getPath());
            call.resolve();
        } catch (Exception error) {
            call.reject("Offline-Auftrag konnte nicht sicher gespeichert werden.", error);
        }
    }

    @PluginMethod
    public void getPendingRequestIds(PluginCall call) {
        try {
            String uid = call.getString("uid", "");
            JSONArray requestIds = OfflineSyncQueue.pendingRequestIds(getContext(), uid);
            JSObject result = new JSObject();
            result.put("requestIds", new JSArray(requestIds.toString()));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Android-Queue konnte nicht gelesen werden.", error);
        }
    }

    @PluginMethod
    public void getCompletedRequests(PluginCall call) {
        try {
            String uid = call.getString("uid", "");
            JSONArray requests = OfflineSyncQueue.completedRequests(getContext(), uid);
            JSObject result = new JSObject();
            result.put("requests", new JSArray(requests.toString()));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Abgeschlossene Android-Aufträge konnten nicht gelesen werden.", error);
        }
    }

    @PluginMethod
    public void acknowledgeCompleted(PluginCall call) {
        try {
            String uid = call.getString("uid", "");
            JSArray requestIds = call.getArray("requestIds");
            if (requestIds == null) requestIds = new JSArray();
            OfflineSyncQueue.acknowledgeCompleted(getContext(), uid, requestIds);
            call.resolve();
        } catch (Exception error) {
            call.reject("Abgeschlossene Android-Aufträge konnten nicht bestätigt werden.", error);
        }
    }

    @PluginMethod
    public void acknowledgeSynced(PluginCall call) {
        try {
            String uid = call.getString("uid", "");
            FirebaseUser currentUser = FirebaseAuth.getInstance().getCurrentUser();
            if (currentUser == null || !uid.equals(currentUser.getUid())) {
                call.reject("Nur das aktuell angemeldete Konto darf seine synchronisierten Aufträge entfernen.");
                return;
            }
            JSArray requestIds = call.getArray("requestIds");
            if (requestIds == null) requestIds = new JSArray();
            OfflineSyncQueue.acknowledgeSynced(getContext(), uid, new JSONArray(requestIds.toString()));
            call.resolve();
        } catch (Exception error) {
            call.reject("Bestätigte Android-Aufträge konnten nicht entfernt werden.", error);
        }
    }

    private boolean isAllowedEndpoint(String endpoint) {
        Uri uri = Uri.parse(endpoint);
        return "https".equals(uri.getScheme()) &&
            "huettenportal-image-worker.j-s-schulze.workers.dev".equals(uri.getHost()) &&
            ("/database".equals(uri.getPath()) || "/notify".equals(uri.getPath()) || "/calendar-events".equals(uri.getPath())) &&
            uri.getUserInfo() == null && uri.getPort() == -1 && uri.getQuery() == null && uri.getFragment() == null;
    }
}