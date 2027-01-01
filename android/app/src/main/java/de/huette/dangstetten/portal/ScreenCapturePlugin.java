package de.huette.dangstetten.portal;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import androidx.core.content.ContextCompat;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ScreenCapture")
public class ScreenCapturePlugin extends Plugin {
    private static volatile ScreenCapturePlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    @PluginMethod
    public void start(PluginCall call) {
        MediaProjectionManager manager = (MediaProjectionManager) getContext()
            .getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (manager == null) {
            call.reject("Android-Bildschirmfreigabe ist auf diesem Gerät nicht verfügbar.");
            return;
        }
        startActivityForResult(call, manager.createScreenCaptureIntent(), "handleScreenCaptureResult");
    }

    @ActivityCallback
    private void handleScreenCaptureResult(PluginCall call, ActivityResult result) {
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("Bildschirmfreigabe wurde abgebrochen.");
            return;
        }
        Intent serviceIntent = new Intent(getContext(), ScreenCaptureService.class)
            .putExtra(ScreenCaptureService.EXTRA_RESULT_CODE, result.getResultCode())
            .putExtra(ScreenCaptureService.EXTRA_RESULT_DATA, result.getData());
        try {
            ContextCompat.startForegroundService(getContext(), serviceIntent);
            call.resolve();
        } catch (RuntimeException error) {
            call.reject("Android konnte die Bildschirmfreigabe nicht starten.", error);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Intent serviceIntent = new Intent(getContext(), ScreenCaptureService.class)
            .setAction(ScreenCaptureService.ACTION_STOP);
        getContext().startService(serviceIntent);
        call.resolve();
    }

    static void sendFrame(String jpegBase64, int width, int height) {
        ScreenCapturePlugin plugin = instance;
        if (plugin == null) return;
        com.getcapacitor.JSObject payload = new com.getcapacitor.JSObject();
        payload.put("jpegBase64", jpegBase64);
        payload.put("width", width);
        payload.put("height", height);
        plugin.notifyListeners("frame", payload);
    }

    static void notifyCaptureStopped() {
        ScreenCapturePlugin plugin = instance;
        if (plugin != null) plugin.notifyListeners("stopped", new com.getcapacitor.JSObject());
    }

    static void notifyCaptureError(String message) {
        ScreenCapturePlugin plugin = instance;
        if (plugin == null) return;
        com.getcapacitor.JSObject payload = new com.getcapacitor.JSObject();
        payload.put("message", message);
        plugin.notifyListeners("error", payload);
    }
}
