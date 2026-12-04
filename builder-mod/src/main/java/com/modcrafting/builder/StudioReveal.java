package com.modcrafting.builder;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Deterministic reveal order for a structure that is placed over several ticks.
 *
 * Pure on purpose (no Minecraft types): the probe test compiles this file alone
 * and checks the ordering rule, the same way StudioSize and StudioSource are
 * tested without a running game.
 *
 * Two sources of order:
 *  - The compiler's real placement order, written next to the structure as
 *    `reveal.json` by `fabric_build_workspace save`. That is the order the Agent
 *    authored the ops in: plinth, walls, floor, roof, door, windows.
 *  - A fallback for structures that have no such file (an in-game commit, or a
 *    structure from another tool): bottom-up, layer by layer, and inside a layer
 *    back-to-front then west-to-east. That is how a person builds, and it keeps
 *    the effect honest instead of a random flicker.
 *
 * The explicit order is only trusted when it lists exactly the same positions as
 * the structure. A stale file (the structure was edited after saving) falls back
 * to the geometric order rather than placing blocks that no longer exist.
 */
final class StudioReveal {
    private StudioReveal() {}

    /** Indices into {@code positions}, in the order blocks should appear. */
    static int[] order(List<int[]> positions, List<int[]> explicit) {
        if (accepts(positions, explicit)) {
            Map<Position, Integer> index = new HashMap<>();
            for (int i = 0; i < positions.size(); i++) index.put(Position.of(positions.get(i)), i);
            int[] result = new int[explicit.size()];
            for (int i = 0; i < explicit.size(); i++) result[i] = index.get(Position.of(explicit.get(i)));
            return result;
        }
        List<Integer> sorted = new ArrayList<>(positions.size());
        for (int i = 0; i < positions.size(); i++) sorted.add(i);
        sorted.sort((left, right) -> {
            int[] a = positions.get(left), b = positions.get(right);
            if (a[1] != b[1]) return Integer.compare(a[1], b[1]);
            if (a[2] != b[2]) return Integer.compare(a[2], b[2]);
            return Integer.compare(a[0], b[0]);
        });
        int[] result = new int[sorted.size()];
        for (int i = 0; i < sorted.size(); i++) result[i] = sorted.get(i);
        return result;
    }

    /**
     * Whether the explicit order can be trusted for these positions: same count and
     * every entry names a position the structure actually has. A stale file (the
     * structure was edited after saving) fails this and the caller falls back.
     */
    static boolean accepts(List<int[]> positions, List<int[]> explicit) {
        if (explicit == null || explicit.size() != positions.size()) return false;
        Set<Position> available = new HashSet<>();
        for (int[] position : positions) available.add(Position.of(position));
        for (int[] position : explicit) if (!available.contains(Position.of(position))) return false;
        return true;
    }

    /**
     * Parse the `order` field of reveal.json. Gson turns a JSON array of arrays into
     * List&lt;List&lt;Double&gt;&gt;, so numbers are read as doubles and must be integral.
     * Anything malformed yields null, which means "fall back to geometric order".
     */
    static List<int[]> parseOrder(Object raw) {
        if (!(raw instanceof List<?> rows)) return null;
        List<int[]> positions = new ArrayList<>(rows.size());
        Set<Position> seen = new HashSet<>();
        for (Object row : rows) {
            if (!(row instanceof List<?> values) || values.size() != 3) return null;
            int[] position = new int[3];
            for (int axis = 0; axis < 3; axis++) {
                if (!(values.get(axis) instanceof Number number)) return null;
                double value = number.doubleValue();
                if (value != Math.rint(value)) return null;
                position[axis] = (int) value;
            }
            if (!seen.add(Position.of(position))) return null;
            positions.add(position);
        }
        return positions;
    }

    /** Number of ticks a structure of {@code total} blocks needs at this rate. */
    static int ticks(int total, int blocksPerTick) {
        if (total <= 0) return 0;
        return (total + Math.max(1, blocksPerTick) - 1) / Math.max(1, blocksPerTick);
    }

    private record Position(int x, int y, int z) {
        static Position of(int[] value) { return new Position(value[0], value[1], value[2]); }
    }
}
