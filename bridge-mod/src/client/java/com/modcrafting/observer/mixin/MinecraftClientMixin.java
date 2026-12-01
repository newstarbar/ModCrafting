package com.modcrafting.observer.mixin;

import com.modcrafting.observer.InputGuard;
import net.minecraft.client.MinecraftClient;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Appends the current control mode to the window title (taskbar hint). */
@Mixin(MinecraftClient.class)
public class MinecraftClientMixin {
    @Inject(method = "getWindowTitle()Ljava/lang/String;", at = @At("RETURN"), cancellable = true)
    private void modcrafting$controlTitle(CallbackInfoReturnable<String> cir) {
        String suffix = InputGuard.windowTitleSuffix();
        if (suffix.isEmpty()) return;
        String base = cir.getReturnValue();
        cir.setReturnValue((base == null ? "" : base) + suffix);
    }
}
