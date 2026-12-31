package de.huette.dangstetten.portal;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import androidx.core.app.NotificationManagerCompat;

public class CallNotificationActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent sourceIntent) {
        String action = sourceIntent.getStringExtra("callAction");
        String callId = sourceIntent.getStringExtra("callId");
        if (callId == null || !("answer".equals(action) || "decline".equals(action))) return;

        NotificationManagerCompat.from(context).cancel(callId.hashCode());
        Intent activityIntent = new Intent(context, MainActivity.class)
            .setAction(context.getPackageName() + ".CALL_" + action.toUpperCase())
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Bundle extras = sourceIntent.getExtras();
        if (extras != null) activityIntent.putExtras(extras);
        activityIntent.putExtra("callAction", action);
        activityIntent.putExtra("google.message_id", "portal-call-" + callId + "-" + action);
        context.startActivity(activityIntent);
    }
}