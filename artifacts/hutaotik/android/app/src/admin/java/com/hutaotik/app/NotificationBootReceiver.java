package com.hutaotik.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * No-op receiver stub for the Hutaotik Admin variant, which shares AndroidManifest.xml
 * with the user app but does not run user background notification polling.
 */
public class NotificationBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        // Intentional no-op in com.hutaotik.admin
    }
}
