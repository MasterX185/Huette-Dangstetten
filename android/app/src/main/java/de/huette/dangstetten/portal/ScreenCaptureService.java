package de.huette.dangstetten.portal;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Rect;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

public class ScreenCaptureService extends Service {
    static final String ACTION_STOP = "de.huette.dangstetten.portal.STOP_SCREEN_CAPTURE";
    static final String EXTRA_RESULT_CODE = "screenCaptureResultCode";
    static final String EXTRA_RESULT_DATA = "screenCaptureResultData";
    private static final String CHANNEL_ID = "portal_screen_capture";
    private static final int NOTIFICATION_ID = 3701;
    private static final int MAX_DIMENSION = 640;
    private static final int FRAME_INTERVAL_MS = 250;

    private HandlerThread captureThread;
    private Handler captureHandler;
    private MediaProjection projection;
    private MediaProjection.Callback projectionCallback;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private long lastFrameAt;
    private boolean stopped;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopCapture();
            return START_NOT_STICKY;
        }
        if (intent == null || !intent.hasExtra(EXTRA_RESULT_DATA)) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }

        ensureNotificationChannel();
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher_cabin)
            .setContentTitle("Bildschirm wird geteilt")
            .setContentText("HüttenPortal überträgt deinen Bildschirm im Videoanruf.")
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build();
        int foregroundType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
            ? android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            : 0;
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, foregroundType);

        try {
            startCapture(intent);
        } catch (RuntimeException error) {
            android.util.Log.e("PortalScreenCapture", "Screen capture failed to start", error);
            ScreenCapturePlugin.notifyCaptureError(error.getMessage() == null
                ? "Android konnte den Bildschirm nicht erfassen."
                : error.getMessage());
            stopCapture();
        }
        return START_NOT_STICKY;
    }

    private void startCapture(Intent intent) {
        stopped = false;
        MediaProjectionManager manager = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (manager == null) throw new IllegalStateException("MediaProjection ist nicht verfügbar.");
        projection = manager.getMediaProjection(
            intent.getIntExtra(EXTRA_RESULT_CODE, 0),
            intent.getParcelableExtra(EXTRA_RESULT_DATA)
        );
        if (projection == null) throw new IllegalStateException("Android hat keine MediaProjection-Sitzung erstellt.");

        captureThread = new HandlerThread("portal-screen-capture");
        captureThread.start();
        captureHandler = new Handler(captureThread.getLooper());

        DisplayMetrics metrics = new DisplayMetrics();
        WindowManager windowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && windowManager != null) {
            Rect bounds = windowManager.getCurrentWindowMetrics().getBounds();
            metrics.widthPixels = bounds.width();
            metrics.heightPixels = bounds.height();
            metrics.densityDpi = getResources().getDisplayMetrics().densityDpi;
        } else if (windowManager != null) {
            windowManager.getDefaultDisplay().getRealMetrics(metrics);
        }
        if (metrics.widthPixels <= 0 || metrics.heightPixels <= 0 || metrics.densityDpi <= 0) {
            throw new IllegalStateException("Die Bildschirmgröße konnte nicht ermittelt werden.");
        }
        float scale = Math.min(1f, (float) MAX_DIMENSION / Math.max(metrics.widthPixels, metrics.heightPixels));
        int width = Math.max(2, Math.round(metrics.widthPixels * scale) & ~1);
        int height = Math.max(2, Math.round(metrics.heightPixels * scale) & ~1);
        imageReader = ImageReader.newInstance(width, height, android.graphics.PixelFormat.RGBA_8888, 2);
        imageReader.setOnImageAvailableListener(this::sendNextFrame, captureHandler);
        projectionCallback = new MediaProjection.Callback() {
            @Override
            public void onStop() {
                stopCapture();
            }
        };
        projection.registerCallback(projectionCallback, captureHandler);
        virtualDisplay = projection.createVirtualDisplay(
            "HuettenPortalScreenShare",
            width,
            height,
            metrics.densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            imageReader.getSurface(),
            null,
            captureHandler
        );
        if (virtualDisplay == null) throw new IllegalStateException("Android konnte den Bildschirm nicht erfassen.");
    }

    private void sendNextFrame(ImageReader reader) {
        Image image = null;
        try {
            image = reader.acquireLatestImage();
            if (image == null || stopped) return;
            long now = System.currentTimeMillis();
            if (now - lastFrameAt < FRAME_INTERVAL_MS) return;
            lastFrameAt = now;
            Image.Plane plane = image.getPlanes()[0];
            ByteBuffer buffer = plane.getBuffer();
            int pixelStride = plane.getPixelStride();
            int rowStride = plane.getRowStride();
            int paddedWidth = rowStride / pixelStride;
            Bitmap padded = Bitmap.createBitmap(paddedWidth, image.getHeight(), Bitmap.Config.ARGB_8888);
            buffer.rewind();
            padded.copyPixelsFromBuffer(buffer);
            Bitmap frame = paddedWidth == image.getWidth()
                ? padded
                : Bitmap.createBitmap(padded, 0, 0, image.getWidth(), image.getHeight());
            if (frame != padded) padded.recycle();
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            frame.compress(Bitmap.CompressFormat.JPEG, 48, bytes);
            frame.recycle();
            ScreenCapturePlugin.sendFrame(
                Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP),
                image.getWidth(),
                image.getHeight()
            );
        } catch (RuntimeException error) {
            android.util.Log.w("PortalScreenCapture", "A screen frame could not be encoded", error);
        } finally {
            if (image != null) image.close();
        }
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager notificationManager = getSystemService(NotificationManager.class);
        if (notificationManager == null || notificationManager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Bildschirmfreigabe",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Zeigt an, wenn HüttenPortal deinen Bildschirm im Anruf teilt.");
        notificationManager.createNotificationChannel(channel);
    }

    private synchronized void stopCapture() {
        if (stopped) return;
        stopped = true;
        if (imageReader != null) {
            imageReader.setOnImageAvailableListener(null, null);
            imageReader.close();
            imageReader = null;
        }
        if (virtualDisplay != null) {
            virtualDisplay.release();
            virtualDisplay = null;
        }
        if (projection != null) {
            if (projectionCallback != null) projection.unregisterCallback(projectionCallback);
            projectionCallback = null;
            projection.stop();
            projection = null;
        }
        if (captureThread != null) {
            captureThread.quitSafely();
            captureThread = null;
            captureHandler = null;
        }
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        ScreenCapturePlugin.notifyCaptureStopped();
        stopSelf();
    }

    @Override
    public void onDestroy() {
        stopCapture();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
