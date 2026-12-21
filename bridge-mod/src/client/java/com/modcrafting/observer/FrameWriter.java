package com.modcrafting.observer;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.FileImageOutputStream;
import java.awt.image.BufferedImage;
import java.awt.image.DataBufferInt;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Background image encoder/writer for captured frames.
 *
 * <p>The render thread only hands over pixel data ({@link #submitPng},
 * {@link #trySubmitArgb}, {@link #trySubmitBgra}); scaling, PNG/JPEG encoding
 * and disk writes run on worker threads. {@link #trySubmitArgb}/{@link #trySubmitBgra}
 * never block: when the pending byte budget is exhausted they return {@code false}
 * so the caller can record a dropped frame instead of stalling rendering.</p>
 */
public final class FrameWriter implements AutoCloseable {
    public enum ImageFormat {
        PNG("png"),
        JPG("jpg");

        public final String extension;

        ImageFormat(String extension) {
            this.extension = extension;
        }

        public static ImageFormat parse(Object raw, ImageFormat fallback) {
            if (raw == null) return fallback;
            String value = String.valueOf(raw).trim().toLowerCase(java.util.Locale.ROOT);
            if ("png".equals(value)) return PNG;
            if ("jpg".equals(value) || "jpeg".equals(value)) return JPG;
            return fallback;
        }
    }

    private static final float JPEG_QUALITY = 0.9f;

    private final ExecutorService executor;
    private final long maxPendingBytes;
    private final AtomicLong pendingBytes = new AtomicLong();
    private final AtomicLong bytesWritten = new AtomicLong();
    private final List<Future<Path>> futures = new ArrayList<>();
    private final List<Path> files = new ArrayList<>();

    public FrameWriter(String threadName, long maxPendingBytes, int threads) {
        int workers = Math.max(1, threads);
        this.maxPendingBytes = Math.max(16L * 1024 * 1024, maxPendingBytes);
        this.executor = Executors.newFixedThreadPool(workers, runnable -> {
            Thread thread = new Thread(runnable, threadName);
            thread.setDaemon(true);
            return thread;
        });
    }

    /** Blocks the caller (never the render thread) until a frame of {@code frameBytes} fits the budget. */
    public void awaitCapacity(long frameBytes, long timeoutMs) throws InterruptedException {
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (pendingBytes.get() > 0 && pendingBytes.get() + frameBytes > maxPendingBytes) {
            if (System.currentTimeMillis() >= deadline) return; // proceed rather than deadlock; writer keeps draining
            Thread.sleep(2);
        }
    }

    public long pendingBytes() {
        return pendingBytes.get();
    }

    public long bytesWritten() {
        return bytesWritten.get();
    }

    /** Queues a full-resolution PNG write; blocks only if the worker queue rejects (ticks mode). */
    public Future<Path> submitPng(Path file, int[] argb, int width, int height) {
        long frameBytes = (long) argb.length * 4L;
        pendingBytes.addAndGet(frameBytes);
        return submitInternal(file, frameBytes, () -> encodeArgb(file, argb, width, height, ImageFormat.PNG, 1f));
    }

    /** Non-blocking submit for ARGB top-down pixels; returns false when the byte budget is full or the writer is closed. */
    public boolean trySubmitArgb(Path file, int[] argb, int width, int height, ImageFormat format, float scale) {
        long frameBytes = (long) argb.length * 4L;
        if (!reserve(frameBytes)) return false;
        try {
            submitInternal(file, frameBytes, () -> encodeArgb(file, argb, width, height, format, scale));
            return true;
        } catch (RejectedExecutionException error) {
            pendingBytes.addAndGet(-frameBytes);
            return false;
        }
    }

    /** Non-blocking submit for bottom-up BGRA bytes (OpenGL glReadPixels layout). */
    public boolean trySubmitBgra(Path file, byte[] bgra, int width, int height, ImageFormat format, float scale) {
        long frameBytes = bgra.length;
        if (!reserve(frameBytes)) return false;
        try {
            submitInternal(file, frameBytes, () -> encodeBgra(file, bgra, width, height, format, scale));
            return true;
        } catch (RejectedExecutionException error) {
            pendingBytes.addAndGet(-frameBytes);
            return false;
        }
    }

    /** Waits for every queued frame to finish writing; throws on the first failure or timeout. */
    public void awaitAll(long timeoutMs) throws IOException {
        long deadline = System.currentTimeMillis() + timeoutMs;
        List<Future<Path>> snapshot;
        List<Path> fileSnapshot;
        synchronized (futures) {
            snapshot = new ArrayList<>(futures);
            fileSnapshot = new ArrayList<>(files);
        }
        for (int i = 0; i < snapshot.size(); i++) {
            long remaining = Math.max(1, deadline - System.currentTimeMillis());
            try {
                snapshot.get(i).get(remaining, TimeUnit.MILLISECONDS);
            } catch (TimeoutException error) {
                throw new IOException("等待帧写入超时（" + fileSnapshot.get(i).getFileName() + "）");
            } catch (ExecutionException error) {
                Throwable cause = error.getCause() == null ? error : error.getCause();
                throw new IOException("帧写入失败（" + fileSnapshot.get(i).getFileName() + "）：" + message(cause));
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                throw new IOException("等待帧写入被中断");
            }
        }
    }

    @Override
    public void close() {
        executor.shutdownNow();
    }

    // ---------------------------------------------------------------- internals

    private boolean reserve(long frameBytes) {
        while (true) {
            long current = pendingBytes.get();
            if (current + frameBytes > maxPendingBytes) return false;
            if (pendingBytes.compareAndSet(current, current + frameBytes)) return true;
        }
    }

    @FunctionalInterface
    private interface PathTask {
        Path run() throws IOException;
    }

    private Future<Path> submitInternal(Path file, long frameBytes, PathTask task) {
        Future<Path> future = executor.submit(() -> {
            try {
                Files.createDirectories(file.toAbsolutePath().getParent());
                Path written = task.run();
                bytesWritten.addAndGet(Files.size(written));
                return written;
            } finally {
                pendingBytes.addAndGet(-frameBytes);
            }
        });
        synchronized (futures) {
            futures.add(future);
            files.add(file);
        }
        return future;
    }

    private static Path encodeArgb(Path file, int[] argb, int width, int height, ImageFormat format, float scale) throws IOException {
        boolean jpg = format == ImageFormat.JPG;
        int targetWidth = Math.max(1, Math.round(width * scale));
        int targetHeight = Math.max(1, Math.round(height * scale));
        BufferedImage image = new BufferedImage(targetWidth, targetHeight, jpg ? BufferedImage.TYPE_INT_RGB : BufferedImage.TYPE_INT_ARGB);
        int[] out = ((DataBufferInt) image.getRaster().getDataBuffer()).getData();
        if (targetWidth == width && targetHeight == height) {
            if (jpg) {
                for (int i = 0; i < argb.length; i++) out[i] = argb[i] & 0x00ffffff;
            } else {
                System.arraycopy(argb, 0, out, 0, argb.length);
            }
        } else {
            scaleArgb(argb, width, height, out, targetWidth, targetHeight, jpg);
        }
        writeImage(file, image, format);
        return file;
    }

    private static Path encodeBgra(Path file, byte[] bgra, int width, int height, ImageFormat format, float scale) throws IOException {
        // OpenGL rows are bottom-up BGRA; convert (and optionally box-downscale) directly into the output image buffer.
        boolean jpg = format == ImageFormat.JPG;
        int targetWidth = Math.max(1, Math.round(width * scale));
        int targetHeight = Math.max(1, Math.round(height * scale));
        BufferedImage image = new BufferedImage(targetWidth, targetHeight, jpg ? BufferedImage.TYPE_INT_RGB : BufferedImage.TYPE_INT_ARGB);
        int[] out = ((DataBufferInt) image.getRaster().getDataBuffer()).getData();
        if (targetWidth == width && targetHeight == height) {
            for (int y = 0; y < height; y++) {
                int sourceRow = (height - 1 - y) * width * 4;
                int targetRow = y * width;
                for (int x = 0; x < width; x++) {
                    int offset = sourceRow + x * 4;
                    int b = bgra[offset] & 0xff;
                    int g = bgra[offset + 1] & 0xff;
                    int r = bgra[offset + 2] & 0xff;
                    int a = jpg ? 0 : (bgra[offset + 3] & 0xff);
                    out[targetRow + x] = (a << 24) | (r << 16) | (g << 8) | b;
                }
            }
        } else {
            scaleBgra(bgra, width, height, out, targetWidth, targetHeight, jpg);
        }
        writeImage(file, image, format);
        return file;
    }

    /** Box-averaging downscale from top-down ARGB pixels into the destination buffer. */
    private static void scaleArgb(int[] source, int width, int height, int[] out, int outWidth, int outHeight, boolean jpg) {
        double xRatio = (double) width / outWidth;
        double yRatio = (double) height / outHeight;
        for (int y = 0; y < outHeight; y++) {
            int sy0 = Math.min(height - 1, (int) (y * yRatio));
            int sy1 = Math.min(height - 1, Math.max(sy0, (int) Math.ceil((y + 1) * yRatio) - 1));
            int outRow = y * outWidth;
            for (int x = 0; x < outWidth; x++) {
                int sx0 = Math.min(width - 1, (int) (x * xRatio));
                int sx1 = Math.min(width - 1, Math.max(sx0, (int) Math.ceil((x + 1) * xRatio) - 1));
                long sa = 0, sr = 0, sg = 0, sb = 0;
                int count = 0;
                for (int sy = sy0; sy <= sy1; sy++) {
                    int row = sy * width;
                    for (int sx = sx0; sx <= sx1; sx++) {
                        int pixel = source[row + sx];
                        sr += (pixel >> 16) & 0xff;
                        sg += (pixel >> 8) & 0xff;
                        sb += pixel & 0xff;
                        sa += (pixel >>> 24) & 0xff;
                        count++;
                    }
                }
                int a = jpg ? 0 : (int) (sa / count);
                out[outRow + x] = (a << 24) | ((int) (sr / count) << 16) | ((int) (sg / count) << 8) | (int) (sb / count);
            }
        }
    }

    /** Box-averaging downscale from bottom-up BGRA bytes into the destination buffer. */
    private static void scaleBgra(byte[] source, int width, int height, int[] out, int outWidth, int outHeight, boolean jpg) {
        double xRatio = (double) width / outWidth;
        double yRatio = (double) height / outHeight;
        for (int y = 0; y < outHeight; y++) {
            int sy0 = Math.min(height - 1, (int) (y * yRatio));
            int sy1 = Math.min(height - 1, Math.max(sy0, (int) Math.ceil((y + 1) * yRatio) - 1));
            int outRow = y * outWidth;
            for (int x = 0; x < outWidth; x++) {
                int sx0 = Math.min(width - 1, (int) (x * xRatio));
                int sx1 = Math.min(width - 1, Math.max(sx0, (int) Math.ceil((x + 1) * xRatio) - 1));
                long sa = 0, sr = 0, sg = 0, sb = 0;
                int count = 0;
                for (int sy = sy0; sy <= sy1; sy++) {
                    int sourceRow = (height - 1 - sy) * width * 4;
                    for (int sx = sx0; sx <= sx1; sx++) {
                        int offset = sourceRow + sx * 4;
                        sb += source[offset] & 0xff;
                        sg += source[offset + 1] & 0xff;
                        sr += source[offset + 2] & 0xff;
                        sa += source[offset + 3] & 0xff;
                        count++;
                    }
                }
                int a = jpg ? 0 : (int) (sa / count);
                out[outRow + x] = (a << 24) | ((int) (sr / count) << 16) | ((int) (sg / count) << 8) | (int) (sb / count);
            }
        }
    }

    private static void writeImage(Path file, BufferedImage image, ImageFormat format) throws IOException {
        if (format == ImageFormat.JPG) {
            writeJpeg(file, image);
            return;
        }
        if (!ImageIO.write(image, "png", file.toFile())) {
            throw new IOException("没有可用的 PNG 编码器");
        }
    }

    private static void writeJpeg(Path file, BufferedImage image) throws IOException {
        Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName("jpg");
        if (!writers.hasNext()) throw new IOException("没有可用的 JPEG 编码器");
        ImageWriter writer = writers.next();
        try (FileImageOutputStream output = new FileImageOutputStream(file.toFile())) {
            writer.setOutput(output);
            ImageWriteParam parameters = writer.getDefaultWriteParam();
            if (parameters.canWriteCompressed()) {
                parameters.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
                parameters.setCompressionQuality(JPEG_QUALITY);
            }
            writer.write(null, new IIOImage(image, null, null), parameters);
        } finally {
            writer.dispose();
        }
    }

    private static String message(Throwable error) {
        Throwable cause = error.getCause() == null ? error : error.getCause();
        return cause.getMessage() == null ? cause.getClass().getSimpleName() : cause.getMessage();
    }
}
