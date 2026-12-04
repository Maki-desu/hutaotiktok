package com.hutaotik.app;

import android.app.Service;
import android.content.Intent;
import android.os.IBinder;

/**
 * No-op service stub for the Hutaotik Admin variant, which shares AndroidManifest.xml
 * with the user app.
 */
public class HutaoPushListenerService extends Service {
    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        stopSelf();
        return START_NOT_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
