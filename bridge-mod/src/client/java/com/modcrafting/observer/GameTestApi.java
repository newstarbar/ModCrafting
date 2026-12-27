package com.modcrafting.observer;

import net.minecraft.block.entity.BlockEntity;
import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.Entity;
import net.minecraft.entity.attribute.EntityAttributes;
import net.minecraft.registry.Registries;
import net.minecraft.registry.RegistryKey;
import net.minecraft.recipe.RecipeEntry;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.command.ServerCommandSource;
import net.minecraft.server.network.ServerPlayerEntity;
import net.minecraft.server.world.ServerWorld;
import net.minecraft.state.property.Property;
import net.minecraft.util.Identifier;
import net.minecraft.util.math.BlockPos;
import net.minecraft.item.ItemStack;
import net.minecraft.world.World;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

/** V2 test-only API: deterministic commands and fresh structured snapshots. */
public final class GameTestApi {
    private static final long SERVER_TIMEOUT_MS = 8_000;
    /**
     * State preparation is a pre-death operation.  Keep the lock at the
     * Observer/JVM boundary so a test cannot respawn and then inject a new
     * state to make a death-rewind assertion look valid.  A fresh Minecraft
     * JVM (the required independent replay boundary) starts unlocked.
     */
    private static volatile boolean playerStatePreparationLocked = false;

    private GameTestApi() {}

    private static <T> T serverSupply(MinecraftServer server, Supplier<T> supplier) throws Exception {
        if (server.isOnThread()) {
            return supplier.get();
        }
        CompletableFuture<T> future = new CompletableFuture<>();
        server.execute(() -> {
            try {
                future.complete(supplier.get());
            } catch (Throwable error) {
                future.completeExceptionally(error);
            }
        });
        return future.get(SERVER_TIMEOUT_MS, TimeUnit.MILLISECONDS);
    }

    public static Map<String, Object> capabilities() {
        MinecraftClient client = MinecraftClient.getInstance();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("protocolVersion", 2);
        out.put("capabilityRevision", 7);
        out.put("reload", true);
        out.put("observerSessionId", ModCraftingObserverClient.OBSERVER_SESSION_ID);
        out.put("commandExecution", client != null && client.getServer() != null);
        out.put("snapshot", true);
        out.put("snapshotFields", Map.of(
                "player", List.of("uuid", "name", "x", "y", "z", "width", "height", "eyeHeight", "health", "food", "hunger", "saturation", "selectedSlot", "inventory", "dimension", "attackDamage", "attackSpeed", "armor", "armorToughness", "knockbackResistance"),
                "serverPlayer", List.of("uuid", "name", "x", "y", "z", "width", "height", "eyeHeight", "health", "hunger", "saturation", "selectedSlot", "inventory", "dimension", "worldTick", "attributeSource", "attackDamage", "attackSpeed", "armor", "armorToughness", "knockbackResistance", "activeEffects"),
                "blocks", List.of("x", "y", "z", "blockId", "hardness", "blastResistance", "luminance", "properties", "blockEntity"),
                "screen", List.of("ok", "inWorld", "className", "simpleName", "title", "kind", "pausesGame", "scaledWidth", "scaledHeight", "windowWidth", "windowHeight", "widgets", "containerSlots", "containerHandlerType", "containerSyncId", "cursorStack")
        ));
        out.put("queryKinds", List.of("registry", "block", "entities", "recipe"));
        out.put("entityQuery", Map.of(
                "tagFilters", client != null && client.getServer() != null,
                "source", client != null && client.getServer() != null ? "integrated_server" : "client"
        ));
        out.put("containerAutomation", Map.of(
                "containerSlots", true,
                "slotClick", true,
                "slotClickFields", List.of("slot", "button", "shift")
        ));
        out.put("observation", Map.of(
                "clientPlayer", true,
                "serverPlayer", client != null && client.getServer() != null,
                "hudTrace", true,
                "hudTraceFields", List.of("sequence", "text", "x", "y", "normalizedX", "normalizedY", "rightMargin", "textWidth", "screenWidth", "screenHeight", "color", "alpha", "shadow", "screen", "worldTick", "observedAt"),
                "renderTrace", true,
                "renderTraceFields", List.of("sequence", "entityUuid", "entityType", "rendererClass", "worldTick", "observedAt"),
                "combatTrace", true,
                "combatTraceFields", List.of("sequence", "victimUuid", "victimType", "victimName", "victimTags", "attackerUuid", "attackerType", "attackerIsPlayer", "damageType", "killed", "worldTick", "observedAt"),
                "traceCapacity", 256,
                "playerStateControl", true
        ));
        out.put("testWorld", "ModCrafting Test World");
        return out;
    }

    private record CommandContext(MinecraftServer server, UUID playerUuid, boolean hasNetworkHandler, Map<String, Object> error) {}

    public static Map<String, Object> command(String command) {
        String normalized = command == null ? "" : command.trim();
        if (normalized.startsWith("/")) normalized = normalized.substring(1);
        if (normalized.isEmpty()) return error("BAD_REQUEST", "命令为空");
        if (isDangerous(normalized)) return error("COMMAND_DENIED", "测试协议禁止该服务器管理命令");

        CommandContext ctx = ClientTasks.supply(() -> {
            if (!InputGuard.ensureAiControl()) {
                return new CommandContext(null, null, false, error("MANUAL_TAKEOVER_ACTIVE", "用户已手动接管游戏控制"));
            }
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.player == null || client.getServer() == null) {
                return new CommandContext(null, null, false, error("NOT_IN_INTEGRATED_WORLD", "需要已进入单人集成服务器世界"));
            }
            return new CommandContext(client.getServer(), client.player.getUuid(), client.getNetworkHandler() != null, null);
        });
        if (ctx.error() != null) return ctx.error();

        String finalCommand = normalized;
        String rootLiteral = finalCommand.split("\\s+", 2)[0];
        boolean knownServerCommand;
        try {
            knownServerCommand = serverSupply(ctx.server(), () ->
                    ctx.server().getCommandManager().getDispatcher().getRoot().getChild(rootLiteral) != null);
        } catch (Exception error) {
            return error("COMMAND_TIMEOUT", "检查服务端命令列表超时: " + error.getMessage());
        }

        if (!knownServerCommand && ctx.hasNetworkHandler()) {
            return ClientTasks.supply(() -> {
                MinecraftClient client = MinecraftClient.getInstance();
                Map<String, Object> out = new LinkedHashMap<>();
                out.put("requestId", "cmd_" + System.nanoTime());
                out.put("command", finalCommand);
                if (client == null || client.getNetworkHandler() == null) {
                    out.put("ok", false);
                    out.put("accepted", true);
                    out.put("executed", false);
                    out.put("code", "NOT_IN_WORLD");
                    out.put("error", "客户端网络连接不可用");
                    return out;
                }
                try {
                    client.getNetworkHandler().sendChatCommand(finalCommand);
                    out.put("ok", true);
                    out.put("accepted", true);
                    out.put("executed", true);
                    out.put("side", "client");
                    out.put("result", 1);
                    AiActivity.record("命令 " + finalCommand);
                } catch (Exception error) {
                    out.put("ok", false);
                    out.put("accepted", true);
                    out.put("executed", false);
                    out.put("code", "COMMAND_FAILED");
                    out.put("error", error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage());
                }
                return out;
            });
        }

        try {
            Map<String, Object> result = serverSupply(ctx.server(), () -> {
                ServerPlayerEntity player = ctx.server().getPlayerManager().getPlayer(ctx.playerUuid());
                if (player == null) return error("PLAYER_NOT_READY", "服务端玩家尚未就绪");
                Map<String, Object> out = new LinkedHashMap<>();
                out.put("requestId", "cmd_" + System.nanoTime());
                out.put("command", finalCommand);
                try {
                    ServerCommandSource source = player.getCommandSource().withLevel(4);
                    int value = ctx.server().getCommandManager().getDispatcher().execute(finalCommand, source);
                    out.put("ok", true);
                    out.put("accepted", true);
                    out.put("executed", true);
                    out.put("side", "server");
                    out.put("result", value);
                } catch (Exception error) {
                    out.put("ok", false);
                    out.put("accepted", true);
                    out.put("executed", false);
                    out.put("code", "COMMAND_FAILED");
                    out.put("error", error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage());
                }
                return out;
            });
            if (Boolean.TRUE.equals(result.get("ok"))) {
                AiActivity.record("命令 " + finalCommand);
            }
            return result;
        } catch (Exception error) {
            return error("COMMAND_TIMEOUT", "等待服务端命令结果超时: " + error.getMessage());
        }
    }

    private record ClientSnapshotCapture(
            Map<String, Object> out,
            MinecraftServer server,
            RegistryKey<World> dimensionKey,
            UUID playerUuid,
            List<BlockPos> requestedBlocks,
            Object rawEntities,
            Map<String, Object> error
    ) {}

    public static Map<String, Object> snapshot(Map<String, Object> body) {
        boolean includeTraces = body == null || !Boolean.FALSE.equals(body.get("includeTraces"));
        int traceLimit = body != null && body.get("traceLimit") != null ? Math.max(0, Math.min(512, number(body.get("traceLimit")))) : 0;
        boolean includeRecipes = body == null || !Boolean.FALSE.equals(body.get("includeRecipes"));
        double radius = body != null && body.get("entityRadius") != null ? Math.max(1, Math.min(64, doubleValue(body.get("entityRadius")))) : 32;
        List<BlockPos> requestedBlocks = parseRequestedBlocks(body == null ? null : body.get("blocks"));

        ClientSnapshotCapture capture = ClientTasks.supply(() -> {
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.player == null || client.world == null) {
                return new ClientSnapshotCapture(null, null, null, null, List.of(), List.of(), error("NOT_IN_WORLD", "玩家尚未进入世界"));
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            out.put("requestId", "snap_" + System.nanoTime());
            out.put("observedAt", System.currentTimeMillis());
            out.put("worldTime", client.world.getTime());
            MinecraftServer server = client.getServer();
            out.put("worldName", server == null ? null : GamePreparation.isTestWorld(server) ? "ModCrafting Test World" : server.getSaveProperties().getLevelName());
            out.put("player", GameQueries.player());
            out.put("inventory", GameQueries.inventory());
            out.put("screen", GameQueries.screen());
            // Expose container at top level for snapshot_value assertions (source=screen -> slots)
            Object screenObj = out.get("screen");
            if (screenObj instanceof Map<?, ?> screenMap) {
                out.put("containerSlots", screenMap.get("containerSlots"));
                out.put("containerHandlerType", screenMap.get("containerHandlerType"));
                out.put("containerSyncId", screenMap.get("containerSyncId"));
                out.put("cursorStack", screenMap.get("cursorStack"));
            }
            Map<String, Object> widgetState = GameQueries.widgets();
            out.put("widgets", widgetState.getOrDefault("widgets", List.of()));
            if (server == null) {
                out.put("blocks", readBlocks(client.world, requestedBlocks));
            }
            Map<String, Object> nearby = GameQueries.nearby(radius);
            Object rawEntities = nearby.getOrDefault("entities", List.of());
            out.put("hudTrace", traceSlice(ObservationTrace.hudSnapshot(), includeTraces, traceLimit));
            out.put("renderTrace", traceSlice(ObservationTrace.renderSnapshot(), includeTraces, traceLimit));
            out.put("combatTrace", traceSlice(ObservationTrace.combatSnapshot(), includeTraces, traceLimit));
            out.put("tracesIncluded", includeTraces);
            out.put("observerSessionId", ModCraftingObserverClient.OBSERVER_SESSION_ID);
            out.put("capabilityRevision", 7);
            out.put("traceCursors", Map.of(
                    "hudTrace", maxSequence(ObservationTrace.hudSnapshot()),
                    "renderTrace", maxSequence(ObservationTrace.renderSnapshot()),
                    "combatTrace", maxSequence(ObservationTrace.combatSnapshot())
            ));
            return new ClientSnapshotCapture(out, server, client.world.getRegistryKey(), client.player.getUuid(), requestedBlocks, rawEntities, null);
        });
        if (capture.error() != null) return capture.error();

        Map<String, Object> out = capture.out();
        if (capture.server() != null) {
            try {
                Map<String, Object> serverData = serverSupply(capture.server(), () -> {
                    Map<String, Object> data = new LinkedHashMap<>();
                    ServerWorld serverWorld = capture.server().getWorld(capture.dimensionKey());
                    data.put("serverPlayer", serverPlayerSnapshot(capture.server(), capture.playerUuid()));
                    data.put("blocks", serverWorld != null ? readBlocks(serverWorld, capture.requestedBlocks()) : List.of());
                    data.put("entities", enrichEntitiesWithServerTags(capture.rawEntities(), serverWorld));
                    data.put("entityTagSource", serverWorld != null ? "integrated_server" : "client");
                    List<String> recipes = new ArrayList<>();
                    for (RecipeEntry<?> entry : capture.server().getRecipeManager().values()) {
                        recipes.add(entry.id().toString());
                    }
                    data.put("recipeQuerySupported", true);
                    data.put("recipeCount", recipes.size());
                    if (includeRecipes) data.put("recipes", recipes);
                    return data;
                });
                out.putAll(serverData);
            } catch (Exception error) {
                out.put("serverPlayer", Map.of("available", false, "error", String.valueOf(error.getMessage())));
                out.putIfAbsent("blocks", List.of());
                out.put("entities", enrichEntitiesWithServerTags(capture.rawEntities(), null));
                out.put("entityTagSource", "client");
                out.put("recipeQuerySupported", false);
                out.put("recipeCount", 0);
                if (includeRecipes) out.put("recipes", List.of());
            }
        } else {
            out.put("serverPlayer", Map.of("available", false));
            out.put("entities", enrichEntitiesWithServerTags(capture.rawEntities(), null));
            out.put("entityTagSource", "client");
            out.put("recipeQuerySupported", false);
            out.put("recipeCount", 0);
            if (includeRecipes) out.put("recipes", List.of());
        }
        return out;
    }

    private static List<BlockPos> parseRequestedBlocks(Object rawBlocks) {
        List<BlockPos> positions = new ArrayList<>();
        if (rawBlocks instanceof List<?> list) {
            for (Object entry : list) {
                if (!(entry instanceof Map<?, ?> map)) continue;
                positions.add(new BlockPos(number(map.get("x")), number(map.get("y")), number(map.get("z"))));
            }
        }
        return positions;
    }

    private static List<Map<String, Object>> readBlocks(World world, List<BlockPos> positions) {
        List<Map<String, Object>> blocks = new ArrayList<>(positions.size());
        for (BlockPos pos : positions) {
            var state = world.getBlockState(pos);
            Map<String, Object> block = new LinkedHashMap<>();
            block.put("x", pos.getX());
            block.put("y", pos.getY());
            block.put("z", pos.getZ());
            block.put("blockId", Registries.BLOCK.getId(state.getBlock()).toString());
            block.put("hardness", state.getHardness(world, pos));
            block.put("blastResistance", state.getBlock().getBlastResistance());
            block.put("luminance", state.getLuminance());
            Map<String, String> properties = new LinkedHashMap<>();
            for (Map.Entry<Property<?>, Comparable<?>> propEntry : state.getEntries().entrySet()) {
                properties.put(propEntry.getKey().getName(), String.valueOf(propEntry.getValue()));
            }
            block.put("properties", properties);
            BlockEntity be = world.getBlockEntity(pos);
            if (be != null) {
                Map<String, Object> beInfo = new LinkedHashMap<>();
                Identifier beTypeId = Registries.BLOCK_ENTITY_TYPE.getId(be.getType());
                beInfo.put("type", beTypeId != null ? beTypeId.toString() : be.getClass().getSimpleName());
                try {
                    String nbtText = be.createNbt(world.getRegistryManager()).toString();
                    beInfo.put("nbt", nbtText.length() > 2048 ? nbtText.substring(0, 2048) + "..." : nbtText);
                } catch (Exception ignored) {
                    beInfo.put("nbt", null);
                }
                block.put("blockEntity", beInfo);
            } else {
                block.put("blockEntity", null);
            }
            blocks.add(block);
        }
        return blocks;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> enrichEntitiesWithServerTags(Object rawEntities, ServerWorld serverWorld) {
        if (!(rawEntities instanceof List<?> list)) return List.of();
        List<Map<String, Object>> result = new ArrayList<>(list.size());
        for (Object item : list) {
            if (!(item instanceof Map<?, ?> rawMap)) continue;
            Map<String, Object> copy = new LinkedHashMap<>((Map<String, Object>) rawMap);
            if (serverWorld != null && copy.get("uuid") instanceof String uuidStr) {
                try {
                    Entity serverEntity = serverWorld.getEntity(UUID.fromString(uuidStr));
                    if (serverEntity != null) {
                        Set<String> merged = new LinkedHashSet<>();
                        Object existing = copy.get("tags");
                        if (existing instanceof List<?> existingTags) {
                            for (Object t : existingTags) if (t != null) merged.add(String.valueOf(t));
                        }
                        merged.addAll(serverEntity.getCommandTags());
                        copy.put("tags", new ArrayList<>(merged));
                    }
                } catch (Exception ignored) {
                    // Best-effort server tag sync; fall back to client tags.
                }
            }
            result.add(copy);
        }
        return result;
    }

    private static List<Map<String, Object>> traceSlice(List<Map<String, Object>> values, boolean include, int limit) {
        if (!include) return List.of();
        if (limit <= 0 || values.size() <= limit) return values;
        return new ArrayList<>(values.subList(values.size() - limit, values.size()));
    }

    private record PlayerStateContext(MinecraftServer server, UUID playerUuid, Map<String, Object> immediateResult) {}

    /** Restricted, structured state controls used only by strict deterministic tests. */
    public static Map<String, Object> playerState(Map<String, Object> body) {
        String action = String.valueOf(body == null ? "" : body.getOrDefault("action", ""));
        PlayerStateContext ctx = ClientTasks.supply(() -> {
            // Player state writes are AI actions too: never run them with the guard
            // off (no banner, human input still active) or during manual takeover.
            if (!InputGuard.ensureAiControl()) {
                return new PlayerStateContext(null, null, error("MANUAL_TAKEOVER_ACTIVE", "用户已手动接管游戏控制"));
            }
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.player == null || client.getServer() == null) {
                return new PlayerStateContext(null, null, error("NOT_IN_INTEGRATED_WORLD", "test world is not ready"));
            }
            if (!GamePreparation.isTestWorld(client.getServer())) {
                return new PlayerStateContext(null, null, error("WORLD_UNAVAILABLE", "player state control is restricted to the session-owned ModCrafting Test World"));
            }
            if ("respawn".equals(action)) {
                if (client.currentScreen == null || !client.currentScreen.getClass().getSimpleName().toLowerCase(Locale.ROOT).contains("death")) {
                    return new PlayerStateContext(null, null, error("DEATH_SCREEN_REQUIRED", "respawn requires the death screen"));
                }
                return new PlayerStateContext(null, null, InputActions.handle(Map.of("action", "key_press", "key", "enter")));
            }
            return new PlayerStateContext(client.getServer(), client.player.getUuid(), null);
        });
        if (ctx.immediateResult() != null) return ctx.immediateResult();

        try {
            return serverSupply(ctx.server(), () -> {
                ServerPlayerEntity player = ctx.server().getPlayerManager().getPlayer(ctx.playerUuid());
                if (player == null) return error("PLAYER_NOT_READY", "server player is not ready");
                if ("set_player_state".equals(action)) {
                    if (playerStatePreparationLocked) { return error("STATE_PREPARATION_LOCKED", "set_player_state is permanently disabled after the first kill_player in this JVM"); }
                    if (player.isDead() || player.getHealth() <= 0) { return error("STATE_AFTER_DEATH_DENIED", "set_player_state is forbidden after death"); }
                    Object raw = body == null ? null : body.get("state");
                    if (!(raw instanceof Map<?, ?> state)) { return error("BAD_STATE", "state object is required"); }
                    double x = doubleValue(state.get("x"));
                    double y = doubleValue(state.get("y"));
                    double z = doubleValue(state.get("z"));
                    if (x < -16 || x > 16 || y < 96 || y > 112 || z < -16 || z > 16) { return error("STATE_OUTSIDE_TEST_REGION", "coordinates must stay inside the test region"); }
                    player.refreshPositionAndAngles(x, y, z, player.getYaw(), player.getPitch());
                    player.setHealth((float) Math.max(1, Math.min(player.getMaxHealth(), doubleValue(state.get("health")))));
                    int hunger = Math.max(0, Math.min(20, number(state.get("hunger"))));
                    player.getHungerManager().setFoodLevel(hunger);
                    if (state.get("saturation") != null) player.getHungerManager().setSaturationLevel((float) Math.max(0, Math.min(20, doubleValue(state.get("saturation")))));
                    player.getInventory().clear();
                    Object rawInventory = state.get("inventory");
                    if (rawInventory instanceof List<?> list) for (Object rawEntry : list) {
                        if (!(rawEntry instanceof Map<?, ?> entry)) { return error("BAD_INVENTORY", "inventory entry must be an object"); }
                        int slot = number(entry.get("slot"));
                        int count = number(entry.get("count"));
                        if (slot < 0 || slot > 40 || count < 1 || count > 64) { return error("BAD_INVENTORY", "slot/count out of bounds"); }
                        Identifier id = Identifier.of(String.valueOf(entry.get("itemId")));
                        if (!Registries.ITEM.containsId(id)) { return error("ITEM_NOT_REGISTERED", "unknown item: " + id); }
                        if (count > Registries.ITEM.get(id).getMaxCount()) { return error("BAD_INVENTORY", "count exceeds item stack limit: " + id); }
                        ItemStack stack = new ItemStack(Registries.ITEM.get(id), count);
                        player.getInventory().setStack(slot, stack);
                    }
                    if (state.get("selectedSlot") != null) player.getInventory().selectedSlot = Math.max(0, Math.min(8, number(state.get("selectedSlot"))));
                    player.playerScreenHandler.sendContentUpdates();
                    return Map.of("ok", true, "executed", true, "action", action);
                } else if ("kill_player".equals(action)) {
                    if (player.isDead() || player.getHealth() <= 0) { return error("ALREADY_DEAD", "player is already dead"); }
                    player.damage(player.getServerWorld(), player.getServerWorld().getDamageSources().generic(), player.getMaxHealth() + 1.0f);
                    playerStatePreparationLocked = true;
                    return Map.of("ok", true, "executed", true, "action", action);
                } else {
                    return error("BAD_ACTION", "unsupported player state action");
                }
            });
        } catch (Exception error) {
            return error("STATE_CONTROL_TIMEOUT", error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage());
        }
    }

    private static Map<String, Object> serverPlayerSnapshot(MinecraftServer server, UUID playerUuid) {
        if (server == null || playerUuid == null) return Map.of("available", false);
        ServerPlayerEntity player = server.getPlayerManager().getPlayer(playerUuid);
        if (player == null) return Map.of("available", false);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("available", true);
        out.put("name", player.getName().getString());
        out.put("uuid", player.getUuidAsString());
        out.put("x", player.getX());
        out.put("y", player.getY());
        out.put("z", player.getZ());
        out.put("yaw", player.getYaw());
        out.put("pitch", player.getPitch());
        out.put("health", player.getHealth());
        out.put("maxHealth", player.getMaxHealth());
        out.put("attributeSource", "integrated_server");
        out.put("activeEffects", player.getActiveStatusEffects().keySet().stream().map(effect -> Registries.STATUS_EFFECT.getId(effect.value()).toString()).sorted().toList());
        out.put("attackDamage", Math.round(player.getAttributeValue(EntityAttributes.ATTACK_DAMAGE) * 1000.0) / 1000.0);
        out.put("attackSpeed", Math.round(player.getAttributeValue(EntityAttributes.ATTACK_SPEED) * 1000.0) / 1000.0);
        out.put("armor", Math.round(player.getAttributeValue(EntityAttributes.ARMOR) * 1000.0) / 1000.0);
        out.put("armorToughness", Math.round(player.getAttributeValue(EntityAttributes.ARMOR_TOUGHNESS) * 1000.0) / 1000.0);
        out.put("knockbackResistance", Math.round(player.getAttributeValue(EntityAttributes.KNOCKBACK_RESISTANCE) * 1000.0) / 1000.0);
        out.put("hunger", player.getHungerManager().getFoodLevel());
        out.put("saturation", player.getHungerManager().getSaturationLevel());
        out.put("selectedSlot", player.getInventory().selectedSlot);
        List<Map<String, Object>> inventory = new ArrayList<>();
        for (int slot = 0; slot < player.getInventory().size(); slot++) {
            ItemStack stack = player.getInventory().getStack(slot);
            if (stack == null || stack.isEmpty()) continue;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("slot", slot);
            item.put("itemId", Registries.ITEM.getId(stack.getItem()).toString());
            item.put("count", stack.getCount());
            item.put("componentFingerprint", stack.getComponents().toString());
            inventory.add(item);
        }
        out.put("inventory", inventory);
        out.put("width", player.getWidth());
        out.put("height", player.getHeight());
        out.put("eyeHeight", player.getEyeHeight(player.getPose()));
        out.put("dimension", player.getWorld().getRegistryKey().getValue().toString());
        out.put("worldTick", player.getWorld().getTime());
        return out;
    }

    private static long maxSequence(List<Map<String, Object>> trace) {
        long max = 0;
        for (Map<String, Object> entry : trace) {
            Object value = entry.get("sequence");
            if (value instanceof Number number) max = Math.max(max, number.longValue());
        }
        return max;
    }

    public static Map<String, Object> query(Map<String, Object> body) {
        String kind = String.valueOf(body == null ? "" : body.getOrDefault("kind", "")).toLowerCase(Locale.ROOT);
        if ("registry".equals(kind)) {
            String registryKind = String.valueOf(body.getOrDefault("registryKind", ""));
            String id = String.valueOf(body.getOrDefault("id", ""));
            Identifier identifier;
            try { identifier = Identifier.of(id); } catch (Exception e) { return error("BAD_ID", "无效资源 ID: " + id); }
            boolean exists = switch (registryKind) {
                case "item" -> Registries.ITEM.getIds().contains(identifier);
                case "block" -> Registries.BLOCK.getIds().contains(identifier);
                case "entity" -> Registries.ENTITY_TYPE.getIds().contains(identifier);
                default -> false;
            };
            return Map.of("ok", true, "kind", "registry", "exists", exists, "id", id, "registryKind", registryKind);
        }
        if ("recipe".equals(kind)) {
            String id = String.valueOf(body.getOrDefault("id", ""));
            Identifier identifier;
            try { identifier = Identifier.of(id); }
            catch (Exception error) { return error("BAD_ID", "无效配方 ID: " + id); }
            MinecraftServer server = ClientTasks.supply(() -> {
                MinecraftClient client = MinecraftClient.getInstance();
                return client == null ? null : client.getServer();
            });
            if (server == null) return error("NOT_IN_INTEGRATED_WORLD", "需要已进入单人集成服务器世界");
            try {
                boolean exists = serverSupply(server, () ->
                        server.getRecipeManager().values().stream().anyMatch(entry -> entry.id().equals(identifier)));
                return Map.of("ok", true, "kind", "recipe", "supported", true, "id", id, "exists", exists);
            } catch (Exception error) {
                return error("QUERY_TIMEOUT", "查询服务端配方超时: " + error.getMessage());
            }
        }
        return error("UNSUPPORTED_QUERY", "不支持的 V2 query kind: " + kind);
    }

    static boolean isDangerous(String command) {
        String head = command.trim().toLowerCase(Locale.ROOT);
        if (head.matches("^(?:stop|save-all|op|deop|ban|pardon|kick|whitelist|publish|reload)(?:\\s|$).*")) {
            return true;
        }
        return head.matches("^execute\\b.*\\brun\\s+(?:stop|save-all|op|deop|ban|pardon|kick|whitelist|publish|reload)(?:\\s|$).*");
    }

    private static int number(Object value) {
        return value instanceof Number n ? n.intValue() : Integer.parseInt(String.valueOf(value));
    }

    private static double doubleValue(Object value) {
        return value instanceof Number n ? n.doubleValue() : Double.parseDouble(String.valueOf(value));
    }

    private static Map<String, Object> error(String code, String message) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", false);
        out.put("code", code);
        out.put("error", message);
        return out;
    }
}
