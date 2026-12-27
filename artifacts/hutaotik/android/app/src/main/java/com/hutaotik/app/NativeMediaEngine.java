package com.hutaotik.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.util.Log;

import androidx.documentfile.provider.DocumentFile;

import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.mapper.VideoFormat;
import com.yausername.youtubedl_android.mapper.VideoInfo;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletionService;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorCompletionService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import kotlin.Unit;
import kotlin.jvm.functions.Function3;

/**
 * Shared native media extraction, background download execution, and Share-Sheet Fast Lane
 * preferences used by both MainActivity and the translucent ShareFastLaneActivity overlay.
 */
public final class NativeMediaEngine {
    private static final String TAG = "HutaoNativeEngine";
    public static final String FAST_LANE_PREFS = "hutaotik_share_fast_lane";
    public static final String KEY_FAST_LANE_ENABLED = "fast_lane_enabled";
    public static final String KEY_DEFAULT_QUALITY = "default_quality";
    public static final String KEY_AUTO_SAVE_ON_SHARE = "auto_save_on_share";
    public static final String KEY_THEME_CHARACTER_ID = "theme_character_id";
    public static final String KEY_THEME_CHARACTER_NAME = "theme_character_name";
    public static final String KEY_THEME_ACCENT = "theme_accent";
    public static final String KEY_THEME_BACKGROUND = "theme_background";
    public static final String KEY_THEME_GRADIENT_ENABLED = "theme_gradient_enabled";
    public static final String KEY_THEME_GRADIENT_END = "theme_gradient_end";
    public static final String KEY_THEME_BRANDING_SYNC = "theme_branding_sync";
    public static final String KEY_THEME_BANNER_PATH = "theme_banner_path";
    public static final String KEY_THEME_ICON_PATH = "theme_icon_path";
    public static final String KEY_THEME_CHRISTMAS_ENABLED = "theme_christmas_enabled";
    public static final String KEY_THEME_SNOW_INTENSITY = "theme_snow_intensity";
    public static final String KEY_THEME_SNOW_ENABLED = "theme_snow_enabled";
    public static final String KEY_FLOATING_WINDOW_ENABLED = "floating_window_enabled";
    public static final String KEY_FLOATING_AUTO_DETECT = "floating_auto_detect";
    public static final String KEY_FLOATING_AUTO_HIDE_EDGE = "floating_auto_hide_edge";
    public static final String KEY_FLOATING_ONLY_SUPPORTED_APPS = "floating_only_supported_apps";
    public static final String FOLDER_NAME_PREF = "download_folder_name";

    private static final ExecutorService NATIVE_TOOLS_INIT_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean NATIVE_TOOLS_INIT_STARTED = new AtomicBoolean(false);
    private static final CountDownLatch YTDLP_INIT_LATCH = new CountDownLatch(1);
    private static final CountDownLatch FFMPEG_INIT_LATCH = new CountDownLatch(1);
    private static final AtomicBoolean YOUTUBE_EMERGENCY_UPDATE_ATTEMPTED = new AtomicBoolean(false);
    private static volatile String sharedYoutubeInitError;
    private static volatile String sharedFfmpegInitError;

    private static final Pattern FIRST_HTTP_URL = Pattern.compile(
        "https?://[^\\s<>\"']+",
        Pattern.CASE_INSENSITIVE
    );

    private NativeMediaEngine() {}

    public static void startNativeToolsInitAsync(Context appContext) {
        if (!NATIVE_TOOLS_INIT_STARTED.compareAndSet(false, true)) return;
        final Context ctx = appContext.getApplicationContext();
        NATIVE_TOOLS_INIT_EXECUTOR.execute(() -> {
            try {
                YoutubeDL.getInstance().init(ctx);
            } catch (Throwable t) {
                Log.e(TAG, "YoutubeDL init failed safely.", t);
                sharedYoutubeInitError = t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName();
            } finally {
                YTDLP_INIT_LATCH.countDown();
            }
            try {
                FFmpeg.getInstance().init(ctx);
            } catch (Throwable t) {
                Log.e(TAG, "FFmpeg init failed safely.", t);
                sharedFfmpegInitError = t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName();
            } finally {
                FFMPEG_INIT_LATCH.countDown();
            }
        });
    }

    public static void awaitYoutubeDlInit(Context appContext) {
        startNativeToolsInitAsync(appContext);
        try {
            if (!YTDLP_INIT_LATCH.await(30, TimeUnit.SECONDS)) {
                throw new IllegalStateException("On-device downloader is still preparing. Please try again in a moment.");
            }
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Downloader setup was interrupted.");
        }
    }

    public static void awaitFfmpegInit(Context appContext) {
        startNativeToolsInitAsync(appContext);
        try {
            if (!FFMPEG_INIT_LATCH.await(30, TimeUnit.SECONDS)) {
                throw new IllegalStateException("On-device FFmpeg is still preparing. Please try again in a moment.");
            }
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("FFmpeg setup was interrupted.");
        }
    }

    public static String getSharedYoutubeInitError() {
        return sharedYoutubeInitError;
    }

    public static String getSharedFfmpegInitError() {
        return sharedFfmpegInitError;
    }

    // ── Fast Lane Preferences & Folder Resolution ────────────────────────────────

    public static SharedPreferences fastLanePrefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(FAST_LANE_PREFS, Context.MODE_PRIVATE);
    }

    public static boolean isFastLaneEnabled(Context context) {
        return fastLanePrefs(context).getBoolean(KEY_FAST_LANE_ENABLED, true);
    }

    public static String getDefaultQuality(Context context) {
        String q = fastLanePrefs(context).getString(KEY_DEFAULT_QUALITY, "best");
        if ("1080p".equals(q) || "720p".equals(q) || "480p".equals(q) || "audio".equals(q)) {
            return q;
        }
        return "best";
    }

    public static boolean isAutoSaveOnShare(Context context) {
        return fastLanePrefs(context).getBoolean(KEY_AUTO_SAVE_ON_SHARE, false);
    }

    public static String getShareFastLanePrefsJson(Context context) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("enabled", isFastLaneEnabled(context));
            obj.put("defaultQuality", getDefaultQuality(context));
            obj.put("autoSaveOnShare", isAutoSaveOnShare(context));
        } catch (JSONException ignored) {
        }
        return obj.toString();
    }

    public static void saveShareFastLanePrefsJson(Context context, String rawJson) {
        if (rawJson == null || rawJson.trim().isEmpty()) return;
        try {
            JSONObject obj = new JSONObject(rawJson);
            boolean enabled = obj.optBoolean("enabled", true);
            String dq = obj.optString("defaultQuality", "best");
            if (!"best".equals(dq) && !"1080p".equals(dq) && !"720p".equals(dq) &&
                !"480p".equals(dq) && !"audio".equals(dq)) {
                dq = "best";
            }
            boolean autoSave = obj.optBoolean("autoSaveOnShare", false);
            fastLanePrefs(context).edit()
                .putBoolean(KEY_FAST_LANE_ENABLED, enabled)
                .putString(KEY_DEFAULT_QUALITY, dq)
                .putBoolean(KEY_AUTO_SAVE_ON_SHARE, autoSave)
                .apply();
        } catch (JSONException ignored) {
        }
    }

    public static boolean isFloatingWindowEnabled(Context context) {
        return fastLanePrefs(context).getBoolean(KEY_FLOATING_WINDOW_ENABLED, false);
    }

    public static boolean isFloatingAutoDetectEnabled(Context context) {
        return fastLanePrefs(context).getBoolean(KEY_FLOATING_AUTO_DETECT, true);
    }

    public static boolean isFloatingAutoHideEnabled(Context context) {
        return fastLanePrefs(context).getBoolean(KEY_FLOATING_AUTO_HIDE_EDGE, true);
    }

    public static boolean isFloatingOnlySupportedAppsEnabled(Context context) {
        return fastLanePrefs(context).getBoolean(KEY_FLOATING_ONLY_SUPPORTED_APPS, true);
    }

    public static String getFloatingWindowPrefsJson(Context context) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("enabled", isFloatingWindowEnabled(context));
            obj.put("autoDetectOnTap", isFloatingAutoDetectEnabled(context));
            obj.put("autoHideToEdge", isFloatingAutoHideEnabled(context));
            obj.put("onlyInSupportedApps", isFloatingOnlySupportedAppsEnabled(context));
        } catch (JSONException ignored) {
        }
        return obj.toString();
    }

    public static void saveFloatingWindowPrefsJson(Context context, String rawJson) {
        if (rawJson == null || rawJson.trim().isEmpty()) return;
        try {
            JSONObject obj = new JSONObject(rawJson);
            SharedPreferences.Editor editor = fastLanePrefs(context).edit();
            if (obj.has("enabled")) {
                editor.putBoolean(KEY_FLOATING_WINDOW_ENABLED, obj.optBoolean("enabled", false));
            }
            if (obj.has("autoDetectOnTap")) {
                editor.putBoolean(KEY_FLOATING_AUTO_DETECT, obj.optBoolean("autoDetectOnTap", true));
            }
            if (obj.has("autoHideToEdge")) {
                editor.putBoolean(KEY_FLOATING_AUTO_HIDE_EDGE, obj.optBoolean("autoHideToEdge", true));
            }
            if (obj.has("onlyInSupportedApps")) {
                editor.putBoolean(KEY_FLOATING_ONLY_SUPPORTED_APPS, obj.optBoolean("onlyInSupportedApps", true));
            }
            editor.apply();
        } catch (JSONException ignored) {
        }
    }

    public static final class ShareFastLaneTheme {
        public final String characterId;
        public final String characterName;
        public final int accentColor;
        public final int backgroundColor;
        public final boolean gradientEnabled;
        public final int gradientEndColor;
        public final boolean brandingSync;
        public final String bannerAssetPath;
        public final String iconAssetPath;
        public final boolean christmasEnabled;
        public final String snowIntensity;
        public final boolean snowEnabled;

        public ShareFastLaneTheme(
            String characterId,
            String characterName,
            int accentColor,
            int backgroundColor,
            boolean gradientEnabled,
            int gradientEndColor,
            boolean brandingSync,
            String bannerAssetPath,
            String iconAssetPath
        ) {
            this(
                characterId,
                characterName,
                accentColor,
                backgroundColor,
                gradientEnabled,
                gradientEndColor,
                brandingSync,
                bannerAssetPath,
                iconAssetPath,
                false,
                "normal",
                false
            );
        }

        public ShareFastLaneTheme(
            String characterId,
            String characterName,
            int accentColor,
            int backgroundColor,
            boolean gradientEnabled,
            int gradientEndColor,
            boolean brandingSync,
            String bannerAssetPath,
            String iconAssetPath,
            boolean christmasEnabled,
            String snowIntensity,
            boolean snowEnabled
        ) {
            this.characterId = characterId != null ? characterId : "hutao";
            this.characterName = characterName != null ? characterName : "";
            this.accentColor = accentColor;
            this.backgroundColor = backgroundColor;
            this.gradientEnabled = gradientEnabled;
            this.gradientEndColor = gradientEndColor;
            this.brandingSync = brandingSync;
            this.bannerAssetPath = bannerAssetPath;
            this.iconAssetPath = iconAssetPath;
            this.christmasEnabled = christmasEnabled;
            this.snowIntensity = normalizeSnowIntensity(snowIntensity);
            this.snowEnabled = christmasEnabled && snowEnabled;
        }

        public boolean hasActiveCharacter() {
            return characterId != null && !characterId.isEmpty()
                && !"off".equals(characterId) && !"default".equals(characterId);
        }
    }

    private static String normalizeSnowIntensity(String raw) {
        if (raw == null) return "normal";
        String clean = raw.trim().toLowerCase(Locale.US);
        if ("gentle".equals(clean) || "heavy".equals(clean)) {
            return clean;
        }
        return "normal";
    }

    private static int parseHexColorOrDefault(String raw, int fallback) {
        if (raw == null) return fallback;
        String clean = raw.trim();
        if (!clean.matches("^#[0-9a-fA-F]{6}$")) return fallback;
        try {
            return Color.parseColor(clean);
        } catch (IllegalArgumentException ignored) {
            return fallback;
        }
    }

    private static String normalizeHexColor(String raw) {
        if (raw == null) return null;
        String clean = raw.trim();
        return clean.matches("^#[0-9a-fA-F]{6}$") ? clean : null;
    }

    private static String sanitizeBrandingAssetPath(String raw) {
        if (raw == null) return null;
        String clean = raw.trim();
        if (clean.isEmpty()) return null;
        if (clean.startsWith("/") || clean.contains("..") || clean.contains("\\")) return null;
        if (!clean.startsWith("companion-branding/") && !clean.startsWith("companions/")) return null;
        int q = clean.indexOf('?');
        if (q >= 0) clean = clean.substring(0, q);
        int h = clean.indexOf('#');
        if (h >= 0) clean = clean.substring(0, h);
        return clean.isEmpty() ? null : clean;
    }

    private static ShareFastLaneTheme lookupBuiltInCharacterTheme(String rawCharId) {
        String id = rawCharId == null ? "" : rawCharId.trim().toLowerCase(Locale.US);
        switch (id) {
            case "lily":
                return builtIn("lily", "Lily", "#a78bfa", "#0d0b14", true, "#1e1633");
            case "robin":
                return builtIn("robin", "Robin", "#818cf8", "#0b0d17", true, "#1c203d");
            case "yangyang":
                return builtIn("yangyang", "Yangyang", "#38bdf8", "#08111a", true, "#102a42");
            case "phrolova":
                return builtIn("phrolova", "Phrolova", "#e11d48", "#14080b", true, "#2d0e17");
            case "furina":
                return builtIn("furina", "Furina", "#2563eb", "#070c19", true, "#10204a");
            case "sandrone":
                return builtIn("sandrone", "Sandrone", "#c98a5b", "#140f0c", true, "#2d1e16");
            case "perlica":
                return builtIn("perlica", "Perlica", "#facc15", "#12110a", true, "#2b2610");
            case "frieren":
                return builtIn("frieren", "Frieren", "#e2e8f0", "#0f1116", true, "#232936");
            case "denia":
                return builtIn("denia", "Denia", "#f472b6", "#140b12", true, "#2b1528");
            case "columbina":
                return builtIn("columbina", "Columbina", "#d946ef", "#130916", true, "#2b1233");
            case "hutao":
                return builtIn("hutao", "Hu Tao", "#f97316", "#0a0a0a", false, "#7c2d12");
            case "yaemiko":
                return builtIn("yaemiko", "Yae Miko", "#fb7185", "#160a14", true, "#33122c");
            case "zibai":
                return builtIn("zibai", "Zibai", "#34d399", "#081410", true, "#123026");
            case "linnea":
                return builtIn("linnea", "Linnea", "#fda4af", "#160c0f", true, "#321821");
            case "kurumi":
                return builtIn("kurumi", "Kurumi", "#dc2626", "#120608", true, "#2e0a10");
            case "eula":
                return builtIn("eula", "Eula", "#67e8f9", "#07111c", true, "#102842");
            case "yoimiya":
                return builtIn("yoimiya", "Yoimiya", "#fb923c", "#1a0d08", true, "#35180d");
            case "shorekeeper":
                return builtIn("shorekeeper", "Shorekeeper", "#60a5fa", "#060b18", true, "#0f1e3d");
            case "phoebe":
                return builtIn("phoebe", "Phoebe", "#fbbf24", "#080d1a", true, "#152347");
            case "si":
                return builtIn("si", "Si", "#4ade80", "#07140d", true, "#102e1f");
            case "sigrika":
                return builtIn("sigrika", "Sigrika", "#f59e0b", "#120d1a", true, "#26183b");
            case "hiyuki":
                return builtIn("hiyuki", "Hiyuki", "#f43f5e", "#0b0e16", true, "#28101c");
            case "iroha":
                return builtIn("iroha", "Iroha", "#2dd4bf", "#090c18", true, "#171c3a");
            case "aemeath":
                return builtIn("aemeath", "Aemeath", "#ec4899", "#110a1a", true, "#1e1638");
            case "mornye":
                return builtIn("mornye", "Mornye", "#a5b4fc", "#080b1a", true, "#161e40");
            case "cyrene":
                return builtIn("cyrene", "Cyrene", "#e879f9", "#12081c", true, "#2a123d");
            case "skirk":
                return builtIn("skirk", "Skirk", "#8b5cf6", "#070816", true, "#1b123b");
            case "citlali":
                return builtIn("citlali", "Citlali", "#f0abfc", "#0e0918", true, "#26183f");
            case "miyabi":
                return builtIn("miyabi", "Miyabi", "#06b6d4", "#061116", true, "#0f2a33");
            case "off":
            case "default":
                return new ShareFastLaneTheme(
                    "off",
                    "",
                    Color.parseColor("#f97316"),
                    Color.parseColor("#0a0a0a"),
                    false,
                    Color.parseColor("#7c2d12"),
                    false,
                    null,
                    null
                );
            default:
                return null;
        }
    }

    private static ShareFastLaneTheme builtIn(
        String id,
        String name,
        String accent,
        String bg,
        boolean gradientEnabled,
        String gradientEnd
    ) {
        return new ShareFastLaneTheme(
            id,
            name,
            Color.parseColor(accent),
            Color.parseColor(bg),
            gradientEnabled,
            Color.parseColor(gradientEnd),
            true,
            "companion-branding/" + id + "/banner-1.jpg",
            "companion-branding/" + id + "/icon-1.jpg"
        );
    }

    public static void saveShareFastLaneThemeJson(Context context, String rawJson) {
        if (rawJson == null || rawJson.trim().isEmpty()) return;
        try {
            JSONObject obj = new JSONObject(rawJson);
            String charId = obj.optString("characterId", "hutao").trim().toLowerCase(Locale.US);
            if (charId.isEmpty()) charId = "hutao";
            String charName = obj.optString("characterName", "").trim();
            String accent = normalizeHexColor(obj.optString("accent", null));
            String bg = normalizeHexColor(obj.optString("background", null));
            boolean gradientEnabled = obj.optBoolean("gradientEnabled", false);
            String gradientEnd = normalizeHexColor(obj.optString("gradientEnd", null));
            boolean brandingSync = obj.optBoolean("brandingSync", true);
            String bannerPath = sanitizeBrandingAssetPath(obj.optString("bannerPath", null));
            String iconPath = sanitizeBrandingAssetPath(obj.optString("iconPath", null));
            boolean christmasEnabled = obj.optBoolean("christmasEnabled", false);
            String snowIntensity = normalizeSnowIntensity(obj.optString("snowIntensity", "normal"));
            boolean snowEnabled = christmasEnabled && obj.optBoolean("snowEnabled", christmasEnabled);

            SharedPreferences.Editor editor = fastLanePrefs(context).edit()
                .putString(KEY_THEME_CHARACTER_ID, charId)
                .putString(KEY_THEME_CHARACTER_NAME, charName)
                .putBoolean(KEY_THEME_GRADIENT_ENABLED, gradientEnabled)
                .putBoolean(KEY_THEME_BRANDING_SYNC, brandingSync)
                .putBoolean(KEY_THEME_CHRISTMAS_ENABLED, christmasEnabled)
                .putString(KEY_THEME_SNOW_INTENSITY, snowIntensity)
                .putBoolean(KEY_THEME_SNOW_ENABLED, snowEnabled);

            if (accent != null) editor.putString(KEY_THEME_ACCENT, accent);
            else editor.remove(KEY_THEME_ACCENT);
            if (bg != null) editor.putString(KEY_THEME_BACKGROUND, bg);
            else editor.remove(KEY_THEME_BACKGROUND);
            if (gradientEnd != null) editor.putString(KEY_THEME_GRADIENT_END, gradientEnd);
            else editor.remove(KEY_THEME_GRADIENT_END);
            if (bannerPath != null) editor.putString(KEY_THEME_BANNER_PATH, bannerPath);
            else editor.remove(KEY_THEME_BANNER_PATH);
            if (iconPath != null) editor.putString(KEY_THEME_ICON_PATH, iconPath);
            else editor.remove(KEY_THEME_ICON_PATH);

            editor.apply();
        } catch (JSONException ignored) {
        }
    }

    public static ShareFastLaneTheme resolveShareFastLaneTheme(Context context) {
        SharedPreferences sp = fastLanePrefs(context);
        String savedCharId = sp.getString(KEY_THEME_CHARACTER_ID, null);
        String charId;
        if (savedCharId != null && !savedCharId.trim().isEmpty()) {
            charId = savedCharId.trim().toLowerCase(Locale.US);
        } else {
            String launcherChar = context.getApplicationContext()
                .getSharedPreferences("HutaoTikPrefs", Context.MODE_PRIVATE)
                .getString("active_launcher_character_id", "default");
            if (launcherChar != null) {
                int us = launcherChar.indexOf('_');
                if (us > 0) launcherChar = launcherChar.substring(0, us);
            }
            charId = (launcherChar != null && !launcherChar.trim().isEmpty() && !"default".equals(launcherChar))
                ? launcherChar.trim().toLowerCase(Locale.US)
                : "hutao";
        }

        ShareFastLaneTheme builtIn = lookupBuiltInCharacterTheme(charId);
        if (builtIn == null) {
            builtIn = lookupBuiltInCharacterTheme("hutao");
        }

        String savedName = sp.getString(KEY_THEME_CHARACTER_NAME, null);
        String charName = (savedName != null && !savedName.isEmpty())
            ? savedName
            : ("off".equals(charId) ? "" : builtIn.characterName);

        boolean hasSyncedColors = sp.contains(KEY_THEME_ACCENT) || sp.contains(KEY_THEME_BACKGROUND);
        int accent = parseHexColorOrDefault(sp.getString(KEY_THEME_ACCENT, null), builtIn.accentColor);
        int bg = parseHexColorOrDefault(sp.getString(KEY_THEME_BACKGROUND, null), builtIn.backgroundColor);
        boolean gradientEnabled = hasSyncedColors
            ? sp.getBoolean(KEY_THEME_GRADIENT_ENABLED, builtIn.gradientEnabled)
            : builtIn.gradientEnabled;
        int gradientEnd = parseHexColorOrDefault(sp.getString(KEY_THEME_GRADIENT_END, null), builtIn.gradientEndColor);
        boolean brandingSync = sp.contains(KEY_THEME_BRANDING_SYNC)
            ? sp.getBoolean(KEY_THEME_BRANDING_SYNC, builtIn.brandingSync)
            : builtIn.brandingSync;

        if ("off".equals(charId)) {
            brandingSync = false;
            charName = "";
        }

        String bannerPath = null;
        String iconPath = null;
        if (brandingSync && !"off".equals(charId)) {
            bannerPath = sanitizeBrandingAssetPath(sp.getString(KEY_THEME_BANNER_PATH, null));
            iconPath = sanitizeBrandingAssetPath(sp.getString(KEY_THEME_ICON_PATH, null));
            if (bannerPath == null) bannerPath = "companion-branding/" + charId + "/banner-1.jpg";
            if (iconPath == null) iconPath = "companion-branding/" + charId + "/icon-1.jpg";
        }

        boolean christmasEnabled = sp.getBoolean(KEY_THEME_CHRISTMAS_ENABLED, false);
        String snowIntensity = normalizeSnowIntensity(sp.getString(KEY_THEME_SNOW_INTENSITY, "normal"));
        boolean snowEnabled = christmasEnabled && sp.getBoolean(KEY_THEME_SNOW_ENABLED, christmasEnabled);

        return new ShareFastLaneTheme(
            charId,
            charName,
            accent,
            bg,
            gradientEnabled,
            gradientEnd,
            brandingSync,
            bannerPath,
            iconPath,
            christmasEnabled,
            snowIntensity,
            snowEnabled
        );
    }

    public static void saveDownloadFolderName(Context context, String folderName) {
        String clean = folderName != null ? folderName.trim() : "";
        if (clean.isEmpty()) clean = "HutaoTik Downloads";
        context.getApplicationContext()
            .getSharedPreferences("hutaotik", Context.MODE_PRIVATE)
            .edit()
            .putString(FOLDER_NAME_PREF, clean)
            .apply();
    }

    public static String resolveUserDownloadFolder(Context context) {
        Context appCtx = context.getApplicationContext();
        SharedPreferences sp = appCtx.getSharedPreferences("hutaotik", Context.MODE_PRIVATE);
        String folderUri = sp.getString(MediaFolderSaver.FOLDER_URI_PREF, null);
        if (folderUri != null) {
            try {
                DocumentFile dir = DocumentFile.fromTreeUri(appCtx, Uri.parse(folderUri));
                if (dir != null && dir.exists() && dir.canWrite() && dir.getName() != null) {
                    return dir.getName();
                }
            } catch (Throwable ignored) {
            }
        }
        String saved = sp.getString(FOLDER_NAME_PREF, "HutaoTik Downloads");
        return (saved != null && !saved.trim().isEmpty()) ? saved.trim() : "HutaoTik Downloads";
    }

    // ── URL Detection & Quality Models ───────────────────────────────────────────

    public static final class DetectedLink {
        public final String url;
        public final String platform;
        public final String label;
        public final int accentColor;

        public DetectedLink(String url, String platform, String label, int accentColor) {
            this.url = url;
            this.platform = platform;
            this.label = label;
            this.accentColor = accentColor;
        }
    }

    public static final class QualityChoice {
        public final String id;
        public final String label;
        public final String sublabel;
        public final boolean isAudio;
        public final int height;
        public final String directUrl;

        public QualityChoice(
            String id,
            String label,
            String sublabel,
            boolean isAudio,
            int height,
            String directUrl
        ) {
            this.id = id;
            this.label = label;
            this.sublabel = sublabel;
            this.isAudio = isAudio;
            this.height = height;
            this.directUrl = directUrl;
        }
    }

    public static final class FastLaneMediaInfo {
        public final String platform;
        public final String url;
        public final String title;
        public final String author;
        public final String thumbnail;
        public final int durationSeconds;
        public final String mediaType; // "video", "image", "slideshow", "gif"
        public final List<QualityChoice> choices;
        public final JSONObject rawJson;
        public final boolean isGif;

        public FastLaneMediaInfo(
            String platform,
            String url,
            String title,
            String author,
            String thumbnail,
            int durationSeconds,
            String mediaType,
            List<QualityChoice> choices,
            JSONObject rawJson
        ) {
            this(platform, url, title, author, thumbnail, durationSeconds, mediaType, choices, rawJson, false);
        }

        public FastLaneMediaInfo(
            String platform,
            String url,
            String title,
            String author,
            String thumbnail,
            int durationSeconds,
            String mediaType,
            List<QualityChoice> choices,
            JSONObject rawJson,
            boolean isGif
        ) {
            this.platform = platform;
            this.url = url;
            this.title = title;
            this.author = author;
            this.thumbnail = thumbnail;
            this.durationSeconds = durationSeconds;
            this.mediaType = mediaType;
            this.choices = choices;
            this.rawJson = rawJson;
            this.isGif = isGif;
        }
    }

    public static DetectedLink detectSupportedLink(String rawText) {
        if (rawText == null || rawText.trim().isEmpty()) return null;
        Matcher m = FIRST_HTTP_URL.matcher(rawText);
        if (!m.find()) return null;
        String candidate = m.group(0).replaceAll("[),.;!?]+$", "");
        Uri uri;
        try {
            uri = Uri.parse(candidate);
        } catch (Throwable ignored) {
            return null;
        }
        String scheme = uri.getScheme();
        String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
        if ((!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) || host.isEmpty()) {
            return null;
        }

        if (host.equals("tiktok.com") || host.endsWith(".tiktok.com")) {
            return new DetectedLink(candidate, "tiktok", "TikTok", 0xFFFE2C55);
        }
        if (host.equals("instagram.com") || host.endsWith(".instagram.com") || host.equals("instagr.am")) {
            return new DetectedLink(candidate, "instagram", "Instagram", 0xFFE1306C);
        }
        if (host.equals("youtube.com") || host.endsWith(".youtube.com") ||
            host.equals("youtube-nocookie.com") || host.endsWith(".youtube-nocookie.com") ||
            host.equals("youtu.be")) {
            return new DetectedLink(candidate, "youtube", "YouTube", 0xFFFF3333);
        }
        if (host.equals("fb.watch") || host.equals("fb.com") ||
            host.equals("facebook.com") || host.endsWith(".facebook.com")) {
            return new DetectedLink(candidate, "facebook", "Facebook", 0xFF1877F2);
        }
        if (host.equals("x.com") || host.endsWith(".x.com") ||
            host.equals("twitter.com") || host.endsWith(".twitter.com") ||
            host.equals("fxtwitter.com") || host.equals("vxtwitter.com")) {
            return new DetectedLink(candidate, "twitter", "X / Twitter", 0xFFE4E4E7);
        }
        if (SocialMediaExtractor.isPinterestUrl(candidate)) {
            return new DetectedLink(candidate, "pinterest", "Pinterest", 0xFFE60023);
        }
        if (host.equals("reddit.com") || host.endsWith(".reddit.com") || host.equals("redd.it")) {
            return new DetectedLink(candidate, "reddit", "Reddit", 0xFFFF4500);
        }
        if (host.equals("threads.net") || host.endsWith(".threads.net") ||
            host.equals("threads.com") || host.endsWith(".threads.com")) {
            return new DetectedLink(candidate, "threads", "Threads", 0xFFF4F4F5);
        }
        if (host.contains("terabox") || host.equals("1024tera.com") || host.endsWith(".1024tera.com")) {
            return new DetectedLink(candidate, "terabox", "TeraBox", 0xFF38BDF8);
        }
        return null;
    }

    public static List<QualityChoice> getOptimisticQualityChoices(String platform) {
        List<QualityChoice> list = new ArrayList<>();
        if ("tiktok".equals(platform)) {
            list.add(new QualityChoice("hd", "HD No-WM", "Crispest MP4", false, 1080, null));
            list.add(new QualityChoice("normal", "Standard", "Fast MP4", false, 720, null));
            list.add(new QualityChoice("low", "Compact", "Data saver", false, 480, null));
            list.add(new QualityChoice("audio", "MP3 Audio", "Sound only", true, 0, null));
            return list;
        }
        if ("youtube".equals(platform)) {
            list.add(new QualityChoice("1080p", "1080p", "Full HD MP4", false, 1080, null));
            list.add(new QualityChoice("720p", "720p", "HD MP4", false, 720, null));
            list.add(new QualityChoice("480p", "480p", "Fast SD", false, 480, null));
            list.add(new QualityChoice("audio", "Audio M4A", "Music / Talk", true, 0, null));
            return list;
        }
        if ("facebook".equals(platform)) {
            list.add(new QualityChoice("hd", "HD Video", "Best MP4", false, 1080, null));
            list.add(new QualityChoice("sd", "SD 480p", "Smaller file", false, 480, null));
            list.add(new QualityChoice("audio", "MP3 Audio", "Sound only", true, 0, null));
            return list;
        }
        if ("twitter".equals(platform)) {
            list.add(new QualityChoice("1080p", "1080p", "Full HD MP4", false, 1080, null));
            list.add(new QualityChoice("720p", "720p", "HD MP4", false, 720, null));
            list.add(new QualityChoice("480p", "480p", "Compact MP4", false, 480, null));
            list.add(new QualityChoice("gif", "Animated GIF", "Save as .gif", false, 0, null));
            return list;
        }
        if ("instagram".equals(platform) || "pinterest".equals(platform) ||
            "reddit".equals(platform) || "threads".equals(platform)) {
            list.add(new QualityChoice("best", "Best Quality", "Original media", false, 1080, null));
            return list;
        }
        list.add(new QualityChoice("best", "Save File", "Original file", false, 0, null));
        return list;
    }

    public static String resolvePreferredChoiceId(List<QualityChoice> choices, String preferred) {
        if (choices == null || choices.isEmpty()) return "best";
        if ("audio".equals(preferred)) {
            for (QualityChoice c : choices) {
                if (c.isAudio) return c.id;
            }
        }
        // Genuine GIF posts put "gif" first; prioritize saving as GIF unless user asked for audio
        if ("gif".equals(choices.get(0).id)) {
            return "gif";
        }
        List<QualityChoice> videoChoices = new ArrayList<>();
        for (QualityChoice c : choices) {
            if (!c.isAudio && !"gif".equals(c.id)) videoChoices.add(c);
        }
        if (videoChoices.isEmpty()) return choices.get(0).id;
        if ("best".equals(preferred)) return videoChoices.get(0).id;

        int targetHeight = "1080p".equals(preferred) ? 1080 : ("720p".equals(preferred) ? 720 : 480);
        for (QualityChoice c : videoChoices) {
            if (c.height == targetHeight) return c.id;
        }
        QualityChoice bestUnder = null;
        QualityChoice closest = videoChoices.get(0);
        int bestDiff = Integer.MAX_VALUE;
        for (QualityChoice c : videoChoices) {
            if (c.height > 0) {
                if (c.height <= targetHeight && (bestUnder == null || c.height > bestUnder.height)) {
                    bestUnder = c;
                }
                int diff = Math.abs(c.height - targetHeight);
                if (diff < bestDiff) {
                    bestDiff = diff;
                    closest = c;
                }
            }
        }
        return bestUnder != null ? bestUnder.id : closest.id;
    }

    // ── Metadata Fetchers for Fast Lane Overlay ──────────────────────────────────

    public static FastLaneMediaInfo fetchFastLaneInfo(Context appContext, DetectedLink link) throws Exception {
        return fetchFastLaneInfo(appContext, link, null);
    }

    public static FastLaneMediaInfo fetchFastLaneInfo(
        Context appContext,
        DetectedLink link,
        String fallbackCaption
    ) throws Exception {
        String platform = link.platform;
        String url = link.url;
        String cleanFallback = cleanSharedCaptionFallback(fallbackCaption);

        if ("tiktok".equals(platform)) {
            JSONObject data = fetchTikTokInfo(appContext, url);
            String title = pickBestCaption(extractTikTokCaption(data, false), cleanFallback, "TikTok Video");
            String author = data.optString("author", "TikTok");
            String thumb = optNullableString(data, "thumbnail");
            int duration = data.optInt("duration", 0);
            JSONArray photos = data.optJSONArray("photos");
            boolean isSlideshow = photos != null && photos.length() > 0;

            List<QualityChoice> choices = new ArrayList<>();
            if (isSlideshow) {
                choices.add(new QualityChoice("slideshow", "All Photos (" + photos.length() + ")", "Save slideshow", false, 0, null));
                JSONObject dl = data.optJSONObject("downloadUrls");
                String audioUrl = dl != null ? optNullableString(dl, "audio") : null;
                if (audioUrl != null) {
                    choices.add(new QualityChoice("audio", "MP3 Audio", "Sound only", true, 0, audioUrl));
                }
            } else {
                JSONObject dl = data.optJSONObject("downloadUrls");
                String hd = dl != null ? optNullableString(dl, "hd") : null;
                String normal = dl != null ? optNullableString(dl, "normal") : null;
                String low = dl != null ? optNullableString(dl, "low") : null;
                String audio = dl != null ? optNullableString(dl, "audio") : null;
                if (hd != null) choices.add(new QualityChoice("hd", "HD No-WM", "Crispest MP4", false, 1080, hd));
                if (normal != null) choices.add(new QualityChoice("normal", "Standard", "Fast MP4", false, 720, normal));
                if (low != null) choices.add(new QualityChoice("low", "Compact", "Data saver", false, 480, low));
                if (audio != null) choices.add(new QualityChoice("audio", "MP3 Audio", "Sound only", true, 0, audio));
                if (choices.isEmpty()) {
                    choices = getOptimisticQualityChoices("tiktok");
                }
            }
            return new FastLaneMediaInfo(
                "tiktok",
                url,
                title,
                author,
                thumb,
                Math.max(0, duration),
                isSlideshow ? "slideshow" : "video",
                choices,
                data
            );
        }

        if ("youtube".equals(platform)) {
            awaitYoutubeDlInit(appContext);
            if (sharedYoutubeInitError != null) {
                throw new IllegalStateException("On-device downloader unavailable: " + sharedYoutubeInitError);
            }
            VideoInfo info = fetchYouTubeVideoInfoWithFallback(appContext, url, null);
            String title = pickBestCaption(
                info != null ? info.getTitle() : null,
                info != null ? info.getDescription() : null,
                cleanFallback,
                "YouTube Video"
            );
            String author = info.getUploader() != null && !info.getUploader().trim().isEmpty()
                ? info.getUploader().trim()
                : "YouTube";
            String thumb = info.getThumbnail();
            int duration = Math.max(0, info.getDuration());

            TreeMap<Integer, Boolean> heights = new TreeMap<>((a, b) -> b.compareTo(a));
            boolean hasAudio = false;
            ArrayList<VideoFormat> rawFormats = info.getFormats() != null ? info.getFormats() : new ArrayList<>();
            for (VideoFormat fmt : rawFormats) {
                if (fmt == null) continue;
                if (fmt.getAcodec() != null && !"none".equals(fmt.getAcodec())) {
                    hasAudio = true;
                }
            }
            for (VideoFormat fmt : rawFormats) {
                if (fmt == null) continue;
                String vc = fmt.getVcodec();
                String ac = fmt.getAcodec();
                String ext = fmt.getExt();
                int h = fmt.getHeight();
                if (vc == null || "none".equals(vc) || h < 144 || h > 4320) continue;
                if (ext != null && !"mp4".equals(ext) && !"webm".equals(ext) && !"m3u8".equals(ext)) continue;
                boolean needsMux = ac == null || "none".equals(ac);
                if (needsMux && !hasAudio) continue;
                heights.putIfAbsent(h, needsMux);
            }

            List<QualityChoice> choices = new ArrayList<>();
            int count = 0;
            for (Integer h : heights.keySet()) {
                String sub = h >= 1440 ? "Ultra HD" : (h >= 1080 ? "Full HD" : (h >= 720 ? "HD MP4" : "Fast SD"));
                choices.add(new QualityChoice(h + "p", h + "p", sub, false, h, null));
                count++;
                if (count >= 4) break;
            }
            if (choices.isEmpty()) {
                choices.add(new QualityChoice("1080p", "1080p", "Full HD MP4", false, 1080, null));
                choices.add(new QualityChoice("720p", "720p", "HD MP4", false, 720, null));
                choices.add(new QualityChoice("480p", "480p", "Fast SD", false, 480, null));
            }
            choices.add(new QualityChoice("audio", "Audio M4A", "Music / Talk", true, 0, null));
            return new FastLaneMediaInfo("youtube", url, title, author, thumb, duration, "video", choices, null);
        }

        if ("instagram".equals(platform) || "pinterest".equals(platform)) {
            JSONObject data = fetchSocialVideoInfo(appContext, platform, url);
            String title = pickBestCaption(
                optNullableString(data, "caption"),
                optNullableString(data, "title"),
                optNullableString(data, "description"),
                cleanFallback,
                link.label + " Media"
            );
            String author = data.optString("channelName", link.label);
            String thumb = optNullableString(data, "thumbnail");
            String mediaType = data.optString("mediaType", "video");
            int duration = Math.max(0, data.optInt("duration", 0));
            List<QualityChoice> choices = new ArrayList<>();
            if ("image".equals(mediaType)) {
                choices.add(new QualityChoice("best", "Original Photo", "Full resolution", false, 0, optNullableString(data, "directUrl")));
            } else {
                int h = data.optInt("height", 1080);
                choices.add(new QualityChoice("best", "Best MP4", h > 0 ? (h + "p MP4") : "Original video", false, h > 0 ? h : 1080, optNullableString(data, "directUrl")));
            }
            return new FastLaneMediaInfo(platform, url, title, author, thumb, duration, mediaType, choices, data);
        }

        if ("twitter".equals(platform)) {
            JSONObject data = fetchTwitterInfo(appContext, url);
            boolean isGif = data.optBoolean("isGif", false);
            String title = pickBestCaption(
                optNullableString(data, "title"),
                cleanFallback,
                isGif ? "X GIF" : "X Video"
            );
            String author = data.optString("channelName", "X");
            String thumb = optNullableString(data, "thumbnail");
            int duration = Math.max(0, data.optInt("duration", 0));
            JSONArray formats = data.optJSONArray("formats");
            List<QualityChoice> mp4Choices = new ArrayList<>();
            if (formats != null) {
                for (int i = 0; i < formats.length(); i++) {
                    JSONObject f = formats.optJSONObject(i);
                    if (f == null) continue;
                    String qLabel = f.optString("qualityLabel", "MP4");
                    int h = f.optInt("height", 720);
                    String dlUrl = optNullableString(f, "downloadUrl");
                    if (dlUrl != null && dlUrl.contains("/tweet_video/")) {
                        isGif = true;
                    }
                    mp4Choices.add(new QualityChoice(qLabel, qLabel, isGif ? "MP4 Clip" : "MP4 Video", false, h, dlUrl));
                }
            }
            if (mp4Choices.isEmpty()) {
                mp4Choices.add(new QualityChoice("1080p", "1080p", isGif ? "MP4 Clip" : "MP4 Video", false, 1080, null));
                mp4Choices.add(new QualityChoice("720p", "720p", isGif ? "MP4 Clip" : "MP4 Video", false, 720, null));
                mp4Choices.add(new QualityChoice("480p", "480p", isGif ? "MP4 Clip" : "MP4 Video", false, 480, null));
            }
            String bestMp4Url = null;
            for (QualityChoice c : mp4Choices) {
                if (c.directUrl != null && !c.directUrl.isEmpty()) {
                    bestMp4Url = c.directUrl;
                    break;
                }
            }
            QualityChoice gifChoice = new QualityChoice(
                "gif",
                "Animated GIF",
                isGif ? "Looping .gif" : "Convert to .gif",
                false,
                0,
                bestMp4Url
            );
            List<QualityChoice> choices = new ArrayList<>();
            if (isGif) {
                choices.add(gifChoice);
                choices.addAll(mp4Choices);
            } else {
                choices.addAll(mp4Choices);
                choices.add(gifChoice);
            }
            return new FastLaneMediaInfo(
                "twitter",
                url,
                title,
                author,
                thumb,
                duration,
                isGif ? "gif" : "video",
                choices,
                data,
                isGif
            );
        }

        if ("facebook".equals(platform)) {
            awaitYoutubeDlInit(appContext);
            if (sharedYoutubeInitError != null) {
                throw new IllegalStateException("On-device downloader unavailable: " + sharedYoutubeInitError);
            }
            VideoInfo info = YoutubeDL.getInstance().getInfo(createFacebookRequest(url));
            String title = pickBestCaption(
                info != null ? info.getTitle() : null,
                info != null ? info.getDescription() : null,
                cleanFallback,
                "Facebook Video"
            );
            String author = info != null && info.getUploader() != null ? info.getUploader() : "Facebook";
            String thumb = info != null ? info.getThumbnail() : null;
            int duration = info != null ? Math.max(0, info.getDuration()) : 0;
            return new FastLaneMediaInfo(
                "facebook",
                url,
                title,
                author,
                thumb,
                duration,
                "video",
                getOptimisticQualityChoices("facebook"),
                null
            );
        }

        // Reddit, Threads, TeraBox via API server
        String apiBase = HutaoNotificationHelper.getApiBaseUrl(appContext);
        String endpoint = apiBase + "/api/" + platform + "/info?url=" + URLEncoder.encode(url, "UTF-8");
        JSONObject infoJson = getJson(endpoint);
        String title = infoJson.optString("title", link.label + " Media");
        String author = infoJson.optString("author", infoJson.optString("channelName", link.label));
        String thumb = optNullableString(infoJson, "thumbnail");
        if ("terabox".equals(platform)) {
            JSONArray files = infoJson.optJSONArray("files");
            if (files != null && files.length() > 0) {
                JSONObject first = files.optJSONObject(0);
                if (first != null && !first.optString("filename", "").isEmpty()) {
                    title = first.optString("filename");
                }
            }
        }
        String mediaType = infoJson.optString("mediaType", "video");
        return new FastLaneMediaInfo(
            platform,
            url,
            title,
            author,
            thumb,
            0,
            mediaType,
            getOptimisticQualityChoices(platform),
            infoJson
        );
    }

    // ── Background Download Execution (Survives Overlay Finish) ──────────────────

    public static String enqueueFastLaneDownload(
        Context context,
        DetectedLink link,
        String selectedQualityId,
        FastLaneMediaInfo prefetchedInfo
    ) {
        return enqueueFastLaneDownload(context, link, selectedQualityId, prefetchedInfo, null);
    }

    public static String enqueueFastLaneDownload(
        Context context,
        DetectedLink link,
        String selectedQualityId,
        FastLaneMediaInfo prefetchedInfo,
        String fallbackCaption
    ) {
        final Context appCtx = context.getApplicationContext();
        final String folderName = resolveUserDownloadFolder(appCtx);
        final String taskId = "fastlane-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 6);
        final String cleanFallback = cleanSharedCaptionFallback(fallbackCaption);
        final String initialTitle = pickBestCaption(
            prefetchedInfo != null ? prefetchedInfo.title : null,
            cleanFallback,
            link.label + " Download"
        );

        DownloadForegroundService.runBackgroundTask(
            appCtx,
            taskId,
            link.label + " · " + initialTitle,
            folderName,
            true,
            (task) -> {
                FastLaneMediaInfo info = prefetchedInfo;
                if (info == null && ("tiktok".equals(link.platform) || "instagram".equals(link.platform) ||
                    "pinterest".equals(link.platform) || "twitter".equals(link.platform) ||
                    "terabox".equals(link.platform))) {
                    task.updateProgress(5, 0, 0, -1, "Resolving " + link.label + " link…");
                    info = fetchFastLaneInfo(appCtx, link, cleanFallback);
                    if (info != null && !isGenericMediaTitle(info.title)) {
                        task.updateTitle(link.label + " · " + info.title);
                    }
                    task.checkCancelled();
                }

                String preferred = (selectedQualityId != null && !selectedQualityId.isEmpty())
                    ? selectedQualityId
                    : getDefaultQuality(appCtx);
                String effectiveQuality = ((selectedQualityId == null || selectedQualityId.isEmpty())
                    && info != null && info.choices != null && !info.choices.isEmpty())
                    ? resolvePreferredChoiceId(info.choices, preferred)
                    : preferred;

                if ("tiktok".equals(link.platform)) {
                    downloadTikTokFastLane(appCtx, task, link, info, effectiveQuality, folderName, cleanFallback);
                    return;
                }
                if ("youtube".equals(link.platform)) {
                    downloadYouTubeFastLane(appCtx, task, link, info, effectiveQuality, folderName, cleanFallback);
                    return;
                }
                if ("instagram".equals(link.platform) || "pinterest".equals(link.platform)) {
                    downloadSocialFastLane(appCtx, task, link, info, folderName, cleanFallback);
                    return;
                }
                if ("twitter".equals(link.platform)) {
                    downloadTwitterFastLane(appCtx, task, link, info, effectiveQuality, folderName, cleanFallback);
                    return;
                }
                if ("facebook".equals(link.platform)) {
                    downloadFacebookFastLane(appCtx, task, link, info, effectiveQuality, folderName, cleanFallback);
                    return;
                }
                downloadServerStreamFastLane(appCtx, task, link, info, folderName, cleanFallback);
            },
            null
        );

        return folderName;
    }

    private static void downloadTikTokFastLane(
        Context appCtx,
        DownloadForegroundService.TaskContext task,
        DetectedLink link,
        FastLaneMediaInfo info,
        String qualityId,
        String folderName,
        String fallbackCaption
    ) throws Exception {
        JSONObject raw = info != null ? info.rawJson : null;
        if (raw == null) {
            raw = fetchTikTokInfo(appCtx, link.url);
        }
        boolean wantAudio = "audio".equals(qualityId);
        String baseTitle = pickBestCaption(
            info != null ? info.title : null,
            extractTikTokCaption(raw, wantAudio),
            fallbackCaption
        );
        if (isGenericMediaTitle(baseTitle)) {
            String rawId = optNullableString(raw, "id");
            String rawAuthor = optNullableString(raw, "author");
            if (rawAuthor != null && rawId != null) {
                baseTitle = rawAuthor + " " + rawId;
            } else if (rawId != null) {
                baseTitle = "TikTok " + rawId;
            } else if (rawAuthor != null && !isGenericMediaTitle(rawAuthor)) {
                baseTitle = rawAuthor;
            }
        }
        JSONArray photos = raw.optJSONArray("photos");
        if (photos != null && photos.length() > 0 && !"audio".equals(qualityId)) {
            int count = photos.length();
            DownloadForegroundService.SavedDownloadResult lastSaved = null;
            for (int i = 0; i < count; i++) {
                task.checkCancelled();
                String photoUrl = photos.optString(i, "");
                if (photoUrl.isEmpty()) continue;
                int basePct = Math.round((i * 100f) / count);
                task.updateProgress(basePct, 0, 0, -1, "Saving photo " + (i + 1) + " of " + count + "…");
                String name = sanitizeFilename(baseTitle + "_" + (i + 1), "TikTok_Photo_" + (i + 1), "jpg");
                lastSaved = DownloadForegroundService.downloadDirectUrlToFolder(
                    appCtx,
                    task,
                    photoUrl,
                    name,
                    folderName,
                    "image/jpeg"
                );
            }
            if (lastSaved == null) {
                throw new IllegalStateException("No downloadable photos were found.");
            }
            task.markCompleted(count > 1 ? (count + " TikTok photos") : lastSaved.filename, lastSaved.savedUri, lastSaved.mimeType);
            return;
        }

        JSONObject dl = raw.optJSONObject("downloadUrls");
        if (dl == null) {
            throw new IllegalStateException("No downloadable TikTok stream was found.");
        }
        String resolvedKey = qualityId;
        if ("best".equals(resolvedKey) || "1080p".equals(resolvedKey)) resolvedKey = "hd";
        else if ("720p".equals(resolvedKey)) resolvedKey = "normal";
        else if ("480p".equals(resolvedKey)) resolvedKey = "low";

        String targetUrl = null;
        if ("audio".equals(resolvedKey)) {
            targetUrl = firstNonEmpty(
                optNullableString(dl, "audio"),
                optNullableString(dl, "hd"),
                optNullableString(dl, "normal")
            );
        } else if ("low".equals(resolvedKey)) {
            targetUrl = firstNonEmpty(
                optNullableString(dl, "low"),
                optNullableString(dl, "normal"),
                optNullableString(dl, "hd")
            );
        } else if ("normal".equals(resolvedKey)) {
            targetUrl = firstNonEmpty(
                optNullableString(dl, "normal"),
                optNullableString(dl, "hd"),
                optNullableString(dl, "low")
            );
        } else {
            targetUrl = firstNonEmpty(
                optNullableString(dl, "hd"),
                optNullableString(dl, "normal"),
                optNullableString(dl, "low")
            );
        }

        if (targetUrl == null) {
            throw new IllegalStateException("The selected TikTok quality is unavailable.");
        }
        boolean isAudio = "audio".equals(resolvedKey);
        String filename = sanitizeFilename(baseTitle, "TikTok", isAudio ? "mp3" : "mp4");
        if (!isGenericMediaTitle(baseTitle)) {
            task.updateTitle("TikTok · " + baseTitle);
        }
        String mime = isAudio ? "audio/mpeg" : "video/mp4";
        DownloadForegroundService.SavedDownloadResult saved = DownloadForegroundService.downloadDirectUrlToFolder(
            appCtx,
            task,
            targetUrl,
            filename,
            folderName,
            mime
        );
        task.markCompleted(saved.filename, saved.savedUri, saved.mimeType);
    }

    private static void downloadYouTubeFastLane(
        Context appCtx,
        DownloadForegroundService.TaskContext task,
        DetectedLink link,
        FastLaneMediaInfo info,
        String qualityId,
        String folderName,
        String fallbackCaption
    ) throws Exception {
        awaitYoutubeDlInit(appCtx);
        if (sharedYoutubeInitError != null) {
            throw new IllegalStateException("YouTube downloader could not start: " + sharedYoutubeInitError);
        }
        String formatStr = resolvePreferredChoiceId(
            info != null ? info.choices : getOptimisticQualityChoices("youtube"),
            qualityId
        );
        if (qualityId != null && (qualityId.matches("\\d{3,4}p") || "audio".equals(qualityId))) {
            formatStr = qualityId;
        }
        boolean isAudio = "audio".equals(formatStr);
        String prefetchedTitle = info != null ? info.title : null;

        File outputDir = downloadYouTubeFile(appCtx, link.url, formatStr, task.taskId, task);
        try {
            File output = findYouTubeOutput(outputDir, isAudio);
            String infoJsonTitle = readTitleFromYtDlpInfoJson(outputDir);
            String baseTitle = pickBestCaption(prefetchedTitle, infoJsonTitle, fallbackCaption);
            if (!isGenericMediaTitle(baseTitle)) {
                task.updateTitle("YouTube · " + baseTitle);
            }
            task.updateProgress(95, 0, 0, -1, "Saving to " + folderName + "…");
            String lower = output.getName().toLowerCase(Locale.ROOT);
            String ext = isAudio ? "m4a" : "mp4";
            String mime = isAudio ? "audio/mp4" : "video/mp4";
            if (isAudio) {
                if (lower.endsWith(".mp3")) { ext = "mp3"; mime = "audio/mpeg"; }
                else if (lower.endsWith(".opus")) { ext = "opus"; mime = "audio/ogg"; }
                else if (lower.endsWith(".webm")) { ext = "webm"; mime = "audio/webm"; }
            } else if (lower.endsWith(".webm")) {
                ext = "webm"; mime = "video/webm";
            } else if (lower.endsWith(".mkv")) {
                ext = "mkv"; mime = "video/x-matroska";
            }
            String finalName = sanitizeFilename(baseTitle, isAudio ? "youtube_audio" : "youtube_video", ext);
            MediaFolderSaver.SavedFileResult saved = MediaFolderSaver.saveFileToUserFolderWithResult(
                appCtx,
                output,
                finalName,
                folderName,
                mime
            );
            String actualSavedName = saved.filename != null ? saved.filename : finalName;
            task.updateProgress(100, output.length(), output.length(), -1, "Saved");
            task.markCompleted(actualSavedName, saved.uri, mime);
        } finally {
            deleteDir(outputDir);
        }
    }

    private static void downloadSocialFastLane(
        Context appCtx,
        DownloadForegroundService.TaskContext task,
        DetectedLink link,
        FastLaneMediaInfo info,
        String folderName,
        String fallbackCaption
    ) throws Exception {
        JSONObject raw = info != null ? info.rawJson : null;
        if (raw == null) {
            raw = fetchSocialVideoInfo(appCtx, link.platform, link.url);
        }
        String mediaType = raw.optString("mediaType", "video");
        String directUrl = optNullableString(raw, "directUrl");
        String baseTitle = pickBestCaption(
            info != null ? info.title : null,
            optNullableString(raw, "caption"),
            optNullableString(raw, "title"),
            optNullableString(raw, "description"),
            fallbackCaption,
            link.label + " Media"
        );

        if ("image".equals(mediaType)) {
            if (directUrl == null) {
                throw new IllegalStateException("No downloadable image URL found.");
            }
            String[] extMime = SocialMediaExtractor.inferImageExtensionAndMime(directUrl, "jpg").split("\\|");
            File outDir = new File(new File(appCtx.getCacheDir(), "social-downloads"), UUID.randomUUID().toString());
            if (!outDir.mkdirs()) throw new IllegalStateException("Could not create temp directory.");
            try {
                File tmpImg = new File(outDir, "img." + extMime[0]);
                SocialMediaExtractor.downloadUrlToFile(
                    link.platform,
                    directUrl,
                    tmpImg,
                    true,
                    (pct, loaded, total) -> task.updateProgress(pct, loaded, total, -1, "Downloading " + link.label + " photo…")
                );
                String filename = sanitizeFilename(baseTitle, link.label + "_Photo", extMime[0]);
                Uri savedUri = MediaFolderSaver.saveFileToUserFolder(appCtx, tmpImg, filename, folderName, extMime[1]);
                task.markCompleted(filename, savedUri, extMime[1]);
            } finally {
                deleteDir(outDir);
            }
            return;
        }

        // Video: fast CDN download if non-HLS allowed URL, otherwise yt-dlp
        boolean directIsHls = directUrl != null && directUrl.toLowerCase(Locale.ROOT).contains(".m3u8");
        if (directUrl != null && !directIsHls && SocialMediaExtractor.isAllowedMediaUrl(link.platform, directUrl)) {
            File outDir = new File(new File(appCtx.getCacheDir(), "social-downloads"), UUID.randomUUID().toString());
            if (!outDir.mkdirs()) throw new IllegalStateException("Could not create temp directory.");
            try {
                File tmpVid = new File(outDir, "social_fast.mp4");
                SocialMediaExtractor.downloadUrlToFile(
                    link.platform,
                    directUrl,
                    tmpVid,
                    false,
                    (pct, loaded, total) -> task.updateProgress(pct, loaded, total, -1, "Downloading " + link.label + " video…")
                );
                String filename = sanitizeFilename(baseTitle, link.label + "_Video", "mp4");
                Uri savedUri = MediaFolderSaver.saveFileToUserFolder(appCtx, tmpVid, filename, folderName, "video/mp4");
                task.markCompleted(filename, savedUri, "video/mp4");
                return;
            } catch (Exception ignored) {
                // Fall through to yt-dlp
            } finally {
                deleteDir(outDir);
            }
        }

        awaitYoutubeDlInit(appCtx);
        if (sharedYoutubeInitError != null) {
            throw new IllegalStateException("On-device downloader unavailable: " + sharedYoutubeInitError);
        }
        String canonicalUrl = SocialMediaExtractor.resolveCanonicalUrl(link.platform, link.url);
        File runDir = new File(new File(appCtx.getCacheDir(), "social-downloads"), "yt_" + UUID.randomUUID());
        if (!runDir.mkdirs()) throw new IllegalStateException("Could not create temp directory.");
        try {
            File outputTemplate = new File(runDir, "social.%(ext)s");
            YoutubeDLRequest req = new YoutubeDLRequest(canonicalUrl)
                .addOption("--no-playlist")
                .addOption("--playlist-items", "1")
                .addOption("--no-warnings")
                .addOption("--no-check-certificates")
                .addOption("--socket-timeout", "12")
                .addOption("--write-info-json")
                .addOption("-o", outputTemplate.getAbsolutePath());
            if ("pinterest".equals(link.platform)) {
                req.addOption("--add-header", "Referer:https://www.pinterest.com/");
            }
            if (sharedFfmpegInitError == null) {
                req.addOption("-f", "bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best[ext=mp4]/best")
                    .addOption("--merge-output-format", "mp4")
                    .addOption("--remux-video", "mp4");
            } else {
                req.addOption("-f", "best[ext=mp4]/best");
            }
            YoutubeDL.getInstance().execute(
                req,
                task.taskId,
                createTaskProgressCallback(task, false, "Downloading " + link.label + " video…")
            );
            File found = findFirstMediaFile(runDir);
            if (found == null) throw new IllegalStateException("Could not save " + link.label + " video.");
            String resolvedTitle = pickBestCaption(baseTitle, readTitleFromYtDlpInfoJson(runDir));
            String filename = sanitizeFilename(resolvedTitle, link.label + "_Video", "mp4");
            Uri savedUri = MediaFolderSaver.saveFileToUserFolder(appCtx, found, filename, folderName, "video/mp4");
            task.markCompleted(filename, savedUri, "video/mp4");
        } finally {
            deleteDir(runDir);
        }
    }

    private static void downloadTwitterFastLane(
        Context appCtx,
        DownloadForegroundService.TaskContext task,
        DetectedLink link,
        FastLaneMediaInfo info,
        String qualityId,
        String folderName,
        String fallbackCaption
    ) throws Exception {
        FastLaneMediaInfo resolved = info != null ? info : fetchFastLaneInfo(appCtx, link, fallbackCaption);
        boolean wantGif = "gif".equalsIgnoreCase(qualityId);

        String chosenUrl = null;
        int chosenHeight = 0;
        if (resolved.choices != null && !resolved.choices.isEmpty()) {
            if (wantGif) {
                for (QualityChoice c : resolved.choices) {
                    if ("gif".equals(c.id) && c.directUrl != null && !c.directUrl.isEmpty()) {
                        chosenUrl = c.directUrl;
                        break;
                    }
                }
                if (chosenUrl == null) {
                    for (QualityChoice c : resolved.choices) {
                        if (!"gif".equals(c.id) && c.directUrl != null && !c.directUrl.isEmpty()) {
                            chosenUrl = c.directUrl;
                            chosenHeight = c.height;
                            break;
                        }
                    }
                }
            } else {
                String targetId = resolvePreferredChoiceId(resolved.choices, qualityId);
                for (QualityChoice c : resolved.choices) {
                    if (c.id.equals(qualityId)) {
                        chosenHeight = c.height;
                        if (c.directUrl != null && !c.directUrl.isEmpty()) {
                            chosenUrl = c.directUrl;
                            break;
                        }
                    }
                }
                if (chosenUrl == null) {
                    for (QualityChoice c : resolved.choices) {
                        if (c.id.equals(targetId) && c.directUrl != null && !c.directUrl.isEmpty()) {
                            chosenUrl = c.directUrl;
                            chosenHeight = c.height;
                            break;
                        }
                    }
                }
                if (chosenUrl == null) {
                    for (QualityChoice c : resolved.choices) {
                        if (!"gif".equals(c.id) && c.directUrl != null && !c.directUrl.isEmpty()) {
                            chosenUrl = c.directUrl;
                            chosenHeight = c.height;
                            break;
                        }
                    }
                }
            }
        }

        if (wantGif) {
            String gifFilename = sanitizeFilename(resolved.title, "X_GIF", "gif");
            boolean canUseBundledFfmpeg = false;
            try {
                awaitFfmpegInit(appCtx);
                File ffmpegBin = new File(appCtx.getApplicationInfo().nativeLibraryDir, "libffmpeg.so");
                canUseBundledFfmpeg = (sharedFfmpegInitError == null && ffmpegBin.exists());
            } catch (Throwable ignored) {
                canUseBundledFfmpeg = false;
            }

            if (chosenUrl != null && canUseBundledFfmpeg) {
                File workDir = new File(new File(appCtx.getCacheDir(), "fastlane-gif"), UUID.randomUUID().toString());
                if (!workDir.mkdirs()) {
                    throw new IllegalStateException("Could not create temporary GIF directory.");
                }
                try {
                    File inputMp4 = new File(workDir, "source.mp4");
                    downloadUrlToTempFile(chosenUrl, inputMp4, task, 2, 46, "Downloading X clip…");
                    task.checkCancelled();
                    File outputGif = new File(workDir, "output.gif");
                    int maxSeconds = resolved.isGif ? 30 : 15;
                    runFastLaneMp4ToGifFfmpeg(appCtx, inputMp4, outputGif, maxSeconds, task, 48, 94);
                    task.checkCancelled();
                    if (!outputGif.exists() || outputGif.length() <= 0) {
                        throw new IllegalStateException("FFmpeg produced an empty GIF file.");
                    }
                    task.updateProgress(96, outputGif.length(), outputGif.length(), -1, "Saving GIF to " + folderName + "…");
                    Uri savedUri = MediaFolderSaver.saveFileToUserFolder(appCtx, outputGif, gifFilename, folderName, "image/gif");
                    task.updateProgress(100, outputGif.length(), outputGif.length(), -1, "Saved GIF to device");
                    task.markCompleted(gifFilename, savedUri, "image/gif");
                    return;
                } finally {
                    deleteDir(workDir);
                }
            }

            String apiBase = HutaoNotificationHelper.getApiBaseUrl(appCtx);
            String serverGifUrl = apiBase + "/api/twitter/gif?url=" + URLEncoder.encode(link.url, "UTF-8") +
                "&quality=" + (chosenHeight > 0 ? chosenHeight : "best") +
                "&title=" + URLEncoder.encode(resolved.title != null ? resolved.title : "X GIF", "UTF-8");
            DownloadForegroundService.SavedDownloadResult saved = DownloadForegroundService.downloadDirectUrlToFolder(
                appCtx,
                task,
                serverGifUrl,
                gifFilename,
                folderName,
                "image/gif"
            );
            task.markCompleted(saved.filename, saved.savedUri, saved.mimeType);
            return;
        }

        if (chosenUrl == null) {
            String apiBase = HutaoNotificationHelper.getApiBaseUrl(appCtx);
            chosenUrl = apiBase + "/api/twitter/download?url=" + URLEncoder.encode(link.url, "UTF-8") +
                "&quality=" + (chosenHeight > 0 ? chosenHeight : "best") +
                "&title=" + URLEncoder.encode(resolved.title != null ? resolved.title : "X Video", "UTF-8");
        }
        String filename = sanitizeFilename(resolved.title, resolved.isGif ? "X_GIF" : "X_Video", "mp4");
        DownloadForegroundService.SavedDownloadResult saved = DownloadForegroundService.downloadDirectUrlToFolder(
            appCtx,
            task,
            chosenUrl,
            filename,
            folderName,
            "video/mp4"
        );
        task.markCompleted(saved.filename, saved.savedUri, saved.mimeType);
    }

    private static void downloadUrlToTempFile(
        String rawUrl,
        File destFile,
        DownloadForegroundService.TaskContext task,
        int startPct,
        int endPct,
        String statusLabel
    ) throws Exception {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(rawUrl).openConnection();
            conn.setRequestMethod("GET");
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(12_000);
            conn.setReadTimeout(30_000);
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36");
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IllegalStateException("Media provider returned HTTP " + code);
            }
            long total = conn.getContentLengthLong();
            long loaded = 0L;
            byte[] buf = new byte[16 * 1024];
            try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(destFile)) {
                int read;
                while ((read = in.read(buf)) != -1) {
                    task.checkCancelled();
                    out.write(buf, 0, read);
                    loaded += read;
                    if (total > 0) {
                        int pct = startPct + Math.round((Math.min(1f, loaded / (float) total)) * (endPct - startPct));
                        task.updateProgress(pct, loaded, total, -1, statusLabel);
                    }
                }
            }
            if (!destFile.exists() || destFile.length() <= 0) {
                throw new IllegalStateException("Downloaded source video was empty.");
            }
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static void runFastLaneMp4ToGifFfmpeg(
        Context appCtx,
        File inputMp4,
        File outputGif,
        int maxSeconds,
        DownloadForegroundService.TaskContext task,
        int startPct,
        int endPct
    ) throws Exception {
        File ffmpegBin = new File(appCtx.getApplicationInfo().nativeLibraryDir, "libffmpeg.so");
        File packagesRoot = new File(new File(appCtx.getNoBackupFilesDir(), "youtubedl-android"), "packages");
        String ldLibraryPath =
            new File(packagesRoot, "python/usr/lib").getAbsolutePath() + ":" +
            new File(packagesRoot, "ffmpeg/usr/lib").getAbsolutePath() + ":" +
            new File(packagesRoot, "aria2c/usr/lib").getAbsolutePath();

        List<String> command = new ArrayList<>();
        command.add(ffmpegBin.getAbsolutePath());
        command.add("-y");
        command.add("-i");
        command.add(inputMp4.getAbsolutePath());
        command.add("-t");
        command.add(String.valueOf(Math.max(1, maxSeconds)));
        command.add("-vf");
        command.add(
            "fps=15,scale='min(480,iw)':-2:flags=lanczos," +
            "split[s0][s1];" +
            "[s0]palettegen=max_colors=256:stats_mode=diff[p];" +
            "[s1][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle"
        );
        command.add("-loop");
        command.add("0");
        command.add(outputGif.getAbsolutePath());

        ProcessBuilder pb = new ProcessBuilder(command);
        Map<String, String> env = pb.environment();
        env.put("LD_LIBRARY_PATH", ldLibraryPath);
        env.put("TMPDIR", appCtx.getCacheDir().getAbsolutePath());
        pb.redirectErrorStream(true);

        task.updateProgress(startPct, 0, 0, -1, "Converting to animated GIF…");
        Process process = pb.start();
        Pattern durationPattern = Pattern.compile("Duration:\\s*(\\d+):(\\d+):(\\d+(?:\\.\\d+)?)");
        Pattern timePattern = Pattern.compile("time=(\\d+):(\\d+):(\\d+(?:\\.\\d+)?)");
        double totalSeconds = maxSeconds > 0 ? (double) maxSeconds : 0.0;
        int lastPct = startPct;
        StringBuilder tailLog = new StringBuilder();

        try (BufferedReader reader = new BufferedReader(new InputStreamReader(process.getInputStream()))) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (task.isCancelled()) {
                    process.destroyForcibly();
                    throw new CancellationException("GIF conversion cancelled.");
                }
                if (tailLog.length() > 1200) {
                    tailLog.delete(0, tailLog.length() - 600);
                }
                tailLog.append(line).append('\n');

                if (totalSeconds <= 0.0) {
                    Matcher dm = durationPattern.matcher(line);
                    if (dm.find()) {
                        double parsed = parseFfmpegTimestamp(dm.group(1), dm.group(2), dm.group(3));
                        if (parsed > 0.0) {
                            totalSeconds = maxSeconds > 0 ? Math.min(parsed, maxSeconds) : parsed;
                        }
                    }
                }
                if (totalSeconds > 0.0) {
                    Matcher tm = timePattern.matcher(line);
                    if (tm.find()) {
                        double current = parseFfmpegTimestamp(tm.group(1), tm.group(2), tm.group(3));
                        double ratio = Math.max(0.0, Math.min(1.0, current / totalSeconds));
                        int mapped = startPct + (int) Math.round(ratio * (endPct - startPct));
                        if (mapped > lastPct) {
                            lastPct = mapped;
                            task.updateProgress(mapped, 0, 0, -1, "Converting to animated GIF…");
                        }
                    }
                }
            }
        }

        int exitCode = process.waitFor();
        if (exitCode != 0) {
            Log.e(TAG, "Fast Lane FFmpeg GIF conversion failed (exit " + exitCode + "):\n" + tailLog);
            throw new IllegalStateException("GIF conversion failed (exit code " + exitCode + ").");
        }
    }

    private static double parseFfmpegTimestamp(String hours, String minutes, String seconds) {
        try {
            return Double.parseDouble(hours) * 3600.0
                + Double.parseDouble(minutes) * 60.0
                + Double.parseDouble(seconds);
        } catch (Exception ignored) {
            return 0.0;
        }
    }

    private static void downloadFacebookFastLane(
        Context appCtx,
        DownloadForegroundService.TaskContext task,
        DetectedLink link,
        FastLaneMediaInfo info,
        String qualityId,
        String folderName,
        String fallbackCaption
    ) throws Exception {
        awaitYoutubeDlInit(appCtx);
        if (sharedYoutubeInitError != null) {
            throw new IllegalStateException("Facebook downloader could not start: " + sharedYoutubeInitError);
        }
        boolean isAudio = "audio".equals(qualityId);
        if (isAudio) {
            awaitFfmpegInit(appCtx);
            if (sharedFfmpegInitError != null) {
                throw new IllegalStateException("Facebook MP3 conversion unavailable: " + sharedFfmpegInitError);
            }
        }
        File outDir = new File(new File(appCtx.getCacheDir(), "facebook-downloads"), UUID.randomUUID().toString());
        if (!outDir.mkdirs()) throw new IllegalStateException("Could not create temp directory.");
        try {
            File outputTemplate = new File(outDir, "facebook.%(ext)s");
            YoutubeDLRequest req = createFacebookRequest(link.url)
                .addOption("--write-info-json")
                .addOption("-o", outputTemplate.getAbsolutePath());
            if (isAudio) {
                req.addOption("-x").addOption("--audio-format", "mp3").addOption("--audio-quality", "0");
            } else {
                String fmt = ("sd".equals(qualityId) || "480p".equals(qualityId))
                    ? "best[ext=mp4][height<=480]/best[ext=mp4]/best"
                    : "best[ext=mp4]/best";
                req.addOption("-f", fmt).addOption("--merge-output-format", "mp4");
            }
            YoutubeDL.getInstance().execute(
                req,
                task.taskId,
                createTaskProgressCallback(task, false, isAudio ? "Downloading Facebook audio…" : "Downloading Facebook video…")
            );
            File found = findFirstMediaFile(outDir);
            if (found == null) throw new IllegalStateException("Facebook download failed.");
            String baseTitle = pickBestCaption(
                info != null ? info.title : null,
                readTitleFromYtDlpInfoJson(outDir),
                fallbackCaption
            );
            if (!isGenericMediaTitle(baseTitle)) {
                task.updateTitle("Facebook · " + baseTitle);
            }
            String ext = isAudio ? "mp3" : "mp4";
            String mime = isAudio ? "audio/mpeg" : "video/mp4";
            String filename = sanitizeFilename(baseTitle, "Facebook", ext);
            Uri savedUri = MediaFolderSaver.saveFileToUserFolder(appCtx, found, filename, folderName, mime);
            task.markCompleted(filename, savedUri, mime);
        } finally {
            deleteDir(outDir);
        }
    }

    private static void downloadServerStreamFastLane(
        Context appCtx,
        DownloadForegroundService.TaskContext task,
        DetectedLink link,
        FastLaneMediaInfo info,
        String folderName,
        String fallbackCaption
    ) throws Exception {
        String apiBase = HutaoNotificationHelper.getApiBaseUrl(appCtx);
        String title = pickBestCaption(
            info != null ? info.title : null,
            fallbackCaption,
            link.label + " Media"
        );
        String downloadUrl;
        String ext = "mp4";
        if ("terabox".equals(link.platform)) {
            String fsIdParam = "";
            if (info != null && info.rawJson != null) {
                JSONArray files = info.rawJson.optJSONArray("files");
                if (files != null && files.length() > 0) {
                    JSONObject first = files.optJSONObject(0);
                    if (first != null && !first.optString("fsId", "").isEmpty()) {
                        fsIdParam = "&fsId=" + URLEncoder.encode(first.optString("fsId"), "UTF-8");
                    }
                }
            }
            downloadUrl = apiBase + "/api/terabox/download?url=" + URLEncoder.encode(link.url, "UTF-8") + fsIdParam;
            int dot = title.lastIndexOf('.');
            if (dot > 0 && dot < title.length() - 1) {
                ext = title.substring(dot + 1).replaceAll("[^a-zA-Z0-9]", "");
                if (ext.isEmpty()) ext = "mp4";
            }
        } else {
            downloadUrl = apiBase + "/api/" + link.platform + "/download?url=" +
                URLEncoder.encode(link.url, "UTF-8") + "&title=" + URLEncoder.encode(title, "UTF-8");
            if (info != null && "image".equals(info.mediaType)) {
                ext = "jpg";
            }
        }
        String filename = sanitizeFilename(title, link.label + "_Download", ext);
        DownloadForegroundService.SavedDownloadResult saved = DownloadForegroundService.downloadDirectUrlToFolder(
            appCtx,
            task,
            downloadUrl,
            filename,
            folderName,
            MediaFolderSaver.inferMimeType(filename)
        );
        task.markCompleted(saved.filename, saved.savedUri, saved.mimeType);
    }

    // ── Shared Platform Extraction Helpers ───────────────────────────────────────

    private static JSONObject fetchTikTokInfo(Context appContext, String targetUrl) throws Exception {
        String apiBase = HutaoNotificationHelper.getApiBaseUrl(appContext);
        Exception lastError = null;
        ExecutorService racePool = Executors.newFixedThreadPool(2);
        try {
            CompletionService<JSONObject> completion = new ExecutorCompletionService<>(racePool);
            Future<JSONObject> tikwmFuture = completion.submit(() -> fetchTikTokFromTikwm(targetUrl));
            Future<JSONObject> apiFuture = completion.submit(() -> postJson(apiBase + "/api/tiktok/fetch", targetUrl));

            for (int i = 0; i < 2; i++) {
                try {
                    JSONObject res = completion.take().get();
                    if (isValidTikTokJson(res)) {
                        tikwmFuture.cancel(true);
                        apiFuture.cancel(true);
                        return res;
                    }
                } catch (Exception e) {
                    Throwable cause = e.getCause() != null ? e.getCause() : e;
                    lastError = cause instanceof Exception ? (Exception) cause : new Exception(cause.getMessage());
                }
            }
        } finally {
            racePool.shutdownNow();
        }

        // On-device yt-dlp fallback
        try {
            awaitYoutubeDlInit(appContext);
            if (sharedYoutubeInitError == null) {
                YoutubeDLRequest req = new YoutubeDLRequest(targetUrl)
                    .addOption("--no-playlist")
                    .addOption("--no-warnings")
                    .addOption("--no-check-certificates")
                    .addOption("--socket-timeout", "15");
                VideoInfo info = YoutubeDL.getInstance().getInfo(req);
                if (info != null) {
                    String hdUrl = null, normalUrl = null, lowUrl = null, audioUrl = null;
                    int bestHd = -1, bestNormal = -1, lowest = Integer.MAX_VALUE;
                    ArrayList<VideoFormat> formats = info.getFormats();
                    if (formats != null) {
                        for (VideoFormat fmt : formats) {
                            if (fmt == null || fmt.getUrl() == null) continue;
                            String u = fmt.getUrl();
                            boolean hasV = fmt.getVcodec() != null && !"none".equalsIgnoreCase(fmt.getVcodec());
                            boolean hasA = fmt.getAcodec() != null && !"none".equalsIgnoreCase(fmt.getAcodec());
                            int h = fmt.getHeight();
                            if (!hasV && hasA && audioUrl == null) audioUrl = u;
                            if (hasV) {
                                if (h > bestHd) { bestHd = h; hdUrl = u; }
                                if (hasA && h >= bestNormal) { bestNormal = h; normalUrl = u; }
                                if (hasA && h > 0 && h < lowest) { lowest = h; lowUrl = u; }
                            }
                        }
                    }
                    if (hdUrl == null) hdUrl = info.getUrl();
                    if (normalUrl == null) normalUrl = hdUrl;
                    if (lowUrl == null) lowUrl = normalUrl;
                    if (hdUrl != null || audioUrl != null) {
                        JSONObject dl = new JSONObject();
                        dl.put("hd", hdUrl != null ? hdUrl : JSONObject.NULL);
                        dl.put("normal", normalUrl != null ? normalUrl : JSONObject.NULL);
                        dl.put("low", lowUrl != null ? lowUrl : JSONObject.NULL);
                        dl.put("audio", audioUrl != null ? audioUrl : JSONObject.NULL);
                        JSONObject out = new JSONObject();
                        String caption = pickBestCaption(info.getTitle(), info.getDescription());
                        out.put("id", info.getId() != null ? info.getId() : "");
                        out.put("title", caption != null ? caption : "TikTok video");
                        if (caption != null) out.put("caption", caption);
                        out.put("author", info.getUploader() != null ? info.getUploader() : "TikTok");
                        out.put("thumbnail", info.getThumbnail() != null ? info.getThumbnail() : JSONObject.NULL);
                        out.put("duration", Math.max(0, info.getDuration()));
                        out.put("downloadUrls", dl);
                        out.put("photos", new JSONArray());
                        return out;
                    }
                }
            }
        } catch (Throwable ignored) {
        }

        if (lastError != null) throw lastError;
        throw new IllegalStateException("Could not fetch this TikTok video.");
    }

    private static boolean isValidTikTokJson(JSONObject obj) {
        if (obj == null) return false;
        JSONArray photos = obj.optJSONArray("photos");
        if (photos != null && photos.length() > 0) return true;
        JSONObject dl = obj.optJSONObject("downloadUrls");
        return dl != null && (
            optNullableString(dl, "hd") != null ||
            optNullableString(dl, "normal") != null ||
            optNullableString(dl, "low") != null ||
            optNullableString(dl, "audio") != null
        );
    }

    private static JSONObject fetchTikTokFromTikwm(String targetUrl) throws Exception {
        String[] endpoints = { "https://www.tikwm.com/api/", "https://tikwm.com/api/" };
        Exception lastErr = null;
        for (String endpoint : endpoints) {
            HttpURLConnection conn = null;
            try {
                byte[] payload = ("url=" + URLEncoder.encode(targetUrl, "UTF-8") + "&hd=1").getBytes(StandardCharsets.UTF_8);
                URL parsed = new URL(endpoint);
                conn = (HttpURLConnection) parsed.openConnection();
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setConnectTimeout(10_000);
                conn.setReadTimeout(22_000);
                conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
                conn.setRequestProperty("Accept", "application/json, text/plain, */*");
                conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36");
                try (OutputStream out = conn.getOutputStream()) {
                    out.write(payload);
                }
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    lastErr = new IllegalStateException("TikWM returned HTTP " + code);
                    continue;
                }
                JSONObject json = new JSONObject(readBody(conn.getInputStream()));
                if (json.optInt("code", -1) != 0) {
                    lastErr = new IllegalStateException(json.optString("msg", "Could not fetch TikTok video."));
                    continue;
                }
                JSONObject d = json.optJSONObject("data");
                if (d == null) continue;
                JSONObject author = d.optJSONObject("author");
                String authorName = author != null && !author.optString("nickname", "").isEmpty()
                    ? author.optString("nickname")
                    : (author != null ? author.optString("unique_id", "TikTok") : "TikTok");
                JSONArray images = d.optJSONArray("images");
                JSONArray photos = new JSONArray();
                if (images != null) {
                    for (int i = 0; i < images.length(); i++) {
                        String u = normalizeTikwmUrl(images.optString(i, ""));
                        if (u != null) photos.put(u);
                    }
                }
                String play = normalizeTikwmUrl(d.optString("play", ""));
                String hdplay = normalizeTikwmUrl(d.optString("hdplay", ""));
                String wmplay = normalizeTikwmUrl(d.optString("wmplay", ""));
                String music = normalizeTikwmUrl(d.optString("music", ""));
                JSONObject dl = new JSONObject();
                dl.put("hd", hdplay != null ? hdplay : (play != null ? play : JSONObject.NULL));
                dl.put("normal", play != null ? play : JSONObject.NULL);
                dl.put("low", wmplay != null ? wmplay : (play != null ? play : JSONObject.NULL));
                dl.put("audio", music != null ? music : JSONObject.NULL);
                String cover = normalizeTikwmUrl(d.optString("cover", ""));
                if (cover == null) cover = normalizeTikwmUrl(d.optString("origin_cover", ""));
                String caption = pickBestCaption(
                    optNullableString(d, "title"),
                    optNullableString(d, "caption"),
                    optNullableString(d, "desc"),
                    optNullableString(d, "description")
                );
                String rawId = optNullableString(d, "id");
                if (rawId == null) rawId = optNullableString(d, "aweme_id");
                JSONObject musicInfo = d.optJSONObject("music_info");
                JSONObject musicObj = new JSONObject();
                musicObj.put("title", musicInfo != null && optNullableString(musicInfo, "title") != null ? optNullableString(musicInfo, "title") : "");
                musicObj.put("author", musicInfo != null && optNullableString(musicInfo, "author") != null ? optNullableString(musicInfo, "author") : "");
                JSONObject out = new JSONObject();
                out.put("id", rawId != null ? rawId : "");
                out.put("title", caption != null ? caption : "TikTok video");
                if (caption != null) out.put("caption", caption);
                out.put("author", authorName);
                out.put("thumbnail", cover != null ? cover : JSONObject.NULL);
                out.put("duration", d.optInt("duration", 0));
                out.put("downloadUrls", downloadUrlsOr(dl));
                out.put("photos", photos);
                out.put("music", musicObj);
                return out;
            } catch (Exception e) {
                lastErr = e;
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        if (lastErr != null) throw lastErr;
        throw new IllegalStateException("TikTok video unavailable.");
    }

    private static String normalizeTikwmUrl(String raw) {
        if (raw == null) return null;
        String clean = raw.trim();
        if (clean.isEmpty() || "null".equalsIgnoreCase(clean)) return null;
        if (clean.startsWith("//")) return "https:" + clean;
        if (clean.startsWith("/")) return "https://www.tikwm.com" + clean;
        return clean;
    }

    private static JSONObject fetchSocialVideoInfo(Context appContext, String platform, String rawUrl) throws Exception {
        String providerName = "instagram".equals(platform) ? "Instagram" : "Pinterest";
        String canonicalUrl = SocialMediaExtractor.resolveCanonicalUrl(platform, rawUrl);
        SocialMediaExtractor.ExtractedMedia direct = "instagram".equals(platform)
            ? SocialMediaExtractor.extractInstagram(canonicalUrl)
            : SocialMediaExtractor.extractPinterest(canonicalUrl);

        if (direct != null && direct.hasDownloadableVideo()) {
            JSONObject data = new JSONObject();
            data.put("title", direct.title);
            data.put("thumbnail", direct.thumbnail != null ? direct.thumbnail : JSONObject.NULL);
            data.put("channelName", !direct.channelName.isEmpty() ? direct.channelName : providerName);
            data.put("duration", direct.duration);
            data.put("height", direct.height != null ? direct.height : 1080);
            data.put("mediaType", "video");
            data.put("directUrl", direct.directUrl != null ? direct.directUrl : (direct.hlsUrl != null ? direct.hlsUrl : JSONObject.NULL));
            return data;
        }

        try {
            awaitYoutubeDlInit(appContext);
            if (sharedYoutubeInitError == null) {
                YoutubeDLRequest req = new YoutubeDLRequest(canonicalUrl)
                    .addOption("--no-playlist")
                    .addOption("--playlist-items", "1")
                    .addOption("--no-warnings")
                    .addOption("--no-check-certificates")
                    .addOption("--socket-timeout", "12");
                if ("pinterest".equals(platform)) {
                    req.addOption("--add-header", "Referer:https://www.pinterest.com/");
                }
                VideoInfo info = YoutubeDL.getInstance().getInfo(req);
                if (info != null) {
                    JSONObject data = new JSONObject();
                    data.put("title", info.getTitle() != null && !info.getTitle().isEmpty() ? info.getTitle() : providerName + " Video");
                    data.put("thumbnail", info.getThumbnail() != null ? info.getThumbnail() : JSONObject.NULL);
                    data.put("channelName", info.getUploader() != null && !info.getUploader().isEmpty() ? info.getUploader() : providerName);
                    data.put("duration", Math.max(0, info.getDuration()));
                    data.put("height", info.getHeight() > 0 ? info.getHeight() : 1080);
                    data.put("mediaType", "video");
                    data.put("directUrl", JSONObject.NULL);
                    return data;
                }
            }
        } catch (Throwable ignored) {
        }

        if (direct != null && direct.hasDownloadableImage()) {
            JSONObject data = new JSONObject();
            data.put("title", direct.title);
            data.put("thumbnail", direct.thumbnail != null ? direct.thumbnail : JSONObject.NULL);
            data.put("channelName", !direct.channelName.isEmpty() ? direct.channelName : providerName);
            data.put("duration", 0);
            data.put("height", JSONObject.NULL);
            data.put("mediaType", "image");
            data.put("directUrl", direct.directUrl != null ? direct.directUrl : JSONObject.NULL);
            return data;
        }

        throw new IllegalStateException("Could not fetch this " + providerName + " media.");
    }

    private static JSONObject fetchTwitterInfo(Context appContext, String targetUrl) throws Exception {
        String apiBase = HutaoNotificationHelper.getApiBaseUrl(appContext);
        Matcher idMatcher = Pattern.compile("/status(?:es)?/(\\d+)", Pattern.CASE_INSENSITIVE).matcher(targetUrl);
        if (idMatcher.find()) {
            try {
                String statusId = idMatcher.group(1);
                JSONObject root = getJson("https://api.fxtwitter.com/i/status/" + statusId);
                if (root.optInt("code", 0) == 200) {
                    JSONObject tweet = root.optJSONObject("tweet");
                    JSONObject media = tweet != null ? tweet.optJSONObject("media") : null;
                    JSONArray videos = media != null ? media.optJSONArray("videos") : null;
                    if (videos == null || videos.length() == 0) {
                        JSONArray all = media != null ? media.optJSONArray("all") : null;
                        videos = new JSONArray();
                        if (all != null) {
                            for (int i = 0; i < all.length(); i++) {
                                JSONObject item = all.optJSONObject(i);
                                if (item == null) continue;
                                String itemType = item.optString("type", "").toLowerCase(Locale.ROOT);
                                if ("video".equals(itemType) || "gif".equals(itemType)) {
                                    videos.put(item);
                                }
                            }
                        }
                    }
                    if (videos != null && videos.length() > 0) {
                        JSONObject primary = videos.getJSONObject(0);
                        JSONArray rawFormats = primary.optJSONArray("formats");
                        TreeMap<Integer, String> byHeight = new TreeMap<>((a, b) -> b.compareTo(a));
                        Map<Integer, Integer> bestScoreByHeight = new LinkedHashMap<>();
                        if (rawFormats != null) {
                            for (int i = 0; i < rawFormats.length(); i++) {
                                JSONObject fmt = rawFormats.optJSONObject(i);
                                if (fmt == null) continue;
                                String u = fmt.optString("url", "");
                                if (!u.startsWith("https://video.twimg.com/")) continue;
                                String container = fmt.optString("container", "");
                                if (!"mp4".equalsIgnoreCase(container) && !u.toLowerCase(Locale.ROOT).contains(".mp4")) continue;
                                Matcher dm = Pattern.compile("/(\\d{2,4})x(\\d{2,4})/").matcher(u);
                                int h = dm.find() ? Integer.parseInt(dm.group(2)) : (primary.optInt("height", 0) > 0 ? primary.optInt("height") : 480);
                                int bitrate = fmt.optInt("bitrate", 0);
                                boolean isH264 = "h264".equalsIgnoreCase(fmt.optString("codec", ""));
                                int score = bitrate + (isH264 ? 1_000_000_000 : 0);
                                Integer prevScore = bestScoreByHeight.get(h);
                                if (prevScore == null || score > prevScore) {
                                    bestScoreByHeight.put(h, score);
                                    byHeight.put(h, u);
                                }
                            }
                        }
                        String primaryUrl = primary.optString("url", "");
                        if (byHeight.isEmpty() && primaryUrl.startsWith("https://video.twimg.com/") &&
                            primaryUrl.toLowerCase(Locale.ROOT).contains(".mp4")) {
                            int h = primary.optInt("height", 0) > 0 ? primary.optInt("height") : 480;
                            byHeight.put(h, primaryUrl);
                        }
                        if (!byHeight.isEmpty()) {
                            boolean isGif = "gif".equalsIgnoreCase(primary.optString("type", "")) ||
                                primaryUrl.contains("/tweet_video/");
                            JSONArray formatsOut = new JSONArray();
                            for (Map.Entry<Integer, String> entry : byHeight.entrySet()) {
                                if (entry.getValue().contains("/tweet_video/")) {
                                    isGif = true;
                                }
                                JSONObject f = new JSONObject();
                                f.put("height", entry.getKey());
                                f.put("qualityLabel", entry.getKey() + "p");
                                f.put("downloadUrl", entry.getValue());
                                formatsOut.put(f);
                            }
                            JSONObject author = tweet.optJSONObject("author");
                            String channel = author != null && !author.optString("name", "").isEmpty()
                                ? author.optString("name")
                                : (author != null && !author.optString("screen_name", "").isEmpty()
                                    ? author.optString("screen_name")
                                    : "X Creator");
                            JSONObject out = new JSONObject();
                            out.put("title", !tweet.optString("text", "").trim().isEmpty()
                                ? tweet.optString("text").trim()
                                : (isGif ? "X GIF" : "X Video"));
                            out.put("channelName", channel);
                            out.put("thumbnail", optNullableString(primary, "thumbnail_url") != null ? primary.optString("thumbnail_url") : JSONObject.NULL);
                            out.put("duration", (int) Math.round(primary.optDouble("duration", 0)));
                            out.put("isGif", isGif);
                            out.put("formats", formatsOut);
                            return out;
                        }
                    }
                }
            } catch (Exception ignored) {
            }
        }
        return getJson(apiBase + "/api/twitter/info?url=" + URLEncoder.encode(targetUrl, "UTF-8"));
    }

    // ── YouTube Client Profiles & Fallback ───────────────────────────────────────

    private static final class YouTubeProfile {
        final String extractorArgs;
        final boolean forceIpv4;
        final String label;

        YouTubeProfile(String extractorArgs, boolean forceIpv4, String label) {
            this.extractorArgs = extractorArgs;
            this.forceIpv4 = forceIpv4;
            this.label = label;
        }
    }

    private static final YouTubeProfile[] YOUTUBE_PROFILES = new YouTubeProfile[] {
        new YouTubeProfile("youtube:skip=translated_subs", false, "standard stream"),
        new YouTubeProfile("youtube:player_client=android_vr,ios;skip=translated_subs", false, "mobile stream"),
        new YouTubeProfile("youtube:player_client=tv,web_safari;skip=translated_subs", true, "TV stream"),
        new YouTubeProfile("youtube:player_client=android,mweb,web_embedded;skip=translated_subs", true, "fallback stream"),
    };

    private static YoutubeDLRequest createYouTubeRequest(String url, YouTubeProfile profile, boolean clearCache) {
        YoutubeDLRequest req = new YoutubeDLRequest(url)
            .addOption("--no-playlist")
            .addOption("--no-warnings")
            .addOption("--no-check-certificates")
            .addOption("--no-cache-dir")
            .addOption("--retries", "3")
            .addOption("--fragment-retries", "3")
            .addOption("--extractor-args", profile.extractorArgs)
            .addOption("--socket-timeout", "15");
        if (profile.forceIpv4) req.addOption("--force-ipv4");
        if (clearCache) req.addOption("--rm-cache-dir");
        return req;
    }

    private static VideoInfo fetchYouTubeVideoInfoWithFallback(
        Context appContext,
        String url,
        DownloadForegroundService.TaskContext task
    ) throws Exception {
        Throwable lastErr = null;
        for (int i = 0; i < YOUTUBE_PROFILES.length; i++) {
            if (task != null) task.checkCancelled();
            try {
                VideoInfo info = YoutubeDL.getInstance().getInfo(createYouTubeRequest(url, YOUTUBE_PROFILES[i], false));
                if (info != null && info.getFormats() != null && !info.getFormats().isEmpty()) {
                    return info;
                }
                if (info != null && i == YOUTUBE_PROFILES.length - 1) return info;
            } catch (CancellationException cancelled) {
                throw cancelled;
            } catch (Throwable err) {
                lastErr = err;
            }
        }
        if (tryImmediateYtDlpUpdateIfBlocked(appContext, lastErr, task)) {
            return YoutubeDL.getInstance().getInfo(createYouTubeRequest(url, YOUTUBE_PROFILES[0], true));
        }
        if (lastErr instanceof Exception) throw (Exception) lastErr;
        throw new IllegalStateException("Could not read YouTube video details.");
    }

    private static File downloadYouTubeFile(
        Context appContext,
        String url,
        String formatStr,
        String requestId,
        DownloadForegroundService.TaskContext task
    ) throws Exception {
        boolean audio = "audio".equals(formatStr);
        boolean isHeightPreset = formatStr != null && formatStr.matches("\\d{3,4}p");
        boolean multiStream = !audio;
        String selector;
        if (audio) {
            selector = "bestaudio[ext=m4a]/bestaudio/best";
        } else if (isHeightPreset) {
            String h = formatStr.substring(0, formatStr.length() - 1);
            selector = "bestvideo[height<=" + h + "][vcodec^=avc1]+bestaudio[ext=m4a]/" +
                "bestvideo[height<=" + h + "][ext=mp4]+bestaudio[ext=m4a]/" +
                "bestvideo[height<=" + h + "]+bestaudio/" +
                "best[height<=" + h + "][ext=mp4]/best[height<=" + h + "]/best";
        } else {
            selector = "bestvideo[vcodec^=avc1]+bestaudio[ext=m4a]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best[ext=mp4]/best";
        }

        File outputDir = new File(new File(appContext.getCacheDir(), "youtube-downloads"), UUID.randomUUID().toString());
        if (!outputDir.mkdirs()) throw new IllegalStateException("Could not create temp YouTube directory.");
        File outputTemplate = new File(outputDir, "youtube.%(ext)s");
        Exception lastErr = null;

        for (int i = 0; i < YOUTUBE_PROFILES.length; i++) {
            task.checkCancelled();
            if (i > 0) {
                deleteDir(outputDir);
                if (!outputDir.mkdirs()) throw new IllegalStateException("Could not reset temp directory.");
            }
            try {
                YoutubeDLRequest req = createYouTubeRequest(url, YOUTUBE_PROFILES[i], false)
                    .addOption("-f", selector)
                    .addOption("--write-info-json")
                    .addOption("-o", outputTemplate.getAbsolutePath());
                if (audio) {
                    req.addOption("--extract-audio").addOption("--audio-format", "m4a");
                } else {
                    req.addOption("--merge-output-format", "mp4").addOption("--remux-video", "mp4");
                }
                YoutubeDL.getInstance().execute(
                    req,
                    requestId,
                    createTaskProgressCallback(task, multiStream, audio ? "Downloading YouTube audio…" : "Downloading YouTube video…")
                );
                return outputDir;
            } catch (CancellationException cancelled) {
                deleteDir(outputDir);
                throw cancelled;
            } catch (Exception err) {
                lastErr = err;
            }
        }

        if (tryImmediateYtDlpUpdateIfBlocked(appContext, lastErr, task)) {
            deleteDir(outputDir);
            if (outputDir.mkdirs()) {
                try {
                    YoutubeDLRequest req = createYouTubeRequest(url, YOUTUBE_PROFILES[0], true)
                        .addOption("-f", selector)
                        .addOption("--write-info-json")
                        .addOption("-o", outputTemplate.getAbsolutePath());
                    if (audio) {
                        req.addOption("--extract-audio").addOption("--audio-format", "m4a");
                    } else {
                        req.addOption("--merge-output-format", "mp4").addOption("--remux-video", "mp4");
                    }
                    YoutubeDL.getInstance().execute(
                        req,
                        requestId,
                        createTaskProgressCallback(task, multiStream, "Downloading YouTube…")
                    );
                    return outputDir;
                } catch (Exception err) {
                    lastErr = err;
                }
            }
        }

        deleteDir(outputDir);
        throw lastErr != null ? lastErr : new IllegalStateException("YouTube download failed.");
    }

    private static boolean tryImmediateYtDlpUpdateIfBlocked(
        Context appContext,
        Throwable err,
        DownloadForegroundService.TaskContext task
    ) {
        if (err == null) return false;
        String msg = err.getMessage() != null ? err.getMessage().toLowerCase(Locale.ROOT) : "";
        boolean retryable = msg.contains("403") || msg.contains("forbidden") || msg.contains("nsig") ||
            msg.contains("sabr") || msg.contains("signature") || msg.contains("unable to extract");
        if (!retryable || !YOUTUBE_EMERGENCY_UPDATE_ATTEMPTED.compareAndSet(false, true)) return false;
        try {
            if (task != null) {
                task.checkCancelled();
                task.updateProgress(10, 0, 0, -1, "Updating YouTube engine…");
            }
            YoutubeDL.UpdateStatus status = YoutubeDL.getInstance().updateYoutubeDL(appContext, YoutubeDL.UpdateChannel._NIGHTLY);
            return status == YoutubeDL.UpdateStatus.DONE;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static File findYouTubeOutput(File outputDir, boolean audio) {
        File[] files = outputDir.listFiles();
        File fallback = null;
        if (files != null) {
            for (File file : files) {
                String name = file.getName().toLowerCase(Locale.ROOT);
                if (!file.isFile() || file.length() <= 0 || name.endsWith(".part") || name.endsWith(".ytdl") || name.endsWith(".json")) continue;
                boolean preferred = audio ? name.endsWith(".m4a") : name.endsWith(".mp4");
                if (preferred) return file;
                if (fallback == null) fallback = file;
            }
        }
        if (fallback != null) return fallback;
        throw new IllegalStateException("YouTube download produced no media file.");
    }

    private static YoutubeDLRequest createFacebookRequest(String url) {
        return new YoutubeDLRequest(url)
            .addOption("--no-playlist")
            .addOption("--no-warnings")
            .addOption("--no-check-certificates")
            .addOption("--socket-timeout", "12")
            .addOption("--add-header", "Referer:https://www.facebook.com/");
    }

    private static Function3<Float, Long, String, Unit> createTaskProgressCallback(
        DownloadForegroundService.TaskContext task,
        boolean multiStream,
        String defaultStatus
    ) {
        final int[] lastPct = { -1 };
        final float[] prevRaw = { -1f };
        final int[] streamIdx = { 0 };
        return (progress, etaInSeconds, line) -> {
            if (task.isCancelled()) return Unit.INSTANCE;
            String safeLine = line != null ? line : "";
            float raw = progress != null ? progress : -1f;
            long eta = etaInSeconds != null ? etaInSeconds : -1L;

            if (safeLine.contains("[Merger]") || safeLine.contains("[VideoRemuxer]")) {
                task.updateProgress(90, 0, 0, -1, "Merging video & audio…");
                return Unit.INSTANCE;
            }
            if (safeLine.contains("[ExtractAudio]")) {
                task.updateProgress(90, 0, 0, -1, "Converting audio…");
                return Unit.INSTANCE;
            }
            if (raw >= 0f) {
                if (multiStream && streamIdx[0] == 0 && prevRaw[0] >= 80f && raw < 15f) {
                    streamIdx[0] = 1;
                }
                prevRaw[0] = raw;
                int mapped;
                String status;
                if (multiStream) {
                    if (streamIdx[0] == 0) {
                        mapped = 4 + Math.round((Math.min(100f, raw) / 100f) * 62f);
                        status = "Downloading video stream…";
                    } else {
                        mapped = 66 + Math.round((Math.min(100f, raw) / 100f) * 20f);
                        status = "Downloading audio stream…";
                    }
                } else {
                    mapped = 4 + Math.round((Math.min(100f, raw) / 100f) * 86f);
                    status = defaultStatus;
                }
                if (mapped > lastPct[0]) {
                    lastPct[0] = mapped;
                    task.updateProgress(mapped, 0, 0, eta, status);
                }
            }
            return Unit.INSTANCE;
        };
    }

    // ── Small Utilities ──────────────────────────────────────────────────────────

    private static JSONObject getJson(String url) throws Exception {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(10_000);
            conn.setReadTimeout(25_000);
            conn.setRequestProperty("Accept", "application/json");
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IllegalStateException("Server returned HTTP " + code);
            }
            return new JSONObject(readBody(conn.getInputStream()));
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static JSONObject postJson(String endpoint, String targetUrl) throws Exception {
        HttpURLConnection conn = null;
        try {
            JSONObject body = new JSONObject();
            body.put("url", targetUrl);
            byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
            conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setConnectTimeout(10_000);
            conn.setReadTimeout(25_000);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Accept", "application/json");
            try (OutputStream out = conn.getOutputStream()) {
                out.write(payload);
            }
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IllegalStateException("Server returned HTTP " + code);
            }
            return new JSONObject(readBody(conn.getInputStream()));
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String readBody(InputStream in) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) sb.append(line);
        }
        return sb.toString();
    }

    private static File findFirstMediaFile(File dir) {
        File[] files = dir.listFiles();
        File fallback = null;
        if (files != null) {
            for (File f : files) {
                if (!f.isFile() || f.length() <= 0) continue;
                String n = f.getName().toLowerCase(Locale.ROOT);
                if (n.endsWith(".part") || n.endsWith(".ytdl") || n.endsWith(".json")) continue;
                if (n.endsWith(".mp4") || n.endsWith(".mp3") || n.endsWith(".m4a")) return f;
                if (fallback == null) fallback = f;
            }
        }
        return fallback;
    }

    private static JSONObject downloadUrlsOr(JSONObject dl) {
        return dl != null ? dl : new JSONObject();
    }

    private static void deleteDir(File dir) {
        if (dir == null || !dir.exists()) return;
        File[] children = dir.listFiles();
        if (children != null) {
            for (File c : children) {
                if (c.isDirectory()) deleteDir(c);
                else c.delete();
            }
        }
        dir.delete();
    }

    private static String optNullableString(JSONObject obj, String key) {
        if (obj == null || obj.isNull(key)) return null;
        String val = obj.optString(key, "").trim();
        return (val.isEmpty() || "null".equalsIgnoreCase(val) || "undefined".equalsIgnoreCase(val)) ? null : val;
    }

    private static final Pattern GENERIC_MEDIA_TITLE_PATTERN = Pattern.compile(
        "^(tiktok|youtube|facebook|instagram|pinterest|reddit|threads|twitter|x)(\\s+(video|audio|photo|image|gif|media|download|reel|post))?(\\s*#?\\d+)?$",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern KNOWN_MEDIA_EXT_PATTERN = Pattern.compile(
        "\\.(mp4|webm|mov|mkv|avi|3gp|mp3|m4a|wav|ogg|opus|flac|aac|gif|jpe?g|png|webp|bmp|avif|zip)$",
        Pattern.CASE_INSENSITIVE
    );

    private static boolean isGenericMediaTitle(String value) {
        if (value == null) return true;
        String cleaned = value.trim();
        if (cleaned.isEmpty()) return true;
        String lower = cleaned.toLowerCase(Locale.ROOT);
        if ("null".equals(lower) || "undefined".equals(lower) || "untitled".equals(lower) ||
            "unknown".equals(lower) || "media".equals(lower) || "download".equals(lower) ||
            "video".equals(lower) || "audio".equals(lower) || "original sound".equals(lower)) {
            return true;
        }
        return GENERIC_MEDIA_TITLE_PATTERN.matcher(cleaned).matches();
    }

    private static final Pattern SHARED_BOILERPLATE_PATTERN = Pattern.compile(
        "^(check out|watch|see this|shared via|download|look at this).*\\b(tiktok|youtube|instagram|facebook|twitter|pinterest|reddit|threads|x)\\b.*$|" +
        "^(tiktok|youtube|instagram|facebook|twitter|pinterest|reddit|threads|x)\\s*[:\\-–—·]?\\s*$",
        Pattern.CASE_INSENSITIVE
    );

    public static String pickSharedCaptionFallback(String... candidates) {
        for (String raw : candidates) {
            String cleaned = cleanSharedCaptionFallback(raw);
            if (cleaned != null) return cleaned;
        }
        return null;
    }

    private static String cleanSharedCaptionFallback(String raw) {
        if (raw == null) return null;
        String cleaned = raw
            .replaceAll("(?i)https?://\\S+", "")
            .replaceAll("(?i)^watch\\s+[\"“”']?(.+?)[\"“”']?\\s+on\\s+youtube\\s*$", "$1")
            .replaceAll("(?i)^check out\\s+.+?\\s+video!\\s*", "")
            .replaceAll("\\s+", " ")
            .trim();
        if (cleaned.length() < 2) return null;
        if (isGenericMediaTitle(cleaned)) return null;
        if (SHARED_BOILERPLATE_PATTERN.matcher(cleaned).matches()) return null;
        return cleaned;
    }

    private static String pickBestCaption(String... candidates) {
        String firstNonEmpty = null;
        for (String raw : candidates) {
            if (raw == null) continue;
            String trimmed = raw.trim();
            if (trimmed.isEmpty() || "null".equalsIgnoreCase(trimmed) || "undefined".equalsIgnoreCase(trimmed)) {
                continue;
            }
            if (firstNonEmpty == null) firstNonEmpty = trimmed;
            if (!isGenericMediaTitle(trimmed)) return trimmed;
        }
        return firstNonEmpty;
    }

    private static String extractTikTokCaption(JSONObject obj, boolean preferMusicFallback) {
        if (obj == null) return null;
        String caption = pickBestCaption(
            optNullableString(obj, "caption"),
            optNullableString(obj, "title"),
            optNullableString(obj, "desc"),
            optNullableString(obj, "description")
        );
        if (!isGenericMediaTitle(caption)) {
            return caption;
        }
        if (preferMusicFallback) {
            JSONObject music = obj.optJSONObject("music");
            String musicTitle = music != null ? optNullableString(music, "title") : null;
            if (!isGenericMediaTitle(musicTitle)) {
                return musicTitle;
            }
        }
        return caption;
    }

    private static String readTitleFromYtDlpInfoJson(File dir) {
        if (dir == null || !dir.isDirectory()) return null;
        File[] files = dir.listFiles();
        if (files == null) return null;
        for (File f : files) {
            if (f == null || !f.isFile() || f.length() <= 0) continue;
            if (!f.getName().toLowerCase(Locale.ROOT).endsWith(".info.json")) continue;
            try (FileInputStream in = new FileInputStream(f)) {
                JSONObject info = new JSONObject(readBody(in));
                String candidate = pickBestCaption(
                    optNullableString(info, "title"),
                    optNullableString(info, "fulltitle"),
                    optNullableString(info, "alt_title"),
                    optNullableString(info, "description")
                );
                if (!isGenericMediaTitle(candidate)) {
                    return candidate;
                }
            } catch (Throwable ignored) {
            }
        }
        return null;
    }

    private static String firstNonEmpty(String... values) {
        for (String v : values) {
            if (v != null && !v.trim().isEmpty()) return v.trim();
        }
        return null;
    }

    private static String sanitizeFilename(String rawTitle, String fallbackBase, String ext) {
        int maxLen = 96;
        String cleaned = (rawTitle != null ? rawTitle : "")
            .replaceAll("[<>:\"/\\\\|?*\\x00-\\x1f]", " ")
            .replaceAll("\\s+", " ")
            .trim();
        if (cleaned.length() > maxLen) {
            int cut = cleaned.lastIndexOf(' ', maxLen);
            cleaned = (cut >= maxLen - 28 ? cleaned.substring(0, cut) : cleaned.substring(0, maxLen)).trim();
        }
        cleaned = cleaned.replaceAll("[.\\s]+$", "").trim();
        if (cleaned.isEmpty() || cleaned.equals(".") || cleaned.equals("..")) cleaned = fallbackBase;
        return ensureExtension(cleaned, ext);
    }

    private static String ensureExtension(String filename, String ext) {
        String suffix = "." + ext;
        if (filename.toLowerCase(Locale.ROOT).endsWith(suffix.toLowerCase(Locale.ROOT))) return filename;
        String base = KNOWN_MEDIA_EXT_PATTERN.matcher(filename).replaceFirst("").replaceAll("[.\\s]+$", "").trim();
        if (base.isEmpty()) base = filename;
        return base + suffix;
    }
}
