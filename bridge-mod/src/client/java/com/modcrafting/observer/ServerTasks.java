package com.modcrafting.observer;

import net.minecraft.server.MinecraftServer;
import net.minecraft.server.network.ServerPlayerEntity;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * Executes a server command on the integrated server's own thread and waits for
 * its result. Safe to call from the HTTP endpoint thread (the integrated server
 * runs on a separate thread from the client and does not tick the caller).
 */
public final class ServerTasks {
    private static final long DEFAULT_TIMEOUT_MS = 5_000;

    private ServerTasks() {}

    public static Map<String, Object> execute(MinecraftServer server, String rawCommand) {
        return execute(server, rawCommand, DEFAULT_TIMEOUT_MS);
    }

    public static Map<String, Object> execute(MinecraftServer server, String rawCommand, long timeoutMs) {
        if (server == null) return error("NOT_IN_INTEGRATED_WORLD", "需要已进入单人集成服务器世界");
        String command = rawCommand == null ? "" : rawCommand.trim();
        if (command.startsWith("/")) command = command.substring(1);
        if (command.isEmpty()) return error("BAD_REQUEST", "命令为空");
        String finalCommand = command;
        try {
            return server.submit(() -> {
                Map<String, Object> out = new LinkedHashMap<>();
                ServerPlayerEntity player = server.getPlayerManager().getPlayerList().stream().findFirst().orElse(null);
                if (player == null) {
                    out.put("ok", false);
                    out.put("code", "PLAYER_NOT_READY");
                    out.put("error", "服务端玩家尚未就绪");
                    return out;
                }
                try {
                    int result = server.getCommandManager().getDispatcher().execute(finalCommand, player.getCommandSource().withLevel(4));
                    out.put("ok", true);
                    out.put("executed", true);
                    out.put("result", result);
                } catch (Exception error) {
                    out.put("ok", false);
                    out.put("executed", false);
                    out.put("code", "COMMAND_FAILED");
                    out.put("error", error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage());
                }
                return out;
            }).get(Math.max(100, timeoutMs), TimeUnit.MILLISECONDS);
        } catch (Exception error) {
            return error("COMMAND_TIMEOUT", "等待服务端命令结果超时: " + message(error));
        }
    }

    public static boolean executed(Map<String, Object> result) {
        return result != null && Boolean.TRUE.equals(result.get("ok")) && Boolean.TRUE.equals(result.get("executed"));
    }

    public static Map<String, Object> error(String code, String message) {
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
