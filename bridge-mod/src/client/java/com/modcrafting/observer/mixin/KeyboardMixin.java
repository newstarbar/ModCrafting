package com.modcrafting.observer.mixin;

import com.modcrafting.observer.InputGuard;
import net.minecraft.client.Keyboard;
import net.minecraft.client.MinecraftClient;
import net.minecraft.text.Text;
import org.lwjgl.glfw.GLFW;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(Keyboard.class)
public class KeyboardMixin {
    @Inject(method = "onKey(JIIII)V", at = @At("HEAD"), cancellable = true)
    private void modcrafting$blockKey(long window, int key, int scancode, int action, int modifiers, CallbackInfo ci) {
        // Raw F9 handling: KeyBinding callbacks would be swallowed by the same
        // guard while AI controls, so the takeover key is read before blocking.
        if (key == GLFW.GLFW_KEY_F9 && action == GLFW.GLFW_PRESS) {
            handleTakeoverKey();
            ci.cancel();
            return;
        }
        if (InputGuard.shouldBlockKey(key)) {
            ci.cancel();
        }
    }

    @Inject(method = "onChar(JII)V", at = @At("HEAD"), cancellable = true)
    private void modcrafting$blockChar(long window, int codepoint, int modifiers, CallbackInfo ci) {
        if (InputGuard.isLocked()) {
            ci.cancel();
        }
    }

    private static void handleTakeoverKey() {
        MinecraftClient client = MinecraftClient.getInstance();
        String message;
        if (!InputGuard.isActive()) {
            message = "hud.modcrafting_observer.toggle_off";
        } else if (InputGuard.toggleManual()) {
            message = "hud.modcrafting_observer.toggled_manual";
        } else {
            message = "hud.modcrafting_observer.toggled_ai";
        }
        if (client != null && client.inGameHud != null) {
            client.inGameHud.setOverlayMessage(Text.translatable(message), false);
        }
    }
}
