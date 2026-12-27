package com.modcrafting.observer;

import net.minecraft.client.MinecraftClient;
import net.minecraft.server.MinecraftServer;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/**
 * Safe in-place resource reload for the session test world.
 *
 * <p>Textures, models, language files, recipes and loot tables can change
 * while the game stays open; Java class changes still require a restart.
 * The endpoint is deliberately narrow: only the session-owned test world,
 * never while the player holds manual control, and Core additionally refuses
 * while a deterministic test job is running.</p>
 */
public final class ReloadApi {
    private static final long RELOAD_TIMEOUT_SECONDS = 60;

    private ReloadApi() {}

    public static Map<String, Object> reload() {
        if (InputGuard.isManual()) return error("MANUAL_TAKEOVER_ACTIVE", "用户已手动接管游戏控制");
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null) {
            return error("NOT_IN_INTEGRATED_WORLD", "需要已进入单人集成服务器世界才能重载资源");
        }
        MinecraftServer server;
        try {
            server = ClientTasks.supply(() -> (client.player == null ? null : client.getServer()), 5_000);
        } catch (Exception error) {
            return error("RELOAD_FAILED", "无法检查客户端世界状态：" + message(error));
        }
        if (server == null) {
            return error("NOT_IN_INTEGRATED_WORLD", "需要已进入单人集成服务器世界才能重载资源");
        }
        if (!GamePreparation.isTestWorld(server)) {
            return error("WORLD_UNAVAILABLE", "资源重载只允许在本次会话的 ModCrafting 测试世界中进行");
        }
        // This endpoint runs on the HTTP thread; switching the guard touches the
        // pause menu and window title, so the client thread must do it. A guard
        // left off is re-activated here: an AI-triggered reload never runs while
        // human input is still live and no banner is shown.
        boolean allowed;
        try {
            allowed = Boolean.TRUE.equals(ClientTasks.supply(InputGuard::ensureAiControl));
        } catch (Exception error) {
            return error("RELOAD_FAILED", "无法确认 AI 控制状态：" + message(error));
        }
        if (!allowed) return error("MANUAL_TAKEOVER_ACTIVE", "用户已手动接管游戏控制");

        long startedAt = System.currentTimeMillis();
        CompletableFuture<Void> serverReload = reloadServer(server);
        CompletableFuture<Void> clientReload;
        try {
            // MinecraftClient.reloadResources() mutates client render/resource
            // state, so it must be started on the client thread. The returned
            // future is then awaited off-thread; blocking the client thread on
            // its own reload would deadlock.
            clientReload = ClientTasks.supply(client::reloadResources, 10_000);
        } catch (Exception error) {
            return error("RELOAD_FAILED", "无法启动客户端资源重载：" + message(error));
        }

        try {
            serverReload.get(RELOAD_TIMEOUT_SECONDS, TimeUnit.SECONDS);
        } catch (Exception error) {
            return error("RELOAD_FAILED", "服务端数据包重载失败：" + message(error));
        }
        try {
            clientReload.get(RELOAD_TIMEOUT_SECONDS, TimeUnit.SECONDS);
        } catch (Exception error) {
            return error("RELOAD_FAILED", "客户端资源重载失败：" + message(error));
        }

        int recipeCount = 0;
        try {
            CompletableFuture<Integer> countFuture = new CompletableFuture<>();
            server.execute(() -> {
                try { countFuture.complete(server.getRecipeManager().values().size()); }
                catch (Throwable t) { countFuture.completeExceptionally(t); }
            });
            recipeCount = countFuture.get(5, TimeUnit.SECONDS);
        } catch (Exception ignored) {
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("reloaded", true);
        out.put("server", true);
        out.put("client", true);
        out.put("worldName", GamePreparation.TEST_WORLD);
        out.put("elapsedMs", System.currentTimeMillis() - startedAt);
        out.put("recipeCount", recipeCount);
        out.put("capabilityRevision", 6);
        AiActivity.record("重载资源与数据包");
        return out;
    }

    /**
     * reloadResources hops onto the server executor itself. Starting it from
     * the HTTP thread is safe, but wrapping the call in server.execute keeps
     * the data-pack manager read on the thread that owns it.
     */
    private static CompletableFuture<Void> reloadServer(MinecraftServer server) {
        CompletableFuture<Void> result = new CompletableFuture<>();
        server.execute(() -> {
            try {
                server.reloadResources(server.getDataPackManager().getEnabledIds())
                        .whenComplete((ignored, error) -> {
                            if (error != null) result.completeExceptionally(error);
                            else result.complete(null);
                        });
            } catch (Throwable error) {
                result.completeExceptionally(error);
            }
        });
        return result;
    }

    private static Map<String, Object> error(String code, String message) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", false);
        out.put("code", code);
        out.put("error", message);
        return out;
    }

    private static String message(Throwable error) {
        Throwable cause = error.getCause() == null ? error : error.getCause();
        return cause.getMessage() == null ? cause.getClass().getSimpleName() : cause.getMessage();
    }
}
