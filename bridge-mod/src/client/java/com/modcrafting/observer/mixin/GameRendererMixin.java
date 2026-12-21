package com.modcrafting.observer.mixin;

import com.modcrafting.observer.RenderFrameClock;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.client.render.GameRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Step-0 spike hook: taps the end of a completed render frame (after world, HUD
 * and screens have been drawn, before presentation) to drive the frame clock and
 * the frame-tail probe used to validate capture timing and framebuffer readback.
 */
@Mixin(GameRenderer.class)
public class GameRendererMixin {
    @Inject(
            method = "render(Lnet/minecraft/client/render/RenderTickCounter;Z)V",
            at = @At("TAIL")
    )
    private void modcrafting$onFrameRendered(RenderTickCounter tickCounter, boolean tick, CallbackInfo ci) {
        RenderFrameClock.onFrameRendered();
    }
}
