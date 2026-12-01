package com.modcrafting.builder;

/**
 * Size rules for a blank studio plot. Pure so the command, the HTTP API and the
 * probe test all share one definition instead of three drifting copies.
 */
final class StudioSize {
    static final int MAX_AXIS = 192;
    static final long MAX_VOLUME = 4_000_000L;

    record Plot(int x, int y, int z) {}

    private StudioSize() {}

    /** Nulls mean "missing"; a blank plot always needs all three axes. */
    static Plot parse(Integer x, Integer y, Integer z) {
        if (x == null || y == null || z == null) throw new IllegalArgumentException("blank 工位需要 x/y/z 三个尺寸。");
        return validate(x, y, z);
    }

    static Plot validate(int x, int y, int z) {
        if (x < 1 || y < 1 || z < 1) throw new IllegalArgumentException("尺寸必须大于 0。");
        if (x > MAX_AXIS || y > MAX_AXIS || z > MAX_AXIS) throw new IllegalArgumentException("结构单轴不能超过 " + MAX_AXIS + "。");
        if ((long) x * y * z > MAX_VOLUME) throw new IllegalArgumentException("结构体积不能超过 " + MAX_VOLUME + "。");
        return new Plot(x, y, z);
    }
}
