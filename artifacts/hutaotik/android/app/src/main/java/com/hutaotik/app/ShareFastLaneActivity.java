package com.hutaotik.app;

import android.content.ClipData;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Outline;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.view.animation.DecelerateInterpolator;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.ColorUtils;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Translucent Share-Sheet Fast Lane bottom-sheet overlay.
 * Lets users pick quality and enqueue a background download directly above
 * TikTok / Instagram / YouTube without leaving the source app.
 */
public class ShareFastLaneActivity extends AppCompatActivity {
    private static final ExecutorService FETCH_EXECUTOR = Executors.newCachedThreadPool();

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private volatile boolean destroyed = false;

    private View sheetView;
    private ImageView themeBannerView;
    private View themeBannerScrim;
    private View festiveTrimView;
    private ChristmasSnowView snowView;
    private View handleView;
    private ImageView characterAvatarView;
    private TextView characterBadgeView;
    private View platformDot;
    private TextView platformLabel;
    private TextView modeTag;
    private View closeBtn;
    private View mediaCardView;
    private View thumbFrameView;
    private ImageView thumbnailView;
    private ProgressBar spinnerView;
    private TextView titleView;
    private TextView subtitleView;
    private TextView folderLabelView;
    private TextView qualityHeadingView;
    private LinearLayout qualityContainer;
    private TextView errorView;
    private TextView openAppBtn;
    private TextView saveBtn;

    private NativeMediaEngine.ShareFastLaneTheme activeTheme;
    private int themePrimaryTextColor = Color.parseColor("#FAFAFA");
    private int themeMutedTextColor = Color.parseColor("#A1A1AA");
    private int themeSurfaceColor = Color.parseColor("#1B1B22");
    private int themeStrokeColor = Color.parseColor("#2E2E3A");
    private int themeReadableAccentColor = Color.parseColor("#FB923C");
    private int themeAccentSublabelColor = Color.parseColor("#FDBA74");
    private int themeAccentForegroundColor = Color.parseColor("#18181B");
    private boolean themeIsLight = false;

    private String rawSharedText = "";
    private String sharedCaptionFallback = null;
    private NativeMediaEngine.DetectedLink detectedLink;
    private NativeMediaEngine.FastLaneMediaInfo fetchedInfo;
    private List<NativeMediaEngine.QualityChoice> currentChoices;
    private String selectedQualityId = "best";
    private boolean userManuallyPickedQuality = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        rawSharedText = extractSharedText(getIntent());
        sharedCaptionFallback = extractSharedCaptionFallback(getIntent(), rawSharedText);
        if (rawSharedText.isEmpty()) {
            Toast.makeText(getApplicationContext(), "No link found to share.", Toast.LENGTH_SHORT).show();
            finish();
            return;
        }

        // Respect user preference if Fast Lane overlay is turned off in Settings
        if (!NativeMediaEngine.isFastLaneEnabled(this)) {
            forwardToFullApp(rawSharedText);
            return;
        }

        detectedLink = NativeMediaEngine.detectSupportedLink(rawSharedText);

        // Optional 1-tap instant auto-save mode
        if (detectedLink != null && NativeMediaEngine.isAutoSaveOnShare(this)) {
            NativeMediaEngine.startNativeToolsInitAsync(getApplicationContext());
            String folder = NativeMediaEngine.enqueueFastLaneDownload(
                this,
                detectedLink,
                null,
                null,
                sharedCaptionFallback
            );
            Toast.makeText(
                getApplicationContext(),
                "Fast Lane saving " + detectedLink.label + " to " + folder + "…",
                Toast.LENGTH_SHORT
            ).show();
            finish();
            return;
        }

        setContentView(R.layout.activity_share_fast_lane);
        NativeMediaEngine.startNativeToolsInitAsync(getApplicationContext());
        bindViews();
        applyCharacterTheme();
        populateInitialState();
        animateSheetIn();

        if (detectedLink != null) {
            fetchMetadataAsync(detectedLink);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String nextText = extractSharedText(intent);
        if (!nextText.isEmpty() && !nextText.equals(rawSharedText)) {
            rawSharedText = nextText;
            sharedCaptionFallback = extractSharedCaptionFallback(intent, rawSharedText);
            fetchedInfo = null;
            detectedLink = NativeMediaEngine.detectSupportedLink(rawSharedText);
            applyCharacterTheme();
            populateInitialState();
            if (detectedLink != null) {
                fetchMetadataAsync(detectedLink);
            }
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (snowView != null && activeTheme != null && activeTheme.snowEnabled) {
            snowView.resumeAnimation();
        }
    }

    @Override
    protected void onPause() {
        if (snowView != null) {
            snowView.pauseAnimation();
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        destroyed = true;
        if (snowView != null) {
            snowView.pauseAnimation();
        }
        super.onDestroy();
    }

    private void bindViews() {
        View backdrop = findViewById(R.id.fast_lane_backdrop);
        sheetView = findViewById(R.id.fast_lane_sheet);
        themeBannerView = findViewById(R.id.fast_lane_theme_banner);
        themeBannerScrim = findViewById(R.id.fast_lane_theme_banner_scrim);
        festiveTrimView = findViewById(R.id.fast_lane_festive_trim);
        snowView = findViewById(R.id.fast_lane_snow_view);
        handleView = findViewById(R.id.fast_lane_handle);
        characterAvatarView = findViewById(R.id.fast_lane_character_avatar);
        characterBadgeView = findViewById(R.id.fast_lane_character_badge);
        platformDot = findViewById(R.id.fast_lane_platform_dot);
        platformLabel = findViewById(R.id.fast_lane_platform_label);
        modeTag = findViewById(R.id.fast_lane_mode_tag);
        closeBtn = findViewById(R.id.fast_lane_close_btn);
        mediaCardView = findViewById(R.id.fast_lane_media_card);
        thumbFrameView = findViewById(R.id.fast_lane_thumb_frame);
        thumbnailView = findViewById(R.id.fast_lane_thumbnail);
        spinnerView = findViewById(R.id.fast_lane_spinner);
        titleView = findViewById(R.id.fast_lane_title);
        subtitleView = findViewById(R.id.fast_lane_subtitle);
        folderLabelView = findViewById(R.id.fast_lane_folder_label);
        qualityHeadingView = findViewById(R.id.fast_lane_quality_heading);
        qualityContainer = findViewById(R.id.fast_lane_quality_container);
        errorView = findViewById(R.id.fast_lane_error_text);
        openAppBtn = findViewById(R.id.fast_lane_open_app_btn);
        saveBtn = findViewById(R.id.fast_lane_save_btn);

        final int topRadius = dp(24);
        sheetView.setOutlineProvider(new ViewOutlineProvider() {
            @Override
            public void getOutline(View view, Outline outline) {
                outline.setRoundRect(0, 0, view.getWidth(), view.getHeight() + topRadius, topRadius);
            }
        });
        sheetView.setClipToOutline(true);

        backdrop.setOnClickListener(v -> dismissSheet());
        closeBtn.setOnClickListener(v -> dismissSheet());
        openAppBtn.setOnClickListener(v -> forwardToFullApp(rawSharedText));
        saveBtn.setOnClickListener(v -> startBackgroundSaveAndClose());
    }

    private void applyCharacterTheme() {
        activeTheme = NativeMediaEngine.resolveShareFastLaneTheme(this);
        final int accent = activeTheme.accentColor;
        final int bg = activeTheme.backgroundColor;
        final int gradEnd = activeTheme.gradientEnabled ? activeTheme.gradientEndColor : bg;

        themeIsLight = ColorUtils.calculateLuminance(bg) > 0.179;
        themePrimaryTextColor = themeIsLight ? Color.parseColor("#18181B") : Color.parseColor("#FAFAFA");
        themeMutedTextColor = themeIsLight ? Color.parseColor("#52525B") : Color.parseColor("#A1A1AA");
        themeSurfaceColor = ColorUtils.blendARGB(
            bg,
            themeIsLight ? Color.BLACK : Color.WHITE,
            themeIsLight ? 0.055f : 0.07f
        );
        themeStrokeColor = ColorUtils.blendARGB(
            ColorUtils.blendARGB(bg, themeIsLight ? Color.BLACK : Color.WHITE, 0.14f),
            accent,
            0.24f
        );
        themeReadableAccentColor = themeIsLight
            ? ColorUtils.blendARGB(accent, Color.BLACK, ColorUtils.calculateLuminance(accent) > 0.45 ? 0.35f : 0.12f)
            : ColorUtils.blendARGB(accent, Color.WHITE, ColorUtils.calculateLuminance(accent) < 0.18 ? 0.32f : 0.08f);
        themeAccentSublabelColor = themeIsLight
            ? ColorUtils.blendARGB(themeReadableAccentColor, themeMutedTextColor, 0.35f)
            : ColorUtils.blendARGB(themeReadableAccentColor, Color.WHITE, 0.32f);
        themeAccentForegroundColor = ColorUtils.calculateLuminance(accent) > 0.179
            ? Color.parseColor("#18181B")
            : Color.parseColor("#FAFAFA");

        // Sheet background gradient + accent-tinted border
        float r = dp(24);
        GradientDrawable sheetBg = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            activeTheme.gradientEnabled ? new int[]{bg, bg, gradEnd} : new int[]{bg, bg}
        );
        sheetBg.setCornerRadii(new float[]{r, r, r, r, 0f, 0f, 0f, 0f});
        sheetBg.setStroke(dp(1), ColorUtils.setAlphaComponent(accent, themeIsLight ? 85 : 95));
        sheetView.setBackground(sheetBg);

        // Drag handle
        GradientDrawable handleBg = new GradientDrawable();
        handleBg.setShape(GradientDrawable.RECTANGLE);
        handleBg.setCornerRadius(dp(99));
        handleBg.setColor(ColorUtils.setAlphaComponent(accent, themeIsLight ? 130 : 120));
        handleView.setBackground(handleBg);

        // Close button pill
        GradientDrawable closeBg = new GradientDrawable();
        closeBg.setShape(GradientDrawable.OVAL);
        closeBg.setColor(ColorUtils.setAlphaComponent(themeSurfaceColor, 215));
        closeBg.setStroke(dp(1), themeStrokeColor);
        closeBtn.setBackground(closeBg);
        ((TextView) closeBtn).setTextColor(themeMutedTextColor);

        // Media card & thumbnail container
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setShape(GradientDrawable.RECTANGLE);
        cardBg.setCornerRadius(dp(14));
        cardBg.setColor(ColorUtils.setAlphaComponent(themeSurfaceColor, 218));
        cardBg.setStroke(dp(1), themeStrokeColor);
        mediaCardView.setBackground(cardBg);

        GradientDrawable thumbBg = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[]{ColorUtils.setAlphaComponent(accent, 42), bg}
        );
        thumbBg.setCornerRadius(dp(10));
        thumbBg.setStroke(dp(1), ColorUtils.setAlphaComponent(accent, 55));
        thumbFrameView.setBackground(thumbBg);
        final int thumbRadius = dp(10);
        thumbFrameView.setOutlineProvider(new ViewOutlineProvider() {
            @Override
            public void getOutline(View view, Outline outline) {
                outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), thumbRadius);
            }
        });
        thumbFrameView.setClipToOutline(true);

        // Spinner & typography
        spinnerView.setIndeterminateTintList(ColorStateList.valueOf(themeReadableAccentColor));
        platformLabel.setTextColor(themePrimaryTextColor);
        modeTag.setTextColor(themeMutedTextColor);
        titleView.setTextColor(themePrimaryTextColor);
        subtitleView.setTextColor(themeMutedTextColor);
        folderLabelView.setTextColor(themeReadableAccentColor);
        qualityHeadingView.setTextColor(themeMutedTextColor);
        errorView.setTextColor(themeIsLight ? Color.parseColor("#B91C1C") : Color.parseColor("#FCA5A5"));

        // Secondary & primary CTA buttons
        GradientDrawable openBtnBg = new GradientDrawable();
        openBtnBg.setShape(GradientDrawable.RECTANGLE);
        openBtnBg.setCornerRadius(dp(14));
        openBtnBg.setColor(ColorUtils.setAlphaComponent(themeSurfaceColor, 228));
        openBtnBg.setStroke(dp(1), themeStrokeColor);
        openAppBtn.setBackground(openBtnBg);
        openAppBtn.setTextColor(themePrimaryTextColor);

        GradientDrawable saveBtnBg = new GradientDrawable();
        saveBtnBg.setShape(GradientDrawable.RECTANGLE);
        saveBtnBg.setCornerRadius(dp(14));
        saveBtnBg.setColor(accent);
        saveBtn.setBackground(saveBtnBg);
        saveBtn.setTextColor(themeAccentForegroundColor);

        // Character badge + banner + avatar
        boolean showCharacter = activeTheme.hasActiveCharacter();
        if (showCharacter && !activeTheme.characterName.isEmpty()) {
            GradientDrawable badgeBg = new GradientDrawable();
            badgeBg.setShape(GradientDrawable.RECTANGLE);
            badgeBg.setCornerRadius(dp(6));
            badgeBg.setColor(ColorUtils.setAlphaComponent(accent, themeIsLight ? 36 : 46));
            badgeBg.setStroke(dp(1), ColorUtils.setAlphaComponent(accent, 95));
            characterBadgeView.setBackground(badgeBg);
            characterBadgeView.setTextColor(themeReadableAccentColor);
            characterBadgeView.setText(activeTheme.characterName);
            characterBadgeView.setVisibility(View.VISIBLE);
        } else {
            characterBadgeView.setVisibility(View.GONE);
        }

        if (showCharacter && activeTheme.brandingSync) {
            GradientDrawable scrim = new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{
                    ColorUtils.setAlphaComponent(bg, 40),
                    ColorUtils.setAlphaComponent(bg, 185),
                    bg
                }
            );
            themeBannerScrim.setBackground(scrim);
            themeBannerScrim.setVisibility(View.VISIBLE);

            final int avatarRadius = dp(9);
            characterAvatarView.setOutlineProvider(new ViewOutlineProvider() {
                @Override
                public void getOutline(View view, Outline outline) {
                    outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), avatarRadius);
                }
            });
            characterAvatarView.setClipToOutline(true);
            GradientDrawable avatarBg = new GradientDrawable();
            avatarBg.setCornerRadius(avatarRadius);
            avatarBg.setColor(ColorUtils.setAlphaComponent(accent, 42));
            characterAvatarView.setBackground(avatarBg);

            loadCharacterBrandingAsync(activeTheme);
        } else {
            themeBannerView.setImageDrawable(null);
            themeBannerView.setVisibility(View.GONE);
            themeBannerScrim.setVisibility(View.GONE);
            characterAvatarView.setImageDrawable(null);
            characterAvatarView.setVisibility(View.GONE);
        }

        // Layer admin-controlled Christmas festive trim & falling snow over the character theme
        if (festiveTrimView != null) {
            if (activeTheme.christmasEnabled) {
                GradientDrawable festiveBar = new GradientDrawable(
                    GradientDrawable.Orientation.LEFT_RIGHT,
                    new int[]{
                        Color.parseColor("#8810B981"),
                        Color.parseColor("#DCE0F2FE"),
                        Color.parseColor("#99EF4444"),
                        Color.parseColor("#CCFBBF24"),
                        Color.parseColor("#DCE0F2FE"),
                        Color.parseColor("#8810B981")
                    }
                );
                festiveTrimView.setBackground(festiveBar);
                festiveTrimView.setVisibility(View.VISIBLE);
            } else {
                festiveTrimView.setVisibility(View.GONE);
            }
        }
        if (snowView != null) {
            snowView.configure(activeTheme.snowEnabled, activeTheme.snowIntensity);
        }
    }

    private void loadCharacterBrandingAsync(final NativeMediaEngine.ShareFastLaneTheme theme) {
        final String expectedCharId = theme.characterId;
        FETCH_EXECUTOR.execute(() -> {
            final Bitmap bannerBmp = decodeAssetBitmap(theme.bannerAssetPath, "companion-branding/" + expectedCharId + "/banner-1.jpg");
            Bitmap iconBmp = decodeAssetBitmap(theme.iconAssetPath, "companion-branding/" + expectedCharId + "/icon-1.jpg");
            if (iconBmp == null) {
                int resId = getResources().getIdentifier(
                    "ic_launcher_char_" + expectedCharId,
                    "mipmap",
                    getPackageName()
                );
                if (resId != 0) {
                    iconBmp = BitmapFactory.decodeResource(getResources(), resId);
                }
            }
            final Bitmap finalIconBmp = iconBmp;
            if (destroyed) return;
            mainHandler.post(() -> {
                if (destroyed || isFinishing() || isDestroyed()) return;
                if (activeTheme == null || !expectedCharId.equals(activeTheme.characterId)) return;
                if (bannerBmp != null) {
                    themeBannerView.setImageBitmap(bannerBmp);
                    themeBannerView.setAlpha(0f);
                    themeBannerView.setVisibility(View.VISIBLE);
                    themeBannerView.animate().alpha(themeIsLight ? 0.24f : 0.42f).setDuration(180L).start();
                } else {
                    themeBannerView.setVisibility(View.GONE);
                }
                if (finalIconBmp != null) {
                    characterAvatarView.setImageBitmap(finalIconBmp);
                    characterAvatarView.setVisibility(View.VISIBLE);
                } else {
                    characterAvatarView.setVisibility(View.GONE);
                }
            });
        });
    }

    private Bitmap decodeAssetBitmap(String primaryRelPath, String fallbackRelPath) {
        String[] candidates = new String[]{primaryRelPath, fallbackRelPath};
        for (String rel : candidates) {
            if (rel == null || rel.isEmpty()) continue;
            try (InputStream is = getAssets().open("public/" + rel)) {
                Bitmap bmp = BitmapFactory.decodeStream(is);
                if (bmp != null) return bmp;
            } catch (Throwable ignored) {
            }
        }
        return null;
    }

    private void populateInitialState() {
        userManuallyPickedQuality = false;
        String folder = NativeMediaEngine.resolveUserDownloadFolder(this);
        folderLabelView.setText("Folder: " + folder);
        errorView.setVisibility(View.GONE);
        thumbnailView.setImageDrawable(null);

        if (detectedLink == null) {
            spinnerView.setVisibility(View.GONE);
            platformLabel.setText("HutaoTik");
            modeTag.setText("Unsupported Link");
            titleView.setText("Link isn't from a supported video app");
            subtitleView.setText(rawSharedText);
            saveBtn.setVisibility(View.GONE);
            openAppBtn.setText("Open HutaoTik");
            qualityContainer.removeAllViews();
            return;
        }

        saveBtn.setVisibility(View.VISIBLE);
        openAppBtn.setText("Open App");
        platformLabel.setText(detectedLink.label);
        modeTag.setText("Fast Lane · Stay in app");
        tintDot(detectedLink.accentColor);
        spinnerView.setVisibility(View.VISIBLE);
        titleView.setText("Fetching " + detectedLink.label + " details…");
        subtitleView.setText("Pick a quality below or tap Save immediately");

        currentChoices = NativeMediaEngine.getOptimisticQualityChoices(detectedLink.platform);
        selectedQualityId = NativeMediaEngine.resolvePreferredChoiceId(
            currentChoices,
            NativeMediaEngine.getDefaultQuality(this)
        );
        renderQualityChoices(currentChoices, selectedQualityId);
    }

    private void tintDot(int color) {
        GradientDrawable dotBg = new GradientDrawable();
        dotBg.setShape(GradientDrawable.OVAL);
        dotBg.setColor(color);
        platformDot.setBackground(dotBg);
    }

    private void renderQualityChoices(List<NativeMediaEngine.QualityChoice> choices, String activeId) {
        qualityContainer.removeAllViews();
        if (choices == null || choices.isEmpty()) return;

        int padH = dp(14);
        int padV = dp(9);
        int gap = dp(8);

        for (int i = 0; i < choices.size(); i++) {
            final NativeMediaEngine.QualityChoice choice = choices.get(i);
            final boolean isSelected = choice.id.equals(activeId);

            LinearLayout chip = new LinearLayout(this);
            chip.setOrientation(LinearLayout.VERTICAL);
            chip.setGravity(Gravity.CENTER_VERTICAL);
            chip.setMinimumHeight(dp(48));
            chip.setPadding(padH, padV, padH, padV);

            int accent = activeTheme != null ? activeTheme.accentColor : Color.parseColor("#F97316");
            GradientDrawable chipBg = new GradientDrawable();
            chipBg.setShape(GradientDrawable.RECTANGLE);
            chipBg.setCornerRadius(dp(12));
            if (isSelected) {
                chipBg.setColor(ColorUtils.setAlphaComponent(accent, themeIsLight ? 36 : 44));
                chipBg.setStroke(Math.max(2, Math.round(dp(1) * 1.5f)), accent);
            } else {
                chipBg.setColor(ColorUtils.setAlphaComponent(themeSurfaceColor, 224));
                chipBg.setStroke(dp(1), themeStrokeColor);
            }
            chip.setBackground(chipBg);

            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            if (i > 0) lp.setMarginStart(gap);
            chip.setLayoutParams(lp);

            TextView labelTv = new TextView(this);
            labelTv.setText(choice.label);
            labelTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            labelTv.setTypeface(null, android.graphics.Typeface.BOLD);
            labelTv.setTextColor(isSelected ? themeReadableAccentColor : themePrimaryTextColor);
            labelTv.setSingleLine(true);

            TextView subTv = new TextView(this);
            subTv.setText(choice.sublabel);
            subTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
            subTv.setTextColor(isSelected ? themeAccentSublabelColor : themeMutedTextColor);
            subTv.setSingleLine(true);

            chip.addView(labelTv);
            chip.addView(subTv);

            chip.setOnClickListener(v -> {
                userManuallyPickedQuality = true;
                selectedQualityId = choice.id;
                renderQualityChoices(currentChoices, selectedQualityId);
            });

            qualityContainer.addView(chip);
        }
    }

    private void fetchMetadataAsync(final NativeMediaEngine.DetectedLink link) {
        FETCH_EXECUTOR.execute(() -> {
            try {
                final NativeMediaEngine.FastLaneMediaInfo info =
                    NativeMediaEngine.fetchFastLaneInfo(getApplicationContext(), link, sharedCaptionFallback);
                if (destroyed) return;
                mainHandler.post(() -> {
                    if (destroyed || isFinishing() || isDestroyed()) return;
                    if (detectedLink == null || !link.url.equals(detectedLink.url)) return;
                    fetchedInfo = info;
                    spinnerView.setVisibility(View.GONE);
                    modeTag.setText(info.isGif ? "Animated GIF · Stay in app" : "Fast Lane · Stay in app");
                    titleView.setText(info.title);

                    StringBuilder sub = new StringBuilder();
                    if (info.author != null && !info.author.isEmpty()) {
                        sub.append(info.author);
                    }
                    if (info.durationSeconds > 0) {
                        if (sub.length() > 0) sub.append(" · ");
                        sub.append(formatDuration(info.durationSeconds));
                    }
                    if (sub.length() == 0) sub.append("Ready to save in background");
                    subtitleView.setText(sub.toString());

                    if (info.choices != null && !info.choices.isEmpty()) {
                        currentChoices = info.choices;
                        boolean hasGifChoice = false;
                        boolean stillExists = false;
                        for (NativeMediaEngine.QualityChoice c : currentChoices) {
                            if ("gif".equals(c.id)) {
                                hasGifChoice = true;
                            }
                            if (c.id.equals(selectedQualityId)) {
                                stillExists = true;
                            }
                        }
                        if (info.isGif && hasGifChoice && !userManuallyPickedQuality &&
                            !"audio".equals(NativeMediaEngine.getDefaultQuality(ShareFastLaneActivity.this))) {
                            selectedQualityId = "gif";
                        } else if (!stillExists) {
                            selectedQualityId = NativeMediaEngine.resolvePreferredChoiceId(
                                currentChoices,
                                NativeMediaEngine.getDefaultQuality(ShareFastLaneActivity.this)
                            );
                        }
                        renderQualityChoices(currentChoices, selectedQualityId);
                    }
                    if (info.thumbnail != null && info.thumbnail.startsWith("http")) {
                        loadThumbnailAsync(info.thumbnail, link.url);
                    }
                });
            } catch (final Throwable err) {
                if (destroyed) return;
                mainHandler.post(() -> {
                    if (destroyed || isFinishing() || isDestroyed()) return;
                    spinnerView.setVisibility(View.GONE);
                    subtitleView.setText("Metadata preview unavailable — you can still try Save or Open App");
                    String msg = err.getMessage();
                    if (msg != null && !msg.trim().isEmpty()) {
                        errorView.setText(msg.trim());
                        errorView.setVisibility(View.VISIBLE);
                    }
                });
            }
        });
    }

    private void loadThumbnailAsync(final String imageUrl, final String expectedLinkUrl) {
        FETCH_EXECUTOR.execute(() -> {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(imageUrl).openConnection();
                conn.setConnectTimeout(6_000);
                conn.setReadTimeout(8_000);
                conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36");
                if (conn.getResponseCode() >= 200 && conn.getResponseCode() < 300) {
                    try (InputStream is = conn.getInputStream()) {
                        final Bitmap bmp = BitmapFactory.decodeStream(is);
                        if (bmp != null && !destroyed) {
                            mainHandler.post(() -> {
                                if (!destroyed && !isFinishing() && !isDestroyed() &&
                                    detectedLink != null && expectedLinkUrl.equals(detectedLink.url)) {
                                    thumbnailView.setImageBitmap(bmp);
                                }
                            });
                        }
                    }
                }
            } catch (Throwable ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private void startBackgroundSaveAndClose() {
        if (detectedLink == null) {
            dismissSheet();
            return;
        }
        String folder = NativeMediaEngine.enqueueFastLaneDownload(
            this,
            detectedLink,
            selectedQualityId,
            fetchedInfo,
            sharedCaptionFallback
        );
        Toast.makeText(
            getApplicationContext(),
            "Saving " + detectedLink.label + " to " + folder + " in background…",
            Toast.LENGTH_SHORT
        ).show();
        dismissSheet();
    }

    private void forwardToFullApp(String sharedText) {
        Intent mainIntent = new Intent(this, MainActivity.class);
        mainIntent.setAction(Intent.ACTION_SEND);
        mainIntent.setType("text/plain");
        mainIntent.putExtra(Intent.EXTRA_TEXT, sharedText);
        if (sharedCaptionFallback != null && !sharedCaptionFallback.isEmpty()) {
            mainIntent.putExtra(Intent.EXTRA_SUBJECT, sharedCaptionFallback);
        }
        mainIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
            Intent.FLAG_ACTIVITY_CLEAR_TOP |
            Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        startActivity(mainIntent);
        finish();
        overridePendingTransition(0, 0);
    }

    private void animateSheetIn() {
        if (sheetView == null) return;
        sheetView.post(() -> {
            if (sheetView == null) return;
            sheetView.setTranslationY(dp(260));
            sheetView.setAlpha(0.75f);
            sheetView.animate()
                .translationY(0f)
                .alpha(1f)
                .setDuration(210L)
                .setInterpolator(new DecelerateInterpolator())
                .start();
        });
    }

    private void dismissSheet() {
        if (sheetView == null) {
            finish();
            return;
        }
        sheetView.animate()
            .translationY(dp(220))
            .alpha(0f)
            .setDuration(150L)
            .withEndAction(() -> {
                if (!isFinishing()) {
                    finish();
                    overridePendingTransition(0, 0);
                }
            })
            .start();
    }

    @Override
    public void onBackPressed() {
        dismissSheet();
    }

    private String extractSharedText(Intent intent) {
        if (intent == null) return "";
        CharSequence sharedText = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if ((sharedText == null || sharedText.length() == 0) &&
            intent.getClipData() != null &&
            intent.getClipData().getItemCount() > 0) {
            sharedText = intent.getClipData().getItemAt(0).coerceToText(this);
        }
        if (sharedText == null) return "";
        String trimmed = sharedText.toString().trim();
        return TextUtils.isEmpty(trimmed) ? "" : trimmed;
    }

    private String extractSharedCaptionFallback(Intent intent, String sharedText) {
        String subject = null;
        if (intent != null) {
            CharSequence rawSubject = intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT);
            if (rawSubject != null && rawSubject.length() > 0) {
                subject = rawSubject.toString().trim();
            }
        }
        String textWithoutUrl = null;
        if (sharedText != null && !sharedText.isEmpty()) {
            String stripped = sharedText.replaceAll("(?i)https?://\\S+", "").trim();
            if (!stripped.isEmpty()) {
                textWithoutUrl = stripped;
            }
        }
        return NativeMediaEngine.pickSharedCaptionFallback(subject, textWithoutUrl);
    }

    private String formatDuration(int seconds) {
        int mins = seconds / 60;
        int secs = seconds % 60;
        return String.format(Locale.US, "%d:%02d", mins, secs);
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            getResources().getDisplayMetrics()
        ));
    }
}
