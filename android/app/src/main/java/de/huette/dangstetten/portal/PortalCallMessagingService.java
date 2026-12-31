package de.huette.dangstetten.portal;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class PortalCallMessagingService extends MessagingService {
    private static final String TAG = "PortalCallPush";
    private static final String CHANNEL_ID = "portal_incoming_calls";
    private static final int CALL_TIMEOUT_MS = 45_000;

    @Override
    public void onMessageReceived(RemoteMessage remoteMessage) {
        if ("calls".equals(remoteMessage.getData().get("type"))) {
            try {
                showIncomingCall(remoteMessage.getData());
            } catch (RuntimeException error) {
                Log.e(TAG, "Could not display the incoming call notification", error);
            }
        }
        super.onMessageReceived(remoteMessage);
    }

    private void showIncomingCall(Map<String, String> data) {
        String callId = data.get("callId");
        if (callId == null || callId.trim().isEmpty()) return;

        ensureCallChannel();
        String callerName = firstNonEmpty(data.get("sender"), data.get("senderName"), "HüttenPortal");
        String title = firstNonEmpty(data.get("title"), "Eingehender Anruf");
        String body = firstNonEmpty(data.get("body"), callerName + " ruft dich an.");
        int notificationId = callId.hashCode();

        PendingIntent openIntent = PendingIntent.getActivity(
            this,
            notificationId,
            buildActivityIntent(data, "open"),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        PendingIntent declineIntent = createActionIntent(data, "decline", notificationId);
        PendingIntent answerIntent = createActionIntent(data, "answer", notificationId);
        Person caller = new Person.Builder()
            .setName(callerName)
            .setImportant(true)
            .build();

        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher_cabin)
            .setContentTitle(title)
            .setContentText(body)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setContentIntent(openIntent)
            .setFullScreenIntent(openIntent, true)
            .setOngoing(true)
            .setAutoCancel(false)
            .setTimeoutAfter(CALL_TIMEOUT_MS)
            .setStyle(NotificationCompat.CallStyle.forIncomingCall(caller, declineIntent, answerIntent))
            .build();

        NotificationManager notificationManager = getSystemService(NotificationManager.class);
        if (notificationManager != null) notificationManager.notify(notificationId, notification);
    }

    private PendingIntent createActionIntent(Map<String, String> data, String action, int notificationId) {
        Intent intent = new Intent(this, CallNotificationActionReceiver.class)
            .setAction(getPackageName() + ".CALL_" + action.toUpperCase());
        for (Map.Entry<String, String> entry : data.entrySet()) {
            intent.putExtra(entry.getKey(), entry.getValue());
        }
        intent.putExtra("callAction", action);
        return PendingIntent.getBroadcast(
            this,
            notificationId + action.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private Intent buildActivityIntent(Map<String, String> data, String action) {
        Intent intent = new Intent(this, MainActivity.class)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        for (Map.Entry<String, String> entry : data.entrySet()) {
            intent.putExtra(entry.getKey(), entry.getValue());
        }
        intent.putExtra("google.message_id", "portal-call-" + data.get("callId") + "-" + action);
        return intent;
    }

    private void ensureCallChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager notificationManager = getSystemService(NotificationManager.class);
        if (notificationManager == null || notificationManager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Eingehende Anrufe",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Eingehende Sprach- und Videoanrufe im HüttenPortal");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.enableVibration(true);
        notificationManager.createNotificationChannel(channel);
    }

    private static String firstNonEmpty(String... values) {
        for (String value : values) {
            if (value != null && !value.trim().isEmpty()) return value.trim();
        }
        return "";
    }
}