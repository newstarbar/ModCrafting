package com.modcrafting.observer;

import net.minecraft.block.BlockState;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.ClientPlayerEntity;
import net.minecraft.util.math.BlockPos;
import net.minecraft.util.math.Vec3d;
import net.minecraft.world.World;

/**
 * Observer-side witness cameras for multi-view monitoring.
 *
 * <p>When a {@code mode:"frames"} capture is requested with {@code view:"follow"}
 * or {@code view:"topdown"}, the main camera pose is temporarily overridden on every
 * rendered frame, so the normal render pipeline (terrain, entities, particles and any
 * mod HUD/film overlay) is recorded from an independent viewpoint. Terrain chunk
 * visibility is maintained by the vanilla pipeline for whatever pose the camera has,
 * which is why the override lives on the real camera instead of a second render pass.
 * The camera returns to normal the moment the capture ends.</p>
 */
public final class WitnessCamera {
    public static final String MAIN = "main";
    public static final String FOLLOW = "follow";
    public static final String TOPDOWN = "topdown";

    /** Camera pose for one frame: position, yaw/pitch (degrees) and vertical FOV. */
    public record Pose(Vec3d pos, float yaw, float pitch, float fov) {}

    private static volatile String view = MAIN;

    private WitnessCamera() {}

    /** Returns the normalized view name, or null when the value is not supported. */
    public static String parse(Object raw) {
        if (raw == null) return MAIN;
        String value = String.valueOf(raw).trim().toLowerCase(java.util.Locale.ROOT);
        if (value.isEmpty() || MAIN.equals(value)) return MAIN;
        if (FOLLOW.equals(value) || TOPDOWN.equals(value)) return value;
        return null;
    }

    public static String view() {
        return view;
    }

    public static boolean isActive() {
        return !MAIN.equals(view);
    }

    public static void activate(String parsedView) {
        view = parsedView == null ? MAIN : parsedView;
    }

    public static void deactivate() {
        view = MAIN;
    }

    /** Computed on the render thread each frame; null when the normal camera should be used. */
    public static Pose pose(MinecraftClient client, float tickDelta) {
        String active = view;
        if (MAIN.equals(active) || client == null || client.player == null || client.world == null) return null;
        ClientPlayerEntity player = client.player;
        Vec3d hero = player.getPos();
        float heroYaw = player.getYaw(tickDelta);
        if (TOPDOWN.equals(active)) {
            // Straight down over the hero; yaw follows the hero so image-up is the hero's forward.
            Vec3d pos = hero.add(0.0, 22.0, 0.0);
            return new Pose(pos, heroYaw, 90.0F, 75.0F);
        }
        double yawRad = Math.toRadians(heroYaw);
        Vec3d fwd = new Vec3d(-Math.sin(yawRad), 0.0, Math.cos(yawRad));
        Vec3d right = new Vec3d(-Math.cos(yawRad), 0.0, -Math.sin(yawRad));
        Vec3d pos = hero.add(fwd.multiply(-9.0)).add(right.multiply(4.2)).add(0.0, 5.0, 0.0);
        // Lift the 3/4 follow rig out of terrain if it landed inside a hill or wall.
        for (int i = 0; i < 12 && !isFree(client.world, pos); i++) {
            pos = pos.add(0.0, 0.7, 0.0);
        }
        Vec3d eye = hero.add(0.0, 1.5, 0.0);
        Vec3d dir = eye.subtract(pos);
        double horizontal = Math.sqrt(dir.x * dir.x + dir.z * dir.z);
        float yaw = (float) Math.toDegrees(Math.atan2(-dir.x, dir.z));
        float pitch = (float) -Math.toDegrees(Math.atan2(dir.y, horizontal));
        return new Pose(pos, yaw, pitch, 60.0F);
    }

    private static boolean isFree(World world, Vec3d point) {
        BlockPos pos = BlockPos.ofFloored(point.x, point.y, point.z);
        BlockState state = world.getBlockState(pos);
        return state.getCollisionShape(world, pos).isEmpty();
    }
}
