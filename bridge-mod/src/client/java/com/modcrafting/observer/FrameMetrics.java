package com.modcrafting.observer;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;

/**
 * Lightweight temporal metrics for full-frame recordings: per-frame brightness,
 * frame-to-frame differences, duplicate/flash candidates, missing-texture
 * magenta/black pixels, black frames, flicker (A-B-A) candidates and
 * representative key frames. Also builds a contact sheet for PNG/JPEG frames.
 */
final class FrameMetrics {
    private static final int CHANGED_CHANNEL_THRESHOLD = 8;
    private static final double DUPLICATE_MEAN_ABS_THRESHOLD = 0.02;
    private static final int CONTACT_CELL_WIDTH = 400;
    private static final int CONTACT_CELL_HEIGHT = 225;
    private static final int CONTACT_PADDING = 8;

    private static final int MAGENTA_CHANNEL_MIN = 140;
    private static final int MAGENTA_GREEN_MAX = 90;
    private static final int MAGENTA_BALANCE_MAX = 80;
    private static final double MAGENTA_RATIO_MIN = 0.00002;
    private static final int MAGENTA_MIN_PIXELS = 6;
    private static final double BLACK_BRIGHTNESS_MAX = 2.0;
    private static final double DARK_PIXEL_LUMA_MAX = 4.0;
    private static final double DARK_RATIO_MIN = 0.97;
    private static final double FLICKER_MIN_DIFF = 0.35;
    private static final double FLICKER_OUTER_FLOOR = 0.08;
    private static final double FLICKER_OUTER_RATIO = 0.25;
    private static final double FLASH_MIN_DEVIATION = 12.0;

    private FrameMetrics() {}

    static Map<String, Object> analyze(List<Map<String, Object>> frames, List<Path> files) throws IOException {
        int count = files.size();
        double[] diff = new double[count];
        double[] diffPrev2 = new double[count];
        double[] changedRatio = new double[count];
        double[] brightness = new double[count];
        double[] magentaRatio = new double[count];
        double[] darkRatio = new double[count];
        List<Integer> duplicates = new ArrayList<>();
        List<Integer> missingTextureFrames = new ArrayList<>();
        List<Integer> blackFrames = new ArrayList<>();
        int width = 0;
        int height = 0;
        int[] previous = null;
        int[] previous2 = null;
        for (int i = 0; i < count; i++) {
            BufferedImage image = ImageIO.read(files.get(i).toFile());
            if (image == null) throw new IOException("无法解码帧文件：" + files.get(i).getFileName());
            int w = image.getWidth();
            int h = image.getHeight();
            if (i == 0) {
                width = w;
                height = h;
            }
            int[] current = image.getRGB(0, 0, w, h, null, 0, w);
            long lumaSum = 0;
            long magentaPixels = 0;
            long darkPixels = 0;
            for (int pixel : current) {
                int r = (pixel >> 16) & 0xff;
                int g = (pixel >> 8) & 0xff;
                int b = pixel & 0xff;
                long luma = r * 299L + g * 587L + b * 114L; // ×1000
                lumaSum += luma;
                if (luma < DARK_PIXEL_LUMA_MAX * 1000) darkPixels++;
                if (r >= MAGENTA_CHANNEL_MIN && b >= MAGENTA_CHANNEL_MIN && g <= MAGENTA_GREEN_MAX
                        && Math.abs(r - b) <= MAGENTA_BALANCE_MAX) {
                    magentaPixels++;
                }
            }
            int pixelCount = Math.max(1, current.length);
            brightness[i] = round(lumaSum / (1000.0 * pixelCount), 3);
            magentaRatio[i] = magentaPixels / (double) pixelCount;
            darkRatio[i] = darkPixels / (double) pixelCount;
            int magentaThreshold = Math.max(MAGENTA_MIN_PIXELS, (int) Math.ceil(pixelCount * MAGENTA_RATIO_MIN));
            if (magentaPixels >= magentaThreshold) missingTextureFrames.add(i);
            if (brightness[i] < BLACK_BRIGHTNESS_MAX || darkRatio[i] >= DARK_RATIO_MIN) blackFrames.add(i);
            if (previous != null && previous.length == current.length) {
                double[] stats = diffStats(current, previous);
                diff[i] = stats[0];
                changedRatio[i] = stats[1];
                if (diff[i] <= DUPLICATE_MEAN_ABS_THRESHOLD && changedRatio[i] == 0.0) duplicates.add(i);
            }
            if (previous2 != null && previous2.length == current.length) {
                diffPrev2[i] = diffStats(current, previous2)[0];
            }
            previous2 = previous;
            previous = current;
        }

        List<Map<String, Object>> flickerFrames = new ArrayList<>();
        for (int i = 1; i < count - 1; i++) {
            double before = diff[i];
            double after = diff[i + 1];
            double neighbors = diffPrev2[i + 1];
            if (before >= FLICKER_MIN_DIFF && after >= FLICKER_MIN_DIFF
                    && neighbors <= Math.max(FLICKER_OUTER_FLOOR, Math.min(before, after) * FLICKER_OUTER_RATIO)) {
                Map<String, Object> event = new LinkedHashMap<>();
                event.put("frame", i);
                event.put("before", round(before, 3));
                event.put("after", round(after, 3));
                event.put("neighbors", round(neighbors, 3));
                flickerFrames.add(event);
            }
        }
        List<Map<String, Object>> flashFrames = new ArrayList<>();
        for (int i = 1; i < count - 1; i++) {
            double before = brightness[i - 1];
            double after = brightness[i + 1];
            double current = brightness[i];
            double deviation = Math.abs(current - (before + after) / 2.0);
            if (deviation >= FLASH_MIN_DEVIATION && (current - before) * (current - after) > 0) {
                Map<String, Object> event = new LinkedHashMap<>();
                event.put("frame", i);
                event.put("brightness", round(current, 3));
                event.put("deviation", round(deviation, 3));
                flashFrames.add(event);
            }
        }

        int maxDiffFrame = -1;
        double maxDiffValue = 0;
        for (int i = 1; i < count; i++) {
            if (diff[i] > maxDiffValue) {
                maxDiffValue = diff[i];
                maxDiffFrame = i;
            }
        }
        List<Integer> keyFrames = chooseKeyFrames(count, diff);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("frameCount", count);
        out.put("width", width);
        out.put("height", height);
        out.put("duplicateFrames", duplicates.size());
        out.put("duplicateIndices", duplicates);
        out.put("maxDiffFrame", maxDiffFrame);
        out.put("maxDiffValue", round(maxDiffValue, 3));
        out.put("keyFrames", keyFrames);
        out.put("diffSeries", toList(diff, 3));
        out.put("diffPrev2Series", toList(diffPrev2, 3));
        out.put("changedRatioSeries", toList(changedRatio, 4));
        out.put("brightnessSeries", toList(brightness, 3));
        out.put("magentaRatioSeries", toList(magentaRatio, 5));
        out.put("darkRatioSeries", toList(darkRatio, 4));
        out.put("missingTextureFrames", missingTextureFrames);
        out.put("blackFrames", blackFrames);
        out.put("flickerFrames", flickerFrames);
        out.put("flashFrames", flashFrames);
        return out;
    }

    /** first/last + evenly spaced interior frames + the strongest difference peaks. */
    private static List<Integer> chooseKeyFrames(int count, double[] diff) {
        if (count <= 0) return List.of();
        TreeSet<Integer> chosen = new TreeSet<>();
        chosen.add(0);
        chosen.add(count - 1);
        for (int k = 1; k <= 4; k++) chosen.add((int) Math.round(k * (count - 1) / 5.0));
        List<Integer> ranked = new ArrayList<>();
        for (int i = 1; i < count - 1; i++) ranked.add(i);
        ranked.sort(Comparator.comparingDouble((Integer index) -> diff[index]).reversed());
        int added = 0;
        for (int index : ranked) {
            if (diff[index] <= 0) break;
            if (chosen.add(index)) {
                added++;
                if (added >= 6) break;
            }
        }
        return new ArrayList<>(chosen);
    }

    static List<Integer> chooseContactSheetIndices(int frameCount, List<Integer> keyFrames, int max) {
        List<Integer> indices = new ArrayList<>();
        if (frameCount <= 0) return indices;
        TreeSet<Integer> chosen = new TreeSet<>();
        if (keyFrames != null) {
            for (int index : keyFrames) {
                if (index >= 0 && index < frameCount && chosen.size() < max) chosen.add(index);
            }
        }
        if (max <= 1) {
            indices.addAll(chosen);
            return indices;
        }
        for (int k = 0; k < max && chosen.size() < max; k++) {
            int index = (int) Math.round((double) k * (frameCount - 1) / (double) (max - 1));
            chosen.add(index);
        }
        indices.addAll(chosen);
        return indices;
    }

    static boolean buildContactSheet(List<Path> files, List<Integer> indices, Path outFile) {
        if (indices == null || indices.isEmpty()) return false;
        int cols = Math.min(4, indices.size());
        int rows = (indices.size() + cols - 1) / cols;
        int sheetWidth = cols * CONTACT_CELL_WIDTH + (cols + 1) * CONTACT_PADDING;
        int sheetHeight = rows * CONTACT_CELL_HEIGHT + (rows + 1) * CONTACT_PADDING;
        try {
            BufferedImage sheet = new BufferedImage(sheetWidth, sheetHeight, BufferedImage.TYPE_INT_RGB);
            Graphics2D graphics = sheet.createGraphics();
            try {
                graphics.setColor(new Color(0x111318));
                graphics.fillRect(0, 0, sheetWidth, sheetHeight);
                graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
                for (int cell = 0; cell < indices.size(); cell++) {
                    int index = indices.get(cell);
                    if (index < 0 || index >= files.size()) continue;
                    BufferedImage source;
                    try {
                        source = ImageIO.read(files.get(index).toFile());
                    } catch (IOException error) {
                        source = null;
                    }
                    if (source == null) continue;
                    int col = cell % cols;
                    int row = cell / cols;
                    int x = CONTACT_PADDING + col * (CONTACT_CELL_WIDTH + CONTACT_PADDING);
                    int y = CONTACT_PADDING + row * (CONTACT_CELL_HEIGHT + CONTACT_PADDING);
                    graphics.drawImage(source, x, y, x + CONTACT_CELL_WIDTH, y + CONTACT_CELL_HEIGHT,
                            0, 0, source.getWidth(), source.getHeight(), null);
                }
            } finally {
                graphics.dispose();
            }
            return ImageIO.write(sheet, "png", outFile.toFile());
        } catch (Exception error) {
            return false;
        }
    }

    /** [meanAbsDiff (0..255), changedRatio] between two ARGB pixel arrays. */
    static double[] diffStats(int[] current, int[] previous) {
        long channelSum = 0;
        long changedPixels = 0;
        int count = Math.min(current.length, previous.length);
        for (int i = 0; i < count; i++) {
            int a = current[i];
            int b = previous[i];
            int dr = Math.abs(((a >> 16) & 0xff) - ((b >> 16) & 0xff));
            int dg = Math.abs(((a >> 8) & 0xff) - ((b >> 8) & 0xff));
            int db = Math.abs((a & 0xff) - (b & 0xff));
            channelSum += dr + dg + db;
            if (Math.max(dr, Math.max(dg, db)) > CHANGED_CHANNEL_THRESHOLD) changedPixels++;
        }
        double meanAbs = channelSum / (3.0 * Math.max(1, count));
        double changed = changedPixels / (double) Math.max(1, count);
        return new double[]{meanAbs, changed};
    }

    private static List<Double> toList(double[] values, int decimals) {
        List<Double> list = new ArrayList<>(values.length);
        for (double value : values) list.add(round(value, decimals));
        return list;
    }

    private static double round(double value, int decimals) {
        double factor = Math.pow(10, decimals);
        return Math.round(value * factor) / factor;
    }
}
