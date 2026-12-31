package com.hutaotik.app;

import android.accessibilityservice.AccessibilityService;
import android.content.ComponentName;
import android.content.Context;
import android.provider.Settings;
import android.text.TextUtils;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;

import java.lang.ref.WeakReference;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Optional read-only AccessibilityService used solely when the user enables
 * HutaoTik's Floating Window feature to detect supported video URLs currently
 * visible in the foreground browser or app (e.g. X/Twitter, TikTok, YouTube,
 * Instagram, Facebook, Reddit, Pinterest, Threads, TeraBox).
 *
 * Strictly ignores password fields, never logs keystrokes, and never transmits
 * screen text off-device.
 */
public class HutaoAccessibilityService extends AccessibilityService {
    private static final int MAX_NODES_TO_SCAN = 220;
    private static final long LAST_URL_TTL_MS = 2 * 60 * 1000L;

    private static final String[] ADDRESS_BAR_HINTS = {
        "url_bar",
        "location_bar",
        "address_bar",
        "mozac_browser_toolbar_url_view",
        "search_box_text",
        "omnibox",
        "url_field",
        "bro_omnibar_address_title_text",
        "url"
    };

    private static final long BROWSER_SCAN_THROTTLE_MS = 700L;

    private static final Set<String> SUPPORTED_MEDIA_PACKAGES = new HashSet<>(Arrays.asList(
        "com.zhiliaoapp.musically",
        "com.ss.android.ugc.trill",
        "com.ss.android.ugc.trill.go",
        "com.zhiliaoapp.musically.go",
        "com.twitter.android",
        "com.twitter.android.lite",
        "com.instagram.android",
        "com.instagram.lite",
        "com.instagram.barcelona",
        "com.google.android.youtube",
        "com.google.android.apps.youtube.music",
        "app.revanced.android.youtube",
        "app.rvx.android.youtube",
        "com.facebook.katana",
        "com.facebook.lite",
        "com.facebook.wakizashi",
        "com.pinterest",
        "com.pinterest.twa",
        "com.reddit.frontpage",
        "com.spotify.music",
        "com.spotify.lite",
        "com.dubox.drive",
        "com.terabox.client"
    ));

    private static final Set<String> BROWSER_PACKAGES = new HashSet<>(Arrays.asList(
        "com.android.chrome",
        "com.chrome.beta",
        "com.chrome.dev",
        "com.chrome.canary",
        "org.mozilla.firefox",
        "org.mozilla.firefox_beta",
        "org.mozilla.fenix",
        "com.microsoft.emmx",
        "com.brave.browser",
        "com.opera.browser",
        "com.opera.mini.native",
        "com.opera.gx",
        "com.sec.android.app.sbrowser",
        "com.duckduckgo.mobile.android",
        "com.kiwibrowser.browser",
        "com.vivaldi.browser",
        "mark.via.gp"
    ));

    private static volatile WeakReference<HutaoAccessibilityService> instanceRef =
        new WeakReference<>(null);
    private static volatile String lastDetectedUrl = null;
    private static volatile long lastDetectedAtMs = 0L;
    private static volatile String lastForegroundPackage = "";
    private static volatile boolean lastSupportedState = false;
    private static volatile long lastBrowserScanAtMs = 0L;

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instanceRef = new WeakReference<>(this);
        evaluateCurrentForegroundWindow(true);
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null) return;
        int type = event.getEventType();
        if (type != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED
            && type != AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED
            && type != AccessibilityEvent.TYPE_WINDOWS_CHANGED) {
            return;
        }

        if (!NativeMediaEngine.isFloatingWindowEnabled(this)) {
            return;
        }

        if (type == AccessibilityEvent.TYPE_WINDOWS_CHANGED) {
            evaluateCurrentForegroundWindow(false);
            return;
        }

        CharSequence rawPkg = event.getPackageName();
        String pkg = rawPkg != null ? rawPkg.toString() : "";
        if (pkg.isEmpty() || "com.android.systemui".equals(pkg)) {
            return;
        }

        // Our own floating bubble overlay emits events with getPackageName(); check the actual focused app window instead of hiding blindly
        if (getPackageName().equals(pkg)) {
            if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
                CharSequence cls = event.getClassName();
                String className = cls != null ? cls.toString() : "";
                if (className.contains("MainActivity") || className.contains("ShareFastLaneActivity")) {
                    updateForegroundSupportState(pkg, false, false);
                } else {
                    evaluateCurrentForegroundWindow(false);
                }
            }
            return;
        }

        boolean isDedicatedSupportedApp = SUPPORTED_MEDIA_PACKAGES.contains(pkg);
        boolean isBrowser = BROWSER_PACKAGES.contains(pkg);
        String matchedEventUrl = null;

        // Fast path: check event text directly for supported URLs
        if (event.getText() != null && (NativeMediaEngine.isFloatingAutoDetectEnabled(this) || isBrowser)) {
            for (CharSequence cs : event.getText()) {
                String matched = matchSupportedUrl(cs);
                if (matched != null) {
                    matchedEventUrl = matched;
                    recordLastDetectedUrl(matched);
                    break;
                }
            }
        }

        if (isDedicatedSupportedApp) {
            if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED || !pkg.equals(lastForegroundPackage)) {
                updateForegroundSupportState(pkg, true, false);
            }
            if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED
                && matchedEventUrl == null
                && NativeMediaEngine.isFloatingAutoDetectEnabled(this)) {
                String fromTree = scanActiveWindowForUrl();
                if (fromTree != null) {
                    recordLastDetectedUrl(fromTree);
                }
            }
            return;
        }

        if (isBrowser) {
            if (matchedEventUrl != null) {
                updateForegroundSupportState(pkg, true, false);
                return;
            }
            long now = System.currentTimeMillis();
            boolean shouldScan = type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED
                || !pkg.equals(lastForegroundPackage)
                || (now - lastBrowserScanAtMs) >= BROWSER_SCAN_THROTTLE_MS;
            if (shouldScan) {
                lastBrowserScanAtMs = now;
                String fromTree = scanActiveWindowForUrl();
                if (fromTree != null) {
                    recordLastDetectedUrl(fromTree);
                    updateForegroundSupportState(pkg, true, false);
                } else if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED || !pkg.equals(lastForegroundPackage)) {
                    updateForegroundSupportState(pkg, false, false);
                }
            }
            return;
        }

        // Ignore background content updates from non-active apps (e.g. keyboards, live widgets, IME)
        if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            evaluateCurrentForegroundWindow(false);
        }
    }

    private AccessibilityNodeInfo resolveTopApplicationRoot() {
        try {
            List<AccessibilityWindowInfo> windows = getWindows();
            if (windows != null && !windows.isEmpty()) {
                AccessibilityNodeInfo bestRoot = null;
                int bestLayer = Integer.MIN_VALUE;
                for (AccessibilityWindowInfo win : windows) {
                    if (win == null || win.getType() != AccessibilityWindowInfo.TYPE_APPLICATION) {
                        continue;
                    }
                    int layer = win.getLayer();
                    AccessibilityNodeInfo candidate = null;
                    try {
                        candidate = win.getRoot();
                    } catch (Throwable ignored) {
                    }
                    if (candidate == null) continue;
                    CharSequence rawPkg = candidate.getPackageName();
                    String pkg = rawPkg != null ? rawPkg.toString() : "";
                    if (pkg.isEmpty() || "com.android.systemui".equals(pkg)) {
                        try {
                            candidate.recycle();
                        } catch (Throwable ignored) {
                        }
                        continue;
                    }
                    if (layer >= bestLayer) {
                        if (bestRoot != null) {
                            try {
                                bestRoot.recycle();
                            } catch (Throwable ignored) {
                            }
                        }
                        bestRoot = candidate;
                        bestLayer = layer;
                    } else {
                        try {
                            candidate.recycle();
                        } catch (Throwable ignored) {
                        }
                    }
                }
                if (bestRoot != null) {
                    return bestRoot;
                }
            }
        } catch (Throwable ignored) {
        }
        try {
            return getRootInActiveWindow();
        } catch (Throwable ignored) {
            return null;
        }
    }

    private void evaluateCurrentForegroundWindow(boolean forceNotify) {
        AccessibilityNodeInfo root = null;
        try {
            root = resolveTopApplicationRoot();
            if (root == null) return;
            CharSequence rawPkg = root.getPackageName();
            String pkg = rawPkg != null ? rawPkg.toString() : "";
            if (pkg.isEmpty() || "com.android.systemui".equals(pkg)) return;

            if (getPackageName().equals(pkg)) {
                updateForegroundSupportState(pkg, false, forceNotify);
                return;
            }
            if (SUPPORTED_MEDIA_PACKAGES.contains(pkg)) {
                updateForegroundSupportState(pkg, true, forceNotify);
                return;
            }
            if (BROWSER_PACKAGES.contains(pkg)) {
                long now = System.currentTimeMillis();
                if (forceNotify || !pkg.equals(lastForegroundPackage) || (now - lastBrowserScanAtMs) >= BROWSER_SCAN_THROTTLE_MS) {
                    lastBrowserScanAtMs = now;
                    String fromTree = scanActiveWindowForUrl();
                    if (fromTree != null) {
                        recordLastDetectedUrl(fromTree);
                        updateForegroundSupportState(pkg, true, forceNotify);
                    } else {
                        updateForegroundSupportState(pkg, false, forceNotify);
                    }
                }
                return;
            }
            updateForegroundSupportState(pkg, false, forceNotify);
        } catch (Throwable ignored) {
        } finally {
            if (root != null) {
                try {
                    root.recycle();
                } catch (Throwable ignored) {
                }
            }
        }
    }

    private void updateForegroundSupportState(String pkg, boolean supported, boolean forceNotify) {
        boolean changed = forceNotify || supported != lastSupportedState || !pkg.equals(lastForegroundPackage);
        lastForegroundPackage = pkg;
        lastSupportedState = supported;
        if (changed) {
            FloatingWindowService.onForegroundAppSupportChanged(this, supported);
        }
    }

    public static boolean isConnected() {
        return instanceRef.get() != null;
    }

    public static void reevaluateForegroundApp(Context context) {
        HutaoAccessibilityService service = instanceRef.get();
        if (service != null) {
            service.evaluateCurrentForegroundWindow(false);
        }
    }

    public static boolean isForegroundAppSupported(Context context) {
        if (context == null) return false;
        if (!NativeMediaEngine.isFloatingOnlySupportedAppsEnabled(context)) return true;
        if (!isServiceEnabled(context) || !isConnected()) {
            return false;
        }
        return lastSupportedState;
    }

    @Override
    public void onInterrupt() {
        // Nothing to release
    }

    @Override
    public void onDestroy() {
        HutaoAccessibilityService current = instanceRef.get();
        if (current == this) {
            instanceRef = new WeakReference<>(null);
            lastForegroundPackage = "";
            lastSupportedState = false;
            FloatingWindowService.onForegroundAppSupportChanged(this, false);
        }
        super.onDestroy();
    }

    public static boolean isServiceEnabled(Context context) {
        if (context == null) return false;
        try {
            ComponentName expected = new ComponentName(
                context.getPackageName(),
                HutaoAccessibilityService.class.getName()
            );
            String enabledServices = Settings.Secure.getString(
                context.getContentResolver(),
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            );
            if (enabledServices == null || enabledServices.isEmpty()) return false;
            TextUtils.SimpleStringSplitter splitter = new TextUtils.SimpleStringSplitter(':');
            splitter.setString(enabledServices);
            while (splitter.hasNext()) {
                String entry = splitter.next();
                ComponentName cn = ComponentName.unflattenFromString(entry);
                if (cn != null && cn.equals(expected)) {
                    return true;
                }
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    /**
     * Scans the current foreground window for a supported video URL.
     * Falls back to a short-lived cached URL seen on the same browsing session.
     */
    public static String detectUrlOnActiveScreen(Context context) {
        HutaoAccessibilityService service = instanceRef.get();
        if (service != null) {
            String live = service.scanActiveWindowForUrl();
            if (live != null) {
                recordLastDetectedUrl(live);
                return live;
            }
        }
        String cached = lastDetectedUrl;
        if (cached != null && (System.currentTimeMillis() - lastDetectedAtMs) <= LAST_URL_TTL_MS) {
            return cached;
        }
        return null;
    }

    private static void recordLastDetectedUrl(String url) {
        lastDetectedUrl = url;
        lastDetectedAtMs = System.currentTimeMillis();
    }

    private String scanActiveWindowForUrl() {
        AccessibilityNodeInfo root;
        try {
            root = getRootInActiveWindow();
        } catch (Throwable ignored) {
            return null;
        }
        if (root == null) return null;

        try {
            CharSequence rootPkg = root.getPackageName();
            if (rootPkg != null && getPackageName().contentEquals(rootPkg)) {
                return null;
            }

            Deque<AccessibilityNodeInfo> queue = new ArrayDeque<>();
            queue.add(root);
            int visited = 0;
            String addressBarCandidate = null;
            String contentCandidate = null;

            while (!queue.isEmpty() && visited < MAX_NODES_TO_SCAN) {
                AccessibilityNodeInfo node = queue.pollFirst();
                if (node == null) continue;
                visited++;

                try {
                    if (node.isPassword()) continue;

                    String viewId = node.getViewIdResourceName();
                    CharSequence text = node.getText();
                    CharSequence desc = node.getContentDescription();

                    if (isAddressBarNode(viewId)) {
                        String url = matchSupportedUrl(text);
                        if (url == null) url = matchSupportedUrl(desc);
                        if (url != null) {
                            addressBarCandidate = url;
                            break;
                        }
                    }

                    if (contentCandidate == null) {
                        String url = matchSupportedUrl(text);
                        if (url == null) url = matchSupportedUrl(desc);
                        if (url != null) {
                            contentCandidate = url;
                        }
                    }

                    int childCount = node.getChildCount();
                    for (int i = 0; i < childCount && queue.size() < MAX_NODES_TO_SCAN; i++) {
                        AccessibilityNodeInfo child = node.getChild(i);
                        if (child != null) {
                            queue.addLast(child);
                        }
                    }
                } finally {
                    if (node != root) {
                        try {
                            node.recycle();
                        } catch (Throwable ignored) {
                        }
                    }
                }
            }

            while (!queue.isEmpty()) {
                AccessibilityNodeInfo leftover = queue.pollFirst();
                if (leftover != null && leftover != root) {
                    try {
                        leftover.recycle();
                    } catch (Throwable ignored) {
                    }
                }
            }

            return addressBarCandidate != null ? addressBarCandidate : contentCandidate;
        } finally {
            try {
                root.recycle();
            } catch (Throwable ignored) {
            }
        }
    }

    private static boolean isAddressBarNode(String viewId) {
        if (viewId == null || viewId.isEmpty()) return false;
        String lower = viewId.toLowerCase(Locale.US);
        int slash = lower.lastIndexOf('/');
        String idPart = slash >= 0 ? lower.substring(slash + 1) : lower;
        for (String hint : ADDRESS_BAR_HINTS) {
            if (idPart.equals(hint) || idPart.contains(hint)) {
                return true;
            }
        }
        return false;
    }

    private static String matchSupportedUrl(CharSequence raw) {
        if (raw == null || raw.length() < 6) return null;
        String text = raw.toString().trim();
        if (text.isEmpty() || text.length() > 1600) return null;

        // Browser address bars often omit the "https://" scheme (e.g. "x.com/user/status/123")
        String candidate = text;
        if (!text.contains("://") && !text.contains(" ") && text.contains(".")) {
            if (looksLikeSupportedDomain(text)) {
                candidate = "https://" + text;
            }
        }

        NativeMediaEngine.DetectedLink link = NativeMediaEngine.detectSupportedLink(candidate);
        return link != null ? link.url : null;
    }

    private static boolean looksLikeSupportedDomain(String text) {
        String lower = text.toLowerCase(Locale.US);
        return lower.startsWith("x.com/")
            || lower.startsWith("twitter.com/")
            || lower.startsWith("mobile.twitter.com/")
            || lower.startsWith("www.tiktok.com/")
            || lower.startsWith("vm.tiktok.com/")
            || lower.startsWith("vt.tiktok.com/")
            || lower.startsWith("tiktok.com/")
            || lower.startsWith("www.instagram.com/")
            || lower.startsWith("instagram.com/")
            || lower.startsWith("youtu.be/")
            || lower.startsWith("www.youtube.com/")
            || lower.startsWith("m.youtube.com/")
            || lower.startsWith("youtube.com/")
            || lower.startsWith("www.facebook.com/")
            || lower.startsWith("m.facebook.com/")
            || lower.startsWith("web.facebook.com/")
            || lower.startsWith("facebook.com/")
            || lower.startsWith("fb.com/")
            || lower.startsWith("fb.watch/")
            || lower.startsWith("fb.gg/")
            || lower.startsWith("www.reddit.com/")
            || lower.startsWith("reddit.com/")
            || lower.startsWith("www.threads.net/")
            || lower.startsWith("threads.net/")
            || lower.startsWith("pin.it/")
            || lower.startsWith("www.pinterest.com/")
            || lower.startsWith("pinterest.com/")
            || lower.startsWith("open.spotify.com/")
            || lower.startsWith("spotify.com/")
            || lower.startsWith("terabox.com/")
            || lower.startsWith("www.terabox.com/")
            || lower.startsWith("1024terabox.com/")
            || lower.startsWith("teraboxapp.com/");
    }
}
