package com.hutaotik.app;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;

public class NotificationSyncJobService extends JobService {
    private static final String TAG = "HutaoNotifSync";
    private static final int PERIODIC_JOB_ID = 7401;
    private static final int FAST_CHAIN_JOB_ID = 7402;
    private static final int EXPEDITED_NOW_JOB_ID = 7403;
    private static final long PERIODIC_INTERVAL_MS = 15L * 60L * 1000L; // 15 min Android periodic safety net
    private static final long FAST_CHAIN_LATENCY_MS = 2L * 60L * 1000L; // 2 min network-aware background check
    private static final long MIN_SCHEDULED_SYNC_GAP_MS = 8_000L;
    private static final int HTTP_CONNECT_TIMEOUT_MS = 25_000;
    private static final int HTTP_READ_TIMEOUT_MS = 45_000; // Tolerates Render cold-start wakeups
    private static final ExecutorService SYNC_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final Object SYNC_MUTEX = new Object();
    private static final AtomicLong LAST_SYNC_FINISHED_AT = new AtomicLong(0L);

    private static final class HttpResponseData {
        final String body;
        final long serverDateMs;

        HttpResponseData(String body, long serverDateMs) {
            this.body = body;
            this.serverDateMs = serverDateMs;
        }
    }

    public static void schedule(Context context) {
        schedulePeriodicSafetyNet(context);
        scheduleNextFastCheck(context, FAST_CHAIN_LATENCY_MS, false);
    }

    public static void scheduleExpeditedImmediateSync(Context context) {
        if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return;
        try {
            Context appContext = context.getApplicationContext();
            JobScheduler scheduler = (JobScheduler) appContext.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null) return;
            ComponentName component = new ComponentName(appContext, NotificationSyncJobService.class);
            JobInfo expedited = new JobInfo.Builder(EXPEDITED_NOW_JOB_ID, component)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setExpedited(true)
                .build();
            scheduler.schedule(expedited);
        } catch (Throwable ignored) {
        }
    }

    private static void schedulePeriodicSafetyNet(Context context) {
        try {
            Context appContext = context.getApplicationContext();
            JobScheduler scheduler = (JobScheduler) appContext.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null) return;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                JobInfo existing = scheduler.getPendingJob(PERIODIC_JOB_ID);
                if (existing != null && existing.isPersisted()) {
                    return;
                }
            }

            ComponentName component = new ComponentName(appContext, NotificationSyncJobService.class);
            JobInfo.Builder builder = new JobInfo.Builder(PERIODIC_JOB_ID, component)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(PERIODIC_INTERVAL_MS);

            scheduleWithPersistenceFallback(scheduler, builder);
        } catch (Throwable e) {
            Log.w(TAG, "Could not schedule periodic notification sync job.", e);
        }
    }

    private static void scheduleNextFastCheck(Context context, long delayMs, boolean replaceExisting) {
        try {
            Context appContext = context.getApplicationContext();
            JobScheduler scheduler = (JobScheduler) appContext.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null) return;

            if (!replaceExisting && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                if (scheduler.getPendingJob(FAST_CHAIN_JOB_ID) != null) {
                    return;
                }
            }

            ComponentName component = new ComponentName(appContext, NotificationSyncJobService.class);
            JobInfo.Builder builder = new JobInfo.Builder(FAST_CHAIN_JOB_ID, component)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setMinimumLatency(Math.max(60_000L, delayMs))
                .setBackoffCriteria(60_000L, JobInfo.BACKOFF_POLICY_LINEAR);

            scheduleWithPersistenceFallback(scheduler, builder);
        } catch (Throwable e) {
            Log.w(TAG, "Could not schedule chained fast notification check.", e);
        }
    }

    private static void scheduleWithPersistenceFallback(JobScheduler scheduler, JobInfo.Builder builder) {
        try {
            scheduler.schedule(builder.setPersisted(true).build());
        } catch (Throwable persistedErr) {
            scheduler.schedule(builder.setPersisted(false).build());
        }
    }

    public static void checkNowAsync(Context context, boolean allowAnnouncementPopup) {
        checkNowWithCompletion(context, allowAnnouncementPopup, null);
    }

    public static void checkNowWithCompletion(
        Context context,
        boolean allowAnnouncementPopup,
        Runnable onComplete
    ) {
        try {
            Context appContext = context.getApplicationContext();
            SYNC_EXECUTOR.execute(() -> {
                try {
                    runImmediateBlockingSync(appContext, allowAnnouncementPopup);
                } catch (Throwable t) {
                    Log.w(TAG, "Background notification check failed safely.", t);
                } finally {
                    if (onComplete != null) {
                        try {
                            onComplete.run();
                        } catch (Throwable ignored) {
                        }
                    }
                }
            });
        } catch (Throwable ignored) {
            if (onComplete != null) {
                try {
                    onComplete.run();
                } catch (Throwable ignoredRun) {
                }
            }
        }
    }

    public static void runImmediateBlockingSync(Context appContext, boolean allowAnnouncementPopup) {
        synchronized (SYNC_MUTEX) {
            runSync(appContext, allowAnnouncementPopup);
            LAST_SYNC_FINISHED_AT.set(System.currentTimeMillis());
        }
    }

    public static void runCustomPushOnlyBlockingSync(Context appContext) {
        synchronized (SYNC_MUTEX) {
            if (!HutaoNotificationHelper.hasNotificationPermission(appContext)) return;
            HutaoNotificationHelper.ensureChannels(appContext);
            String baseUrl = HutaoNotificationHelper.getApiBaseUrl(appContext);
            checkCustomPushNotifications(appContext, baseUrl);
            LAST_SYNC_FINISHED_AT.set(System.currentTimeMillis());
        }
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        Context appContext = getApplicationContext();
        HutaoPushListenerService.startIfPermitted(appContext);
        try {
            SYNC_EXECUTOR.execute(() -> {
                try {
                    long elapsed = System.currentTimeMillis() - LAST_SYNC_FINISHED_AT.get();
                    if (elapsed >= MIN_SCHEDULED_SYNC_GAP_MS) {
                        runImmediateBlockingSync(appContext, true);
                    }
                } catch (Throwable t) {
                    Log.w(TAG, "Scheduled notification sync failed safely.", t);
                } finally {
                    schedulePeriodicSafetyNet(appContext);
                    scheduleNextFastCheck(appContext, FAST_CHAIN_LATENCY_MS, true);
                    try {
                        jobFinished(params, false);
                    } catch (Throwable ignored) {
                    }
                }
            });
            return true;
        } catch (Throwable t) {
            scheduleNextFastCheck(appContext, FAST_CHAIN_LATENCY_MS, true);
            return false;
        }
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        try {
            scheduleNextFastCheck(getApplicationContext(), FAST_CHAIN_LATENCY_MS, true);
        } catch (Throwable ignored) {
        }
        return true;
    }

    private static void runSync(Context appContext, boolean allowAnnouncementPopup) {
        if (!HutaoNotificationHelper.hasNotificationPermission(appContext)) return;
        HutaoNotificationHelper.ensureChannels(appContext);
        String baseUrl = HutaoNotificationHelper.getApiBaseUrl(appContext);

        checkCustomPushNotifications(appContext, baseUrl);
        checkAppUpdates(appContext, baseUrl);
        checkAnnouncements(appContext, baseUrl, allowAnnouncementPopup);
    }

    private static void checkAppUpdates(Context appContext, String baseUrl) {
        try {
            int installedVersionCode = getInstalledVersionCode(appContext);
            String installedVersionName = InstalledApkInfo.getVersionName(appContext);
            String queryUrl = baseUrl + "/api/app-updates/latest?currentVersionCode=" + installedVersionCode;
            if (installedVersionName != null && !installedVersionName.isEmpty()) {
                queryUrl += "&currentVersionName=" + java.net.URLEncoder.encode(installedVersionName, "UTF-8");
            }
            HttpResponseData res = httpGet(queryUrl);
            if (res == null || res.body == null || res.body.isEmpty()) return;

            JSONObject release = new JSONObject(res.body);
            int latestCode = release.optInt("versionCode", 0);
            String versionName = release.optString("versionName", "");
            String title = release.optString("title", "");
            String changelog = release.optString("changelog", "");

            SharedPreferences prefs = HutaoNotificationHelper.prefs(appContext);
            int lastNotifiedCode = prefs.getInt(HutaoNotificationHelper.KEY_LAST_UPDATE_CODE, 0);

            String releaseSha = release.optString("sha256", "").trim().toLowerCase(java.util.Locale.US);
            boolean sameApk = releaseSha.length() == 64
                && releaseSha.equals(InstalledApkInfo.getApkSha256(appContext));
            boolean sameOrNewerName = InstalledApkInfo.isVersionNameAtLeast(installedVersionName, versionName);
            if (latestCode <= installedVersionCode || sameApk || sameOrNewerName) {
                if ((sameApk || sameOrNewerName) && latestCode > lastNotifiedCode) {
                    prefs.edit().putInt(HutaoNotificationHelper.KEY_LAST_UPDATE_CODE, latestCode).apply();
                }
                HutaoNotificationHelper.cancelUpdateNotifications(appContext);
                return;
            }

            if (latestCode > installedVersionCode && latestCode > lastNotifiedCode && !versionName.isEmpty()) {
                HutaoNotificationHelper.showUpdateAvailableNotification(
                    appContext,
                    latestCode,
                    versionName,
                    title,
                    changelog
                );
            }
        } catch (Exception e) {
            Log.d(TAG, "Background update check skipped: " + e.getMessage());
        }
    }

    private static void checkAnnouncements(Context appContext, String baseUrl, boolean allowPopup) {
        try {
            HttpResponseData res = httpGet(baseUrl + "/api/announcements");
            if (res == null || res.body == null || res.body.isEmpty()) return;

            JSONArray list = new JSONArray(res.body);
            SharedPreferences prefs = HutaoNotificationHelper.prefs(appContext);
            int lastSeenId = prefs.getInt(HutaoNotificationHelper.KEY_LAST_ANNOUNCEMENT_ID, -1);

            int maxId = lastSeenId;
            JSONObject newestUnseen = null;
            for (int i = 0; i < list.length(); i++) {
                JSONObject item = list.optJSONObject(i);
                if (item == null) continue;
                int id = item.optInt("id", 0);
                if (id > maxId) {
                    maxId = id;
                    newestUnseen = item;
                }
            }

            if (lastSeenId == -1) {
                prefs.edit().putInt(HutaoNotificationHelper.KEY_LAST_ANNOUNCEMENT_ID, Math.max(0, maxId)).apply();
                if (allowPopup && newestUnseen != null && maxId > 0) {
                    long ageMs = parseIsoAgeMillis(newestUnseen.optString("createdAt", ""), res.serverDateMs);
                    if (ageMs <= 6L * 60L * 60L * 1000L) {
                        HutaoNotificationHelper.showAnnouncementNotification(
                            appContext,
                            maxId,
                            newestUnseen.optString("colorType", "info"),
                            newestUnseen.optString("content", "")
                        );
                    }
                }
                return;
            }

            if (newestUnseen != null && maxId > lastSeenId) {
                prefs.edit().putInt(HutaoNotificationHelper.KEY_LAST_ANNOUNCEMENT_ID, maxId).apply();
                if (allowPopup) {
                    HutaoNotificationHelper.showAnnouncementNotification(
                        appContext,
                        maxId,
                        newestUnseen.optString("colorType", "info"),
                        newestUnseen.optString("content", "")
                    );
                }
            }
        } catch (Exception e) {
            Log.d(TAG, "Background announcement check skipped: " + e.getMessage());
        }
    }

    private static void checkCustomPushNotifications(Context appContext, String baseUrl) {
        try {
            HttpResponseData res = httpGet(baseUrl + "/api/push-notifications/latest");
            if (res == null || res.body == null || res.body.isEmpty()) return;

            JSONObject wrapper = new JSONObject(res.body);
            JSONObject notif = wrapper.optJSONObject("notification");
            if (notif == null) {
                SharedPreferences prefs = HutaoNotificationHelper.prefs(appContext);
                if (prefs.getInt(HutaoNotificationHelper.KEY_LAST_CUSTOM_PUSH_ID, -1) == -1) {
                    prefs.edit().putInt(HutaoNotificationHelper.KEY_LAST_CUSTOM_PUSH_ID, 0).apply();
                }
                return;
            }

            int id = notif.optInt("id", 0);
            if (id < 1) return;

            SharedPreferences prefs = HutaoNotificationHelper.prefs(appContext);
            int lastSeenId = prefs.getInt(HutaoNotificationHelper.KEY_LAST_CUSTOM_PUSH_ID, -1);
            if (id <= lastSeenId) return;

            long referenceNowMs = parseIsoEpochMillis(wrapper.optString("serverTime", ""));
            if (referenceNowMs <= 0L) {
                referenceNowMs = res.serverDateMs > 0L ? res.serverDateMs : System.currentTimeMillis();
            }

            // On a brand-new install, deliver if sent within the last 6 hours of server time; otherwise record silently
            if (lastSeenId == -1) {
                String createdAt = notif.optString("createdAt", "");
                long ageMs = parseIsoAgeMillis(createdAt, referenceNowMs);
                if (ageMs > 6L * 60L * 60L * 1000L) {
                    prefs.edit().putInt(HutaoNotificationHelper.KEY_LAST_CUSTOM_PUSH_ID, id).apply();
                    return;
                }
            }

            HutaoNotificationHelper.showCustomPushNotification(
                appContext,
                id,
                notif.optString("title", "HutaoTik Alert"),
                notif.optString("body", ""),
                notif.optString("accentType", "info"),
                notif.optString("targetRoute", "/")
            );
        } catch (Throwable e) {
            Log.d(TAG, "Background custom push check skipped: " + e.getMessage());
        }
    }

    private static long parseIsoEpochMillis(String isoTimestamp) {
        if (isoTimestamp == null || isoTimestamp.trim().isEmpty()) return 0L;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                return java.time.Instant.parse(isoTimestamp.trim()).toEpochMilli();
            }
        } catch (Throwable ignored) {
        }
        return 0L;
    }

    private static long parseIsoAgeMillis(String isoTimestamp, long referenceNowMs) {
        long epochMs = parseIsoEpochMillis(isoTimestamp);
        if (epochMs <= 0L) return 0L;
        long now = referenceNowMs > 0L ? referenceNowMs : System.currentTimeMillis();
        return Math.max(0L, now - epochMs);
    }

    private static int getInstalledVersionCode(Context context) {
        try {
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return (int) info.getLongVersionCode();
            }
            return info.versionCode;
        } catch (Exception ignored) {
            return 1;
        }
    }

    private static HttpResponseData httpGet(String urlString) throws Exception {
        Exception lastException = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlString);
                if (!"https".equalsIgnoreCase(url.getProtocol())) return null;
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(HTTP_CONNECT_TIMEOUT_MS);
                conn.setReadTimeout(HTTP_READ_TIMEOUT_MS);
                conn.setUseCaches(false);
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("Cache-Control", "no-cache");
                int code = conn.getResponseCode();
                if (code >= 200 && code < 300) {
                    long serverDateMs = conn.getDate();
                    StringBuilder sb = new StringBuilder();
                    try (BufferedReader reader = new BufferedReader(
                        new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
                    )) {
                        String line;
                        while ((line = reader.readLine()) != null) {
                            sb.append(line);
                        }
                    }
                    return new HttpResponseData(sb.toString(), serverDateMs);
                }
                if ((code == 502 || code == 503 || code == 504) && attempt == 0) {
                    try {
                        Thread.sleep(2_500L);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        return null;
                    }
                    continue;
                }
                return null;
            } catch (Exception e) {
                lastException = e;
                if (attempt == 0) {
                    try {
                        Thread.sleep(2_500L);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        throw e;
                    }
                    continue;
                }
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        if (lastException != null) throw lastException;
        return null;
    }
}
