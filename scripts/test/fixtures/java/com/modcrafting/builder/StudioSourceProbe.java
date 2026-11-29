package com.modcrafting.builder;

import java.nio.file.Path;

/** Test-only probe: prints the selected studio source and structure file name. */
public final class StudioSourceProbe {
    private StudioSourceProbe() {}

    public static void main(String[] args) {
        StudioSource.Selection selection = StudioSource.select(
                Path.of(args[0]), Path.of(args[1]), StudioSource.parse(args[2]));
        System.out.println(selection.source() + "|" + selection.file().getFileName());
    }
}
