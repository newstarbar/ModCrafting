package com.modcrafting.observer;

import java.util.concurrent.atomic.AtomicLong;

/**
 * Counts completed render frames on the render thread.
 *
 * <p>Injected at the TAIL of {@code GameRenderer.render(RenderTickCounter, boolean)}
 * so that anything scheduled here runs after the world, HUD and screens have been
 * drawn into the framebuffer and before the buffer is presented.</p>
 */
public final class RenderFrameClock {
    private static final AtomicLong FRAMES = new AtomicLong();
    private static volatile long lastFrameNanos;
    private static volatile long lastDeltaNanos;

    private RenderFrameClock() {}

    public static void onFrameRendered() {
        long now = System.nanoTime();
        long previous = lastFrameNanos;
        lastFrameNanos = now;
        lastDeltaNanos = previous == 0 ? 0 : now - previous;
        FRAMES.incrementAndGet();
        DiagnosticsApi.onFrameTail();
        CaptureApi.onFrameTail();
    }

    public static long frames() {
        return FRAMES.get();
    }

    public static long lastFrameNanos() {
        return lastFrameNanos;
    }

    public static long lastDeltaNanos() {
        return lastDeltaNanos;
    }
}
