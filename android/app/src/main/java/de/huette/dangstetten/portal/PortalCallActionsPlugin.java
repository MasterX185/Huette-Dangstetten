package de.huette.dangstetten.portal;

import android.content.Intent;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "PortalCallActions")
public class PortalCallActionsPlugin extends Plugin {
    @PluginMethod
    public void consumePendingCallAction(PluginCall call) {
        JSObject result = new JSObject();
        Intent intent = getActivity().getIntent();
        if (intent != null && "calls".equals(intent.getStringExtra("type"))) {
            String action = intent.getStringExtra("callAction");
            result.put("type", "calls");
            result.put("callAction", "answer".equals(action) || "decline".equals(action) ? action : "open");
            putIfPresent(result, "callId", intent.getStringExtra("callId"));
            putIfPresent(result, "roomId", intent.getStringExtra("roomId"));
            putIfPresent(result, "url", intent.getStringExtra("url"));
            intent.removeExtra("type");
            intent.removeExtra("callId");
            intent.removeExtra("roomId");
            intent.removeExtra("url");
            intent.removeExtra("callAction");
            intent.removeExtra("google.message_id");
        }
        call.resolve(result);
    }

    @PluginMethod
    public void dismissCallNotification(PluginCall call) {
        String callId = call.getString("callId", "");
        if (callId.trim().isEmpty()) {
            call.reject("Eine Anruf-ID wird benötigt.");
            return;
        }
        NotificationManagerCompat.from(getContext()).cancel(callId.hashCode());
        call.resolve();
    }

    private void putIfPresent(JSObject result, String key, String value) {
        if (value != null && !value.isEmpty()) result.put(key, value);
    }
}