package com.modcrafting.builder;

/** Test-only probe: prints the validated blank-plot size, or the rejection reason. */
public final class StudioSizeProbe {
    private StudioSizeProbe() {}

    public static void main(String[] args) {
        try {
            StudioSize.Plot plot = StudioSize.parse(
                    Integer.valueOf(args[0]), Integer.valueOf(args[1]), Integer.valueOf(args[2]));
            System.out.println("ok|" + plot.x() + "x" + plot.y() + "x" + plot.z());
        } catch (IllegalArgumentException error) {
            System.out.println("reject|" + error.getMessage());
        }
    }
}
