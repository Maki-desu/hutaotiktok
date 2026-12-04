package com.hutaotik.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.IBinder;
import android.os.SystemClock;
import android.util.Log;

import androidx.core.content.ContextCompat;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Persistent lightweight push listener service that keeps HutaoTik subscribed to
 * admin push notifications, announcements, and app updates even when HutaoTik is
 * completely closed or swiped away from Recents.
 *
 * Uses dual delivery:
 * 1) Real-time SSE stream (/api/push-notifications/stream) for sub-second push alerts.
 * 2) Fast 10-second fallback polling (/api/push-notifications/latest) so alerts still
 *    arrive within seconds on networks/servers without SSE streaming.
 */
public class HutaoPushListenerService extends Service {
    private static final String TAG = "HutaoPushService";
    public static final int FOREGROUND_NOTIFICATION_ID = 7499;
    public static final String ACTION_START = "com.hutaotik.app.ACTION_START_PUSH_LISTENER";
    public static final String ACTION_NUDGE = "com.hutaotik.app.ACTION_NUDGE_PUSH_LISTENER";

    private static final long FAST_POLL_INTERVAL_MS = 10_000L;     // 10s when SSE is not connected
    private static final long SSE_BACKUP_POLL_INTERVAL_MS = 45_000L; // 45s safety poll when SSE is live
    private static final long WATCHDOG_ALARM_INTERVAL_MS = 120_000L; // 2m Doze-aware watchdog

    private final AtomicBoolean running = new AtomicBoolean(false);
    private final AtomicBoolean sseConnected = new AtomicBoolean(false);
    private final Object pollWakeLock = new Object();
    private final Object sseWakeLock = new Object();

    private volatile Thread sseThread;
    private volatile Thread pollThread;
    private volatile HttpURLConnection activeSseConnection;
    private volatile ConnectivityManager.NetworkCallback networkCallback;

    public static void startIfPermitted(Context context) {
        if (context == null) return;
        Context appContext = context.getApplicationContext();
        if (!HutaoNotificationHelper.hasNotificationPermission(appContext)) return;

        scheduleWatchdogAlarm(appContext, WATCHDOG_ALARM_INTERVAL_MS);
        try {
            Intent intent = new Intent(appContext, HutaoPushListenerService.class);
            intent.setAction(ACTION_START);
            ContextCompat.startForegroundService(appContext, intent);
        } catch (Throwable t) {
            // On strict Android 12+ background states without battery exemption, fall back safely
            // to immediate background HTTP check + expedited/scheduled JobService.
            Log.d(TAG, "Deferred foreground push listener start; triggering immediate sync fallback: " + t.getMessage());
            NotificationSyncJobService.schedule(appContext);
            NotificationSyncJobService.checkNowAsync(appContext, true);
        }
    }

    public static void scheduleWatchdogAlarm(Context context, long delayMs) {
        if (context == null) return;
        try {
            Context appContext = context.getApplicationContext();
            AlarmManager alarmManager = (AlarmManager) appContext.getSystemService(Context.ALARM_SERVICE);
            if (alarmManager == null) return;

            Intent alarmIntent = new Intent(appContext, NotificationBootReceiver.class);
            alarmIntent.setAction(NotificationBootReceiver.ACTION_RESTART_PUSH_LISTENER);
            PendingIntent pi = PendingIntent.getBroadcast(
                appContext,
                7498,
                alarmIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            long triggerAt = SystemClock.elapsedRealtime() + Math.max(1_500L, delayMs);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                alarmManager.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            } else {
                alarmManager.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            }
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        promoteToForegroundSafely();
        registerNetworkListenerSafely();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        promoteToForegroundSafely();
        Context appContext = getApplicationContext();

        if (!HutaoNotificationHelper.hasNotificationPermission(appContext)) {
            stopSelf();
            return START_NOT_STICKY;
        }

        scheduleWatchdogAlarm(appContext, WATCHDOG_ALARM_INTERVAL_MS);
        NotificationSyncJobService.schedule(appContext);

        if (running.compareAndSet(false, true)) {
            startWorkerLoops(appContext);
        } else {
            wakeWorkers();
        }

        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // User swiped HutaoTik away from Recents: re-arm immediate wakeup so push delivery never stops
        Context appContext = getApplicationContext();
        if (HutaoNotificationHelper.hasNotificationPermission(appContext)) {
            scheduleWatchdogAlarm(appContext, 1_500L);
            NotificationSyncJobService.schedule(appContext);
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        running.set(false);
        sseConnected.set(false);
        unregisterNetworkListenerSafely();
        HttpURLConnection conn = activeSseConnection;
        activeSseConnection = null;
        if (conn != null) {
            new Thread(() -> {
                try {
                    conn.disconnect();
                } catch (Throwable ignored) {
                }
            }).start();
        }
        wakeWorkers();
        Context appContext = getApplicationContext();
        if (HutaoNotificationHelper.hasNotificationPermission(appContext)) {
            scheduleWatchdogAlarm(appContext, 3_000L);
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void promoteToForegroundSafely() {
        try {
            Notification notification = HutaoNotificationHelper.buildBackgroundPushListenerNotification(this);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    FOREGROUND_NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                );
            } else {
                startForeground(FOREGROUND_NOTIFICATION_ID, notification);
            }
        } catch (Throwable t) {
            Log.w(TAG, "Could not promote push listener to foreground.", t);
        }
    }

    private void registerNetworkListenerSafely() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            ConnectivityManager.NetworkCallback cb = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    wakeWorkers();
                    NotificationSyncJobService.checkNowAsync(getApplicationContext(), true);
                }
            };
            cm.registerDefaultNetworkCallback(cb);
            networkCallback = cb;
        } catch (Throwable ignored) {
        }
    }

    private void unregisterNetworkListenerSafely() {
        ConnectivityManager.NetworkCallback cb = networkCallback;
        networkCallback = null;
        if (cb == null) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null) cm.unregisterNetworkCallback(cb);
        } catch (Throwable ignored) {
        }
    }

    private void wakeWorkers() {
        synchronized (pollWakeLock) {
            pollWakeLock.notifyAll();
        }
        synchronized (sseWakeLock) {
            sseWakeLock.notifyAll();
        }
    }

    private void startWorkerLoops(Context appContext) {
        Thread pThread = new Thread(() -> runFastPollLoop(appContext), "HutaoPushFastPoll");
        pThread.setDaemon(true);
        pollThread = pThread;
        pThread.start();

        Thread sThread = new Thread(() -> runSseStreamLoop(appContext), "HutaoPushSseStream");
        sThread.setDaemon(true);
        sseThread = sThread;
        sThread.start();
    }

    private void runFastPollLoop(Context appContext) {
        long tick = 0L;
        while (running.get()) {
            try {
                if (!HutaoNotificationHelper.hasNotificationPermission(appContext)) {
                    stopSelf();
                    return;
                }
                scheduleWatchdogAlarm(appContext, WATCHDOG_ALARM_INTERVAL_MS);

                boolean fullSync = (tick % 2L == 0L) || sseConnected.get();
                if (fullSync) {
                    NotificationSyncJobService.runImmediateBlockingSync(appContext, true);
                } else {
                    NotificationSyncJobService.runCustomPushOnlyBlockingSync(appContext);
                }
                tick += 1L;
            } catch (Throwable t) {
                Log.d(TAG, "Push poll tick skipped safely: " + t.getMessage());
            }

            long sleepMs = sseConnected.get() ? SSE_BACKUP_POLL_INTERVAL_MS : FAST_POLL_INTERVAL_MS;
            synchronized (pollWakeLock) {
                if (!running.get()) break;
                try {
                    pollWakeLock.wait(sleepMs);
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
        }
    }

    private void runSseStreamLoop(Context appContext) {
        long backoffMs = 3_000L;
        while (running.get()) {
            HttpURLConnection conn = null;
            try {
                String baseUrl = HutaoNotificationHelper.getApiBaseUrl(appContext);
                URL url = new URL(baseUrl + "/api/push-notifications/stream");
                if (!"https".equalsIgnoreCase(url.getProtocol())) {
                    sleepOnLock(sseWakeLock, 60_000L);
                    continue;
                }

                conn = (HttpURLConnection) url.openConnection();
                activeSseConnection = conn;
                conn.setConnectTimeout(25_000);
                conn.setReadTimeout(75_000);
                conn.setUseCaches(false);
                conn.setRequestProperty("Accept", "text/event-stream");
                conn.setRequestProperty("Cache-Control", "no-cache");

                int code = conn.getResponseCode();
                if (code == 404) {
                    // Server hasn't deployed /stream yet — fast 10s poll loop handles delivery seamlessly
                    sseConnected.set(false);
                    sleepOnLock(sseWakeLock, 60_000L);
                    continue;
                }
                if (code < 200 || code >= 300) {
                    sseConnected.set(false);
                    sleepOnLock(sseWakeLock, backoffMs);
                    backoffMs = Math.min(30_000L, backoffMs * 2L);
                    continue;
                }

                sseConnected.set(true);
                backoffMs = 3_000L;
                // Sync once immediately on stream connect so nothing sent during reconnect is missed
                NotificationSyncJobService.checkNowAsync(appContext, true);

                try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
                )) {
                    String line;
                    while (running.get() && (line = reader.readLine()) != null) {
                        if (line.startsWith("data:")) {
                            String payload = line.substring(5).trim();
                            if (!payload.contains("\"connected\"")) {
                                NotificationSyncJobService.checkNowAsync(appContext, true);
                            }
                        }
                    }
                }
            } catch (Throwable ignored) {
                // Expected when network switches or server restarts; reconnect cleanly
            } finally {
                sseConnected.set(false);
                activeSseConnection = null;
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Throwable ignored) {
                    }
                }
            }

            if (!running.get()) break;
            sleepOnLock(sseWakeLock, backoffMs);
            backoffMs = Math.min(20_000L, backoffMs * 2L);
        }
    }

    private void sleepOnLock(Object lock, long timeoutMs) {
        synchronized (lock) {
            if (!running.get()) return;
            try {
                lock.wait(Math.max(1_000L, timeoutMs));
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
            }
        }
    }
}
