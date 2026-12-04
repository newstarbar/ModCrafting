package com.modcrafting.builder;

import java.util.ArrayList;
import java.util.List;

/**
 * Test-only probe for StudioReveal. Both arguments are `x,y,z;x,y,z` lists:
 * the structure's positions and the explicit (reveal.json) order, `-` for none.
 * Prints the resulting positions in placement order.
 */
public final class StudioRevealProbe {
    private StudioRevealProbe() {}

    public static void main(String[] args) {
        List<int[]> positions = parse(args[0]);
        // Go through parseOrder exactly as StudioManager does, so malformed or
        // duplicate orders take the same fallback path the mod would.
        List<int[]> explicit = args.length > 1 && !args[1].equals("-") ? StudioReveal.parseOrder(raw(args[1])) : null;
        int[] order = StudioReveal.order(positions, explicit);
        StringBuilder out = new StringBuilder();
        for (int index : order) {
            if (out.length() > 0) out.append(';');
            int[] position = positions.get(index);
            out.append(position[0]).append(',').append(position[1]).append(',').append(position[2]);
        }
        // Prefix the source StudioManager would report, so a stale-but-parseable
        // order is not silently described as the compiler's order.
        System.out.println((StudioReveal.accepts(positions, explicit) ? "compiler" : "geometric") + "|" + out);
    }

    /** The JSON shape Gson hands StudioManager: a list of three-number rows. */
    private static Object raw(String value) {
        List<List<Double>> rows = new ArrayList<>();
        for (int[] position : parse(value)) rows.add(List.of((double) position[0], (double) position[1], (double) position[2]));
        return rows;
    }

    private static List<int[]> parse(String value) {
        List<int[]> result = new ArrayList<>();
        for (String part : value.split(";")) {
            if (part.isBlank()) continue;
            String[] axes = part.split(",");
            result.add(new int[]{Integer.parseInt(axes[0]), Integer.parseInt(axes[1]), Integer.parseInt(axes[2])});
        }
        return result;
    }
}
