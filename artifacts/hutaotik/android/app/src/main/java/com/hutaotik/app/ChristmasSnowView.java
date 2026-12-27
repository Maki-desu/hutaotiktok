package com.hutaotik.app;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.os.SystemClock;
import android.util.AttributeSet;
import android.view.View;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Random;

/**
 * Lightweight falling snow & crystalline snowflake overlay for native Android surfaces.
 * Non-interactive (all touches pass through) and automatically pauses when hidden or detached.
 */
public class ChristmasSnowView extends View {
    private static final class Flake {
        float x;
        float y;
        float radius;
        float speedY;
        float driftX;
        float swayAmp;
        float swayFreq;
        float swayPhase;
        float rotation;
        float spin;
        int alpha;
        boolean crystal;
        boolean coolTint;
    }

    private final List<Flake> flakes = new ArrayList<>();
    private final Random random = new Random();
    private final Paint dotPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint crystalPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

    private boolean snowEnabled = false;
    private String intensity = "normal";
    private long lastFrameMs = 0L;
    private float elapsedSec = 0f;
    private int lastWidth = 0;
    private int lastHeight = 0;

    public ChristmasSnowView(Context context) {
        super(context);
        init();
    }

    public ChristmasSnowView(Context context, AttributeSet attrs) {
        super(context, attrs);
        init();
    }

    public ChristmasSnowView(Context context, AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        init();
    }

    private void init() {
        dotPaint.setStyle(Paint.Style.FILL);
        crystalPaint.setStyle(Paint.Style.STROKE);
        crystalPaint.setStrokeCap(Paint.Cap.ROUND);
        setClickable(false);
        setFocusable(false);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    public void configure(boolean enabled, String rawIntensity) {
        String normalized = normalizeIntensity(rawIntensity);
        boolean changed = (this.snowEnabled != enabled) || !normalized.equals(this.intensity);
        this.snowEnabled = enabled;
        this.intensity = normalized;
        if (!enabled) {
            lastFrameMs = 0L;
            setVisibility(GONE);
            return;
        }
        setVisibility(VISIBLE);
        if (changed && lastWidth > 0 && lastHeight > 0) {
            rebuildFlakes(lastWidth, lastHeight);
        }
        lastFrameMs = 0L;
        invalidate();
    }

    public void pauseAnimation() {
        lastFrameMs = 0L;
    }

    public void resumeAnimation() {
        if (snowEnabled && getVisibility() == VISIBLE) {
            lastFrameMs = 0L;
            invalidate();
        }
    }

    private static String normalizeIntensity(String raw) {
        if (raw == null) return "normal";
        String lower = raw.trim().toLowerCase(Locale.US);
        if ("gentle".equals(lower) || "heavy".equals(lower)) {
            return lower;
        }
        return "normal";
    }

    private int targetFlakeCount() {
        if ("gentle".equals(intensity)) return 18;
        if ("heavy".equals(intensity)) return 46;
        return 30;
    }

    private float speedScale() {
        if ("gentle".equals(intensity)) return 0.65f;
        if ("heavy".equals(intensity)) return 1.38f;
        return 1.0f;
    }

    private float crystalRatio() {
        if ("gentle".equals(intensity)) return 0.28f;
        if ("heavy".equals(intensity)) return 0.38f;
        return 0.34f;
    }

    private float dp(float value) {
        return value * getResources().getDisplayMetrics().density;
    }

    private Flake createFlake(int width, int height, boolean scatterY) {
        Flake f = new Flake();
        float scale = speedScale();
        f.crystal = random.nextFloat() < crystalRatio();
        float baseR = f.crystal ? dp(2.4f + random.nextFloat() * 2.8f) : dp(1.1f + random.nextFloat() * 2.1f);
        f.radius = baseR;
        float depth = f.crystal ? 0.72f + random.nextFloat() * 0.48f : 0.50f + random.nextFloat() * 0.78f;
        f.x = random.nextFloat() * Math.max(1, width);
        f.y = scatterY ? random.nextFloat() * Math.max(1, height) : -dp(10f + random.nextFloat() * 18f);
        f.speedY = dp(20f + random.nextFloat() * 28f) * depth * scale;
        f.driftX = dp(-5f + random.nextFloat() * 12f) * scale;
        f.swayAmp = dp(6f + random.nextFloat() * 12f);
        f.swayFreq = 0.5f + random.nextFloat() * 0.85f;
        f.swayPhase = random.nextFloat() * (float) (Math.PI * 2.0);
        f.rotation = random.nextFloat() * 360f;
        f.spin = (-0.5f + random.nextFloat()) * 42f;
        f.alpha = f.crystal ? 105 + random.nextInt(95) : 90 + random.nextInt(110);
        f.coolTint = random.nextFloat() < 0.45f;
        return f;
    }

    private void rebuildFlakes(int width, int height) {
        flakes.clear();
        int count = targetFlakeCount();
        for (int i = 0; i < count; i++) {
            flakes.add(createFlake(width, height, true));
        }
    }

    @Override
    protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
        int widthMode = MeasureSpec.getMode(widthMeasureSpec);
        int widthSize = MeasureSpec.getSize(widthMeasureSpec);
        int heightMode = MeasureSpec.getMode(heightMeasureSpec);
        int heightSize = MeasureSpec.getSize(heightMeasureSpec);

        int measuredWidth = (widthMode == MeasureSpec.EXACTLY)
            ? widthSize
            : getSuggestedMinimumWidth();
        int measuredHeight = (heightMode == MeasureSpec.EXACTLY)
            ? heightSize
            : getSuggestedMinimumHeight();

        setMeasuredDimension(measuredWidth, measuredHeight);
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldw, int oldh) {
        super.onSizeChanged(w, h, oldw, oldh);
        lastWidth = w;
        lastHeight = h;
        if (w > 0 && h > 0) {
            rebuildFlakes(w, h);
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        lastFrameMs = 0L;
        super.onDetachedFromWindow();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        if (!snowEnabled || getWidth() <= 0 || getHeight() <= 0) {
            return;
        }
        if (flakes.isEmpty()) {
            rebuildFlakes(getWidth(), getHeight());
        }

        long now = SystemClock.uptimeMillis();
        float dt = 0f;
        if (lastFrameMs > 0L) {
            dt = Math.min(0.05f, Math.max(0.001f, (now - lastFrameMs) / 1000f));
        }
        lastFrameMs = now;
        elapsedSec += dt;

        int w = getWidth();
        int h = getHeight();
        float pad = dp(14f);

        for (int i = 0; i < flakes.size(); i++) {
            Flake f = flakes.get(i);
            if (dt > 0f) {
                f.y += f.speedY * dt;
                f.x += (f.driftX + (float) Math.sin(elapsedSec * f.swayFreq + f.swayPhase) * f.swayAmp) * dt;
                f.rotation += f.spin * dt;
                if (f.y > h + f.radius * 2f) {
                    flakes.set(i, createFlake(w, h, false));
                    continue;
                }
                if (f.x < -pad) f.x = w + pad * 0.8f;
                else if (f.x > w + pad) f.x = -pad * 0.8f;
            }

            int color = f.coolTint
                ? Color.argb(f.alpha, 212, 238, 255)
                : Color.argb(f.alpha, 255, 255, 255);

            if (f.crystal) {
                drawCrystal(canvas, f, color);
            } else {
                dotPaint.setColor(color);
                canvas.drawCircle(f.x, f.y, f.radius, dotPaint);
            }
        }

        if (isAttachedToWindow() && getWindowVisibility() == VISIBLE) {
            postInvalidateOnAnimation();
        }
    }

    private void drawCrystal(Canvas canvas, Flake f, int color) {
        crystalPaint.setColor(color);
        crystalPaint.setStrokeWidth(Math.max(1f, f.radius * 0.22f));
        float r = f.radius;
        float branchY = -r * 0.58f;
        float branchLen = r * 0.34f;
        float bx = branchLen * 0.72f;
        float by = branchY - branchLen * 0.58f;

        canvas.save();
        canvas.translate(f.x, f.y);
        canvas.rotate(f.rotation);
        for (int arm = 0; arm < 6; arm++) {
            canvas.rotate(60f);
            canvas.drawLine(0f, 0f, 0f, -r, crystalPaint);
            canvas.drawLine(0f, branchY, -bx, by, crystalPaint);
            canvas.drawLine(0f, branchY, bx, by, crystalPaint);
        }
        canvas.restore();
    }
}
