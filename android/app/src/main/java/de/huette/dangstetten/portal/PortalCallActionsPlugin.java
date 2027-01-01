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
    public void consumePendingNotificationAction(PluginCall call) {
        JSObject result = new JSObject();
        Intent intent = getActivity().getIntent();
        if (intent != null) {
            String type = intent.getStringExtra("type");
            if (type != null && !type.isEmpty()) {
                String action = intent.getStringExtra("notificationAction");
                if (action == null || action.isEmpty()) action = intent.getStringExtra("callAction");
                result.put("type", type);
                putIfPresent(result, "notificationAction", action);
                putIfPresent(result, "callAction", intent.getStringExtra("callAction"));
                for (String key : new String[] {
                    "callId", "roomId", "invitationId", "calendarEventId", "ticketId", "replyText", "url"
                }) {
                    putIfPresent(result, key, intent.getStringExtra(key));
                }
                for (String key : new String[] {
                    "type", "notificationAction", "callAction", "callId", "roomId", "invitationId",
                    "calendarEventId", "ticketId", "replyText", "url", "google.message_id"
                }) {
                    intent.removeExtra(key);
                }
                getActivity().setIntent(intent);
            }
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