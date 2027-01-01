package de.huette.dangstetten.portal;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.RemoteInput;

public class PortalNotificationActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent sourceIntent) {
        String type = sourceIntent.getStringExtra("type");
        String action = sourceIntent.getStringExtra("notificationAction");
        if (!isSupportedAction(type, action)) return;

        String replyText = null;
        if ("chat".equals(type) && "reply".equals(action)) {
            Bundle results = RemoteInput.getResultsFromIntent(sourceIntent);
            replyText = results == null ? null : results.getCharSequence("notificationReplyText", "").toString().trim();
            if (replyText == null || replyText.isEmpty() || replyText.length() > 4000) return;
        }

        int notificationId = sourceIntent.getIntExtra("notificationId", 0);
        if (notificationId != 0) NotificationManagerCompat.from(context).cancel(notificationId);

        Intent activityIntent = new Intent(context, MainActivity.class)
            .setAction(context.getPackageName() + ".NOTIFICATION_ACTION")
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Bundle extras = sourceIntent.getExtras();
        if (extras != null) activityIntent.putExtras(extras);
        activityIntent.putExtra("notificationAction", action);
        if (replyText != null) activityIntent.putExtra("replyText", replyText);
        if ("calls".equals(type)) activityIntent.putExtra("callAction", action);
        if ("invitations".equals(type) && action.startsWith("rsvp_")) {
            activityIntent.putExtra("rsvp_inv", sourceIntent.getStringExtra("invitationId"));
            activityIntent.putExtra("rsvp_status", "rsvp_yes".equals(action) ? "yes" : "no");
        }
        activityIntent.putExtra(
            "google.message_id",
            "portal-notification-" + type + "-" + action + "-" + notificationId
        );
        context.startActivity(activityIntent);
    }

    private boolean isSupportedAction(String type, String action) {
        if ("calls".equals(type)) return "answer".equals(action) || "decline".equals(action);
        if ("chat".equals(type)) return "reply".equals(action) || "read".equals(action);
        return "invitations".equals(type) && ("rsvp_yes".equals(action) || "rsvp_no".equals(action));
    }
}
