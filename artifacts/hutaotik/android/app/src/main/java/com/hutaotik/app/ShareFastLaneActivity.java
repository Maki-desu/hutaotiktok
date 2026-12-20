package com.hutaotik.app;

import android.content.ClipData;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.animation.DecelerateInterpolator;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;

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
    private View platformDot;
    private TextView platformLabel;
    private TextView modeTag;
    private ImageView thumbnailView;
    private ProgressBar spinnerView;
    private TextView titleView;
    private TextView subtitleView;
    private TextView folderLabelView;
    private LinearLayout qualityContainer;
    private TextView errorView;
    private TextView openAppBtn;
    private TextView saveBtn;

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
            populateInitialState();
            if (detectedLink != null) {
                fetchMetadataAsync(detectedLink);
            }
        }
    }

    @Override
    protected void onDestroy() {
        destroyed = true;
        super.onDestroy();
    }

    private void bindViews() {
        View backdrop = findViewById(R.id.fast_lane_backdrop);
        sheetView = findViewById(R.id.fast_lane_sheet);
        platformDot = findViewById(R.id.fast_lane_platform_dot);
        platformLabel = findViewById(R.id.fast_lane_platform_label);
        modeTag = findViewById(R.id.fast_lane_mode_tag);
        thumbnailView = findViewById(R.id.fast_lane_thumbnail);
        spinnerView = findViewById(R.id.fast_lane_spinner);
        titleView = findViewById(R.id.fast_lane_title);
        subtitleView = findViewById(R.id.fast_lane_subtitle);
        folderLabelView = findViewById(R.id.fast_lane_folder_label);
        qualityContainer = findViewById(R.id.fast_lane_quality_container);
        errorView = findViewById(R.id.fast_lane_error_text);
        openAppBtn = findViewById(R.id.fast_lane_open_app_btn);
        saveBtn = findViewById(R.id.fast_lane_save_btn);
        View closeBtn = findViewById(R.id.fast_lane_close_btn);

        backdrop.setOnClickListener(v -> dismissSheet());
        closeBtn.setOnClickListener(v -> dismissSheet());
        openAppBtn.setOnClickListener(v -> forwardToFullApp(rawSharedText));
        saveBtn.setOnClickListener(v -> startBackgroundSaveAndClose());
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
            chip.setBackgroundResource(isSelected ? R.drawable.fast_lane_chip_selected : R.drawable.fast_lane_chip_unselected);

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
            labelTv.setTextColor(isSelected ? Color.parseColor("#FB923C") : Color.parseColor("#FAFAFA"));
            labelTv.setSingleLine(true);

            TextView subTv = new TextView(this);
            subTv.setText(choice.sublabel);
            subTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
            subTv.setTextColor(isSelected ? Color.parseColor("#FDBA74") : Color.parseColor("#A1A1AA"));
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
