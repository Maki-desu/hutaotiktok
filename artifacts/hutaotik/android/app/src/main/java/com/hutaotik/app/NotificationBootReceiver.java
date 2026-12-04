package com.hutaotik.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

/**
 * Ensures HutaoTik background push notification listening and polling start automatically
 * after device reboot, APK update, swipe-away from Recents, or Doze watchdog alarms —
 * so users receive admin push notifications, announcements, and app updates even when
 * HutaoTik is completely closed.
 */
public class NotificationBootReceiver extends BroadcastReceiver {
    private static final String TAG = "HutaoBootSync";
    public static final String ACTION_RESTART_PUSH_LISTENER =
        "com.hutaotik.app.ACTION_RESTART_PUSH_LISTENER";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (action == null) return;

        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
            && !"android.intent.action.LOCKED_BOOT_COMPLETED".equals(action)
            && !"android.intent.action.QUICKBOOT_POWERON".equals(action)
            && !"com.htc.intent.action.QUICKBOOT_POWERON".equals(action)
            && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
            && !ACTION_RESTART_PUSH_LISTENER.equals(action)) {
            return;
        }

        try {
            Context appContext = context.getApplicationContext();
            HutaoNotificationHelper.ensureChannels(appContext);
            NotificationSyncJobService.schedule(appContext);
            NotificationSyncJobService.scheduleExpeditedImmediateSync(appContext);
            HutaoPushListenerService.startIfPermitted(appContext);

            final PendingResult pendingResult = goAsync();
            NotificationSyncJobService.checkNowWithCompletion(appContext, true, () -> {
                try {
                    pendingResult.finish();
                } catch (Throwable ignored) {
                }
            });
        } catch (Throwable t) {
            Log.w(TAG, "Boot/watchdog notification sync scheduling failed safely.", t);
        }
    }
}
