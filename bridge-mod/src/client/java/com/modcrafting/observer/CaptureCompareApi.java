package com.modcrafting.observer;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import net.minecraft.client.MinecraftClient;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Stream;

/**
 * Baseline regression comparison between two captured frame sequences under
 * {@code <runDirectory>/modcrafting-shots/}. Frames are aligned by index and
 * compared with the same per-channel difference metric used by P1 metrics; the
 * verdict reports whether all compared frames stay within the tolerance.
 */
public final class CaptureCompareApi {
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().setPrettyPrinting().create();
    private static final double DEFAULT_TOLERANCE = 2.0;
    private static final int MAX_FRAMES = 2000;

    private CaptureCompareApi() {}

    public static Map<String, Object> compare(Map<String, Object> body) {
        try {
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.runDirectory == null) return error("NOT_READY", "客户端未就绪");
            Path shotsRoot = client.runDirectory.toPath().resolve("modcrafting-shots").toAbsolutePath().normalize();
            String baselineRaw = text(body.get("baselineDirectory"));
            String candidateRaw = text(body.get("candidateDirectory"));
            if (baselineRaw.isEmpty() || candidateRaw.isEmpty()) {
                return error("BAD_REQUEST", "compare 需要 baselineDirectory 和 candidateDirectory");
            }
            double tolerance = DEFAULT_TOLERANCE;
            if (body.get("tolerance") instanceof Number number) {
                double value = number.doubleValue();
                if (Double.isNaN(value) || value < 0 || value > 64) {
                    return error("BAD_REQUEST", "tolerance 必须在 0–64 之间");
                }
                tolerance = value;
            }
            Path baselineDir = resolveSequenceDirectory(shotsRoot, baselineRaw);
            if (baselineDir == null) {
                return error("BAD_REQUEST", "找不到基线帧序列目录（仅允许 modcrafting-shots 下的 seq-* 目录）：" + baselineRaw);
            }
            Path candidateDir = resolveSequenceDirectory(shotsRoot, candidateRaw);
            if (candidateDir == null) {
                return error("BAD_REQUEST", "找不到候选帧序列目录（仅允许 modcrafting-shots 下的 seq-* 目录）：" + candidateRaw);
            }
            List<Path> baselineFrames = listFrames(baselineDir);
            List<Path> candidateFrames = listFrames(candidateDir);
            if (baselineFrames.isEmpty() || candidateFrames.isEmpty()) {
                return error("BAD_REQUEST", "序列目录里没有 frame-* 图片文件");
            }

            int compared = Math.min(baselineFrames.size(), candidateFrames.size());
            boolean countMismatch = baselineFrames.size() != candidateFrames.size();
            List<Double> diffSeries = new ArrayList<>();
            List<Double> changedRatioSeries = new ArrayList<>();
            List<Map<String, Object>> frameDetails = new ArrayList<>();
            double maxDiff = 0;
            int maxDiffFrame = -1;
            boolean sizeMismatch = false;
            int width = -1;
            int height = -1;
            for (int i = 0; i < compared; i++) {
                BufferedImage baseline = ImageIO.read(baselineFrames.get(i).toFile());
                BufferedImage candidate = ImageIO.read(candidateFrames.get(i).toFile());
                if (baseline == null || candidate == null) {
                    return error("COMPARE_FAILED", "无法解码第 " + i + " 帧");
                }
                if (baseline.getWidth() != candidate.getWidth() || baseline.getHeight() != candidate.getHeight()) {
                    sizeMismatch = true;
                    width = baseline.getWidth();
                    height = baseline.getHeight();
                    break;
                }
                width = baseline.getWidth();
                height = baseline.getHeight();
                int[] baselinePixels = baseline.getRGB(0, 0, width, height, null, 0, width);
                int[] candidatePixels = candidate.getRGB(0, 0, width, height, null, 0, width);
                double[] stats = FrameMetrics.diffStats(candidatePixels, baselinePixels);
                double meanAbs = round(stats[0], 3);
                double changed = round(stats[1], 4);
                diffSeries.add(meanAbs);
                changedRatioSeries.add(changed);
                if (meanAbs > maxDiff) {
                    maxDiff = meanAbs;
                    maxDiffFrame = i;
                }
                Map<String, Object> detail = new LinkedHashMap<>();
                detail.put("index", i);
                detail.put("baselineFile", baselineFrames.get(i).getFileName().toString());
                detail.put("candidateFile", candidateFrames.get(i).getFileName().toString());
                detail.put("meanAbsDiff", meanAbs);
                detail.put("changedRatio", changed);
                frameDetails.add(detail);
            }

            double meanDiff = 0;
            for (double value : diffSeries) meanDiff += value;
            if (!diffSeries.isEmpty()) meanDiff /= diffSeries.size();
            List<Map<String, Object>> worstFrames = new ArrayList<>(frameDetails);
            worstFrames.sort(Comparator.comparingDouble((Map<String, Object> row) -> ((Number) row.get("meanAbsDiff")).doubleValue()).reversed());
            if (worstFrames.size() > 5) worstFrames = new ArrayList<>(worstFrames.subList(0, 5));

            String verdict;
            String reason;
            if (sizeMismatch) {
                verdict = "INCONCLUSIVE";
                reason = "帧尺寸不一致，无法逐帧对比（基线帧 " + width + "×" + height + "）";
            } else if (compared == 0) {
                verdict = "INCONCLUSIVE";
                reason = "没有可对比的帧";
            } else if (countMismatch) {
                verdict = "INCONCLUSIVE";
                reason = "帧数不一致（基线 " + baselineFrames.size() + " / 候选 " + candidateFrames.size() + "），已对比前 " + compared + " 帧";
            } else if (maxDiff <= tolerance) {
                verdict = "PASS";
                reason = "逐帧差异均在容差内（最大帧间差 " + round(maxDiff, 3) + " ≤ " + round(tolerance, 3) + "）";
            } else {
                verdict = "FAIL";
                reason = "第 " + maxDiffFrame + " 帧差异超出容差（" + round(maxDiff, 3) + " > " + round(tolerance, 3) + "）";
            }

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            out.put("scope", "visual_baseline_compare");
            out.put("verdict", verdict);
            out.put("reason", reason);
            out.put("tolerance", round(tolerance, 3));
            Map<String, Object> baselineInfo = new LinkedHashMap<>();
            baselineInfo.put("directory", relativeName(shotsRoot, baselineDir));
            baselineInfo.put("frameCount", baselineFrames.size());
            out.put("baseline", baselineInfo);
            Map<String, Object> candidateInfo = new LinkedHashMap<>();
            candidateInfo.put("directory", relativeName(shotsRoot, candidateDir));
            candidateInfo.put("frameCount", candidateFrames.size());
            out.put("candidate", candidateInfo);
            out.put("comparedFrames", sizeMismatch ? frameDetails.size() + 1 : frameDetails.size());
            out.put("countMismatch", countMismatch);
            out.put("sizeMismatch", sizeMismatch);
            out.put("width", sizeMismatch ? width : width);
            out.put("height", sizeMismatch ? height : height);
            out.put("meanDiff", round(meanDiff, 3));
            out.put("maxDiffFrame", maxDiffFrame);
            out.put("maxDiffValue", round(maxDiff, 3));
            out.put("worstFrames", worstFrames);
            out.put("diffSeries", diffSeries);
            out.put("changedRatioSeries", changedRatioSeries);
            out.put("note", "基线对比仅在相同相机/场景/参数下有意义；PASS/FAIL 仅表示帧序列与基线的像素差异是否在容差内，不等同于玩法验收。");

            Map<String, Object> artifact = new LinkedHashMap<>(out);
            try {
                Path report = candidateDir.resolve("compare.json");
                Files.writeString(report, GSON.toJson(artifact), StandardCharsets.UTF_8);
                out.put("reportPath", report.toAbsolutePath().toString());
            } catch (IOException error) {
                out.put("reportWarning", "写入 compare.json 失败：" + message(error));
            }
            return out;
        } catch (Throwable error) {
            return error("COMPARE_FAILED", message(error));
        }
    }

    private static Path resolveSequenceDirectory(Path shotsRoot, String raw) {
        try {
            String value = raw.trim().replace('\\', '/');
            while (value.startsWith("./")) value = value.substring(2);
            if (value.startsWith("modcrafting-shots/")) value = value.substring("modcrafting-shots/".length());
            if (value.isEmpty()) return null;
            Path candidate = Path.of(value);
            candidate = (candidate.isAbsolute() ? candidate : shotsRoot.resolve(candidate)).normalize();
            if (!candidate.startsWith(shotsRoot) || !Files.isDirectory(candidate)) return null;
            Path realRoot = shotsRoot.toRealPath();
            Path realCandidate = candidate.toRealPath();
            if (!realCandidate.startsWith(realRoot)) return null;
            String name = realCandidate.getFileName() == null ? "" : realCandidate.getFileName().toString();
            if (!name.startsWith("seq-")) return null;
            return realCandidate;
        } catch (Exception error) {
            return null;
        }
    }

    private static List<Path> listFrames(Path directory) throws IOException {
        List<Path> frames = new ArrayList<>();
        try (Stream<Path> stream = Files.list(directory)) {
            stream.filter(Files::isRegularFile)
                    .filter(path -> path.getFileName().toString().matches("(?i)frame-\\d+\\.(png|jpe?g)"))
                    .sorted(Comparator.comparing(path -> path.getFileName().toString()))
                    .limit(MAX_FRAMES)
                    .forEach(frames::add);
        }
        return frames;
    }

    private static String relativeName(Path shotsRoot, Path directory) {
        try {
            return shotsRoot.toRealPath().relativize(directory).toString().replace('\\', '/');
        } catch (IOException | IllegalArgumentException ignored) {
            return shotsRoot.relativize(directory).toString().replace('\\', '/');
        }
    }

    private static String text(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }

    private static double round(double value, int decimals) {
        double factor = Math.pow(10, decimals);
        return Math.round(value * factor) / factor;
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
