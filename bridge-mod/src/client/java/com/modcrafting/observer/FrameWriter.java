package com.modcrafting.observer;

import javax.imageio.ImageIO;
import java.awt.Point;
import java.awt.image.BufferedImage;
import java.awt.image.DataBufferInt;
import java.awt.image.DirectColorModel;
import java.awt.image.Raster;
import java.awt.image.WritableRaster;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Background PNG encoder/writer for captured frames.
 *
 * <p>The render thread only hands over an ARGB pixel array ({@link #submitPng});
 * encoding and disk writes run on worker threads. Callers on the HTTP thread use
 * {@link #awaitCapacity(long, long)} before requesting the next frame so pending
 * pixels stay inside a bounded budget without ever blocking the render thread.</p>
 */
public final class FrameWriter implements AutoCloseable {
    private final ExecutorService executor;
    private final long maxPendingBytes;
    private final AtomicLong pendingBytes = new AtomicLong();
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

    /** Queues a PNG write; must be called on the render thread and never blocks on encoding. */
    public Future<Path> submitPng(Path file, int[] argb, int width, int height) {
        long frameBytes = (long) argb.length * 4L;
        pendingBytes.addAndGet(frameBytes);
        Future<Path> future = executor.submit(() -> {
            try {
                Files.createDirectories(file.toAbsolutePath().getParent());
                BufferedImage image = wrapArgb(argb, width, height);
                if (!ImageIO.write(image, "png", file.toFile())) {
                    throw new IOException("没有可用的 PNG 编码器");
                }
                return file;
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

    /** Wraps an ARGB int[] as a BufferedImage without copying the pixel array. */
    static BufferedImage wrapArgb(int[] argb, int width, int height) {
        DataBufferInt buffer = new DataBufferInt(argb, argb.length);
        int[] masks = {0x00ff0000, 0x0000ff00, 0x000000ff, 0xff000000};
        WritableRaster raster = Raster.createPackedRaster(buffer, width, height, width, masks, new Point(0, 0));
        DirectColorModel model = new DirectColorModel(32, 0x00ff0000, 0x0000ff00, 0x000000ff, 0xff000000);
        return new BufferedImage(model, raster, false, null);
    }

    private static String message(Throwable error) {
        Throwable cause = error.getCause() == null ? error : error.getCause();
        return cause.getMessage() == null ? cause.getClass().getSimpleName() : cause.getMessage();
    }
}
