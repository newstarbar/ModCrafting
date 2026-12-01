package com.modcrafting.observer.mixin;

import net.minecraft.client.util.Window;
import org.lwjgl.glfw.GLFW;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Creates the automated test window in the background: launching a test client
 * must not steal focus from whatever the user is doing.
 *
 * <p>The hints are set immediately before {@code glfwCreateWindow}; injecting
 * at HEAD would be undone by the constructor's {@code glfwDefaultWindowHints}.
 */
@Mixin(Window.class)
public class WindowMixin {
    @Inject(
            method = "<init>",
            at = @At(
                    value = "INVOKE",
                    target = "Lorg/lwjgl/glfw/GLFW;glfwCreateWindow(IILjava/lang/CharSequence;JJ)J",
                    shift = At.Shift.BEFORE
            )
    )
    private void modcrafting$backgroundWindow(CallbackInfo ci) {
        GLFW.glfwWindowHint(GLFW.GLFW_FOCUSED, GLFW.GLFW_FALSE);
        GLFW.glfwWindowHint(GLFW.GLFW_FOCUS_ON_SHOW, GLFW.GLFW_FALSE);
    }
}
