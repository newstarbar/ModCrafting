package com.modcrafting.observer.mixin;

import com.modcrafting.observer.InputGuard;
import net.minecraft.client.Mouse;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(Mouse.class)
public class MouseMixin {
    @Inject(method = "updateMouse(D)V", at = @At("HEAD"), cancellable = true)
    private void modcrafting$blockCamera(double timeDelta, CallbackInfo ci) {
        if (InputGuard.isLocked()) {
            ci.cancel();
        }
    }

    @Inject(method = "onMouseButton(JIII)V", at = @At("HEAD"), cancellable = true)
    private void modcrafting$blockMouseButton(long window, int button, int action, int mods, CallbackInfo ci) {
        if (InputGuard.isLocked()) {
            ci.cancel();
        }
    }

    @Inject(method = "onMouseScroll(JDD)V", at = @At("HEAD"), cancellable = true)
    private void modcrafting$blockScroll(long window, double horizontal, double vertical, CallbackInfo ci) {
        if (InputGuard.isLocked()) {
            ci.cancel();
        }
    }

    @Inject(method = "onCursorPos(JDD)V", at = @At("HEAD"), cancellable = true)
    private void modcrafting$blockCursorPos(long window, double x, double y, CallbackInfo ci) {
        if (InputGuard.isLocked()) {
            ci.cancel();
        }
    }

    /**
     * This is the key to "clicking the window never captures the mouse":
     * vanilla locks the cursor on focus/click and when a screen closes.
     */
    @Inject(method = "lockCursor()V", at = @At("HEAD"), cancellable = true)
    private void modcrafting$blockLockCursor(CallbackInfo ci) {
        if (InputGuard.isLocked()) {
            ci.cancel();
        }
    }
}
