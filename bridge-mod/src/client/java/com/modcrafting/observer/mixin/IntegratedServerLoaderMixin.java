package com.modcrafting.observer.mixin;

import com.mojang.serialization.Lifecycle;
import com.modcrafting.observer.GamePreparation;
import com.modcrafting.observer.ModCraftingObserverClient;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.world.CreateWorldScreen;
import net.minecraft.server.integrated.IntegratedServerLoader;
import net.minecraft.world.level.storage.LevelStorage;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Prevents experimental-settings / customized-world backup prompts from hanging
 * automated test runs (both first world creation and --quickPlaySingleplayer
 * reloads) strictly for the session-owned "ModCrafting Test World".
 * Regular player saves are never affected.
 */
@Mixin(IntegratedServerLoader.class)
public abstract class IntegratedServerLoaderMixin {
    @Shadow
    @Final
    private MinecraftClient client;

    @Inject(method = "showBackupPromptScreen", at = @At("HEAD"), cancellable = true)
    private void modcrafting$bypassTestWorldBackupPrompt(
            LevelStorage.Session session,
            boolean customized,
            Runnable callback,
            Runnable onCancel,
            CallbackInfo ci
    ) {
        if (session != null
                && GamePreparation.TEST_WORLD.equals(session.getDirectoryName())
                && GamePreparation.isAutoAcceptAllowed(this.client)) {
            ModCraftingObserverClient.LOGGER.info(
                    "Auto-bypassing experimental/customized backup prompt for dedicated {}",
                    GamePreparation.TEST_WORLD
            );
            callback.run();
            ci.cancel();
        }
    }

    @Inject(method = "tryLoad", at = @At("HEAD"), cancellable = true)
    private static void modcrafting$bypassTestWorldExperimentalCreate(
            MinecraftClient client,
            CreateWorldScreen parent,
            Lifecycle lifecycle,
            Runnable loader,
            boolean bypassWarnings,
            CallbackInfo ci
    ) {
        if (!bypassWarnings
                && parent != null
                && parent.getWorldCreator() != null
                && GamePreparation.TEST_WORLD.equals(parent.getWorldCreator().getWorldName())
                && GamePreparation.isAutoAcceptAllowed(client)) {
            ModCraftingObserverClient.LOGGER.info(
                    "Auto-bypassing experimental creation warning for dedicated {}",
                    GamePreparation.TEST_WORLD
            );
            loader.run();
            ci.cancel();
        }
    }
}
