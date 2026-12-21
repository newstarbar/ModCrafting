package com.modcrafting.observer;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gl.Framebuffer;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.util.ScreenshotRecorder;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.ServerTickManager;
import net.minecraft.world.tick.TickManager;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Step-0 spike diagnostics. Exposes read-only tick/frame state and two framebuffer
 * probes: one executed on the client thread between frames (like the current
 * screenshot path) and one executed at the TAIL of {@code GameRenderer.render}.
 * This validates the mixed-in hook, client/server tick sync and readback cost on
 * the real 1.21.4 client before the capture work builds on them.
 */
public final class DiagnosticsApi {
    private static final DateTimeFormatter TS = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss-SSS").withZone(ZoneOffset.UTC);
    private static final AtomicReference<TailRequest> PENDING_TAIL_PROBE = new AtomicReference<>();
    private static volatile Map<String, Object> lastTailProbe;

    private record TailRequest(boolean write, CompletableFuture<Map<String, Object>> future) {}

    private DiagnosticsApi() {}

    /** Called from {@link RenderFrameClock} at the TAIL of every rendered frame. */
    public static void onFrameTail() {
        TailRequest pending = PENDING_TAIL_PROBE.getAndSet(null);
        if (pending == null) return;
        try {
            pending.future().complete(probeOnClientThread(pending.write(), true));
        } catch (Throwable error) {
            pending.future().complete(error("PROBE_FAILED", message(error)));
        }
    }

    /** Runs on the client thread (routeGet via ClientTasks). */
    public static Map<String, Object> diagnostics() {
        MinecraftClient client = MinecraftClient.getInstance();
        Map<String, Object> out = new LinkedHashMap<>();
        if (client == null) return error("NOT_READY", "客户端未就绪");
        out.put("ok", true);
        Map<String, Object> clientState = new LinkedHashMap<>();
        try {
            clientState.put("frameCount", RenderFrameClock.frames());
            clientState.put("lastFrameNanos", RenderFrameClock.lastFrameNanos());
            clientState.put("lastDeltaNanos", RenderFrameClock.lastDeltaNanos());
            RenderTickCounter counter = client.getRenderTickCounter();
            if (counter != null) {
                clientState.put("tickDelta", counter.getTickDelta(false));
                clientState.put("tickDeltaIgnoreFreeze", counter.getTickDelta(true));
            }
            clientState.put("fps", client.getCurrentFps());
            clientState.put("clientPlayerAge", client.player == null ? null : client.player.age);
            clientState.put("clientPlayerY", client.player == null ? null : client.player.getY());
            Framebuffer framebuffer = client.getFramebuffer();
            clientState.put("framebufferWidth", framebuffer == null ? null : framebuffer.textureWidth);
            clientState.put("framebufferHeight", framebuffer == null ? null : framebuffer.textureHeight);
            if (client.world != null) {
                clientState.put("worldTime", client.world.getTime());
                TickManager tm = client.world.getTickManager();
                if (tm != null) {
                    clientState.put("isFrozen", tm.isFrozen());
                    clientState.put("isStepping", tm.isStepping());
                    clientState.put("stepTicks", tm.getStepTicks());
                    clientState.put("tickRate", tm.getTickRate());
                    clientState.put("shouldTick", tm.shouldTick());
                }
            }
        } catch (Throwable error) {
            clientState.put("error", message(error));
        }
        out.put("client", clientState);
        out.put("cleanCaptureActive", GameQueries.isCleanCaptureActive());
        out.put("lastTailProbe", lastTailProbeHashMap());
        MinecraftServer server = client.getServer();
        if (server == null) {
            out.put("server", Map.of("available", false));
            return out;
        }
        Map<String, Object> serverState = serverState(server);
        out.put("server", serverState);
        return out;
    }

    /** Runs on the client thread via routePost. Measures the between-frames readback path. */
    public static Map<String, Object> probe(Map<String, Object> body) {
        boolean write = !Boolean.FALSE.equals(body.get("write"));
        return probeOnClientThread(write, false);
    }

    /**
     * Runs on the HTTP thread; the actual probe executes at the TAIL of the next
     * {@code GameRenderer.render}. Mirrors how the capture work will coordinate
     * off-thread requests with the render thread.
     */
    public static Map<String, Object> tailProbe(Map<String, Object> body) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.player == null || client.world == null) {
            return error("NOT_IN_WORLD", "玩家尚未进入世界");
        }
        boolean write = !Boolean.FALSE.equals(body.get("write"));
        CompletableFuture<Map<String, Object>> future = new CompletableFuture<>();
        TailRequest request = new TailRequest(write, future);
        if (!PENDING_TAIL_PROBE.compareAndSet(null, request)) {
            return error("BUSY", "已有帧尾探针在等待");
        }
        long requestedAt = System.nanoTime();
        try {
            Map<String, Object> result = future.get(3, TimeUnit.SECONDS);
            Map<String, Object> out = new LinkedHashMap<>(result);
            out.put("tail", true);
            out.put("requestToTailMs", round((System.nanoTime() - requestedAt) / 1_000_000.0));
            lastTailProbe = new LinkedHashMap<>(out);
            return out;
        } catch (Exception error) {
            PENDING_TAIL_PROBE.compareAndSet(request, null);
            return error("PROBE_TIMEOUT", "等待帧尾探针超时: " + message(error));
        }
    }

    private static Map<String, Object> probeOnClientThread(boolean write, boolean atTail) {
        MinecraftClient client = MinecraftClient.getInstance();
        Map<String, Object> out = new LinkedHashMap<>();
        if (client == null || client.getFramebuffer() == null) return error("NOT_READY", "客户端或帧缓冲未就绪");
        if (client.player == null || client.world == null) return error("NOT_IN_WORLD", "玩家尚未进入世界");
        out.put("ok", true);
        out.put("atTail", atTail);
        try {
            long frameBefore = RenderFrameClock.frames();
            long worldTime = client.world.getTime();
            long playerAge = client.player.age;
            Framebuffer framebuffer = client.getFramebuffer();
            long start = System.nanoTime();
            NativeImage image = ScreenshotRecorder.takeScreenshot(framebuffer);
            long readbackMs = System.nanoTime() - start;
            try {
                int width = image.getWidth();
                int height = image.getHeight();
                long copyStart = System.nanoTime();
                int[] argb = image.copyPixelsArgb();
                long argbMs = System.nanoTime() - copyStart;
                long abgrStart = System.nanoTime();
                int[] abgr = image.copyPixelsAbgr();
                long abgrMs = System.nanoTime() - abgrStart;
                long arrayStart = System.nanoTime();
                int[] generic = image.makePixelArray();
                long arrayMs = System.nanoTime() - arrayStart;
                out.put("width", width);
                out.put("height", height);
                out.put("readbackMs", round(readbackMs / 1_000_000.0));
                out.put("copyArgbMs", round(argbMs / 1_000_000.0));
                out.put("copyAbgrMs", round(abgrMs / 1_000_000.0));
                out.put("makePixelArrayMs", round(arrayMs / 1_000_000.0));
                out.put("pixelsArgbSha256", hashInts(argb));
                out.put("pixelsAbgrSha256", hashInts(abgr));
                out.put("pixelsArraySha256", hashInts(generic));
                out.put("frameBefore", frameBefore);
                out.put("frameAfter", RenderFrameClock.frames());
                out.put("worldTime", worldTime);
                out.put("clientPlayerAge", playerAge);
                out.put("fps", client.getCurrentFps());
                out.put("cleanCaptureActive", GameQueries.isCleanCaptureActive());
                if (write) {
                    Path dir = client.runDirectory.toPath().resolve("modcrafting-shots");
                    Files.createDirectories(dir);
                    Path file = dir.resolve((atTail ? "probe-tail-" : "probe-") + TS.format(Instant.now()) + ".png");
                    long writeStart = System.nanoTime();
                    image.writeTo(file);
                    out.put("writeToMs", round((System.nanoTime() - writeStart) / 1_000_000.0));
                    out.put("path", file.toAbsolutePath().toString());
                }
                out.put("writeRequested", write);
            } finally {
                image.close();
            }
            out.put("frameAtEnd", RenderFrameClock.frames());
            return out;
        } catch (Throwable error) {
            return error("PROBE_FAILED", message(error));
        }
    }

    private static Map<String, Object> serverState(MinecraftServer server) {
        try {
            return server.submit(() -> {
                Map<String, Object> state = new LinkedHashMap<>();
                state.put("available", true);
                state.put("ticks", server.getTicks());
                state.put("overworldTime", server.getOverworld().getTime());
                ServerTickManager tm = server.getTickManager();
                if (tm != null) {
                    state.put("isFrozen", tm.isFrozen());
                    state.put("isStepping", tm.isStepping());
                    state.put("stepTicks", tm.getStepTicks());
                    state.put("tickRate", tm.getTickRate());
                    state.put("shouldTick", tm.shouldTick());
                }
                return state;
            }).get(2, TimeUnit.SECONDS);
        } catch (Exception error) {
            Map<String, Object> state = new LinkedHashMap<>();
            state.put("available", false);
            state.put("error", message(error));
            return state;
        }
    }

    private static Map<String, Object> lastTailProbeHashMap() {
        Map<String, Object> last = lastTailProbe;
        return last == null ? null : new LinkedHashMap<>(last);
    }

    private static String hashInts(int[] pixels) throws Exception {
        ByteBuffer buffer = ByteBuffer.allocate(pixels.length * 4).order(ByteOrder.LITTLE_ENDIAN);
        buffer.asIntBuffer().put(pixels);
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(buffer.array());
        StringBuilder hex = new StringBuilder(digest.length * 2);
        for (byte value : digest) hex.append(String.format("%02x", value));
        return hex.toString();
    }

    private static double round(double value) {
        return Math.round(value * 100.0) / 100.0;
    }

    private static Map<String, Object> error(String code, String message) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", false);
        out.put("code", code);
        out.put("error", message);
        return out;
    }

    private static String message(Throwable error) {
        Throwable cause = error.getCause() == null ? error : error.getCause();
        return cause.getMessage() == null ? cause.getClass().getSimpleName() : cause.getMessage();
    }
}
