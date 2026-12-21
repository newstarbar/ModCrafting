package com.modcrafting.observer;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Turns P1 frame metrics into a bounded visual-screening verdict.
 *
 * <p>This is a heuristic anomaly screen over a captured frame sequence, not a
 * gameplay acceptance decision: per project rules a screenshot/frame sequence
 * is visual evidence and still needs assertions or human confirmation. The
 * verdict only describes whether this sequence looks complete and whether the
 * screened anomaly patterns were detected.</p>
 */
final class FrameAnalysis {
    static final String NOTE = "自动视觉筛查仅基于帧序列指标，用于辅助发现异常；不等同于玩法验收 PASS，最终仍需断言或人工确认。";

    private FrameAnalysis() {}

    static Map<String, Object> screen(int frameCount, Map<String, Object> metrics, Map<String, Object> capture) {
        List<Map<String, Object>> anomalies = new ArrayList<>();
        if (metrics != null) {
            List<Integer> missing = intList(metrics.get("missingTextureFrames"));
            if (!missing.isEmpty()) {
                anomalies.add(anomaly("missing_texture", missing, "疑似缺失纹理（品红/黑棋盘格像素）", null));
            }
            List<Integer> black = intList(metrics.get("blackFrames"));
            if (!black.isEmpty()) {
                anomalies.add(anomaly("black_frame", black, "检测到接近全黑的帧", null));
            }
            List<Map<String, Object>> flicker = mapList(metrics.get("flickerFrames"));
            if (!flicker.isEmpty()) {
                List<Integer> frames = new ArrayList<>();
                for (Map<String, Object> event : flicker) {
                    if (event.get("frame") instanceof Number number) frames.add(number.intValue());
                }
                anomalies.add(anomaly("flicker", frames, "检测到单帧跳变（A-B-A 闪烁模式）", flicker));
            }
            List<Map<String, Object>> flash = mapList(metrics.get("flashFrames"));
            if (!flash.isEmpty()) {
                List<Integer> frames = new ArrayList<>();
                for (Map<String, Object> event : flash) {
                    if (event.get("frame") instanceof Number number) frames.add(number.intValue());
                }
                anomalies.add(anomaly("flash", frames, "检测到单帧亮度突变", flash));
            }
        }

        boolean completeFrames = true;
        if (capture != null) {
            int dropped = number(capture.get("droppedFrames"));
            int rendered = number(capture.get("renderFrames"));
            int captured = number(capture.get("capturedFrames"));
            boolean gaps = capture.get("gaps") instanceof List<?> list && !list.isEmpty();
            boolean truncated = Boolean.TRUE.equals(capture.get("truncated"));
            completeFrames = dropped == 0 && !gaps && !truncated && rendered == captured;
        }
        double maxDiffValue = metrics != null && metrics.get("maxDiffValue") instanceof Number number ? number.doubleValue() : 0.0;
        double maxChangedRatio = 0.0;
        if (metrics != null && metrics.get("changedRatioSeries") instanceof List<?> series) {
            for (Object value : series) {
                if (value instanceof Number number && number.doubleValue() > maxChangedRatio) maxChangedRatio = number.doubleValue();
            }
        }
        // Global sub-threshold brightness drift (e.g. ambient lighting noise while frozen) is not motion:
        // require at least one pixel to change by more than the changed-channel threshold.
        boolean hasMotion = frameCount >= 2 && maxDiffValue > 0.02 && maxChangedRatio > 0.0;

        String verdict;
        String reason;
        if (frameCount <= 0) {
            verdict = "INCONCLUSIVE";
            reason = "没有可用帧，无法进行视觉筛查";
        } else if (!anomalies.isEmpty()) {
            List<String> types = new ArrayList<>();
            for (Map<String, Object> item : anomalies) types.add(String.valueOf(item.get("type")));
            verdict = "FAIL";
            reason = "检测到视觉异常模式：" + String.join("、", types);
        } else if (!completeFrames) {
            verdict = "INCONCLUSIVE";
            reason = "帧序列不完整（存在丢帧、缺口或截断），无法完成视觉筛查";
        } else if (!hasMotion) {
            verdict = "INCONCLUSIVE";
            reason = "画面全程无变化（所有帧重复），无法判断动态效果";
        } else {
            verdict = "PASS";
            reason = "帧序列完整、存在画面变化且未检出异常模式";
        }

        Map<String, Object> checks = new LinkedHashMap<>();
        checks.put("completeFrames", completeFrames);
        checks.put("hasMotion", hasMotion);
        checks.put("maxDiffValue", Math.round(maxDiffValue * 1000.0) / 1000.0);
        checks.put("maxChangedRatio", Math.round(maxChangedRatio * 10000.0) / 10000.0);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("scope", "visual_screen");
        out.put("verdict", verdict);
        out.put("reason", reason);
        out.put("checks", checks);
        out.put("anomalies", anomalies);
        out.put("note", NOTE);
        return out;
    }

    private static Map<String, Object> anomaly(String type, List<Integer> frames, String detail, List<Map<String, Object>> events) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("type", type);
        item.put("frames", frames);
        item.put("detail", detail);
        if (events != null) item.put("events", events);
        return item;
    }

    private static List<Integer> intList(Object raw) {
        List<Integer> out = new ArrayList<>();
        if (raw instanceof List<?> list) {
            for (Object value : list) if (value instanceof Number number) out.add(number.intValue());
        }
        return out;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> mapList(Object raw) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (raw instanceof List<?> list) {
            for (Object value : list) if (value instanceof Map<?, ?> map) out.add((Map<String, Object>) map);
        }
        return out;
    }

    private static int number(Object raw) {
        return raw instanceof Number number ? number.intValue() : 0;
    }
}
