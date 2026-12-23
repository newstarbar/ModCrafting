package com.modcrafting.observer.mixin;

import com.modcrafting.observer.WitnessCamera;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.Camera;
import net.minecraft.entity.Entity;
import net.minecraft.world.BlockView;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Applies the Observer witness-camera pose at the end of {@code Camera.update}.
 * The higher mixin priority makes this callback apply after mod-provided camera
 * hooks at the same TAIL (verified with a cinematic mod driving its own camera),
 * so the witness viewpoint wins while a witness capture is active.
 */
@Mixin(value = Camera.class, priority = 1100)
public abstract class CameraMixin {
    @Shadow
    protected abstract void setPos(double x, double y, double z);

    @Shadow
    protected abstract void setRotation(float yaw, float pitch);

    @Shadow
    private boolean thirdPerson;

    @Inject(method = "update", at = @At("TAIL"))
    private void modcrafting$witnessPose(BlockView area, Entity focusedEntity, boolean thirdPerson,
                                         boolean inverseView, float tickDelta, CallbackInfo ci) {
        if (!WitnessCamera.isActive()) {
            return;
        }
        WitnessCamera.Pose pose = WitnessCamera.pose(MinecraftClient.getInstance(), tickDelta);
        if (pose == null) {
            return;
        }
        this.setPos(pose.pos().x, pose.pos().y, pose.pos().z);
        this.setRotation(pose.yaw(), pose.pitch());
        this.thirdPerson = true;
    }
}
