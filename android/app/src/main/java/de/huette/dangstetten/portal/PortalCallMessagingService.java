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
import androidx.core.app.RemoteInput;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class PortalCallMessagingService extends MessagingService {
    private static final String TAG = "PortalCallPush";
    private static final String CHANNEL_ID = "portal_incoming_calls";
    private static final String MESSAGE_CHANNEL_ID = "portal_notifications";
    private static final int CALL_TIMEOUT_MS = 45_000;
    private static final String REPLY_KEY = "notificationReplyText";

    @Override
    public void onMessageReceived(RemoteMessage remoteMessage) {
        if ("calls".equals(remoteMessage.getData().get("type"))) {
            try {
                showIncomingCall(remoteMessage.getData());
            } catch (RuntimeException error) {
                Log.e(TAG, "Could not display the incoming call notification", error);
            }
        } else {
            try {
                showNotification(remoteMessage.getData());
            } catch (RuntimeException error) {
                Log.e(TAG, "Could not display the notification", error);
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

    private void showNotification(Map<String, String> data) {
        String type = data.get("type");
        if (type == null || type.trim().isEmpty()) return;

        ensureMessageChannel();
        String title = firstNonEmpty(data.get("title"), "HüttenPortal");
        String body = firstNonEmpty(data.get("body"), "Du hast eine neue Benachrichtigung.");
        int notificationId = getNotificationId(data, type);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, MESSAGE_CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher_cabin)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setCategory("chat".equals(type) ? NotificationCompat.CATEGORY_MESSAGE : NotificationCompat.CATEGORY_EVENT)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(PendingIntent.getActivity(
                this,
                notificationId,
                buildActivityIntent(data, "open"),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            ))
            .setAutoCancel(true)
            .setOnlyAlertOnce(true);

        if ("chat".equals(type) && !firstNonEmpty(data.get("roomId")).isEmpty()) {
            builder.addAction(createReplyAction(data, notificationId));
            builder.addAction(createNotificationAction(data, "read", "Gelesen", notificationId));
        } else if ("invitations".equals(type) && !firstNonEmpty(data.get("invitationId")).isEmpty()) {
            builder.addAction(createNotificationAction(data, "rsvp_yes", "Zusagen", notificationId));
            builder.addAction(createNotificationAction(data, "rsvp_no", "Absagen", notificationId));
        }

        NotificationManager notificationManager = getSystemService(NotificationManager.class);
        if (notificationManager != null) notificationManager.notify(notificationId, builder.build());
    }

    private NotificationCompat.Action createReplyAction(Map<String, String> data, int notificationId) {
        RemoteInput remoteInput = new RemoteInput.Builder(REPLY_KEY)
            .setLabel("Nachricht")
            .build();
        return new NotificationCompat.Action.Builder(
            android.R.drawable.ic_menu_send,
            "Antworten",
            createActionIntent(data, "reply", notificationId, true)
        )
            .addRemoteInput(remoteInput)
            .setAllowGeneratedReplies(true)
            .build();
    }

    private NotificationCompat.Action createNotificationAction(
        Map<String, String> data,
        String action,
        String label,
        int notificationId
    ) {
        return new NotificationCompat.Action.Builder(
            android.R.drawable.ic_menu_view,
            label,
            createActionIntent(data, action, notificationId, false)
        ).build();
    }

    private PendingIntent createActionIntent(Map<String, String> data, String action, int notificationId) {
        return createActionIntent(data, action, notificationId, false);
    }

    private PendingIntent createActionIntent(Map<String, String> data, String action, int notificationId, boolean mutable) {
        Intent intent = new Intent(this, MainActivity.class)
            .setAction(getPackageName() + ".NOTIFICATION_" + action.toUpperCase());
        for (Map.Entry<String, String> entry : data.entrySet()) {
            intent.putExtra(entry.getKey(), entry.getValue());
        }
        intent.putExtra("notificationAction", action);
        if ("calls".equals(data.get("type"))) intent.putExtra("callAction", action);
        intent.putExtra("notificationId", notificationId);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (mutable ? PendingIntent.FLAG_MUTABLE : PendingIntent.FLAG_IMMUTABLE);
        return PendingIntent.getActivity(
            this,
            notificationId ^ action.hashCode(),
            intent,
            flags
        );
    }

    private Intent buildActivityIntent(Map<String, String> data, String action) {
        Intent intent = new Intent(this, MainActivity.class)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        for (Map.Entry<String, String> entry : data.entrySet()) {
            intent.putExtra(entry.getKey(), entry.getValue());
        }
        intent.putExtra("notificationAction", action);
        String type = firstNonEmpty(data.get("type"), "notification");
        String notificationKey = firstNonEmpty(
            data.get("callId"),
            data.get("roomId"),
            data.get("invitationId"),
            data.get("calendarEventId"),
            data.get("ticketId"),
            action
        );
        intent.putExtra("google.message_id", "portal-" + type + "-" + notificationKey + "-" + action);
        return intent;
    }

    private void ensureMessageChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager notificationManager = getSystemService(NotificationManager.class);
        if (notificationManager == null || notificationManager.getNotificationChannel(MESSAGE_CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
            MESSAGE_CHANNEL_ID,
            "HüttenPortal-Benachrichtigungen",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Nachrichten, Einladungen und weitere Portal-Benachrichtigungen");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        notificationManager.createNotificationChannel(channel);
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

    private static int getNotificationId(Map<String, String> data, String type) {
        String targetId = firstNonEmpty(
            data.get("roomId"),
            data.get("invitationId"),
            data.get("calendarEventId"),
            data.get("ticketId"),
            data.get("callId"),
            data.get("notificationId"),
            data.get("url"),
            type
        );
        return (type + ":" + targetId).hashCode();
    }
}