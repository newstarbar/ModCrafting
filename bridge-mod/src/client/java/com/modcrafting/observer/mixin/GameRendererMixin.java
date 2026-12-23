package com.modcrafting.observer.mixin;

import com.modcrafting.observer.RenderFrameClock;
import com.modcrafting.observer.WitnessCamera;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.Camera;
import net.minecraft.client.render.GameRenderer;
import net.minecraft.client.render.RenderTickCounter;
import org.joml.Matrix4f;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Taps the end of a completed render frame (after world, HUD and screens have been
 * drawn, before presentation) to drive the frame clock and capture readback, and
 * pins the field of view to the witness camera's lens while a witness view capture
 * is active (higher priority = applied after mod FOV hooks at the same RETURN), and
 * skips the first-person hand pass so no floating hand appears in witness views.
 */
@Mixin(value = GameRenderer.class, priority = 1100)
public class GameRendererMixin {
    @Inject(
            method = "render(Lnet/minecraft/client/render/RenderTickCounter;Z)V",
            at = @At("TAIL")
    )
    private void modcrafting$onFrameRendered(RenderTickCounter tickCounter, boolean tick, CallbackInfo ci) {
        RenderFrameClock.onFrameRendered();
    }

    @Inject(method = "renderHand", at = @At("HEAD"), cancellable = true)
    private void modcrafting$witnessNoHand(Camera camera, float tickDelta, Matrix4f matrix, CallbackInfo ci) {
        if (WitnessCamera.isActive()) {
            ci.cancel();
        }
    }

    @Inject(method = "getFov(Lnet/minecraft/client/render/Camera;FZ)F", at = @At("RETURN"), cancellable = true)
    private void modcrafting$witnessFov(Camera camera, float tickDelta, boolean changingFov,
                                        CallbackInfoReturnable<Float> cir) {
        if (!WitnessCamera.isActive()) {
            return;
        }
        WitnessCamera.Pose pose = WitnessCamera.pose(MinecraftClient.getInstance(), tickDelta);
        if (pose != null) {
            cir.setReturnValue(pose.fov());
        }
    }
}
