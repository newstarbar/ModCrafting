package com.modcrafting.observer;

/**
 * Shared coordination for screenshots and frame sequences.
 *
 * <p>Only one capture (single screenshot, live interval sequence, or tick-stepped
 * sequence) may run at a time. The clean-HUD flag suppresses Observer's own HUD
 * banners while a capture is in progress. Single screenshots keep their 500 ms
 * cooldown; frame-sequence capture bypasses that cooldown and uses its own guard.</p>
 */
public final class CaptureGuard {
    public static final long SCREENSHOT_COOLDOWN_MS = 500;

    private static volatile boolean captureInProgress = false;
    private static volatile boolean cleanCaptureActive = false;
    private static volatile long lastScreenshotTime = 0;

    private CaptureGuard() {}

    public static synchronized boolean tryBeginCapture() {
        if (captureInProgress) return false;
        captureInProgress = true;
        return true;
    }

    /** Releases the capture lock and starts the single-screenshot cooldown. */
    public static synchronized void endCapture() {
        captureInProgress = false;
        lastScreenshotTime = System.currentTimeMillis();
    }

    public static boolean isCaptureInProgress() {
        return captureInProgress;
    }

    public static void markScreenshotStart() {
        lastScreenshotTime = System.currentTimeMillis();
    }

    public static boolean screenshotCooldownActive() {
        return System.currentTimeMillis() - lastScreenshotTime < SCREENSHOT_COOLDOWN_MS;
    }

    public static boolean isCleanCaptureActive() {
        return cleanCaptureActive;
    }

    public static void setCleanCaptureActive(boolean active) {
        cleanCaptureActive = active;
    }
}
