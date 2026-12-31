package com.hutaotik.app;

import android.app.ActivityOptions;
import android.app.AppOpsManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Outline;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.animation.ValueAnimator;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Process;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.util.Log;
import android.util.TypedValue;
import android.view.animation.DecelerateInterpolator;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewOutlineProvider;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.app.NotificationCompat;
import androidx.core.graphics.ColorUtils;

import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Always-on-top draggable Floating Window icon for Android.
 * Displays the user's currently selected Character Theme icon and updates live
 * whenever the theme or icon variant changes.
 *
 * Tapping the bubble detects the video URL currently on screen (via the
 * optional AccessibilityService or clipboard) and opens ShareFastLaneActivity
 * right over the current app so the user can pick quality and download without
 * leaving X/Twitter, TikTok, Instagram, or YouTube.
 */
public class FloatingWindowService extends Service {
    private static final String TAG = "FloatingWindowService";
    private static final String CHANNEL_ID = "hutaotik_floating_window";
    private static final int NOTIFICATION_ID = 44019;

    public static final String ACTION_START = "com.hutaotik.app.action.FLOATING_START";
    public static final String ACTION_STOP = "com.hutaotik.app.action.FLOATING_STOP";
    public static final String ACTION_REFRESH_THEME = "com.hutaotik.app.action.FLOATING_REFRESH_THEME";

    private static final String PREF_POS_Y = "floating_bubble_pos_y";
    private static final String PREF_POS_SIDE = "floating_bubble_side"; // 0 = left, 1 = right
    private static final long AUTO_HIDE_DELAY_MS = 2400L;
    private static final long FOREGROUND_CHECK_INTERVAL_MS = 1000L;
    private static final int NOTIFICATION_SHEET_FALLBACK_ID = 44020;

    private static final ExecutorService DETECT_EXECUTOR = Executors.newSingleThreadExecutor();

    private static volatile WeakReference<FloatingWindowService> runningRef =
        new WeakReference<>(null);
    private static volatile boolean isRunning = false;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable autoHideRunnable = () -> {
        if (NativeMediaEngine.isFloatingAutoHideEnabled(FloatingWindowService.this)) {
            setTucked(true, true);
        }
    };
    private final Runnable foregroundCheckRunnable = new Runnable() {
        @Override
        public void run() {
            if (!isRunning || !bubbleAttached) return;
            if (NativeMediaEngine.isFloatingOnlySupportedAppsEnabled(FloatingWindowService.this)) {
                HutaoAccessibilityService.reevaluateForegroundApp(FloatingWindowService.this);
                allowedByForegroundApp = HutaoAccessibilityService.isForegroundAppSupported(FloatingWindowService.this);
                updateVisibilityForForegroundApp();
            }
            mainHandler.postDelayed(this, FOREGROUND_CHECK_INTERVAL_MS);
        }
    };
    private ValueAnimator edgeAnimator;
    private int currentSide = 1;
    private int bubbleSizePxCache = 0;
    private boolean isTucked = false;

    private WindowManager windowManager;
    private FrameLayout bubbleRoot;
    private ImageView iconView;
    private WindowManager.LayoutParams bubbleParams;
    private View dismissZoneView;
    private WindowManager.LayoutParams dismissParams;
    private boolean bubbleAttached = false;
    private boolean dismissAttached = false;
    private boolean allowedByForegroundApp = true;

    public static boolean isServiceRunning() {
        return isRunning;
    }

    public static boolean canDrawOverlays(Context context) {
        if (context == null) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        try {
            return Settings.canDrawOverlays(context);
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static boolean isXiaomiDevice() {
        String manufacturer = Build.MANUFACTURER != null ? Build.MANUFACTURER.toLowerCase() : "";
        String brand = Build.BRAND != null ? Build.BRAND.toLowerCase() : "";
        return manufacturer.contains("xiaomi") || manufacturer.contains("redmi") || manufacturer.contains("poco")
            || brand.contains("xiaomi") || brand.contains("redmi") || brand.contains("poco");
    }

    public static boolean canStartBackgroundActivity(Context context) {
        if (context == null) return false;
        if (!isXiaomiDevice()) {
            return true;
        }
        try {
            AppOpsManager ops = (AppOpsManager) context.getSystemService(Context.APP_OPS_SERVICE);
            if (ops == null) return true;
            java.lang.reflect.Method method = ops.getClass().getMethod(
                "checkOpNoThrow",
                int.class,
                int.class,
                String.class
            );
            // MIUI OP_BACKGROUND_START_ACTIVITY = 10021
            Object result = method.invoke(ops, 10021, Process.myUid(), context.getPackageName());
            if (result instanceof Integer) {
                return ((Integer) result) == AppOpsManager.MODE_ALLOWED;
            }
        } catch (Throwable ignored) {
        }
        return true;
    }

    public static boolean openPopupWindowSettings(Context context) {
        if (context == null) return false;
        if (isXiaomiDevice()) {
            try {
                Intent miuiIntent = new Intent("miui.intent.action.APP_PERM_EDITOR");
                miuiIntent.setClassName(
                    "com.miui.securitycenter",
                    "com.miui.permcenter.permissions.PermissionsEditorActivity"
                );
                miuiIntent.putExtra("extra_pkgname", context.getPackageName());
                miuiIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(miuiIntent);
                return true;
            } catch (Throwable ignored) {
            }
            try {
                Intent miuiLegacy = new Intent("miui.intent.action.APP_PERM_EDITOR");
                miuiLegacy.setClassName(
                    "com.miui.securitycenter",
                    "com.miui.permcenter.permissions.AppPermissionsEditorActivity"
                );
                miuiLegacy.putExtra("extra_pkgname", context.getPackageName());
                miuiLegacy.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(miuiLegacy);
                return true;
            } catch (Throwable ignored) {
            }
        }
        try {
            Intent fallback = new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + context.getPackageName())
            );
            fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(fallback);
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static void startOrUpdate(Context context) {
        if (context == null) return;
        if (!NativeMediaEngine.isFloatingWindowEnabled(context) || !canDrawOverlays(context)) {
            stop(context);
            return;
        }
        Intent intent = new Intent(context, FloatingWindowService.class);
        intent.setAction(ACTION_START);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (Throwable t) {
            Log.e(TAG, "Unable to start FloatingWindowService", t);
        }
    }

    public static void stop(Context context) {
        if (context == null) return;
        try {
            Intent intent = new Intent(context, FloatingWindowService.class);
            context.stopService(intent);
        } catch (Throwable ignored) {
        }
    }

    public static void refreshThemeAndIcon(Context context) {
        FloatingWindowService svc = runningRef.get();
        if (svc != null) {
            svc.bubbleRootPost(svc::applyActiveCharacterIconAndTheme);
            return;
        }
        if (isRunning && context != null) {
            try {
                Intent intent = new Intent(context, FloatingWindowService.class);
                intent.setAction(ACTION_REFRESH_THEME);
                context.startService(intent);
            } catch (Throwable ignored) {
            }
        }
    }

    public static void onForegroundAppSupportChanged(Context context, boolean supported) {
        FloatingWindowService svc = runningRef.get();
        if (svc == null) return;
        svc.mainHandler.post(() -> {
            svc.allowedByForegroundApp = supported;
            svc.updateVisibilityForForegroundApp();
        });
    }

    public static void detectAndOpenSheet(Context context, String explicitFallbackUrl) {
        if (context == null) return;
        final Context appContext = context.getApplicationContext();

        if (Looper.myLooper() == Looper.getMainLooper()) {
            DETECT_EXECUTOR.execute(() -> detectAndOpenSheetInternal(appContext, explicitFallbackUrl));
            return;
        }
        detectAndOpenSheetInternal(appContext, explicitFallbackUrl);
    }

    private static void detectAndOpenSheetInternal(Context context, String explicitFallbackUrl) {
        if (context == null) return;
        String detectedUrl = null;

        if (NativeMediaEngine.isFloatingAutoDetectEnabled(context)) {
            detectedUrl = HutaoAccessibilityService.detectUrlOnActiveScreen(context);
            if (detectedUrl == null) {
                detectedUrl = detectUrlFromClipboard(context);
            }
        }

        if (detectedUrl == null && explicitFallbackUrl != null && !explicitFallbackUrl.trim().isEmpty()) {
            NativeMediaEngine.DetectedLink fb = NativeMediaEngine.detectSupportedLink(explicitFallbackUrl);
            if (fb != null) {
                detectedUrl = fb.url;
            }
        }

        final String finalDetectedUrl = detectedUrl;
        Intent intent = new Intent(context, ShareFastLaneActivity.class);
        intent.setAction(Intent.ACTION_SEND);
        intent.setType("text/plain");
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        intent.putExtra(ShareFastLaneActivity.EXTRA_FROM_FLOATING_BUBBLE, true);
        if (finalDetectedUrl != null) {
            intent.putExtra(Intent.EXTRA_TEXT, finalDetectedUrl);
        }

        new Handler(Looper.getMainLooper()).post(() -> {
            boolean launched = false;

            // Direct startActivity from an app holding SYSTEM_ALERT_WINDOW gets Android's BAL exemption reliably on API 29-35
            if (canDrawOverlays(context) || Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                try {
                    context.startActivity(intent);
                    launched = true;
                } catch (Throwable t) {
                    Log.w(TAG, "Direct startActivity failed, trying PendingIntent", t);
                }
            }

            if (!launched && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                try {
                    PendingIntent pi = PendingIntent.getActivity(
                        context,
                        44021,
                        intent,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    );
                    ActivityOptions options = ActivityOptions.makeBasic();
                    options.setPendingIntentBackgroundActivityStartMode(
                        ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
                    );
                    pi.send(context, 0, null, null, null, null, options.toBundle());
                    launched = true;
                } catch (Throwable t) {
                    Log.w(TAG, "PendingIntent launch fallback failed", t);
                }
            }

            if (!launched) {
                try {
                    context.startActivity(intent);
                    launched = true;
                } catch (Throwable t) {
                    Log.e(TAG, "Could not open ShareFastLaneActivity from floating bubble", t);
                }
            }

            if (!launched || (isXiaomiDevice() && !canStartBackgroundActivity(context))) {
                postFallbackOpenSheetNotification(context, intent, finalDetectedUrl != null);
                if (!launched) {
                    Toast.makeText(
                        context.getApplicationContext(),
                        isXiaomiDevice()
                            ? "Allow 'Display pop-up windows while running in the background' in Taotik permissions."
                            : "Tap the Taotik notification to open the download sheet.",
                        Toast.LENGTH_LONG
                    ).show();
                }
            }
        });
    }

    private static void postFallbackOpenSheetNotification(Context context, Intent sheetIntent, boolean hasLink) {
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            PendingIntent pi = PendingIntent.getActivity(
                context,
                NOTIFICATION_SHEET_FALLBACK_ID,
                sheetIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            Notification n = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(hasLink ? "Video detected — tap to download" : "Tap to open Taotik downloader")
                .setContentText("Allow background pop-up windows in Taotik permissions for instant launch.")
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .build();
            nm.notify(NOTIFICATION_SHEET_FALLBACK_ID, n);
        } catch (Throwable ignored) {
        }
    }

    private static String detectUrlFromClipboard(Context context) {
        try {
            ClipboardManager cm = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm == null || !cm.hasPrimaryClip()) return null;
            ClipData clip = cm.getPrimaryClip();
            if (clip == null || clip.getItemCount() == 0) return null;
            CharSequence text = clip.getItemAt(0).coerceToText(context);
            if (text == null) return null;
            NativeMediaEngine.DetectedLink link = NativeMediaEngine.detectSupportedLink(text.toString());
            return link != null ? link.url : null;
        } catch (Throwable ignored) {
            return null;
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        runningRef = new WeakReference<>(this);
        isRunning = true;
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(action)) {
            NativeMediaEngine.saveFloatingWindowPrefsJson(this, "{\"enabled\":false}");
            stopSelf();
            return START_NOT_STICKY;
        }

        if (!canDrawOverlays(this) || !NativeMediaEngine.isFloatingWindowEnabled(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }

        startForegroundSafely();

        if (ACTION_REFRESH_THEME.equals(action)) {
            bubbleRootPost(this::applyActiveCharacterIconAndTheme);
            return START_STICKY;
        }

        ensureBubbleAttached();
        applyActiveCharacterIconAndTheme();
        allowedByForegroundApp = HutaoAccessibilityService.isForegroundAppSupported(this);
        updateVisibilityForForegroundApp();
        startForegroundCheckLoop();
        if (NativeMediaEngine.isFloatingAutoHideEnabled(this)) {
            if (bubbleRoot != null && bubbleRoot.getVisibility() == View.VISIBLE) {
                scheduleAutoHide();
            }
        } else {
            cancelAutoHide();
            setTucked(false, true);
        }
        return START_STICKY;
    }

    private void startForegroundCheckLoop() {
        mainHandler.removeCallbacks(foregroundCheckRunnable);
        mainHandler.postDelayed(foregroundCheckRunnable, FOREGROUND_CHECK_INTERVAL_MS);
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacks(foregroundCheckRunnable);
        cancelAutoHide();
        cancelEdgeAnimator();
        detachBubble();
        detachDismissZone();
        isRunning = false;
        FloatingWindowService current = runningRef.get();
        if (current == this) {
            runningRef = new WeakReference<>(null);
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void startForegroundSafely() {
        Notification notification = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Throwable t) {
            Log.e(TAG, "Foreground start fallback", t);
            try {
                startForeground(NOTIFICATION_ID, notification);
            } catch (Throwable ignored) {
            }
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Floating Download Icon",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Keeps the Taotik floating quick-download icon active over other apps.");
        channel.setShowBadge(false);
        channel.setSound(null, null);
        nm.createNotificationChannel(channel);
    }

    private Notification buildNotification() {
        Intent openApp = new Intent(this, MainActivity.class);
        openApp.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentPi = PendingIntent.getActivity(
            this,
            0,
            openApp,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent stopIntent = new Intent(this, FloatingWindowService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NativeMediaEngine.ShareFastLaneTheme theme = NativeMediaEngine.resolveShareFastLaneTheme(this);
        String label = theme.hasActiveCharacter() && !theme.characterName.isEmpty()
            ? theme.characterName + " floating icon active"
            : "Taotik floating icon active";

        boolean restrictNeedsAccess = NativeMediaEngine.isFloatingOnlySupportedAppsEnabled(this)
            && !(HutaoAccessibilityService.isServiceEnabled(this) && HutaoAccessibilityService.isConnected());
        String contentText = restrictNeedsAccess
            ? "Enable Screen Detection in Settings to auto-hide outside supported apps."
            : "Tap the floating icon to detect & download videos.";

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(label)
            .setContentText(contentText)
            .setContentIntent(contentPi)
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .addAction(0, "Hide", stopPi)
            .build();
    }

    private void bubbleRootPost(Runnable task) {
        if (bubbleRoot != null) {
            bubbleRoot.post(task);
        } else {
            task.run();
        }
    }

    private void ensureBubbleAttached() {
        if (bubbleAttached || windowManager == null) return;

        int bubbleSizePx = dp(56);
        bubbleSizePxCache = bubbleSizePx;
        int paddingPx = dp(3);

        bubbleRoot = new FrameLayout(this);
        bubbleRoot.setElevation(dp(8));

        iconView = new ImageView(this);
        iconView.setScaleType(ImageView.ScaleType.CENTER_CROP);
        FrameLayout.LayoutParams iconLp = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        );
        iconLp.setMargins(paddingPx, paddingPx, paddingPx, paddingPx);
        iconView.setLayoutParams(iconLp);
        iconView.setOutlineProvider(new ViewOutlineProvider() {
            @Override
            public void getOutline(View view, Outline outline) {
                outline.setOval(0, 0, view.getWidth(), view.getHeight());
            }
        });
        iconView.setClipToOutline(true);
        iconView.setContentDescription("Taotik floating downloader");
        bubbleRoot.addView(iconView);

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        DisplayMetrics dm = getResources().getDisplayMetrics();
        SharedPreferences prefs = NativeMediaEngine.fastLanePrefs(this);
        currentSide = prefs.getInt(PREF_POS_SIDE, 1);
        int defaultY = Math.round(dm.heightPixels * 0.36f);
        int savedY = prefs.getInt(PREF_POS_Y, defaultY);
        int clampedY = Math.max(dp(48), Math.min(dm.heightPixels - bubbleSizePx - dp(96), savedY));

        bubbleParams = new WindowManager.LayoutParams(
            bubbleSizePx,
            bubbleSizePx,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        );
        bubbleParams.gravity = Gravity.TOP | Gravity.START;
        bubbleParams.x = computeTargetX(currentSide, false, bubbleSizePx, dm);
        bubbleParams.y = clampedY;
        isTucked = false;

        setupDragAndTap(bubbleRoot, bubbleSizePx);

        try {
            windowManager.addView(bubbleRoot, bubbleParams);
            bubbleAttached = true;
            allowedByForegroundApp = HutaoAccessibilityService.isForegroundAppSupported(this);
            updateVisibilityForForegroundApp();
        } catch (Throwable t) {
            Log.e(TAG, "Failed to attach floating bubble overlay", t);
            bubbleAttached = false;
            stopSelf();
        }
    }

    private void updateVisibilityForForegroundApp() {
        if (!bubbleAttached || bubbleRoot == null) return;
        boolean restrictToSupported = NativeMediaEngine.isFloatingOnlySupportedAppsEnabled(this);
        boolean accessibilityReady = HutaoAccessibilityService.isServiceEnabled(this)
            && HutaoAccessibilityService.isConnected();
        // Keep the bubble visible until Screen Detection (Accessibility) is actually enabled & connected,
        // so enabling Floating Window never silently hides the icon with no explanation.
        boolean shouldShow = !restrictToSupported || !accessibilityReady || allowedByForegroundApp;

        if (shouldShow) {
            boolean wasHidden = bubbleRoot.getVisibility() != View.VISIBLE;
            bubbleRoot.setVisibility(View.VISIBLE);
            if (wasHidden) {
                setTucked(false, false);
                if (NativeMediaEngine.isFloatingAutoHideEnabled(this)) {
                    scheduleAutoHide();
                }
            }
        } else {
            cancelAutoHide();
            cancelEdgeAnimator();
            bubbleRoot.setVisibility(View.GONE);
        }
    }

    private int computeTargetX(int side, boolean tucked, int bubbleSizePx, DisplayMetrics dm) {
        if (!tucked) {
            return side == 0 ? dp(8) : Math.max(0, dm.widthPixels - bubbleSizePx - dp(8));
        }
        // Leave ~32dp peeking out so tapping the tucked icon doesn't fight Android's edge Back gesture
        int tuckOffset = Math.round(bubbleSizePx * 0.42f);
        return side == 0 ? -tuckOffset : dm.widthPixels - bubbleSizePx + tuckOffset;
    }

    private void scheduleAutoHide() {
        cancelAutoHide();
        if (!NativeMediaEngine.isFloatingAutoHideEnabled(this)) return;
        mainHandler.postDelayed(autoHideRunnable, AUTO_HIDE_DELAY_MS);
    }

    private void cancelAutoHide() {
        mainHandler.removeCallbacks(autoHideRunnable);
    }

    private void cancelEdgeAnimator() {
        if (edgeAnimator != null) {
            edgeAnimator.cancel();
            edgeAnimator = null;
        }
    }

    private void setTucked(boolean tucked, boolean animate) {
        if (!bubbleAttached || bubbleRoot == null || bubbleParams == null || windowManager == null) {
            isTucked = tucked;
            return;
        }
        cancelEdgeAnimator();
        isTucked = tucked;
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int size = bubbleSizePxCache > 0 ? bubbleSizePxCache : dp(56);
        int targetX = computeTargetX(currentSide, tucked, size, dm);
        float targetAlpha = tucked ? 0.45f : 1f;

        if (!animate) {
            bubbleParams.x = targetX;
            bubbleRoot.setAlpha(targetAlpha);
            try {
                windowManager.updateViewLayout(bubbleRoot, bubbleParams);
            } catch (Throwable ignored) {
            }
            return;
        }

        final int startX = bubbleParams.x;
        edgeAnimator = ValueAnimator.ofInt(startX, targetX);
        edgeAnimator.setDuration(240);
        edgeAnimator.setInterpolator(new DecelerateInterpolator());
        edgeAnimator.addUpdateListener(anim -> {
            if (!bubbleAttached || bubbleRoot == null || bubbleParams == null || windowManager == null) {
                return;
            }
            bubbleParams.x = (int) anim.getAnimatedValue();
            try {
                windowManager.updateViewLayout(bubbleRoot, bubbleParams);
            } catch (Throwable ignored) {
            }
        });
        edgeAnimator.start();
        bubbleRoot.animate().alpha(targetAlpha).setDuration(220).start();
    }

    private void detachBubble() {
        if (!bubbleAttached || windowManager == null || bubbleRoot == null) return;
        try {
            windowManager.removeView(bubbleRoot);
        } catch (Throwable ignored) {
        }
        bubbleAttached = false;
        bubbleRoot = null;
        iconView = null;
    }

    private void ensureDismissZoneAttached() {
        if (dismissAttached || windowManager == null) return;
        int size = dp(52);
        TextView zone = new TextView(this);
        zone.setText("×");
        zone.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        zone.setTextColor(Color.WHITE);
        zone.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(ColorUtils.setAlphaComponent(Color.parseColor("#18181B"), 210));
        bg.setStroke(dp(1), ColorUtils.setAlphaComponent(Color.WHITE, 90));
        zone.setBackground(bg);
        dismissZoneView = zone;

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        dismissParams = new WindowManager.LayoutParams(
            size,
            size,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
            PixelFormat.TRANSLUCENT
        );
        dismissParams.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        dismissParams.y = dp(40);

        try {
            windowManager.addView(dismissZoneView, dismissParams);
            dismissAttached = true;
        } catch (Throwable ignored) {
        }
    }

    private void detachDismissZone() {
        if (!dismissAttached || windowManager == null || dismissZoneView == null) return;
        try {
            windowManager.removeView(dismissZoneView);
        } catch (Throwable ignored) {
        }
        dismissAttached = false;
        dismissZoneView = null;
    }

    private void setupDragAndTap(View view, int bubbleSizePx) {
        final int touchSlop = ViewConfiguration.get(this).getScaledTouchSlop();
        view.setOnTouchListener(new View.OnTouchListener() {
            private int startX;
            private int startY;
            private float downRawX;
            private float downRawY;
            private boolean dragging;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                if (bubbleParams == null || windowManager == null) return false;
                DisplayMetrics dm = getResources().getDisplayMetrics();

                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        cancelAutoHide();
                        cancelEdgeAnimator();
                        startX = bubbleParams.x;
                        startY = bubbleParams.y;
                        downRawX = event.getRawX();
                        downRawY = event.getRawY();
                        dragging = false;
                        v.setAlpha(1f);
                        v.animate().scaleX(0.94f).scaleY(0.94f).setDuration(90).start();
                        return true;

                    case MotionEvent.ACTION_MOVE: {
                        float dx = event.getRawX() - downRawX;
                        float dy = event.getRawY() - downRawY;
                        if (!dragging && Math.hypot(dx, dy) > Math.max(touchSlop, dp(10))) {
                            dragging = true;
                            isTucked = false;
                            ensureDismissZoneAttached();
                        }
                        if (dragging) {
                            bubbleParams.x = Math.max(
                                -Math.round(bubbleSizePx * 0.45f),
                                Math.min(dm.widthPixels - Math.round(bubbleSizePx * 0.55f), startX + Math.round(dx))
                            );
                            bubbleParams.y = Math.max(
                                dp(24),
                                Math.min(dm.heightPixels - bubbleSizePx - dp(24), startY + Math.round(dy))
                            );
                            try {
                                windowManager.updateViewLayout(bubbleRoot, bubbleParams);
                            } catch (Throwable ignored) {
                            }
                            updateDismissHighlight(bubbleParams, bubbleSizePx, dm);
                        }
                        return true;
                    }

                    case MotionEvent.ACTION_UP:
                    case MotionEvent.ACTION_CANCEL: {
                        v.animate().scaleX(1f).scaleY(1f).setDuration(110).start();
                        boolean droppedOnDismiss = dragging && isInsideDismissZone(bubbleParams, bubbleSizePx, dm);
                        detachDismissZone();

                        if (droppedOnDismiss) {
                            NativeMediaEngine.saveFloatingWindowPrefsJson(
                                FloatingWindowService.this,
                                "{\"enabled\":false}"
                            );
                            Toast.makeText(
                                getApplicationContext(),
                                "Floating icon hidden. Re-enable anytime in Settings.",
                                Toast.LENGTH_SHORT
                            ).show();
                            stopSelf();
                            return true;
                        }

                        if (dragging) {
                            int centerX = bubbleParams.x + bubbleSizePx / 2;
                            currentSide = centerX < dm.widthPixels / 2 ? 0 : 1;
                            boolean pushedPastEdge =
                                (currentSide == 0 && bubbleParams.x < dp(2))
                                    || (currentSide == 1 && bubbleParams.x + bubbleSizePx > dm.widthPixels - dp(2));
                            NativeMediaEngine.fastLanePrefs(FloatingWindowService.this)
                                .edit()
                                .putInt(PREF_POS_SIDE, currentSide)
                                .putInt(PREF_POS_Y, bubbleParams.y)
                                .apply();
                            if (pushedPastEdge) {
                                setTucked(true, true);
                            } else {
                                setTucked(false, true);
                                scheduleAutoHide();
                            }
                        } else if (event.getActionMasked() == MotionEvent.ACTION_UP) {
                            // Always untuck and launch the download sheet immediately on tap so a single click over Facebook/TikTok/X works reliably
                            if (isTucked) {
                                setTucked(false, true);
                            }
                            detectAndOpenSheet(FloatingWindowService.this, null);
                            scheduleAutoHide();
                        }
                        return true;
                    }
                    default:
                        return false;
                }
            }
        });
    }

    private boolean isInsideDismissZone(WindowManager.LayoutParams params, int bubbleSizePx, DisplayMetrics dm) {
        int centerX = params.x + bubbleSizePx / 2;
        int centerY = params.y + bubbleSizePx / 2;
        int targetX = dm.widthPixels / 2;
        int targetY = dm.heightPixels - dp(66);
        return Math.hypot(centerX - targetX, centerY - targetY) < dp(64);
    }

    private void updateDismissHighlight(WindowManager.LayoutParams params, int bubbleSizePx, DisplayMetrics dm) {
        if (dismissZoneView == null) return;
        boolean inside = isInsideDismissZone(params, bubbleSizePx, dm);
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(inside
            ? ColorUtils.setAlphaComponent(Color.parseColor("#EF4444"), 235)
            : ColorUtils.setAlphaComponent(Color.parseColor("#18181B"), 210));
        bg.setStroke(dp(1), ColorUtils.setAlphaComponent(Color.WHITE, inside ? 190 : 90));
        dismissZoneView.setBackground(bg);
        dismissZoneView.setScaleX(inside ? 1.15f : 1f);
        dismissZoneView.setScaleY(inside ? 1.15f : 1f);
    }

    private void applyActiveCharacterIconAndTheme() {
        if (bubbleRoot == null || iconView == null) return;
        NativeMediaEngine.ShareFastLaneTheme theme = NativeMediaEngine.resolveShareFastLaneTheme(this);

        GradientDrawable ring = new GradientDrawable();
        ring.setShape(GradientDrawable.OVAL);
        ring.setColor(ColorUtils.setAlphaComponent(theme.backgroundColor, 240));
        ring.setStroke(dp(3), theme.accentColor);
        bubbleRoot.setBackground(ring);

        Bitmap resolved = loadCharacterIconBitmap(theme);
        if (resolved != null) {
            iconView.setImageBitmap(resolved);
        } else {
            iconView.setImageResource(resolveLauncherMipmapResId(theme.characterId));
        }

        // Keep ongoing notification title in sync with active character theme
        try {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, buildNotification());
            }
        } catch (Throwable ignored) {
        }
    }

    private Bitmap loadCharacterIconBitmap(NativeMediaEngine.ShareFastLaneTheme theme) {
        // 1. Prefer the exact branding icon path selected by the user (supports all icon variants)
        if (theme.hasActiveCharacter() && theme.iconAssetPath != null && !theme.iconAssetPath.isEmpty()) {
            Bitmap fromAsset = decodeAssetBitmap("public/" + theme.iconAssetPath);
            if (fromAsset != null) return fromAsset;
            fromAsset = decodeAssetBitmap(theme.iconAssetPath);
            if (fromAsset != null) return fromAsset;
        }
        // 2. Fallback to the active launcher alias mipmap resource
        if (theme.hasActiveCharacter()) {
            int resId = resolveLauncherMipmapResId(theme.characterId);
            if (resId != 0 && resId != R.mipmap.ic_launcher) {
                try {
                    return BitmapFactory.decodeResource(getResources(), resId);
                } catch (Throwable ignored) {
                }
            }
        }
        return null;
    }

    private int resolveLauncherMipmapResId(String fallbackCharId) {
        SharedPreferences prefs = getSharedPreferences("HutaoTikPrefs", MODE_PRIVATE);
        String aliasKey = prefs.getString("active_launcher_alias_key", null);
        if (aliasKey != null && !aliasKey.isEmpty() && !"default".equals(aliasKey)) {
            int id = getResources().getIdentifier(
                "ic_launcher_char_" + aliasKey,
                "mipmap",
                getPackageName()
            );
            if (id != 0) return id;
        }
        if (fallbackCharId != null && !fallbackCharId.isEmpty() && !"off".equals(fallbackCharId)) {
            int id = getResources().getIdentifier(
                "ic_launcher_char_" + fallbackCharId,
                "mipmap",
                getPackageName()
            );
            if (id != 0) return id;
        }
        return R.mipmap.ic_launcher;
    }

    private Bitmap decodeAssetBitmap(String assetPath) {
        try (InputStream is = getAssets().open(assetPath)) {
            return BitmapFactory.decodeStream(is);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            getResources().getDisplayMetrics()
        ));
    }
}
