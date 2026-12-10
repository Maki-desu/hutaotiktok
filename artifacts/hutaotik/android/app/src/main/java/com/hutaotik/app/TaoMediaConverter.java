package com.hutaotik.app;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.os.Build;
import android.util.Log;

import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * On-device universal media converter backing TaoConverter in the Taotools Suite.
 * Supports static images (PNG, JPG, WebP lossy/lossless, BMP), animated/video WebP
 * demuxing & muxing (RIFF VP8X/ANIM/ANMF), animated GIFs, video containers
 * (MP4, WebM, MOV, MKV, GIF, Animated WebP), and audio formats (MP3, M4A, WAV, OGG, FLAC).
 */
public final class TaoMediaConverter {
    private static final String TAG = "TaoMediaConverter";

    public interface FfmpegRunner {
        void run(
            List<String> args,
            double maxDurationSeconds,
            int startPercent,
            int endPercent,
            String statusLabel
        ) throws Exception;
    }

    public interface ProgressCallback {
        void onProgress(int percent, String status);
    }

    public static final class ConvertedResult {
        public final File file;
        public final String mimeType;
        public final String extension;

        public ConvertedResult(File file, String mimeType, String extension) {
            this.file = file;
            this.mimeType = mimeType;
            this.extension = extension;
        }
    }

    private TaoMediaConverter() {}

    public static ConvertedResult convert(
        File inputFile,
        File outputDir,
        File workDir,
        String sourceKind,
        String targetFormat,
        int mp3BitrateKbps,
        int imageQuality,
        boolean webpLossless,
        FfmpegRunner ffmpeg,
        ProgressCallback progress
    ) throws Exception {
        String safeKind = sourceKind != null ? sourceKind.trim().toLowerCase(Locale.ROOT) : "image";
        String safeTarget = targetFormat != null ? targetFormat.trim().toLowerCase(Locale.ROOT) : "mp4";
        int clampedQuality = Math.max(10, Math.min(100, imageQuality > 0 ? imageQuality : 90));
        int clampedBitrate = (mp3BitrateKbps == 128 || mp3BitrateKbps == 320) ? mp3BitrateKbps : 192;

        // 1. Static image targets (webp, png, jpg, bmp), including First-Frame extraction
        if ("png".equals(safeTarget) || "jpg".equals(safeTarget) || "webp".equals(safeTarget) || "bmp".equals(safeTarget)) {
            progress.onProgress(15, "Decoding source frame…");
            Bitmap frame = decodeFirstFrameBitmap(inputFile, workDir, safeKind, ffmpeg);
            if (frame == null) {
                throw new IllegalStateException("Could not decode image frame from the selected file.");
            }
            try {
                String ext = safeTarget;
                String mime = MediaFolderSaver.inferMimeType("out." + ext);
                File outFile = new File(outputDir, "converted." + ext);
                progress.onProgress(65, "Encoding " + ext.toUpperCase(Locale.ROOT) + " image…");
                encodeStaticBitmap(frame, outFile, safeTarget, clampedQuality, webpLossless);
                if (!outFile.exists() || outFile.length() <= 0) {
                    throw new IllegalStateException("Converted image output was empty.");
                }
                progress.onProgress(100, "Converted to " + ext.toUpperCase(Locale.ROOT));
                return new ConvertedResult(outFile, mime, ext);
            } finally {
                frame.recycle();
            }
        }

        // 2. Animated / Video WebP input -> Motion (mp4, gif, webm) or Audio (mp3)
        if ("animated-webp".equals(safeKind)) {
            progress.onProgress(8, "Unpacking animated WebP frames…");
            UnpackedAnimation unpacked = unpackAnimatedWebpToConcat(inputFile, workDir, progress);
            double dur = Math.max(1.0, unpacked.durationSeconds);

            if ("mp3".equals(safeTarget)) {
                File outMp3 = new File(outputDir, "converted.mp3");
                List<String> args = Arrays.asList(
                    "-y",
                    "-f", "lavfi",
                    "-i", "anullsrc=r=44100:cl=stereo",
                    "-t", String.format(Locale.US, "%.2f", dur),
                    "-c:a", "libmp3lame",
                    "-b:a", clampedBitrate + "k",
                    outMp3.getAbsolutePath()
                );
                ffmpeg.run(args, dur, 40, 96, "Encoding MP3 audio (" + clampedBitrate + " kbps)…");
                ensureNonEmpty(outMp3, "MP3");
                return new ConvertedResult(outMp3, "audio/mpeg", "mp3");
            }

            if ("mp4".equals(safeTarget)) {
                File outMp4 = new File(outputDir, "converted.mp4");
                List<String> args = Arrays.asList(
                    "-y",
                    "-f", "concat",
                    "-safe", "0",
                    "-i", unpacked.concatFile.getAbsolutePath(),
                    "-c:v", "libx264",
                    "-profile:v", "main",
                    "-level", "4.0",
                    "-preset", "veryfast",
                    "-crf", "23",
                    "-pix_fmt", "yuv420p",
                    "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
                    "-movflags", "+faststart",
                    outMp4.getAbsolutePath()
                );
                ffmpeg.run(args, dur, 42, 96, "Encoding H.264 MP4 from animated WebP…");
                ensureNonEmpty(outMp4, "MP4");
                return new ConvertedResult(outMp4, "video/mp4", "mp4");
            }

            if ("gif".equals(safeTarget)) {
                File outGif = new File(outputDir, "converted.gif");
                List<String> args = Arrays.asList(
                    "-y",
                    "-f", "concat",
                    "-safe", "0",
                    "-i", unpacked.concatFile.getAbsolutePath(),
                    "-vf",
                    "fps=15,scale='min(480,iw)':-2:flags=lanczos,split[s0][s1];" +
                        "[s0]palettegen=max_colors=256:stats_mode=diff[p];" +
                        "[s1][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle",
                    "-loop", "0",
                    outGif.getAbsolutePath()
                );
                ffmpeg.run(args, dur, 42, 96, "Encoding animated GIF…");
                ensureNonEmpty(outGif, "GIF");
                return new ConvertedResult(outGif, "image/gif", "gif");
            }

            if ("webm".equals(safeTarget)) {
                File outWebm = new File(outputDir, "converted.webm");
                runConcatWebmEncode(unpacked.concatFile, outWebm, dur, ffmpeg);
                ensureNonEmpty(outWebm, "WebM");
                return new ConvertedResult(outWebm, "video/webm", "webm");
            }
        }

        // 3. Audio extraction & audio-to-audio targets (mp3, m4a, wav, ogg, flac)
        if ("mp3".equals(safeTarget) || "m4a".equals(safeTarget) || "wav".equals(safeTarget) ||
            "ogg".equals(safeTarget) || "flac".equals(safeTarget)) {
            return convertAudioTarget(inputFile, outputDir, safeTarget, clampedBitrate, ffmpeg);
        }

        // 4. Video / Animated GIF -> Animated WebP
        if ("animated-webp".equals(safeTarget)) {
            File outWebp = new File(outputDir, "converted.webp");
            convertToAnimatedWebp(inputFile, outWebp, workDir, clampedQuality, ffmpeg, progress);
            ensureNonEmpty(outWebp, "Animated WebP");
            return new ConvertedResult(outWebp, "image/webp", "webp");
        }

        // 5. Video / Animated GIF -> Animated GIF
        if ("gif".equals(safeTarget)) {
            File outGif = new File(outputDir, "converted.gif");
            List<String> args = Arrays.asList(
                "-y",
                "-i", inputFile.getAbsolutePath(),
                "-t", "20",
                "-vf",
                "fps=15,scale='min(480,iw)':-2:flags=lanczos,split[s0][s1];" +
                    "[s0]palettegen=max_colors=256:stats_mode=diff[p];" +
                    "[s1][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle",
                "-loop", "0",
                outGif.getAbsolutePath()
            );
            ffmpeg.run(args, 20.0, 8, 96, "Converting to animated GIF…");
            ensureNonEmpty(outGif, "GIF");
            return new ConvertedResult(outGif, "image/gif", "gif");
        }

        // 6. Video / Animated GIF -> MP4, MOV, MKV, WebM
        if ("mp4".equals(safeTarget) || "mov".equals(safeTarget) || "mkv".equals(safeTarget)) {
            File outVid = new File(outputDir, "converted." + safeTarget);
            boolean allowAudio = !"animated-gif".equals(safeKind);
            runH264ContainerEncode(inputFile, outVid, safeTarget, allowAudio, ffmpeg);
            ensureNonEmpty(outVid, safeTarget.toUpperCase(Locale.ROOT));
            return new ConvertedResult(outVid, MediaFolderSaver.inferMimeType(outVid.getName()), safeTarget);
        }

        if ("webm".equals(safeTarget)) {
            File outWebm = new File(outputDir, "converted.webm");
            boolean allowAudio = !"animated-gif".equals(safeKind);
            runDirectWebmEncode(inputFile, outWebm, allowAudio, ffmpeg);
            ensureNonEmpty(outWebm, "WebM");
            return new ConvertedResult(outWebm, "video/webm", "webm");
        }

        throw new IllegalArgumentException("Unsupported target format: " + safeTarget);
    }

    public static ConvertedResult crop(
        File inputFile,
        File outputDir,
        File workDir,
        String sourceKind,
        int cropX,
        int cropY,
        int cropW,
        int cropH,
        double durationSeconds,
        FfmpegRunner ffmpeg,
        ProgressCallback progress
    ) throws Exception {
        String safeKind = sourceKind != null ? sourceKind.trim().toLowerCase(Locale.ROOT) : "video";
        int safeX = Math.max(0, cropX);
        int safeY = Math.max(0, cropY);
        int safeW = Math.max(2, cropW);
        int safeH = Math.max(2, cropH);
        double safeDur = durationSeconds > 0.0 && Double.isFinite(durationSeconds) ? durationSeconds : 0.0;

        String cropExpr = String.format(
            Locale.US,
            "crop=min(%d\\,iw-%d):min(%d\\,ih-%d):min(%d\\,max(0\\,iw-2)):min(%d\\,max(0\\,ih-2))",
            safeW, safeX, safeH, safeY, safeX, safeY
        );

        if ("image".equals(safeKind) || "static-webp".equals(safeKind) || "static-gif".equals(safeKind)) {
            progress.onProgress(20, "Decoding image…");
            Bitmap full = decodeFirstFrameBitmap(inputFile, workDir, safeKind, ffmpeg);
            if (full == null) {
                throw new IllegalStateException("Could not decode image for cropping.");
            }
            try {
                int bx = Math.min(safeX, Math.max(0, full.getWidth() - 1));
                int by = Math.min(safeY, Math.max(0, full.getHeight() - 1));
                int bw = Math.max(1, Math.min(safeW, full.getWidth() - bx));
                int bh = Math.max(1, Math.min(safeH, full.getHeight() - by));
                Bitmap sub = Bitmap.createBitmap(full, bx, by, bw, bh);
                try {
                    String ext = "static-webp".equals(safeKind) ? "webp" : "png";
                    File outImg = new File(outputDir, "cropped." + ext);
                    progress.onProgress(70, "Encoding cropped image…");
                    encodeStaticBitmap(sub, outImg, ext, 95, true);
                    ensureNonEmpty(outImg, ext.toUpperCase(Locale.ROOT));
                    return new ConvertedResult(outImg, MediaFolderSaver.inferMimeType(outImg.getName()), ext);
                } finally {
                    if (sub != full) sub.recycle();
                }
            } finally {
                full.recycle();
            }
        }

        if ("animated-gif".equals(safeKind)) {
            File outGif = new File(outputDir, "cropped.gif");
            List<String> args = Arrays.asList(
                "-y",
                "-i", inputFile.getAbsolutePath(),
                "-vf",
                cropExpr + ",split[s0][s1];[s0]palettegen=max_colors=256:stats_mode=diff[p];" +
                    "[s1][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle",
                "-loop", "0",
                outGif.getAbsolutePath()
            );
            ffmpeg.run(args, safeDur > 0 ? safeDur : 10.0, 10, 96, "Cropping animated GIF…");
            ensureNonEmpty(outGif, "GIF");
            return new ConvertedResult(outGif, "image/gif", "gif");
        }

        if ("animated-webp".equals(safeKind)) {
            progress.onProgress(8, "Unpacking animated WebP frames…");
            UnpackedAnimation unpacked = unpackAnimatedWebpToConcat(inputFile, workDir, progress);
            double dur = Math.max(1.0, unpacked.durationSeconds);
            File outMp4 = new File(outputDir, "cropped.mp4");
            List<String> args = Arrays.asList(
                "-y",
                "-f", "concat",
                "-safe", "0",
                "-i", unpacked.concatFile.getAbsolutePath(),
                "-c:v", "libx264",
                "-profile:v", "main",
                "-level", "4.0",
                "-preset", "veryfast",
                "-crf", "20",
                "-pix_fmt", "yuv420p",
                "-vf", cropExpr + ",scale=trunc(iw/2)*2:trunc(ih/2)*2",
                "-movflags", "+faststart",
                outMp4.getAbsolutePath()
            );
            ffmpeg.run(args, dur, 40, 96, "Cropping motion frames to MP4…");
            ensureNonEmpty(outMp4, "MP4");
            return new ConvertedResult(outMp4, "video/mp4", "mp4");
        }

        File outMp4 = new File(outputDir, "cropped.mp4");
        String vfFilter = cropExpr + ",scale=trunc(iw/2)*2:trunc(ih/2)*2";
        try {
            ffmpeg.run(buildCroppedH264Args(inputFile, outMp4, vfFilter, true), safeDur, 8, 96, "Cropping video…");
            if (!outMp4.exists() || outMp4.length() <= 0) {
                throw new IllegalStateException("Empty cropped video output.");
            }
        } catch (Exception firstErr) {
            Log.w(TAG, "Cropped H.264 encode with audio failed; retrying video-only", firstErr);
            if (outMp4.exists()) outMp4.delete();
            ffmpeg.run(buildCroppedH264Args(inputFile, outMp4, vfFilter, false), safeDur, 8, 96, "Cropping video…");
        }
        ensureNonEmpty(outMp4, "MP4");
        return new ConvertedResult(outMp4, "video/mp4", "mp4");
    }

    private static List<String> buildCroppedH264Args(
        File inputFile,
        File outFile,
        String vfFilter,
        boolean includeAudio
    ) {
        List<String> args = new ArrayList<>();
        args.add("-y");
        args.add("-i");
        args.add(inputFile.getAbsolutePath());
        args.add("-map");
        args.add("0:v:0");
        if (includeAudio) {
            args.add("-map");
            args.add("0:a:0?");
        } else {
            args.add("-an");
        }
        args.add("-c:v");
        args.add("libx264");
        args.add("-profile:v");
        args.add("main");
        args.add("-level");
        args.add("4.0");
        args.add("-preset");
        args.add("veryfast");
        args.add("-crf");
        args.add("20");
        args.add("-pix_fmt");
        args.add("yuv420p");
        args.add("-vf");
        args.add(vfFilter);
        if (includeAudio) {
            args.add("-c:a");
            args.add("aac");
            args.add("-b:a");
            args.add("160k");
            args.add("-ac");
            args.add("2");
            args.add("-ar");
            args.add("44100");
        }
        args.add("-movflags");
        args.add("+faststart");
        args.add("-max_muxing_queue_size");
        args.add("1024");
        args.add(outFile.getAbsolutePath());
        return args;
    }

    public static ConvertedResult reverseVideo(
        File inputFile,
        File outputDir,
        String audioMode,
        double speedMultiplier,
        boolean boomerang,
        double durationSeconds,
        FfmpegRunner ffmpeg,
        ProgressCallback progress
    ) throws Exception {
        String safeAudio = audioMode != null ? audioMode.trim().toLowerCase(Locale.ROOT) : "reverse";
        if (!"reverse".equals(safeAudio) && !"mute".equals(safeAudio) && !"keep".equals(safeAudio)) {
            safeAudio = "reverse";
        }
        double safeSpeed = (Double.isFinite(speedMultiplier) && speedMultiplier >= 0.5 && speedMultiplier <= 2.0)
            ? speedMultiplier
            : 1.0;
        double safeDur = durationSeconds > 0.0 && Double.isFinite(durationSeconds) ? durationSeconds : 0.0;
        double expectedOutDur = safeDur > 0.0 ? (safeDur * (boomerang ? 2.0 : 1.0)) / safeSpeed : 0.0;

        File outMp4 = new File(outputDir, boomerang ? "boomerang.mp4" : "reversed.mp4");
        String statusLabel = boomerang ? "Building boomerang video…" : "Reversing video…";
        boolean wantAudio = !"mute".equals(safeAudio);

        progress.onProgress(6, boomerang ? "Preparing boomerang frames…" : "Preparing reverse filter…");

        if (wantAudio) {
            try {
                ffmpeg.run(
                    buildReversedH264Args(inputFile, outMp4, safeAudio, safeSpeed, boomerang, true),
                    expectedOutDur,
                    10,
                    96,
                    statusLabel
                );
                if (!outMp4.exists() || outMp4.length() <= 0) {
                    throw new IllegalStateException("Empty reversed video output.");
                }
            } catch (Exception firstErr) {
                // Input video may have no audio track — retry cleanly as video-only
                Log.w(TAG, "Reversed H.264 encode with audio failed; retrying video-only", firstErr);
                if (outMp4.exists()) outMp4.delete();
                ffmpeg.run(
                    buildReversedH264Args(inputFile, outMp4, "mute", safeSpeed, boomerang, false),
                    expectedOutDur,
                    10,
                    96,
                    statusLabel
                );
            }
        } else {
            ffmpeg.run(
                buildReversedH264Args(inputFile, outMp4, "mute", safeSpeed, boomerang, false),
                expectedOutDur,
                10,
                96,
                statusLabel
            );
        }

        ensureNonEmpty(outMp4, "MP4");
        return new ConvertedResult(outMp4, "video/mp4", "mp4");
    }

    private static List<String> buildReversedH264Args(
        File inputFile,
        File outFile,
        String audioMode,
        double speed,
        boolean boomerang,
        boolean includeAudio
    ) {
        List<String> args = new ArrayList<>();
        args.add("-y");
        args.add("-i");
        args.add(inputFile.getAbsolutePath());

        boolean hasSpeed = Math.abs(speed - 1.0) > 0.01;
        String speedVideoExpr = hasSpeed
            ? String.format(Locale.US, ",setpts=(PTS-STARTPTS)/%.4f", speed)
            : "";
        String speedAudioExpr = hasSpeed
            ? String.format(Locale.US, ",atempo=%.4f", speed)
            : "";

        if (boomerang) {
            StringBuilder fc = new StringBuilder();
            fc.append("[0:v:0]split=2[fwd][rev_in];[rev_in]reverse[rev];")
                .append("[fwd][rev]concat=n=2:v=1:a=0")
                .append(speedVideoExpr)
                .append(",scale=trunc(iw/2)*2:trunc(ih/2)*2[vout]");
            if (includeAudio) {
                if ("reverse".equals(audioMode)) {
                    fc.append(";[0:a:0]asplit=2[afwd][arev_in];[arev_in]areverse[arev];")
                        .append("[afwd][arev]concat=n=2:v=0:a=1")
                        .append(speedAudioExpr)
                        .append("[aout]");
                } else {
                    fc.append(";[0:a:0]asplit=2[afwd][afwd2];")
                        .append("[afwd][afwd2]concat=n=2:v=0:a=1")
                        .append(speedAudioExpr)
                        .append("[aout]");
                }
            }
            args.add("-filter_complex");
            args.add(fc.toString());
            args.add("-map");
            args.add("[vout]");
            if (includeAudio) {
                args.add("-map");
                args.add("[aout]");
            } else {
                args.add("-an");
            }
        } else {
            args.add("-map");
            args.add("0:v:0");
            if (includeAudio) {
                args.add("-map");
                args.add("0:a:0");
            } else {
                args.add("-an");
            }
            args.add("-vf");
            args.add("reverse" + speedVideoExpr + ",scale=trunc(iw/2)*2:trunc(ih/2)*2");
            if (includeAudio) {
                if ("reverse".equals(audioMode)) {
                    args.add("-af");
                    args.add("areverse" + speedAudioExpr);
                } else if (hasSpeed) {
                    args.add("-af");
                    args.add(String.format(Locale.US, "atempo=%.4f", speed));
                }
            }
        }

        args.add("-c:v");
        args.add("libx264");
        args.add("-profile:v");
        args.add("main");
        args.add("-level");
        args.add("4.0");
        args.add("-preset");
        args.add("veryfast");
        args.add("-crf");
        args.add("20");
        args.add("-pix_fmt");
        args.add("yuv420p");
        if (includeAudio) {
            args.add("-c:a");
            args.add("aac");
            args.add("-b:a");
            args.add("160k");
            args.add("-ac");
            args.add("2");
            args.add("-ar");
            args.add("44100");
        }
        args.add("-movflags");
        args.add("+faststart");
        args.add("-max_muxing_queue_size");
        args.add("1024");
        args.add(outFile.getAbsolutePath());
        return args;
    }

    private static void ensureNonEmpty(File file, String label) {
        if (file == null || !file.exists() || file.length() <= 0) {
            throw new IllegalStateException("Conversion produced an empty " + label + " file.");
        }
    }

    private static Bitmap decodeFirstFrameBitmap(
        File inputFile,
        File workDir,
        String sourceKind,
        FfmpegRunner ffmpeg
    ) throws Exception {
        if ("animated-webp".equals(sourceKind)) {
            Bitmap animFrame = decodeFirstAnimatedWebpFrame(inputFile);
            if (animFrame != null) return animFrame;
        }
        if ("video".equals(sourceKind)) {
            File framePng = new File(workDir, "first_frame.png");
            List<String> args = Arrays.asList(
                "-y",
                "-i", inputFile.getAbsolutePath(),
                "-frames:v", "1",
                framePng.getAbsolutePath()
            );
            ffmpeg.run(args, 1.0, 15, 55, "Extracting video frame…");
            if (framePng.exists() && framePng.length() > 0) {
                return BitmapFactory.decodeFile(framePng.getAbsolutePath());
            }
        }
        Bitmap direct = BitmapFactory.decodeFile(inputFile.getAbsolutePath());
        if (direct != null) return direct;

        // Fallback via FFmpeg single-frame extraction (covers unusual image containers)
        File fallbackPng = new File(workDir, "fallback_frame.png");
        List<String> args = Arrays.asList(
            "-y",
            "-i", inputFile.getAbsolutePath(),
            "-frames:v", "1",
            fallbackPng.getAbsolutePath()
        );
        ffmpeg.run(args, 1.0, 20, 58, "Decoding image with FFmpeg…");
        return BitmapFactory.decodeFile(fallbackPng.getAbsolutePath());
    }

    private static void encodeStaticBitmap(
        Bitmap source,
        File outFile,
        String targetFormat,
        int quality,
        boolean webpLossless
    ) throws Exception {
        if ("bmp".equals(targetFormat)) {
            writeBitmapAs24BitBmp(source, outFile);
            return;
        }

        if ("jpg".equals(targetFormat)) {
            Bitmap opaque = source;
            boolean createdCopy = false;
            if (source.hasAlpha()) {
                opaque = Bitmap.createBitmap(source.getWidth(), source.getHeight(), Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(opaque);
                canvas.drawColor(Color.WHITE);
                canvas.drawBitmap(source, 0f, 0f, null);
                createdCopy = true;
            }
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                if (!opaque.compress(Bitmap.CompressFormat.JPEG, quality, fos)) {
                    throw new IllegalStateException("Could not encode JPEG image.");
                }
            } finally {
                if (createdCopy) opaque.recycle();
            }
            return;
        }

        if ("webp".equals(targetFormat)) {
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                boolean ok;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    Bitmap.CompressFormat fmt = webpLossless
                        ? Bitmap.CompressFormat.WEBP_LOSSLESS
                        : Bitmap.CompressFormat.WEBP_LOSSY;
                    ok = source.compress(fmt, webpLossless ? 100 : quality, fos);
                } else {
                    @SuppressWarnings("deprecation")
                    Bitmap.CompressFormat fmt = Bitmap.CompressFormat.WEBP;
                    ok = source.compress(fmt, webpLossless ? 100 : quality, fos);
                }
                if (!ok) {
                    throw new IllegalStateException("Could not encode WebP image.");
                }
            }
            return;
        }

        // PNG
        try (FileOutputStream fos = new FileOutputStream(outFile)) {
            if (!source.compress(Bitmap.CompressFormat.PNG, 100, fos)) {
                throw new IllegalStateException("Could not encode PNG image.");
            }
        }
    }

    private static void writeBitmapAs24BitBmp(Bitmap bitmap, File outFile) throws Exception {
        int width = Math.max(1, bitmap.getWidth());
        int height = Math.max(1, bitmap.getHeight());
        int rowStride = (width * 3 + 3) & ~3;
        int pixelBytes = rowStride * height;
        int headerBytes = 54;
        int totalBytes = headerBytes + pixelBytes;

        ByteBuffer header = ByteBuffer.allocate(headerBytes).order(ByteOrder.LITTLE_ENDIAN);
        header.put((byte) 'B').put((byte) 'M');
        header.putInt(totalBytes);
        header.putShort((short) 0).putShort((short) 0);
        header.putInt(headerBytes);
        header.putInt(40);
        header.putInt(width);
        header.putInt(height);
        header.putShort((short) 1);
        header.putShort((short) 24);
        header.putInt(0);
        header.putInt(pixelBytes);
        header.putInt(2835);
        header.putInt(2835);
        header.putInt(0);
        header.putInt(0);

        int[] rowPixels = new int[width];
        byte[] rowOut = new byte[rowStride];

        try (BufferedOutputStream bos = new BufferedOutputStream(new FileOutputStream(outFile), 64 * 1024)) {
            bos.write(header.array());
            for (int y = height - 1; y >= 0; y--) {
                bitmap.getPixels(rowPixels, 0, width, 0, y, width, 1);
                Arrays.fill(rowOut, (byte) 0);
                for (int x = 0; x < width; x++) {
                    int argb = rowPixels[x];
                    int a = (argb >>> 24) & 0xff;
                    int r = (argb >>> 16) & 0xff;
                    int g = (argb >>> 8) & 0xff;
                    int b = argb & 0xff;
                    if (a < 255) {
                        r = (r * a + 255 * (255 - a)) / 255;
                        g = (g * a + 255 * (255 - a)) / 255;
                        b = (b * a + 255 * (255 - a)) / 255;
                    }
                    int di = x * 3;
                    rowOut[di] = (byte) b;
                    rowOut[di + 1] = (byte) g;
                    rowOut[di + 2] = (byte) r;
                }
                bos.write(rowOut);
            }
        }
    }

    private static ConvertedResult convertAudioTarget(
        File inputFile,
        File outputDir,
        String targetFormat,
        int mp3BitrateKbps,
        FfmpegRunner ffmpeg
    ) throws Exception {
        File outFile = new File(outputDir, "converted." + targetFormat);
        String mime = MediaFolderSaver.inferMimeType(outFile.getName());
        String status = "Converting to " + targetFormat.toUpperCase(Locale.ROOT) + " audio…";

        try {
            if ("mp3".equals(targetFormat)) {
                ffmpeg.run(
                    Arrays.asList(
                        "-y", "-i", inputFile.getAbsolutePath(),
                        "-vn", "-c:a", "libmp3lame",
                        "-b:a", mp3BitrateKbps + "k", "-ar", "44100",
                        outFile.getAbsolutePath()
                    ),
                    0.0, 8, 96, "Encoding MP3 (" + mp3BitrateKbps + " kbps)…"
                );
            } else if ("m4a".equals(targetFormat)) {
                ffmpeg.run(
                    Arrays.asList(
                        "-y", "-i", inputFile.getAbsolutePath(),
                        "-vn", "-c:a", "aac", "-b:a", "192k", "-ar", "44100",
                        "-movflags", "+faststart",
                        outFile.getAbsolutePath()
                    ),
                    0.0, 8, 96, status
                );
            } else if ("wav".equals(targetFormat)) {
                ffmpeg.run(
                    Arrays.asList(
                        "-y", "-i", inputFile.getAbsolutePath(),
                        "-vn", "-c:a", "pcm_s16le", "-ar", "44100", "-ac", "2",
                        outFile.getAbsolutePath()
                    ),
                    0.0, 8, 96, status
                );
            } else if ("flac".equals(targetFormat)) {
                ffmpeg.run(
                    Arrays.asList(
                        "-y", "-i", inputFile.getAbsolutePath(),
                        "-vn", "-c:a", "flac",
                        outFile.getAbsolutePath()
                    ),
                    0.0, 8, 96, status
                );
            } else if ("ogg".equals(targetFormat)) {
                runOggAudioEncode(inputFile, outFile, ffmpeg, status);
            }
        } catch (Exception firstErr) {
            // If source was a silent video with no audio stream, generate silent audio track so conversion succeeds cleanly
            Log.w(TAG, "Direct audio extraction failed; retrying with silent audio fallback", firstErr);
            if (outFile.exists()) outFile.delete();
            runSilentAudioFallback(outFile, targetFormat, mp3BitrateKbps, ffmpeg);
        }

        ensureNonEmpty(outFile, targetFormat.toUpperCase(Locale.ROOT));
        return new ConvertedResult(outFile, mime, targetFormat);
    }

    private static void runOggAudioEncode(
        File inputFile,
        File outFile,
        FfmpegRunner ffmpeg,
        String status
    ) throws Exception {
        try {
            ffmpeg.run(
                Arrays.asList(
                    "-y", "-i", inputFile.getAbsolutePath(),
                    "-vn", "-c:a", "libvorbis", "-q:a", "5",
                    outFile.getAbsolutePath()
                ),
                0.0, 8, 96, status
            );
        } catch (Exception e1) {
            if (outFile.exists()) outFile.delete();
            ffmpeg.run(
                Arrays.asList(
                    "-y", "-i", inputFile.getAbsolutePath(),
                    "-vn", "-c:a", "libopus", "-b:a", "128k",
                    outFile.getAbsolutePath()
                ),
                0.0, 8, 96, status
            );
        }
    }

    private static void runSilentAudioFallback(
        File outFile,
        String targetFormat,
        int mp3BitrateKbps,
        FfmpegRunner ffmpeg
    ) throws Exception {
        List<String> args = new ArrayList<>(Arrays.asList(
            "-y",
            "-f", "lavfi",
            "-i", "anullsrc=r=44100:cl=stereo",
            "-t", "3"
        ));
        if ("mp3".equals(targetFormat)) {
            args.addAll(Arrays.asList("-c:a", "libmp3lame", "-b:a", mp3BitrateKbps + "k"));
        } else if ("m4a".equals(targetFormat)) {
            args.addAll(Arrays.asList("-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"));
        } else if ("wav".equals(targetFormat)) {
            args.addAll(Arrays.asList("-c:a", "pcm_s16le"));
        } else if ("flac".equals(targetFormat)) {
            args.addAll(Arrays.asList("-c:a", "flac"));
        } else {
            args.addAll(Arrays.asList("-c:a", "libvorbis", "-q:a", "4"));
        }
        args.add(outFile.getAbsolutePath());
        ffmpeg.run(args, 3.0, 45, 96, "Generating " + targetFormat.toUpperCase(Locale.ROOT) + " audio…");
    }

    private static void runH264ContainerEncode(
        File inputFile,
        File outFile,
        String containerExt,
        boolean tryWithAudio,
        FfmpegRunner ffmpeg
    ) throws Exception {
        String label = "Converting to " + containerExt.toUpperCase(Locale.ROOT) + "…";
        if (tryWithAudio) {
            try {
                ffmpeg.run(buildH264ContainerArgs(inputFile, outFile, containerExt, true), 0.0, 8, 96, label);
                if (outFile.exists() && outFile.length() > 0) return;
            } catch (Exception e) {
                Log.w(TAG, "H.264 encode with audio failed; retrying video-only", e);
                if (outFile.exists()) outFile.delete();
            }
        }
        ffmpeg.run(buildH264ContainerArgs(inputFile, outFile, containerExt, false), 0.0, 8, 96, label);
    }

    private static List<String> buildH264ContainerArgs(
        File inputFile,
        File outFile,
        String containerExt,
        boolean includeAudio
    ) {
        List<String> args = new ArrayList<>();
        args.add("-y");
        args.add("-i");
        args.add(inputFile.getAbsolutePath());
        args.add("-map");
        args.add("0:v:0");
        if (includeAudio) {
            args.add("-map");
            args.add("0:a:0?");
        } else {
            args.add("-an");
        }
        args.add("-c:v");
        args.add("libx264");
        args.add("-profile:v");
        args.add("main");
        args.add("-level");
        args.add("4.0");
        args.add("-preset");
        args.add("veryfast");
        args.add("-crf");
        args.add("23");
        args.add("-pix_fmt");
        args.add("yuv420p");
        args.add("-vf");
        args.add("scale=trunc(iw/2)*2:trunc(ih/2)*2");
        if (includeAudio) {
            args.add("-c:a");
            args.add("aac");
            args.add("-b:a");
            args.add("128k");
            args.add("-ac");
            args.add("2");
            args.add("-ar");
            args.add("44100");
        }
        if ("mp4".equals(containerExt) || "mov".equals(containerExt)) {
            args.add("-movflags");
            args.add("+faststart");
        }
        args.add("-max_muxing_queue_size");
        args.add("1024");
        args.add(outFile.getAbsolutePath());
        return args;
    }

    private static void runDirectWebmEncode(
        File inputFile,
        File outFile,
        boolean tryWithAudio,
        FfmpegRunner ffmpeg
    ) throws Exception {
        String[] vCodecs = new String[] { "libvpx", "libvpx-vp9" };
        Exception lastErr = null;
        for (String vCodec : vCodecs) {
            boolean[] audioModes = tryWithAudio ? new boolean[] { true, false } : new boolean[] { false };
            for (boolean withAudio : audioModes) {
                try {
                    if (outFile.exists()) outFile.delete();
                    List<String> args = new ArrayList<>();
                    args.add("-y");
                    args.add("-i");
                    args.add(inputFile.getAbsolutePath());
                    args.add("-c:v");
                    args.add(vCodec);
                    args.add("-b:v");
                    args.add("1M");
                    args.add("-crf");
                    args.add("26");
                    args.add("-pix_fmt");
                    args.add("yuv420p");
                    args.add("-vf");
                    args.add("scale=trunc(iw/2)*2:trunc(ih/2)*2");
                    if (withAudio) {
                        args.add("-c:a");
                        args.add("libvorbis");
                        args.add("-q:a");
                        args.add("4");
                    } else {
                        args.add("-an");
                    }
                    args.add(outFile.getAbsolutePath());
                    ffmpeg.run(args, 0.0, 8, 96, "Converting to WebM…");
                    if (outFile.exists() && outFile.length() > 0) return;
                } catch (Exception e) {
                    lastErr = e;
                }
            }
        }
        if (lastErr != null) throw lastErr;
        throw new IllegalStateException("Could not encode WebM video.");
    }

    private static void runConcatWebmEncode(
        File concatFile,
        File outFile,
        double durationSec,
        FfmpegRunner ffmpeg
    ) throws Exception {
        String[] vCodecs = new String[] { "libvpx", "libvpx-vp9" };
        Exception lastErr = null;
        for (String vCodec : vCodecs) {
            try {
                if (outFile.exists()) outFile.delete();
                List<String> args = Arrays.asList(
                    "-y",
                    "-f", "concat",
                    "-safe", "0",
                    "-i", concatFile.getAbsolutePath(),
                    "-c:v", vCodec,
                    "-b:v", "1M",
                    "-crf", "26",
                    "-pix_fmt", "yuv420p",
                    "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
                    "-an",
                    outFile.getAbsolutePath()
                );
                ffmpeg.run(args, durationSec, 42, 96, "Converting animated WebP to WebM…");
                if (outFile.exists() && outFile.length() > 0) return;
            } catch (Exception e) {
                lastErr = e;
            }
        }
        if (lastErr != null) throw lastErr;
    }

    private static void convertToAnimatedWebp(
        File inputFile,
        File outWebp,
        File workDir,
        int quality,
        FfmpegRunner ffmpeg,
        ProgressCallback progress
    ) throws Exception {
        // Tier 1: Try FFmpeg libwebp encoder directly
        try {
            List<String> args = Arrays.asList(
                "-y",
                "-i", inputFile.getAbsolutePath(),
                "-t", "15",
                "-vf", "fps=12,scale='min(480,iw)':-2:flags=lanczos",
                "-vcodec", "libwebp",
                "-lossless", "0",
                "-q:v", String.valueOf(quality),
                "-loop", "0",
                "-an",
                outWebp.getAbsolutePath()
            );
            ffmpeg.run(args, 15.0, 8, 96, "Encoding Animated WebP…");
            if (outWebp.exists() && outWebp.length() > 0) return;
        } catch (Exception ignoredFfmpegWebp) {
            if (outWebp.exists()) outWebp.delete();
        }

        // Tier 2: Extract PNG frames via FFmpeg + mux into spec-compliant RIFF Animated WebP (VP8X + ANIM + ANMF)
        File framesDir = new File(workDir, "webp_mux_frames");
        if (!framesDir.exists() && !framesDir.mkdirs()) {
            throw new IllegalStateException("Could not create temporary WebP frame directory.");
        }
        int fps = 10;
        List<String> extractArgs = Arrays.asList(
            "-y",
            "-i", inputFile.getAbsolutePath(),
            "-t", "12",
            "-vf", "fps=" + fps + ",scale='min(480,iw)':-2:flags=lanczos",
            new File(framesDir, "f_%04d.png").getAbsolutePath()
        );
        ffmpeg.run(extractArgs, 12.0, 8, 60, "Extracting frames for Animated WebP…");

        File[] pngFiles = framesDir.listFiles((dir, name) -> name.endsWith(".png"));
        if (pngFiles == null || pngFiles.length == 0) {
            throw new IllegalStateException("No frames could be extracted for Animated WebP.");
        }
        Arrays.sort(pngFiles, Comparator.comparing(File::getName));
        muxFramesToAnimatedWebp(pngFiles, outWebp, 1000 / fps, quality, progress);
    }

    private static void muxFramesToAnimatedWebp(
        File[] pngFrames,
        File outWebp,
        int frameDurationMs,
        int quality,
        ProgressCallback progress
    ) throws Exception {
        Bitmap first = BitmapFactory.decodeFile(pngFrames[0].getAbsolutePath());
        if (first == null) throw new IllegalStateException("Could not decode frame for Animated WebP.");
        int width = first.getWidth();
        int height = first.getHeight();
        first.recycle();

        ByteArrayOutputStream chunksOut = new ByteArrayOutputStream(256 * 1024);

        // VP8X chunk (10 bytes): Animation bit (0x02) + Alpha bit (0x10)
        byte[] vp8x = new byte[10];
        vp8x[0] = (byte) (0x02 | 0x10);
        writeUint24LE(vp8x, 4, Math.max(0, width - 1));
        writeUint24LE(vp8x, 7, Math.max(0, height - 1));
        writeRiffChunk(chunksOut, "VP8X", vp8x);

        // ANIM chunk (6 bytes): transparent BGRA + infinite loop (0)
        byte[] anim = new byte[6];
        writeRiffChunk(chunksOut, "ANIM", anim);

        for (int i = 0; i < pngFrames.length; i++) {
            Bitmap bmp = BitmapFactory.decodeFile(pngFrames[i].getAbsolutePath());
            if (bmp == null) continue;
            byte[] singleWebp;
            try {
                ByteArrayOutputStream singleOut = new ByteArrayOutputStream(32 * 1024);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    bmp.compress(Bitmap.CompressFormat.WEBP_LOSSY, quality, singleOut);
                } else {
                    @SuppressWarnings("deprecation")
                    Bitmap.CompressFormat fmt = Bitmap.CompressFormat.WEBP;
                    bmp.compress(fmt, quality, singleOut);
                }
                singleWebp = singleOut.toByteArray();
            } finally {
                bmp.recycle();
            }

            byte[] frameBitstream = extractWebpBitstreamSubchunks(singleWebp);
            if (frameBitstream.length == 0) continue;

            byte[] anmfHeader = new byte[16];
            // frameX=0, frameY=0 (bytes 0..5 = 0)
            writeUint24LE(anmfHeader, 6, Math.max(0, width - 1));
            writeUint24LE(anmfHeader, 9, Math.max(0, height - 1));
            writeUint24LE(anmfHeader, 12, Math.max(10, frameDurationMs));
            // flags byte 15: bit 1 = dispose to background (0x02), bit 0 = do not blend (0x01 => overwrite)
            anmfHeader[15] = (byte) 0x03;

            ByteArrayOutputStream anmfPayload = new ByteArrayOutputStream(16 + frameBitstream.length);
            anmfPayload.write(anmfHeader);
            anmfPayload.write(frameBitstream);
            writeRiffChunk(chunksOut, "ANMF", anmfPayload.toByteArray());

            int pct = 62 + (int) Math.round(((i + 1.0) / pngFrames.length) * 34.0);
            progress.onProgress(Math.min(96, pct), "Packing Animated WebP (" + (i + 1) + "/" + pngFrames.length + ")…");
        }

        byte[] body = chunksOut.toByteArray();
        try (BufferedOutputStream bos = new BufferedOutputStream(new FileOutputStream(outWebp))) {
            bos.write("RIFF".getBytes(StandardCharsets.US_ASCII));
            byte[] sizeBytes = new byte[4];
            ByteBuffer.wrap(sizeBytes).order(ByteOrder.LITTLE_ENDIAN).putInt(4 + body.length);
            bos.write(sizeBytes);
            bos.write("WEBP".getBytes(StandardCharsets.US_ASCII));
            bos.write(body);
        }
    }

    private static byte[] extractWebpBitstreamSubchunks(byte[] singleWebp) {
        if (singleWebp.length < 20) return new byte[0];
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        int offset = 12;
        while (offset + 8 <= singleWebp.length) {
            String fourcc = new String(singleWebp, offset, 4, StandardCharsets.US_ASCII);
            int size = ByteBuffer.wrap(singleWebp, offset + 4, 4).order(ByteOrder.LITTLE_ENDIAN).getInt();
            if (size < 0 || offset + 8 + size > singleWebp.length) break;
            if ("ALPH".equals(fourcc) || "VP8 ".equals(fourcc) || "VP8L".equals(fourcc)) {
                out.write(singleWebp, offset, 8 + size);
                if ((size & 1) == 1) out.write(0);
            }
            int padded = size + (size & 1);
            offset += 8 + padded;
        }
        return out.toByteArray();
    }

    private static final class UnpackedAnimation {
        final File concatFile;
        final double durationSeconds;

        UnpackedAnimation(File concatFile, double durationSeconds) {
            this.concatFile = concatFile;
            this.durationSeconds = durationSeconds;
        }
    }

    private static byte[] readAllBytes(File file) throws Exception {
        byte[] data = new byte[(int) file.length()];
        try (FileInputStream fis = new FileInputStream(file)) {
            int pos = 0;
            while (pos < data.length) {
                int r = fis.read(data, pos, data.length - pos);
                if (r < 0) break;
                pos += r;
            }
        }
        return data;
    }

    private static Bitmap decodeFirstAnimatedWebpFrame(File webpFile) {
        try {
            byte[] bytes = readAllBytes(webpFile);
            if (bytes.length < 20) return null;
            int offset = 12;
            while (offset + 8 <= bytes.length) {
                String id = new String(bytes, offset, 4, StandardCharsets.US_ASCII);
                int size = ByteBuffer.wrap(bytes, offset + 4, 4).order(ByteOrder.LITTLE_ENDIAN).getInt();
                int dataStart = offset + 8;
                if (size < 0 || dataStart + size > bytes.length) break;
                if ("ANMF".equals(id) && size > 16) {
                    int fw = 1 + readUint24LE(bytes, dataStart + 6);
                    int fh = 1 + readUint24LE(bytes, dataStart + 9);
                    byte[] single = wrapAnmfPayloadAsSingleWebp(bytes, dataStart + 16, size - 16, fw, fh);
                    return BitmapFactory.decodeByteArray(single, 0, single.length);
                }
                offset = dataStart + size + (size & 1);
            }
        } catch (Throwable ignored) {
        }
        return null;
    }

    private static UnpackedAnimation unpackAnimatedWebpToConcat(
        File webpFile,
        File workDir,
        ProgressCallback progress
    ) throws Exception {
        byte[] bytes = readAllBytes(webpFile);
        if (bytes.length < 20 ||
            !"RIFF".equals(new String(bytes, 0, 4, StandardCharsets.US_ASCII)) ||
            !"WEBP".equals(new String(bytes, 8, 4, StandardCharsets.US_ASCII))) {
            throw new IllegalArgumentException("Invalid WebP file header.");
        }

        int canvasW = 0;
        int canvasH = 0;
        int bgColorArgb = Color.TRANSPARENT;

        List<int[]> anmfSlices = new ArrayList<>();
        int offset = 12;
        while (offset + 8 <= bytes.length) {
            String id = new String(bytes, offset, 4, StandardCharsets.US_ASCII);
            int size = ByteBuffer.wrap(bytes, offset + 4, 4).order(ByteOrder.LITTLE_ENDIAN).getInt();
            int dataStart = offset + 8;
            if (size < 0 || dataStart + size > bytes.length) break;

            if ("VP8X".equals(id) && size >= 10) {
                canvasW = 1 + readUint24LE(bytes, dataStart + 4);
                canvasH = 1 + readUint24LE(bytes, dataStart + 7);
            } else if ("ANIM".equals(id) && size >= 6) {
                int b = bytes[dataStart] & 0xff;
                int g = bytes[dataStart + 1] & 0xff;
                int r = bytes[dataStart + 2] & 0xff;
                int a = bytes[dataStart + 3] & 0xff;
                bgColorArgb = Color.argb(a, r, g, b);
            } else if ("ANMF".equals(id) && size > 16) {
                anmfSlices.add(new int[] { dataStart, size });
            }

            offset = dataStart + size + (size & 1);
        }

        File framesDir = new File(workDir, "anim_webp_frames");
        if (!framesDir.exists() && !framesDir.mkdirs()) {
            throw new IllegalStateException("Could not create animated WebP unpack directory.");
        }

        // If a file had VP8X animation flag set with 0 ANMF chunks, fall back to single static frame
        if (anmfSlices.isEmpty()) {
            Bitmap single = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            if (single == null) {
                throw new IllegalStateException("Could not decode WebP frames.");
            }
            File frame0 = new File(framesDir, "frame_00000.png");
            try (FileOutputStream fos = new FileOutputStream(frame0)) {
                single.compress(Bitmap.CompressFormat.PNG, 100, fos);
            } finally {
                single.recycle();
            }
            File concatFile = new File(framesDir, "concat.txt");
            String script = "ffconcat version 1.0\nfile '" + escapeConcatPath(frame0) + "'\nduration 1.000\nfile '" +
                escapeConcatPath(frame0) + "'\n";
            try (FileOutputStream fos = new FileOutputStream(concatFile)) {
                fos.write(script.getBytes(StandardCharsets.UTF_8));
            }
            return new UnpackedAnimation(concatFile, 1.0);
        }

        if (canvasW <= 0 || canvasH <= 0) {
            int firstStart = anmfSlices.get(0)[0];
            canvasW = Math.max(1, 1 + readUint24LE(bytes, firstStart + 6));
            canvasH = Math.max(1, 1 + readUint24LE(bytes, firstStart + 9));
        }

        Bitmap canvasBitmap = Bitmap.createBitmap(canvasW, canvasH, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(canvasBitmap);
        canvas.drawColor(bgColorArgb == Color.TRANSPARENT ? Color.BLACK : bgColorArgb, PorterDuff.Mode.SRC);

        Paint overwritePaint = new Paint();
        overwritePaint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC));
        Paint blendPaint = new Paint(Paint.FILTER_BITMAP_FLAG);

        StringBuilder concatBuilder = new StringBuilder("ffconcat version 1.0\n");
        File lastWrittenFrame = null;
        double totalDurationSec = 0.0;

        try {
            int maxFrames = Math.min(anmfSlices.size(), 450); // Cap at 450 frames for fast mobile memory safety
            for (int i = 0; i < maxFrames; i++) {
                int dataStart = anmfSlices.get(i)[0];
                int size = anmfSlices.get(i)[1];

                int frameX = readUint24LE(bytes, dataStart) * 2;
                int frameY = readUint24LE(bytes, dataStart + 3) * 2;
                int frameW = 1 + readUint24LE(bytes, dataStart + 6);
                int frameH = 1 + readUint24LE(bytes, dataStart + 9);
                int durationMs = readUint24LE(bytes, dataStart + 12);
                if (durationMs <= 0) durationMs = 40;
                int flags = bytes[dataStart + 15] & 0xff;
                boolean disposeToBg = (flags & 0x01) != 0;
                boolean doNotBlend = (flags & 0x02) != 0;

                byte[] singleWebp = wrapAnmfPayloadAsSingleWebp(bytes, dataStart + 16, size - 16, frameW, frameH);
                Bitmap subBmp = BitmapFactory.decodeByteArray(singleWebp, 0, singleWebp.length);
                if (subBmp != null) {
                    try {
                        canvas.drawBitmap(subBmp, frameX, frameY, doNotBlend ? overwritePaint : blendPaint);
                    } finally {
                        subBmp.recycle();
                    }
                }

                File outPng = new File(framesDir, String.format(Locale.US, "frame_%05d.png", i));
                try (FileOutputStream fos = new FileOutputStream(outPng)) {
                    canvasBitmap.compress(Bitmap.CompressFormat.PNG, 100, fos);
                }
                lastWrittenFrame = outPng;

                double durSec = durationMs / 1000.0;
                totalDurationSec += durSec;
                concatBuilder
                    .append("file '").append(escapeConcatPath(outPng)).append("'\n")
                    .append(String.format(Locale.US, "duration %.3f\n", durSec));

                if (disposeToBg) {
                    Paint clearRect = new Paint();
                    clearRect.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC));
                    clearRect.setColor(bgColorArgb == Color.TRANSPARENT ? Color.BLACK : bgColorArgb);
                    canvas.drawRect(frameX, frameY, frameX + frameW, frameY + frameH, clearRect);
                }

                if (i % 5 == 0 || i == maxFrames - 1) {
                    int pct = 10 + (int) Math.round(((i + 1.0) / maxFrames) * 30.0);
                    progress.onProgress(pct, "Decoded frame " + (i + 1) + " of " + maxFrames + "…");
                }
            }
        } finally {
            canvasBitmap.recycle();
        }

        if (lastWrittenFrame == null) {
            throw new IllegalStateException("No valid frames could be decoded from this Animated WebP.");
        }
        // FFmpeg concat demuxer requires repeating the final file entry without duration
        concatBuilder.append("file '").append(escapeConcatPath(lastWrittenFrame)).append("'\n");

        File concatFile = new File(framesDir, "concat.txt");
        try (FileOutputStream fos = new FileOutputStream(concatFile)) {
            fos.write(concatBuilder.toString().getBytes(StandardCharsets.UTF_8));
        }
        return new UnpackedAnimation(concatFile, Math.max(0.1, totalDurationSec));
    }

    private static String escapeConcatPath(File file) {
        return file.getAbsolutePath().replace("'", "'\\''");
    }

    private static byte[] wrapAnmfPayloadAsSingleWebp(
        byte[] src,
        int payloadOffset,
        int payloadLength,
        int width,
        int height
    ) throws Exception {
        ByteArrayOutputStream body = new ByteArrayOutputStream(payloadLength + 32);
        byte[] vp8x = new byte[10];
        vp8x[0] = (byte) 0x10; // Alpha flag enabled safely for ALPH / VP8L subchunks
        writeUint24LE(vp8x, 4, Math.max(0, width - 1));
        writeUint24LE(vp8x, 7, Math.max(0, height - 1));
        writeRiffChunk(body, "VP8X", vp8x);
        body.write(src, payloadOffset, payloadLength);
        if ((payloadLength & 1) == 1) body.write(0);

        byte[] bodyBytes = body.toByteArray();
        ByteArrayOutputStream riff = new ByteArrayOutputStream(12 + bodyBytes.length);
        riff.write("RIFF".getBytes(StandardCharsets.US_ASCII));
        byte[] lenBytes = new byte[4];
        ByteBuffer.wrap(lenBytes).order(ByteOrder.LITTLE_ENDIAN).putInt(4 + bodyBytes.length);
        riff.write(lenBytes);
        riff.write("WEBP".getBytes(StandardCharsets.US_ASCII));
        riff.write(bodyBytes);
        return riff.toByteArray();
    }

    private static void writeRiffChunk(ByteArrayOutputStream out, String fourcc, byte[] data) throws Exception {
        out.write(fourcc.getBytes(StandardCharsets.US_ASCII));
        byte[] len = new byte[4];
        ByteBuffer.wrap(len).order(ByteOrder.LITTLE_ENDIAN).putInt(data.length);
        out.write(len);
        out.write(data);
        if ((data.length & 1) == 1) {
            out.write(0);
        }
    }

    private static int readUint24LE(byte[] b, int off) {
        return (b[off] & 0xff) | ((b[off + 1] & 0xff) << 8) | ((b[off + 2] & 0xff) << 16);
    }

    private static void writeUint24LE(byte[] b, int off, int val) {
        b[off] = (byte) (val & 0xff);
        b[off + 1] = (byte) ((val >>> 8) & 0xff);
        b[off + 2] = (byte) ((val >>> 16) & 0xff);
    }
}
