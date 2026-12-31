package com.modcrafting.observer;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.util.ScreenshotRecorder;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.ServerTickManager;
import net.minecraft.world.tick.TickManager;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Frame-sequence capture coordinator.
 *
 * <p><b>mode: "ticks"</b> drives capture with the game's own tick clock instead of
 * wall-clock sleeps: freeze the integrated server with {@code /tick freeze}, wait
 * until client and server world time agree, run optional trigger commands in the
 * frozen state, then for each requested frame execute {@code /tick step 1t}, wait
 * for both sides to reach the next world tick, and grab the framebuffer at the
 * TAIL of the next completed render frame (see {@link RenderFrameClock}). The
 * optional {@code tickRate} variant skips freezing and slows the tick rate so
 * player-driven effects also advance slowly. PNG encoding happens off-thread in
 * {@link FrameWriter}; the render thread only downloads pixels and submits them.</p>
 *
 * <p>Legacy {@code mode: "live"} requests keep going through
 * {@link GameQueries#captureSequence(Map)} unchanged.</p>
 */
public final class CaptureApi {
    private static final DateTimeFormatter SHOT_TS = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss-SSS").withZone(ZoneOffset.UTC);
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().setPrettyPrinting().create();
    private static final AtomicReference<PendingFrame> PENDING_FRAME = new AtomicReference<>();
    private static final AtomicReference<FrameRecorder> ACTIVE_RECORDER = new AtomicReference<>();
    private static final long FRAMES_WRITER_BUDGET_BYTES = 160L * 1024 * 1024;
    private static final long FRAME_DISK_QUOTA_BYTES = 2L * 1024 * 1024 * 1024;
    private static final int MAX_TICK_FRAMES = 120;
    private static final int MAX_PRE_ROLL = 3;
    private static final int MAX_TRIGGER_COMMANDS = 8;
    private static final int CONTACT_SHEET_FRAMES = 24;
    private static final long FRAME_WRITER_BUDGET_BYTES = 192L * 1024 * 1024;

    private CaptureApi() {}

    // ------------------------------------------------------------------ data

    private record PendingFrame(CaptureSession session, Path outFile, String relativePath, String phase, int index,
                                CompletableFuture<Map<String, Object>> future) {}

    private static final class CaptureSession {
        final String folderName;
        final Path seqDir;
        final long seqStartMs;
        final FrameWriter writer;

        CaptureSession(String folderName, Path seqDir, long seqStartMs, FrameWriter writer) {
            this.folderName = folderName;
            this.seqDir = seqDir;
            this.seqStartMs = seqStartMs;
            this.writer = writer;
        }

        /** Runs on the render thread at the TAIL of {@code GameRenderer.render}. */
        Map<String, Object> captureAtTail(PendingFrame pending) throws IOException {
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getFramebuffer() == null || client.player == null || client.world == null) {
                throw new IOException("录制中途离开世界");
            }
            long capturedAtMs = System.currentTimeMillis();
            long tMs = capturedAtMs - seqStartMs;
            long worldTick = client.world.getTime();
            long serverTick = client.getServer() == null ? -1L : client.getServer().getOverworld().getTime();
            RenderTickCounter counter = client.getRenderTickCounter();
            float tickDelta = counter == null ? 0f : counter.getTickDelta(false);
            float tickDeltaIgnoreFreeze = counter == null ? 0f : counter.getTickDelta(true);
            long renderFrame = RenderFrameClock.frames();
            int fps = client.getCurrentFps();
            String screen = client.currentScreen == null ? null : client.currentScreen.getClass().getSimpleName();
            NativeImage image = ScreenshotRecorder.takeScreenshot(client.getFramebuffer());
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
            writer.submitPng(pending.outFile(), pixels, width, height);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("index", pending.index());
            row.put("phase", pending.phase());
            row.put("worldTick", worldTick);
            row.put("serverTick", serverTick);
            row.put("tMs", tMs);
            row.put("epochMs", capturedAtMs);
            row.put("renderFrame", renderFrame);
            row.put("tickDelta", round(tickDelta));
            row.put("tickDeltaIgnoreFreeze", round(tickDeltaIgnoreFreeze));
            row.put("fps", fps);
            row.put("width", width);
            row.put("height", height);
            row.put("path", pending.outFile().toAbsolutePath().toString());
            row.put("relativePath", pending.relativePath());
            row.put("screen", screen);
            return row;
        }
    }

    private static final class CaptureFailure extends RuntimeException {
        final String code;

        CaptureFailure(String code, String message) {
            super(message);
            this.code = code;
        }
    }

    private static final class TickEnv {
        MinecraftServer server;
        boolean frozenByUs;
        boolean rateChanged;
        float originalRate = 20f;
    }

    private record TickState(boolean clientFrozen, boolean clientStepping, int clientStepTicks, float clientTickRate,
                             long clientWorldTime, float tickDelta, float tickDeltaIgnoreFreeze, long frameCount,
                             int fps, long serverOverworldTime, long serverTicks, boolean serverFrozen,
                             boolean serverStepping, int serverStepTicks, float serverTickRate) {}

    private interface StatePredicate {
        boolean test(TickState state);
    }

    // ------------------------------------------------------------- entry points

    /** Called by {@link RenderFrameClock} at the TAIL of every rendered frame. */
    public static void onFrameTail() {
        PendingFrame pending = PENDING_FRAME.getAndSet(null);
        if (pending != null) {
            try {
                pending.future().complete(pending.session().captureAtTail(pending));
            } catch (Throwable error) {
                pending.future().completeExceptionally(error);
            }
            return;
        }
        FrameRecorder recorder = ACTIVE_RECORDER.get();
        if (recorder != null) recorder.onFrameRendered();
    }

    public static Map<String, Object> captureSequence(Map<String, Object> body) {
        Map<String, Object> safeBody = body == null ? Map.of() : body;
        String mode = string(safeBody.get("mode"), "live");
        if ("ticks".equals(mode)) return captureTicks(safeBody);
        if ("frames".equals(mode)) return captureFrames(safeBody);
        if ("live".equals(mode) || mode.isBlank()) return GameQueries.captureSequence(safeBody);
        return error("BAD_REQUEST", "未知的 capture mode: " + mode + "（支持 live / ticks / frames）");
    }

    // ---------------------------------------------------------------- ticks mode

    private static Map<String, Object> captureTicks(Map<String, Object> body) {
        boolean prevClean = CaptureGuard.isCleanCaptureActive();
        if (!CaptureGuard.tryBeginCapture()) return error("BUSY", "已有截图或录制正在进行，请稍后再试");

        Map<String, Object> response = null;
        Map<String, Object> ticksOut = null;
        CaptureSession session = null;
        FrameWriter writer = null;
        int capturedCount = 0;
        TickEnv env = new TickEnv();
        AtomicBoolean restoreOk = new AtomicBoolean(true);
        AtomicReference<String> restoreError = new AtomicReference<>();
        long seqStartMs = System.currentTimeMillis();
        try {
            int frames = clamp(intValue(body.get("frames"), 20), 2, MAX_TICK_FRAMES);
            int preRoll = clamp(intValue(body.get("preRoll"), 1), 0, MAX_PRE_ROLL);
            boolean hideHud = !Boolean.FALSE.equals(body.get("hideObserverHud"));
            String label = sanitizeLabel(body.get("label"));
            Float tickRate = null;
            if (body.get("tickRate") instanceof Number number) {
                float value = number.floatValue();
                if (Float.isNaN(value) || value < 1f || value > 20f) {
                    throw new CaptureFailure("BAD_REQUEST", "tickRate 必须在 1.0–20.0 之间");
                }
                tickRate = value;
            }
            List<String> triggers = parseTriggerCommands(body.get("triggerCommands"));

            boolean aiAllowed;
            try {
                aiAllowed = Boolean.TRUE.equals(ClientTasks.supply(InputGuard::ensureAiControl, 5_000));
            } catch (Exception error) {
                throw new CaptureFailure("CAPTURE_FAILED", "无法确认 AI 控制状态：" + message(error));
            }
            if (!aiAllowed) throw new CaptureFailure("MANUAL_TAKEOVER_ACTIVE", "用户已手动接管游戏控制");

            boolean inWorld = Boolean.TRUE.equals(ClientTasks.supply(() -> {
                MinecraftClient current = MinecraftClient.getInstance();
                return current != null && current.player != null && current.world != null && current.getServer() != null;
            }, 5_000));
            if (!inWorld) throw new CaptureFailure("NOT_IN_INTEGRATED_WORLD", "需要已进入单人集成服务器世界才能按 tick 抓帧");
            MinecraftClient client = MinecraftClient.getInstance();
            MinecraftServer server = client.getServer();
            if (server == null) throw new CaptureFailure("NOT_IN_INTEGRATED_WORLD", "需要已进入单人集成服务器世界才能按 tick 抓帧");
            if (!GamePreparation.isTestWorld(server)) {
                throw new CaptureFailure("WORLD_UNAVAILABLE", "按 tick 抓帧只允许在本次会话的 ModCrafting 测试世界中进行");
            }
            env.server = server;

            TickState initial = readState();
            if (initial.serverFrozen) {
                throw new CaptureFailure("TICK_STATE_CONFLICT", "世界当前处于 /tick freeze 冻结状态；请先解冻后再开始按 tick 抓帧，以免互相抢占冻结状态");
            }

            if (hideHud) CaptureGuard.setCleanCaptureActive(true);

            String folderName = "seq-" + (label.isEmpty() ? "" : label + "-") + SHOT_TS.format(Instant.now());
            Path runDirectory = ClientTasks.supply(() -> {
                MinecraftClient current = MinecraftClient.getInstance();
                if (current == null || current.runDirectory == null) return null;
                try {
                    Path dir = current.runDirectory.toPath().resolve("modcrafting-shots").resolve(folderName);
                    Files.createDirectories(dir);
                    return dir;
                } catch (IOException error) {
                    return null;
                }
            }, 8_000);
            if (runDirectory == null) throw new CaptureFailure("IO_ERROR", "无法创建帧序列目录");
            Path seqDir = runDirectory;
            writer = new FrameWriter("modcrafting-frame-writer", FRAME_WRITER_BUDGET_BYTES, 2);
            session = new CaptureSession(folderName, seqDir, seqStartMs, writer);

            // ---- establish the requested tick state and wait until client and server agree
            long settleStart = System.currentTimeMillis();
            float effectiveRate = env.originalRate;
            if (tickRate != null) {
                env.originalRate = initial.serverTickRate;
                if (Math.abs(initial.serverTickRate - tickRate) > 0.001f) {
                    Map<String, Object> result = ServerTasks.execute(server, "tick rate " + formatRate(tickRate), 3_000);
                    if (!ServerTasks.executed(result)) {
                        throw new CaptureFailure("TICK_COMMAND_FAILED", "执行 /tick rate 失败：" + result.get("error"));
                    }
                    env.rateChanged = true;
                }
                float target = tickRate;
                boolean settled = waitForState(2_500, 20, 2, state -> !state.clientFrozen && !state.serverFrozen
                        && Math.abs(state.serverTickRate - target) < 0.01f && Math.abs(state.clientTickRate - target) < 0.01f);
                if (!settled) throw new CaptureFailure("TICK_SETTLE_TIMEOUT", "等待 /tick rate 生效并同步到客户端超时");
                effectiveRate = target;
            } else {
                Map<String, Object> result = ServerTasks.execute(server, "tick freeze", 3_000);
                if (!ServerTasks.executed(result)) {
                    throw new CaptureFailure("TICK_COMMAND_FAILED", "执行 /tick freeze 失败：" + result.get("error"));
                }
                env.frozenByUs = true;
                boolean settled = waitForState(3_500, 20, 3, state -> state.clientFrozen && state.serverFrozen
                        && state.clientWorldTime == state.serverOverworldTime);
                if (!settled) {
                    throw new CaptureFailure("TICK_SETTLE_TIMEOUT", "等待世界冻结并与客户端时间同步超时（需要客户端与服务端 worldTime 稳定一致）");
                }
            }
            long settleMs = System.currentTimeMillis() - settleStart;
            waitRenderedFrames(RenderFrameClock.frames() + 1, 1_200);
            TickState startState = readState();
            long startWorldTick = startState.serverOverworldTime;
            Map<String, Object> traceBefore = ObservationTrace.cursors();

            List<Map<String, Object>> captured = new ArrayList<>();
            List<Path> framePaths = new ArrayList<>();
            List<String> warnings = new ArrayList<>();
            List<Integer> fpsValues = new ArrayList<>();
            int frameIndex = 0;
            long lastWorldTick = startWorldTick;

            // ---- pre-roll frames (captured before the trigger executes)
            for (int p = 0; p < preRoll; p++) {
                if (p > 0) {
                    lastWorldTick = advanceOneTick(env, server, lastWorldTick, tickRate);
                }
                int index = frameIndex++;
                Path outFile = seqDir.resolve(String.format("frame-%04d.png", index));
                String relativePath = "modcrafting-shots/" + folderName + "/" + outFile.getFileName();
                Map<String, Object> frame = captureNextFrame(session, outFile, relativePath, "pre", index, 2_500);
                captured.add(frame);
                framePaths.add(outFile);
                fpsValues.add(intValue(frame.get("fps"), 0));
                long frameTick = longValue(frame.get("worldTick"), lastWorldTick);
                if (tickRate == null && frameTick != lastWorldTick) {
                    warnings.add("pre 帧 " + index + " 的 worldTick=" + frameTick + " 与期望 " + lastWorldTick + " 不一致");
                }
                lastWorldTick = frameTick;
            }

            // ---- trigger commands execute in the frozen (or slowed) state
            long triggerWorldTick = lastWorldTick;
            Map<String, Object> triggerInfo = new LinkedHashMap<>();
            triggerInfo.put("commands", triggers);
            triggerInfo.put("executed", true);
            triggerInfo.put("failedIndex", null);
            for (int ci = 0; ci < triggers.size(); ci++) {
                if (InputGuard.isManual()) throw new CaptureFailure("MANUAL_TAKEOVER_ACTIVE", "用户已手动接管游戏控制，已中止按 tick 抓帧");
                Map<String, Object> result = ServerTasks.execute(server, triggers.get(ci), 5_000);
                if (!ServerTasks.executed(result)) {
                    triggerInfo.put("executed", false);
                    triggerInfo.put("failedIndex", ci);
                    triggerInfo.put("result", result);
                    throw new CaptureFailure("TRIGGER_FAILED", "触发命令执行失败（第 " + (ci + 1) + " 条）：" + result.get("error"));
                }
            }

            long lastCaptureTick = triggerWorldTick;
            int stepped = 0;
            for (int step = 1; step <= frames; step++) {
                if (InputGuard.isManual()) throw new CaptureFailure("MANUAL_TAKEOVER_ACTIVE", "用户已手动接管游戏控制，已中止按 tick 抓帧");
                long expected = lastWorldTick + 1;
                long observed = advanceOneTick(env, server, lastWorldTick, tickRate);
                if (observed < expected) observed = expected;
                if (tickRate == null && observed != expected) {
                    warnings.add("第 " + step + " 次 step 推进到 worldTick=" + observed + "，期望 " + expected);
                }
                stepped++;
                int index = frameIndex++;
                Path outFile = seqDir.resolve(String.format("frame-%04d.png", index));
                String relativePath = "modcrafting-shots/" + folderName + "/" + outFile.getFileName();
                Map<String, Object> frame = captureNextFrame(session, outFile, relativePath, "post", index, 2_500);
                long frameTick = longValue(frame.get("worldTick"), observed);
                frame.put("step", step);
                frame.put("tickOffset", (int) (frameTick - triggerWorldTick));
                if (tickRate == null && frameTick != expected) {
                    warnings.add("第 " + step + " 帧 worldTick=" + frameTick + " 与期望 " + expected + " 不一致");
                }
                captured.add(frame);
                framePaths.add(outFile);
                fpsValues.add(intValue(frame.get("fps"), 0));
                lastWorldTick = Math.max(observed, frameTick);
                lastCaptureTick = frameTick;
            }

            // ---- back-fill tickOffset for pre-roll frames now that the trigger tick is known
            for (Map<String, Object> frame : captured) {
                if ("pre".equals(frame.get("phase"))) {
                    long frameTick = longValue(frame.get("worldTick"), triggerWorldTick);
                    frame.put("tickOffset", (int) (frameTick - triggerWorldTick));
                }
            }

            // ---- flush asynchronous PNG writes
            try {
                writer.awaitAll(30_000);
            } catch (IOException error) {
                throw new CaptureFailure("IO_ERROR", error.getMessage());
            }

            // ---- contact sheet from a bounded subset of the captured frames
            List<Path> sheetPaths = new ArrayList<>();
            List<Integer> sheetIndices = new ArrayList<>();
            if (framePaths.size() <= CONTACT_SHEET_FRAMES) {
                for (int i = 0; i < framePaths.size(); i++) {
                    sheetPaths.add(framePaths.get(i));
                    sheetIndices.add(i);
                }
            } else {
                for (int k = 0; k < CONTACT_SHEET_FRAMES; k++) {
                    int idx = (int) Math.round((double) k * (framePaths.size() - 1) / (double) (CONTACT_SHEET_FRAMES - 1));
                    if (sheetIndices.isEmpty() || sheetIndices.get(sheetIndices.size() - 1) != idx) {
                        sheetIndices.add(idx);
                        sheetPaths.add(framePaths.get(idx));
                    }
                }
            }
            Path contactSheet = seqDir.resolve("contact-sheet.png");
            String contactSheetBase64 = null;
            boolean sheetOk = GameQueries.buildContactSheet(sheetPaths, contactSheet);
            if (sheetOk) {
                try {
                    byte[] sheetBytes = Files.readAllBytes(contactSheet);
                    if (sheetBytes.length <= 2_200_000) {
                        contactSheetBase64 = Base64.getEncoder().encodeToString(sheetBytes);
                    }
                } catch (IOException ignored) {
                }
            } else {
                warnings.add("接触表生成失败，逐帧 PNG 仍已保存");
            }

            // ---- response assembly
            ticksOut = new LinkedHashMap<>();
            ticksOut.put("frozen", tickRate == null);
            ticksOut.put("slowMode", tickRate != null);
            ticksOut.put("tickRate", tickRate != null ? tickRate : initial.serverTickRate);
            ticksOut.put("originalTickRate", env.originalRate);
            ticksOut.put("startWorldTick", startWorldTick);
            ticksOut.put("triggerWorldTick", triggerWorldTick);
            ticksOut.put("endWorldTick", lastCaptureTick);
            ticksOut.put("stepped", stepped);
            ticksOut.put("preRoll", preRoll);
            ticksOut.put("settleMs", settleMs);

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            out.put("mode", "ticks");
            out.put("directory", seqDir.toAbsolutePath().toString());
            out.put("relativeDirectory", "modcrafting-shots/" + folderName);
            out.put("frameCount", captured.size());
            out.put("durationMs", System.currentTimeMillis() - seqStartMs);
            out.put("cleanHud", hideHud);
            out.put("fps", fpsSummary(fpsValues));
            out.put("frames", captured);
            out.put("ticks", ticksOut);
            out.put("trigger", triggerInfo);
            out.put("traceCursors", Map.of("before", traceBefore, "after", ObservationTrace.cursors()));
            out.put("warnings", warnings);
            if (sheetOk) {
                out.put("contactSheetPath", contactSheet.toAbsolutePath().toString());
                out.put("contactSheetRelativePath", "modcrafting-shots/" + folderName + "/contact-sheet.png");
                out.put("contactSheetFrames", sheetIndices);
                if (contactSheetBase64 != null) {
                    out.put("contactSheetBase64", contactSheetBase64);
                    out.put("mimeType", "image/png");
                }
            }

            // ---- capture.json keeps the timeline metadata next to the frames for later review
            try {
                Map<String, Object> artifact = new LinkedHashMap<>(out);
                artifact.remove("contactSheetBase64");
                artifact.put("savedAt", System.currentTimeMillis());
                Files.writeString(seqDir.resolve("capture.json"), GSON.toJson(artifact), StandardCharsets.UTF_8);
            } catch (IOException error) {
                warnings.add("写入 capture.json 失败：" + message(error));
            }

            capturedCount = captured.size();
            response = out;
        } catch (CaptureFailure failure) {
            response = error(failure.code, failure.getMessage());
        } catch (Throwable error) {
            response = error("CAPTURE_FAILED", message(error));
        } finally {
            restoreTickState(env, restoreOk, restoreError);
            if (ticksOut != null) {
                ticksOut.put("restored", restoreOk.get());
                if (!restoreOk.get()) ticksOut.put("restoreError", restoreError.get());
            }
            if (writer != null) writer.close();
            CaptureGuard.setCleanCaptureActive(prevClean);
            CaptureGuard.endCapture();
        }

        if (!restoreOk.get() && response != null) {
            if (Boolean.TRUE.equals(response.get("ok"))) {
                Map<String, Object> failure = error("TICK_RESTORE_FAILED",
                        "抓帧结束但恢复游戏 tick 状态失败：" + restoreError.get() + "。请在游戏内手动执行 /tick unfreeze 或 /tick rate 20。");
                if (session != null) failure.put("directory", session.seqDir.toAbsolutePath().toString());
                failure.put("frameCount", capturedCount);
                response = failure;
            } else {
                response.put("restoreError", restoreError.get());
            }
        }
        return response == null ? error("CAPTURE_FAILED", "抓帧未返回结果") : response;
    }

    // --------------------------------------------------------------- frames mode

    private static Map<String, Object> captureFrames(Map<String, Object> body) {
        boolean prevClean = CaptureGuard.isCleanCaptureActive();
        if (!CaptureGuard.tryBeginCapture()) return error("BUSY", "已有截图或录制正在进行，请稍后再试");

        Map<String, Object> response = null;
        FrameWriter writer = null;
        FrameRecorder recorder = null;
        boolean recorderArmed = false;
        boolean witnessActivated = false;
        try {
            int durationMs = clamp(intValue(body.get("durationMs"), 3000), 200, 15000);
            int maxFrames = clamp(intValue(body.get("maxFrames"), 900), 60, 1800);
            float scale = 0.5f;
            if (body.get("scale") instanceof Number number) {
                float value = number.floatValue();
                if (Float.isNaN(value) || value < 0.25f || value > 1f) {
                    throw new CaptureFailure("BAD_REQUEST", "scale 必须在 0.25–1.0 之间");
                }
                scale = value;
            }
            FrameWriter.ImageFormat format = FrameWriter.ImageFormat.parse(body.get("format"), null);
            if (format == null) throw new CaptureFailure("BAD_REQUEST", "format 只支持 jpg 或 png");
            String readback = body.get("readback") == null ? "auto" : String.valueOf(body.get("readback")).trim().toLowerCase(Locale.ROOT);
            if (!List.of("auto", "screenshot", "pbo").contains(readback)) {
                throw new CaptureFailure("BAD_REQUEST", "readback 只支持 auto / screenshot / pbo");
            }
            boolean hideHud = !Boolean.FALSE.equals(body.get("hideObserverHud"));
            String label = sanitizeLabel(body.get("label"));
            String view = WitnessCamera.parse(body.get("view"));
            if (view == null) throw new CaptureFailure("BAD_REQUEST", "view 只支持 main / follow / topdown");
            List<String> triggers = parseTriggerCommands(body.get("triggerCommands"));

            boolean aiAllowed;
            try {
                aiAllowed = Boolean.TRUE.equals(ClientTasks.supply(InputGuard::ensureAiControl, 5_000));
            } catch (Exception error) {
                throw new CaptureFailure("CAPTURE_FAILED", "无法确认 AI 控制状态：" + message(error));
            }
            if (!aiAllowed) throw new CaptureFailure("MANUAL_TAKEOVER_ACTIVE", "用户已手动接管游戏控制");
            boolean inWorld = Boolean.TRUE.equals(ClientTasks.supply(() -> {
                MinecraftClient current = MinecraftClient.getInstance();
                return current != null && current.player != null && current.world != null && current.getServer() != null;
            }, 5_000));
            if (!inWorld) throw new CaptureFailure("NOT_IN_INTEGRATED_WORLD", "需要已进入单人集成服务器世界才能全帧录制");
            MinecraftClient client = MinecraftClient.getInstance();
            MinecraftServer server = client.getServer();
            if (server == null) throw new CaptureFailure("NOT_IN_INTEGRATED_WORLD", "需要已进入单人集成服务器世界才能全帧录制");
            if (!GamePreparation.isTestWorld(server)) {
                throw new CaptureFailure("WORLD_UNAVAILABLE", "全帧录制只允许在本次会话的 ModCrafting 测试世界中运行");
            }
            List<String> warnings = Collections.synchronizedList(new ArrayList<>());

            if (hideHud) CaptureGuard.setCleanCaptureActive(true);
            if (!WitnessCamera.MAIN.equals(view)) {
                // Witness views drive the real camera pose; give the chunk visibility graph a
                // few frames to settle on the new viewpoint before the timed window starts.
                WitnessCamera.activate(view);
                witnessActivated = true;
                waitRenderedFrames(RenderFrameClock.frames() + 4, 2_500);
            }
            waitRenderedFrames(RenderFrameClock.frames() + 1, 1_200);

            String folderName = "seq-" + (label.isEmpty() ? "" : label + "-") + SHOT_TS.format(Instant.now());
            Path seqDir = ClientTasks.supply(() -> {
                MinecraftClient current = MinecraftClient.getInstance();
                if (current == null || current.runDirectory == null) return null;
                try {
                    Path dir = current.runDirectory.toPath().resolve("modcrafting-shots").resolve(folderName);
                    Files.createDirectories(dir);
                    return dir;
                } catch (IOException error) {
                    return null;
                }
            }, 8_000);
            if (seqDir == null) throw new CaptureFailure("IO_ERROR", "无法创建帧序列目录");

            int frameWorkers = Math.max(2, Math.min(4, Runtime.getRuntime().availableProcessors() / 4));
            writer = new FrameWriter("modcrafting-frame-writer", FRAMES_WRITER_BUDGET_BYTES, frameWorkers);
            long startMs = System.currentTimeMillis();
            FrameRecorder rec = new FrameRecorder(folderName, seqDir, startMs, durationMs, maxFrames, scale, format,
                    readback, writer, FRAME_DISK_QUOTA_BYTES, warnings);
            recorder = rec;
            if (!ACTIVE_RECORDER.compareAndSet(null, rec)) throw new CaptureFailure("BUSY", "已有帧录制正在进行");
            recorderArmed = true;

            Map<String, Object> traceBefore = ObservationTrace.cursors();
            Map<String, Object> triggerInfo = new LinkedHashMap<>();
            triggerInfo.put("commands", triggers);
            triggerInfo.put("executed", true);
            triggerInfo.put("failedIndex", null);
            for (int ci = 0; ci < triggers.size(); ci++) {
                if (InputGuard.isManual()) throw new CaptureFailure("MANUAL_TAKEOVER_ACTIVE", "用户已手动接管游戏控制，已中止全帧录制");
                Map<String, Object> result = ServerTasks.execute(server, triggers.get(ci), 5_000);
                if (!ServerTasks.executed(result)) {
                    triggerInfo.put("executed", false);
                    triggerInfo.put("failedIndex", ci);
                    triggerInfo.put("result", result);
                    throw new CaptureFailure("TRIGGER_FAILED", "触发命令执行失败（第 " + (ci + 1) + " 条）：" + result.get("error"));
                }
            }

            while (!rec.isWindowClosed()) {
                if (InputGuard.isManual()) throw new CaptureFailure("MANUAL_TAKEOVER_ACTIVE", "用户已手动接管游戏控制，已中止全帧录制");
                if (System.currentTimeMillis() - startMs >= durationMs) break;
                try {
                    Thread.sleep(5);
                } catch (InterruptedException error) {
                    Thread.currentThread().interrupt();
                    throw new CaptureFailure("CAPTURE_INTERRUPTED", "全帧录制被中断");
                }
            }
            try {
                ClientTasks.supply(() -> {
                    rec.disarmAndFlush();
                    return Boolean.TRUE;
                }, 5_000);
            } catch (Exception error) {
                throw new CaptureFailure("CAPTURE_FAILED", "停止录制失败：" + message(error));
            }
            recorderArmed = false;
            ACTIVE_RECORDER.compareAndSet(rec, null);
            long elapsedMs = System.currentTimeMillis() - startMs;
            try {
                writer.awaitAll(30_000);
            } catch (IOException error) {
                throw new CaptureFailure("IO_ERROR", error.getMessage());
            }

            List<Map<String, Object>> frames = rec.framesSnapshot();
            List<Path> frameFiles = new ArrayList<>(frames.size());
            for (Map<String, Object> frame : frames) frameFiles.add(Path.of(String.valueOf(frame.get("path"))));
            Map<String, Object> metrics = null;
            try {
                metrics = FrameMetrics.analyze(frames, frameFiles);
            } catch (Throwable error) {
                warnings.add("指标计算失败：" + message(error));
            }
            List<Integer> keyIndices = new ArrayList<>();
            if (metrics != null && metrics.get("keyFrames") instanceof List<?> list) {
                for (Object value : list) if (value instanceof Number number) keyIndices.add(number.intValue());
            }
            List<Map<String, Object>> keyFrames = new ArrayList<>();
            for (int index : keyIndices) {
                if (index < 0 || index >= frames.size()) continue;
                Map<String, Object> frame = frames.get(index);
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("index", index);
                row.put("file", frame.get("file"));
                row.put("relativePath", frame.get("relativePath"));
                row.put("path", frame.get("path"));
                row.put("tMs", frame.get("tMs"));
                row.put("worldTick", frame.get("worldTick"));
                if (metrics != null && metrics.get("diffSeries") instanceof List<?> diffSeries && index < diffSeries.size()) {
                    row.put("diff", diffSeries.get(index));
                }
                keyFrames.add(row);
            }
            List<Map<String, Object>> gaps = new ArrayList<>();
            for (int i = 1; i < frames.size(); i++) {
                long previousFrame = longValue(frames.get(i - 1).get("renderFrame"), -1);
                long currentFrame = longValue(frames.get(i).get("renderFrame"), -1);
                if (previousFrame >= 0 && currentFrame > previousFrame + 1) {
                    Map<String, Object> gap = new LinkedHashMap<>();
                    gap.put("afterIndex", frames.get(i - 1).get("index"));
                    gap.put("afterRenderFrame", previousFrame);
                    gap.put("beforeIndex", frames.get(i).get("index"));
                    gap.put("missed", (int) (currentFrame - previousFrame - 1));
                    gaps.add(gap);
                }
            }

            List<Integer> sheetIndices = FrameMetrics.chooseContactSheetIndices(frameFiles.size(), keyIndices, 24);
            Path contactSheet = seqDir.resolve("contact-sheet.png");
            String contactSheetBase64 = null;
            boolean sheetOk = FrameMetrics.buildContactSheet(frameFiles, sheetIndices, contactSheet);
            if (sheetOk) {
                try {
                    byte[] sheetBytes = Files.readAllBytes(contactSheet);
                    if (sheetBytes.length <= 2_200_000) contactSheetBase64 = Base64.getEncoder().encodeToString(sheetBytes);
                } catch (IOException ignored) {
                }
            } else if (!frameFiles.isEmpty()) {
                warnings.add("接触表生成失败，逐帧图片仍已保存");
            }

            double avgFps = 0;
            if (frames.size() >= 2) {
                long first = longValue(frames.get(0).get("tMs"), 0);
                long last = longValue(frames.get(frames.size() - 1).get("tMs"), 0);
                if (last > first) avgFps = Math.round((frames.size() - 1) * 10000.0 / (last - first)) / 10.0;
            }
            Map<String, Object> capture = new LinkedHashMap<>();
            capture.put("requestedDurationMs", durationMs);
            capture.put("elapsedMs", elapsedMs);
            capture.put("renderFrames", rec.renderFrameCount());
            capture.put("capturedFrames", rec.capturedFrameCount());
            capture.put("skippedStartupFrames", rec.skippedStartupFrameCount());
            capture.put("skippedStaticFrames", rec.skippedStaticFrameCount());
            capture.put("droppedFrames", rec.droppedFrameCount());
            capture.put("gaps", gaps);
            capture.put("avgFps", avgFps);
            capture.put("renderMs", rec.hookStats());
            capture.put("queueHighWater", rec.queueHighWater());
            capture.put("bytes", writer.bytesWritten());
            capture.put("scale", scale);
            capture.put("view", view);
            capture.put("format", format.extension);
            capture.put("readbackRequested", readback);
            capture.put("readback", rec.readbackUsed());
            capture.put("pboFrames", rec.pboFrameCount());
            capture.put("screenshotFrames", rec.screenshotFrameCount());
            capture.put("truncated", rec.isTruncated());
            capture.put("stopReason", rec.stopReason());
            capture.put("maxFrames", maxFrames);
            capture.put("maxDiskBytes", FRAME_DISK_QUOTA_BYTES);
            Map<String, Object> analysis = FrameAnalysis.screen(rec.capturedFrameCount(), metrics, capture);

            List<String> warningsSnapshot = new ArrayList<>(warnings);
            Map<String, Object> traceCursors = new LinkedHashMap<>();
            traceCursors.put("before", traceBefore);
            traceCursors.put("after", ObservationTrace.cursors());

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            out.put("mode", "frames");
            out.put("directory", seqDir.toAbsolutePath().toString());
            out.put("relativeDirectory", "modcrafting-shots/" + folderName);
            out.put("frameCount", rec.capturedFrameCount());
            out.put("durationMs", elapsedMs);
            out.put("cleanHud", hideHud);
            out.put("view", view);
            out.put("fps", fpsSummary(rec.fpsValuesSnapshot()));
            out.put("capture", capture);
            out.put("analysis", analysis);
            if (metrics != null) out.put("metrics", metrics);
            out.put("keyFrames", keyFrames);
            out.put("framesJsonPath", seqDir.resolve("frames.json").toAbsolutePath().toString());
            out.put("metricsJsonPath", seqDir.resolve("metrics.json").toAbsolutePath().toString());
            out.put("traceCursors", traceCursors);
            out.put("trigger", triggerInfo);
            out.put("warnings", warningsSnapshot);
            if (sheetOk) {
                out.put("contactSheetPath", contactSheet.toAbsolutePath().toString());
                out.put("contactSheetRelativePath", "modcrafting-shots/" + folderName + "/contact-sheet.png");
                out.put("contactSheetFrames", sheetIndices);
                if (contactSheetBase64 != null) {
                    out.put("contactSheetBase64", contactSheetBase64);
                    out.put("mimeType", "image/png");
                }
            }

            try {
                Map<String, Object> framesJson = new LinkedHashMap<>();
                framesJson.put("ok", true);
                framesJson.put("mode", "frames");
                framesJson.put("directory", out.get("directory"));
                framesJson.put("relativeDirectory", out.get("relativeDirectory"));
                Map<String, Object> requestInfo = new LinkedHashMap<>();
                requestInfo.put("durationMs", durationMs);
                requestInfo.put("maxFrames", maxFrames);
                requestInfo.put("scale", scale);
                requestInfo.put("format", format.extension);
                requestInfo.put("readback", readback);
                requestInfo.put("view", view);
                requestInfo.put("hideObserverHud", hideHud);
                requestInfo.put("label", label);
                requestInfo.put("triggerCommands", triggers);
                framesJson.put("request", requestInfo);
                framesJson.put("capture", capture);
                framesJson.put("frames", frames);
                Files.writeString(seqDir.resolve("frames.json"), GSON.toJson(framesJson), StandardCharsets.UTF_8);

                Map<String, Object> metricsJson = new LinkedHashMap<>();
                metricsJson.put("ok", true);
                metricsJson.put("mode", "frames");
                metricsJson.put("directory", out.get("directory"));
                metricsJson.put("analysis", analysis);
                if (metrics != null) metricsJson.put("metrics", metrics);
                metricsJson.put("gaps", gaps);
                metricsJson.put("traceCursors", traceCursors);
                metricsJson.put("warnings", warningsSnapshot);
                Files.writeString(seqDir.resolve("metrics.json"), GSON.toJson(metricsJson), StandardCharsets.UTF_8);

                Map<String, Object> artifact = new LinkedHashMap<>(out);
                artifact.remove("contactSheetBase64");
                artifact.put("savedAt", System.currentTimeMillis());
                Files.writeString(seqDir.resolve("capture.json"), GSON.toJson(artifact), StandardCharsets.UTF_8);
            } catch (IOException error) {
                warnings.add("写入序列元数据失败：" + message(error));
                out.put("warnings", new ArrayList<>(warnings));
            }
            response = out;
        } catch (CaptureFailure failure) {
            response = error(failure.code, failure.getMessage());
        } catch (Throwable error) {
            response = error("CAPTURE_FAILED", message(error));
        } finally {
            if (recorderArmed && recorder != null) {
                final FrameRecorder pendingRecorder = recorder;
                try {
                    ClientTasks.supply(() -> {
                        pendingRecorder.disarmAndFlush();
                        return Boolean.TRUE;
                    }, 3_000);
                } catch (Throwable ignored) {
                    MinecraftClient fallbackClient = MinecraftClient.getInstance();
                    if (fallbackClient != null) {
                        try { fallbackClient.execute(pendingRecorder::disarmAndFlush); } catch (Throwable ignored2) {}
                    }
                }
            }
            if (recorder != null) ACTIVE_RECORDER.compareAndSet(recorder, null);
            if (writer != null) writer.close();
            if (witnessActivated) WitnessCamera.deactivate();
            CaptureGuard.setCleanCaptureActive(prevClean);
            CaptureGuard.endCapture();
        }
        return response == null ? error("CAPTURE_FAILED", "全帧录制未返回结果") : response;
    }

    // ------------------------------------------------------------------ helpers

    private static TickState readState() {
        return ClientTasks.supply(() -> {
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.player == null || client.world == null) {
                throw new IllegalStateException("玩家尚未进入世界");
            }
            MinecraftServer server = client.getServer();
            TickManager clientTick = client.world.getTickManager();
            RenderTickCounter counter = client.getRenderTickCounter();
            long serverOverworldTime = -1L;
            long serverTicks = -1L;
            boolean serverFrozen = false;
            boolean serverStepping = false;
            int serverStepTicks = 0;
            float serverTickRate = 20f;
            if (server != null) {
                var overworld = server.getOverworld();
                if (overworld != null) serverOverworldTime = overworld.getTime();
                serverTicks = server.getTicks();
                ServerTickManager serverTick = server.getTickManager();
                if (serverTick != null) {
                    serverFrozen = serverTick.isFrozen();
                    serverStepping = serverTick.isStepping();
                    serverStepTicks = serverTick.getStepTicks();
                    serverTickRate = serverTick.getTickRate();
                }
            }
            return new TickState(
                    clientTick != null && clientTick.isFrozen(),
                    clientTick != null && clientTick.isStepping(),
                    clientTick == null ? 0 : clientTick.getStepTicks(),
                    clientTick == null ? 0f : clientTick.getTickRate(),
                    client.world.getTime(),
                    counter == null ? 0f : counter.getTickDelta(false),
                    counter == null ? 0f : counter.getTickDelta(true),
                    RenderFrameClock.frames(),
                    client.getCurrentFps(),
                    serverOverworldTime,
                    serverTicks,
                    serverFrozen,
                    serverStepping,
                    serverStepTicks,
                    serverTickRate
            );
        }, 3_000);
    }

    private static boolean waitForState(long timeoutMs, long pollMs, int consecutive, StatePredicate predicate) {
        long deadline = System.currentTimeMillis() + timeoutMs;
        int stable = 0;
        while (System.currentTimeMillis() < deadline) {
            TickState state = readState();
            if (predicate.test(state)) {
                stable++;
                if (stable >= consecutive) return true;
            } else {
                stable = 0;
            }
            try {
                Thread.sleep(pollMs);
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
        return false;
    }

    private static void waitRenderedFrames(long targetFrames, long timeoutMs) {
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (RenderFrameClock.frames() < targetFrames && System.currentTimeMillis() < deadline) {
            try {
                Thread.sleep(3);
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                return;
            }
        }
    }

    private static long advanceOneTick(TickEnv env, MinecraftServer server, long currentWorldTick, Float tickRate) {
        if (tickRate == null) return stepFrozenTick(server, currentWorldTick, 2_000);
        long timeout = Math.max(1_500L, (long) (3_000d / Math.max(1f, tickRate)));
        return waitNextSlowTick(currentWorldTick, timeout);
    }

    private static long stepFrozenTick(MinecraftServer server, long currentWorldTick, long timeoutMs) {
        long expected = currentWorldTick + 1;
        Map<String, Object> result = ServerTasks.execute(server, "tick step 1t", 3_000);
        if (!ServerTasks.executed(result)) {
            throw new CaptureFailure("TICK_COMMAND_FAILED", "执行 /tick step 1t 失败：" + result.get("error"));
        }
        long deadline = System.currentTimeMillis() + timeoutMs;
        TickState last = null;
        while (System.currentTimeMillis() < deadline) {
            if (InputGuard.isManual()) throw new CaptureFailure("MANUAL_TAKEOVER_ACTIVE", "用户已手动接管游戏控制，已中止按 tick 抓帧");
            last = readState();
            if (last.serverOverworldTime >= expected && last.clientWorldTime == last.serverOverworldTime) {
                return last.serverOverworldTime;
            }
            try {
                Thread.sleep(4);
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                throw new CaptureFailure("CAPTURE_INTERRUPTED", "抓帧被中断");
            }
        }
        throw new CaptureFailure("TICK_STEP_TIMEOUT", "等待 /tick step 1t 生效超时（期望 worldTime=" + expected
                + (last == null ? "" : "，当前 server=" + last.serverOverworldTime + " client=" + last.clientWorldTime) + "）");
    }

    private static long waitNextSlowTick(long currentWorldTick, long timeoutMs) {
        long expected = currentWorldTick + 1;
        long deadline = System.currentTimeMillis() + timeoutMs;
        TickState last = null;
        while (System.currentTimeMillis() < deadline) {
            if (InputGuard.isManual()) throw new CaptureFailure("MANUAL_TAKEOVER_ACTIVE", "用户已手动接管游戏控制，已中止按 tick 抓帧");
            last = readState();
            if (last.serverOverworldTime >= expected && last.clientWorldTime >= expected) {
                return last.serverOverworldTime;
            }
            try {
                Thread.sleep(4);
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                throw new CaptureFailure("CAPTURE_INTERRUPTED", "抓帧被中断");
            }
        }
        throw new CaptureFailure("TICK_STEP_TIMEOUT", "等待下一个世界 tick 超时（期望 worldTime=" + expected
                + (last == null ? "" : "，当前 server=" + last.serverOverworldTime + " client=" + last.clientWorldTime) + "）");
    }

    private static Map<String, Object> captureNextFrame(CaptureSession session, Path outFile, String relativePath,
                                                        String phase, int index, long timeoutMs) {
        try {
            session.writer.awaitCapacity(16L * 1024 * 1024, 20_000);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new CaptureFailure("CAPTURE_INTERRUPTED", "抓帧被中断");
        }
        CompletableFuture<Map<String, Object>> future = new CompletableFuture<>();
        PendingFrame pending = new PendingFrame(session, outFile, relativePath, phase, index, future);
        if (!PENDING_FRAME.compareAndSet(null, pending)) throw new CaptureFailure("BUSY", "已有帧在等待抓取");
        try {
            return future.get(timeoutMs, TimeUnit.MILLISECONDS);
        } catch (TimeoutException error) {
            throw new CaptureFailure("FRAME_TIMEOUT", "等待渲染帧抓取超时（" + timeoutMs + "ms 内没有完成的渲染帧）");
        } catch (ExecutionException error) {
            Throwable cause = error.getCause() == null ? error : error.getCause();
            throw new CaptureFailure("FRAME_CAPTURE_FAILED", "抓取帧失败：" + message(cause));
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new CaptureFailure("CAPTURE_INTERRUPTED", "抓帧被中断");
        } finally {
            PENDING_FRAME.compareAndSet(pending, null);
        }
    }

    private static void restoreTickState(TickEnv env, AtomicBoolean restoreOk, AtomicReference<String> restoreError) {
        MinecraftClient client = MinecraftClient.getInstance();
        MinecraftServer server = env.server != null ? env.server : (client == null ? null : client.getServer());
        if (server == null) return;
        try {
            if (env.frozenByUs) {
                Map<String, Object> result = ServerTasks.execute(server, "tick unfreeze", 3_000);
                if (!ServerTasks.executed(result)) {
                    restoreOk.set(false);
                    restoreError.set(String.valueOf(result.get("error")));
                    return;
                }
                env.frozenByUs = false;
            }
            if (env.rateChanged) {
                Map<String, Object> result = ServerTasks.execute(server, "tick rate " + formatRate(env.originalRate), 3_000);
                if (!ServerTasks.executed(result)) {
                    restoreOk.set(false);
                    restoreError.set(String.valueOf(result.get("error")));
                    return;
                }
                env.rateChanged = false;
            }
        } catch (Throwable error) {
            restoreOk.set(false);
            restoreError.set(message(error));
        }
    }

    private static List<String> parseTriggerCommands(Object raw) {
        if (raw == null) return List.of();
        if (!(raw instanceof List<?> list)) throw new CaptureFailure("BAD_REQUEST", "triggerCommands 必须是命令字符串数组");
        if (list.size() > MAX_TRIGGER_COMMANDS) {
            throw new CaptureFailure("BAD_REQUEST", "triggerCommands 最多 " + MAX_TRIGGER_COMMANDS + " 条");
        }
        List<String> commands = new ArrayList<>();
        for (int i = 0; i < list.size(); i++) {
            Object item = list.get(i);
            if (!(item instanceof String value)) {
                throw new CaptureFailure("BAD_REQUEST", "triggerCommands 第 " + (i + 1) + " 项不是字符串");
            }
            String command = value.trim();
            if (command.startsWith("/")) command = command.substring(1);
            if (command.isEmpty() || command.length() > 500 || command.indexOf('\n') >= 0 || command.indexOf('\r') >= 0) {
                throw new CaptureFailure("BAD_REQUEST", "triggerCommands 第 " + (i + 1) + " 项为空、过长或包含换行");
            }
            String lower = command.toLowerCase(Locale.ROOT);
            if (lower.matches("^tick(\\s|$).*")) {
                throw new CaptureFailure("COMMAND_DENIED", "triggerCommands 不允许操作 tick 状态（由抓帧流程管理）：" + command);
            }
            if (GameTestApi.isDangerous(command)) {
                throw new CaptureFailure("COMMAND_DENIED", "触发命令被拒绝（测试协议禁止的服务器管理命令）：" + command);
            }
            commands.add(command);
        }
        return commands;
    }

    private static Map<String, Object> fpsSummary(List<Integer> values) {
        int sum = 0;
        int min = Integer.MAX_VALUE;
        int max = 0;
        for (int value : values) {
            sum += value;
            min = Math.min(min, value);
            max = Math.max(max, value);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("avg", values.isEmpty() ? 0 : Math.round((double) sum / values.size()));
        out.put("min", min == Integer.MAX_VALUE ? 0 : min);
        out.put("max", max);
        return out;
    }

    private static String sanitizeLabel(Object raw) {
        String label = raw == null ? "" : String.valueOf(raw).replaceAll("[^A-Za-z0-9_-]", "");
        return label.length() > 32 ? label.substring(0, 32) : label;
    }

    private static String formatRate(float rate) {
        if (Math.abs(rate - Math.rint(rate)) < 0.0001f) return String.valueOf((int) Math.rint(rate));
        return String.valueOf(rate);
    }

    private static String string(Object value, String fallback) {
        return value == null ? fallback : String.valueOf(value);
    }

    private static int intValue(Object value, int fallback) {
        if (value instanceof Number number) return number.intValue();
        if (value instanceof String text) {
            try {
                return Integer.parseInt(text.trim());
            } catch (NumberFormatException ignored) {
            }
        }
        return fallback;
    }

    private static long longValue(Object value, long fallback) {
        if (value instanceof Number number) return number.longValue();
        if (value instanceof String text) {
            try {
                return Long.parseLong(text.trim());
            } catch (NumberFormatException ignored) {
            }
        }
        return fallback;
    }

    private static int clamp(int value, int min, int max) {
        return Math.max(min, Math.min(max, value));
    }

    private static double round(float value) {
        return Math.round(value * 1000.0) / 1000.0;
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
