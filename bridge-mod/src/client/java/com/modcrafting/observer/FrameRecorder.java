package com.modcrafting.observer;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gl.Framebuffer;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.util.ScreenshotRecorder;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Real-time all-frame recorder driven by {@link RenderFrameClock} at the TAIL of
 * {@code GameRenderer.render}. The render thread only samples metadata, reads
 * pixels (PBO double-buffer when available, otherwise ScreenshotRecorder) and
 * hands them to {@link FrameWriter}; scaling/encoding/writing happen off-thread.
 * When the writer's byte budget is exhausted frames are dropped and counted
 * instead of blocking rendering.
 */
final class FrameRecorder {
    private final String folderName;
    private final Path seqDir;
    private final long startMs;
    private final int durationMs;
    private final int maxFrames;
    private final float scale;
    private final FrameWriter.ImageFormat format;
    private final String readbackMode;
    private final FrameWriter writer;
    private final long maxDiskBytes;
    private final List<String> warnings;

    private volatile boolean active = true;
    private volatile boolean windowClosed = false;
    private volatile boolean truncated = false;
    private volatile String stopReason;
    private volatile int renderFrames = 0;
    private volatile int capturedFrames = 0;
    private volatile int pboFrames = 0;
    private volatile int screenshotFrames = 0;
    private volatile long queueHighWater = 0;

    private final List<Map<String, Object>> frames = new ArrayList<>();
    private final List<Integer> fpsValues = new ArrayList<>();
    private final List<Long> hookDurations = new ArrayList<>();

    /**
     * Startup/loading screens are never recorded, and frames that do not differ
     * from the last kept frame are dropped before encoding so idle time costs
     * neither disk nor memory. The process reel also filters again when it
     * assembles a clip from older captures.
     */
    private static final Set<String> STARTUP_SCREENS = Set.of(
            "TitleScreen", "LevelLoadingScreen", "SplashOverlay", "ConnectScreen",
            "DownloadingTerrainScreen", "ReceivingLevelScreen", "WorldLoadingScreen",
            "ProgressScreen", "ReconfiguringScreen", "ReconnectScreen");
    private static final double STATIC_DIFF_THRESHOLD = 0.08;
    private static final int SIGNATURE_WIDTH = 32;
    private static final int SIGNATURE_HEIGHT = 18;
    private volatile int skippedStartupFrames = 0;
    private volatile int skippedStaticFrames = 0;
    private double[] previousSignature;

    private PboFrameReader pbo;
    private int pboWidth = -1;
    private int pboHeight = -1;
    private Map<String, Object> pendingPboMeta;
    private int pendingPboSlot = -1;
    private boolean pboDisabled = false;

    FrameRecorder(String folderName, Path seqDir, long startMs, int durationMs, int maxFrames, float scale,
                  FrameWriter.ImageFormat format, String readbackMode, FrameWriter writer, long maxDiskBytes,
                  List<String> warnings) {
        this.folderName = folderName;
        this.seqDir = seqDir;
        this.startMs = startMs;
        this.durationMs = durationMs;
        this.maxFrames = maxFrames;
        this.scale = scale;
        this.format = format;
        this.readbackMode = readbackMode;
        this.writer = writer;
        this.maxDiskBytes = maxDiskBytes;
        this.warnings = warnings;
    }

    /** Called on the render thread at the TAIL of every completed render frame. */
    void onFrameRendered() {
        if (!active || windowClosed) return;
        long now = System.currentTimeMillis();
        if (now - startMs >= durationMs || renderFrames >= maxFrames) {
            windowClosed = true;
            return;
        }
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.player == null || client.world == null || client.getFramebuffer() == null) return;
        if (client.currentScreen != null && STARTUP_SCREENS.contains(client.currentScreen.getClass().getSimpleName())) {
            skippedStartupFrames++;
            return;
        }
        renderFrames++;
        long hookStart = System.nanoTime();
        Framebuffer framebuffer = client.getFramebuffer();
        Map<String, Object> meta = sampleMeta(client, now);

        boolean handledByPbo = false;
        boolean tryPbo = !"screenshot".equals(readbackMode) && !pboDisabled;
        if (tryPbo) {
            try {
                if (pbo == null || pboWidth != framebuffer.textureWidth || pboHeight != framebuffer.textureHeight) {
                    if (pbo != null) {
                        if (pendingPboMeta != null) {
                            pendingPboMeta = null;
                            pendingPboSlot = -1;
                        }
                        pbo.close();
                        pbo = null;
                    }
                    pbo = new PboFrameReader(framebuffer.textureWidth, framebuffer.textureHeight);
                    pboWidth = framebuffer.textureWidth;
                    pboHeight = framebuffer.textureHeight;
                }
                int slot = pbo.writeCurrentFrame(framebuffer);
                if (pendingPboMeta != null) {
                    byte[] pixels = pbo.readPixels(pendingPboSlot);
                    completeBgra(pendingPboMeta, pixels, pboWidth, pboHeight);
                    pendingPboMeta = null;
                    pendingPboSlot = -1;
                }
                pendingPboMeta = meta;
                pendingPboSlot = slot;
                handledByPbo = true;
            } catch (Throwable error) {
                pboDisabled = true;
                warnings.add("PBO 读回失败，已回退到 ScreenshotRecorder 读回：" + message(error));
                if (pbo != null) {
                    try {
                        pbo.close();
                    } catch (Throwable ignored) {
                    }
                    pbo = null;
                }
                pendingPboMeta = null;
                pendingPboSlot = -1;
            }
        }
        if (!handledByPbo) {
            try {
                NativeImage image = ScreenshotRecorder.takeScreenshot(framebuffer);
                int width;
                int height;
                int[] pixels;
                try {
                    width = image.getWidth();
                    height = image.getHeight();
                    pixels = image.copyPixelsArgb();
                } finally {
                    image.close();
                }
                completeArgb(meta, pixels, width, height);
            } catch (Throwable error) {
                warnings.add("帧读回失败：" + message(error));
            }
        }
        synchronized (this) {
            hookDurations.add(System.nanoTime() - hookStart);
        }
    }

    /** Runs on the render thread (via ClientTasks) to stop recording and flush the delayed PBO frame. */
    void disarmAndFlush() {
        active = false;
        try {
            if (pbo != null && pendingPboMeta != null) {
                try {
                    byte[] pixels = pbo.readPixels(pendingPboSlot);
                    completeBgra(pendingPboMeta, pixels, pboWidth, pboHeight);
                } catch (Throwable error) {
                    warnings.add("刷新末尾 PBO 帧失败：" + message(error));
                }
                pendingPboMeta = null;
                pendingPboSlot = -1;
            }
        } finally {
            if (pbo != null) {
                try {
                    pbo.close();
                } catch (Throwable ignored) {
                }
                pbo = null;
            }
        }
    }

    private Map<String, Object> sampleMeta(MinecraftClient client, long now) {
        Map<String, Object> row = new LinkedHashMap<>();
        Framebuffer framebuffer = client.getFramebuffer();
        row.put("tMs", now - startMs);
        row.put("epochMs", now);
        row.put("renderFrame", RenderFrameClock.frames());
        row.put("worldTick", client.world.getTime());
        var server = client.getServer();
        var overworld = server == null ? null : server.getOverworld();
        row.put("serverTick", overworld == null ? -1L : overworld.getTime());
        RenderTickCounter counter = client.getRenderTickCounter();
        row.put("tickDelta", round(counter == null ? 0f : counter.getTickDelta(false)));
        row.put("tickDeltaIgnoreFreeze", round(counter == null ? 0f : counter.getTickDelta(true)));
        row.put("fps", client.getCurrentFps());
        row.put("screen", client.currentScreen == null ? null : client.currentScreen.getClass().getSimpleName());
        row.put("sourceWidth", framebuffer.textureWidth);
        row.put("sourceHeight", framebuffer.textureHeight);
        return row;
    }

    private interface Submit {
        boolean submit(Path file);
    }

    private void completeArgb(Map<String, Object> meta, int[] pixels, int width, int height) {
        if (isStaticFrame(signatureArgb(pixels, width, height))) return;
        submitFrame(meta, width, height, false, file -> writer.trySubmitArgb(file, pixels, width, height, format, scale));
    }

    private void completeBgra(Map<String, Object> meta, byte[] pixels, int width, int height) {
        if (isStaticFrame(signatureBgra(pixels, width, height))) return;
        submitFrame(meta, width, height, true, file -> writer.trySubmitBgra(file, pixels, width, height, format, scale));
    }

    private double[] signatureArgb(int[] pixels, int width, int height) {
        double[] signature = new double[SIGNATURE_WIDTH * SIGNATURE_HEIGHT];
        int index = 0;
        for (int sy = 0; sy < SIGNATURE_HEIGHT; sy++) {
            int py = Math.min(height - 1, (int) ((sy + 0.5) * height / SIGNATURE_HEIGHT));
            for (int sx = 0; sx < SIGNATURE_WIDTH; sx++) {
                int px = Math.min(width - 1, (int) ((sx + 0.5) * width / SIGNATURE_WIDTH));
                int pixel = pixels[py * width + px];
                int r = (pixel >> 16) & 0xff;
                int g = (pixel >> 8) & 0xff;
                int b = pixel & 0xff;
                signature[index++] = r * 0.299 + g * 0.587 + b * 0.114;
            }
        }
        return signature;
    }

    private double[] signatureBgra(byte[] pixels, int width, int height) {
        double[] signature = new double[SIGNATURE_WIDTH * SIGNATURE_HEIGHT];
        int index = 0;
        for (int sy = 0; sy < SIGNATURE_HEIGHT; sy++) {
            int py = Math.min(height - 1, (int) ((sy + 0.5) * height / SIGNATURE_HEIGHT));
            for (int sx = 0; sx < SIGNATURE_WIDTH; sx++) {
                int px = Math.min(width - 1, (int) ((sx + 0.5) * width / SIGNATURE_WIDTH));
                int offset = (py * width + px) * 4;
                int b = pixels[offset] & 0xff;
                int g = pixels[offset + 1] & 0xff;
                int r = pixels[offset + 2] & 0xff;
                signature[index++] = r * 0.299 + g * 0.587 + b * 0.114;
            }
        }
        return signature;
    }

    /** True when this frame is visually identical to the last kept frame. */
    private synchronized boolean isStaticFrame(double[] signature) {
        if (previousSignature != null && previousSignature.length == signature.length) {
            double sum = 0;
            for (int i = 0; i < signature.length; i++) sum += Math.abs(signature[i] - previousSignature[i]);
            if (sum / signature.length <= STATIC_DIFF_THRESHOLD) {
                skippedStaticFrames++;
                return true;
            }
        }
        previousSignature = signature;
        return false;
    }

    int skippedStartupFrameCount() {
        return skippedStartupFrames;
    }

    int skippedStaticFrameCount() {
        return skippedStaticFrames;
    }

    private void submitFrame(Map<String, Object> meta, int width, int height, boolean viaPbo, Submit submit) {
        if (truncated) return;
        if (writer.bytesWritten() > maxDiskBytes) {
            truncated = true;
            stopReason = "disk_quota";
            windowClosed = true;
            return;
        }
        int index = capturedFrames;
        Path file = seqDir.resolve(String.format(Locale.ROOT, "frame-%05d.%s", index, format.extension));
        meta.put("index", index);
        meta.put("file", file.getFileName().toString());
        meta.put("relativePath", "modcrafting-shots/" + folderName + "/" + file.getFileName());
        meta.put("path", file.toAbsolutePath().toString());
        meta.put("sourceWidth", width);
        meta.put("sourceHeight", height);
        meta.put("width", Math.max(1, Math.round(width * scale)));
        meta.put("height", Math.max(1, Math.round(height * scale)));
        if (!submit.submit(file)) return; // dropped rather than blocking the render thread
        capturedFrames++;
        if (viaPbo) pboFrames++;
        else screenshotFrames++;
        int fps = meta.get("fps") instanceof Number number ? number.intValue() : 0;
        synchronized (this) {
            frames.add(meta);
            fpsValues.add(fps);
        }
        long pending = writer.pendingBytes();
        if (pending > queueHighWater) queueHighWater = pending;
    }

    // ------------------------------------------------------------------ getters

    boolean isWindowClosed() {
        return windowClosed;
    }

    boolean isTruncated() {
        return truncated;
    }

    String stopReason() {
        return stopReason;
    }

    int renderFrameCount() {
        return renderFrames;
    }

    int capturedFrameCount() {
        return capturedFrames;
    }

    int droppedFrameCount() {
        return Math.max(0, renderFrames - capturedFrames);
    }

    int pboFrameCount() {
        return pboFrames;
    }

    int screenshotFrameCount() {
        return screenshotFrames;
    }

    long queueHighWater() {
        return queueHighWater;
    }

    String readbackUsed() {
        if (pboFrames > 0 && screenshotFrames == 0) return "pbo";
        if (pboFrames > 0) return "mixed";
        return "screenshot";
    }

    synchronized List<Map<String, Object>> framesSnapshot() {
        List<Map<String, Object>> copy = new ArrayList<>(frames.size());
        for (Map<String, Object> frame : frames) copy.add(new LinkedHashMap<>(frame));
        return copy;
    }

    synchronized List<Integer> fpsValuesSnapshot() {
        return new ArrayList<>(fpsValues);
    }

    synchronized Map<String, Object> hookStats() {
        Map<String, Object> out = new LinkedHashMap<>();
        int count = hookDurations.size();
        if (count == 0) {
            out.put("avg", 0.0);
            out.put("p95", 0.0);
            out.put("max", 0.0);
            return out;
        }
        double[] values = new double[count];
        double sum = 0;
        double max = 0;
        for (int i = 0; i < count; i++) {
            double ms = hookDurations.get(i) / 1_000_000.0;
            values[i] = ms;
            sum += ms;
            if (ms > max) max = ms;
        }
        java.util.Arrays.sort(values);
        int p95Index = Math.min(count - 1, (int) Math.ceil(count * 0.95) - 1);
        out.put("avg", round3(sum / count));
        out.put("p95", round3(values[Math.max(0, p95Index)]));
        out.put("max", round3(max));
        return out;
    }

    static double round(double value) {
        return Math.round(value * 1000.0) / 1000.0;
    }

    private static double round3(double value) {
        return Math.round(value * 1000.0) / 1000.0;
    }

    private static double round(float value) {
        return Math.round(value * 1000.0) / 1000.0;
    }

    private static String message(Throwable error) {
        Throwable cause = error.getCause() == null ? error : error.getCause();
        return cause.getMessage() == null ? cause.getClass().getSimpleName() : cause.getMessage();
    }
}
