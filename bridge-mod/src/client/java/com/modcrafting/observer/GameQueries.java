package com.modcrafting.observer;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.TitleScreen;
import net.minecraft.client.gui.screen.multiplayer.MultiplayerScreen;
import net.minecraft.client.gui.screen.world.SelectWorldScreen;
import net.minecraft.client.network.ClientPlayerEntity;
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.util.ScreenshotRecorder;
import net.minecraft.entity.Entity;
import net.minecraft.entity.LivingEntity;
import net.minecraft.entity.attribute.EntityAttributes;
import net.minecraft.entity.mob.CreeperEntity;
import net.minecraft.entity.mob.EndermanEntity;
import net.minecraft.entity.mob.MobEntity;
import net.minecraft.entity.player.PlayerInventory;
import net.minecraft.item.ItemStack;
import net.minecraft.registry.Registries;
import net.minecraft.util.hit.BlockHitResult;
import net.minecraft.util.hit.EntityHitResult;
import net.minecraft.util.hit.HitResult;
import net.minecraft.util.math.BlockPos;
import net.minecraft.util.math.Box;
import net.minecraft.util.math.Vec3d;
import net.minecraft.world.World;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class GameQueries {
    private static final DateTimeFormatter SHOT_TS = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss-SSS")
            .withZone(ZoneOffset.UTC);

    private GameQueries() {
    }

    public static Map<String, Object> health() {
        MinecraftClient client = MinecraftClient.getInstance();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("modVersion", ModCraftingObserverClient.MOD_VERSION);
        out.put("inWorld", client.player != null && client.world != null);
        out.put("paused", client.isPaused());
        Screen screen = client.currentScreen;
        out.put("hasScreen", screen != null);
        out.put("screenClass", screen != null ? screen.getClass().getName() : null);
        return out;
    }

    public static Map<String, Object> player() {
        MinecraftClient client = MinecraftClient.getInstance();
        ClientPlayerEntity player = client.player;
        if (player == null || client.world == null) {
            return error("NOT_IN_WORLD", "玩家尚未进入世界");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("name", player.getName().getString());
        out.put("uuid", player.getUuidAsString());
        out.put("x", round(player.getX()));
        out.put("y", round(player.getY()));
        out.put("z", round(player.getZ()));
        out.put("yaw", round(player.getYaw()));
        out.put("pitch", round(player.getPitch()));
        out.put("health", player.getHealth());
        out.put("maxHealth", player.getMaxHealth());
        out.put("entityType", Registries.ENTITY_TYPE.getId(player.getType()).toString());
        out.put("width", round(player.getWidth()));
        out.put("height", round(player.getHeight()));
        out.put("eyeHeight", round(player.getEyeHeight(player.getPose())));
        out.put("movementSpeed", round(player.getAttributeValue(EntityAttributes.MOVEMENT_SPEED)));
        out.put("attackDamage", round(player.getAttributeValue(EntityAttributes.ATTACK_DAMAGE)));
        out.put("attackSpeed", round(player.getAttributeValue(EntityAttributes.ATTACK_SPEED)));
        out.put("armor", round(player.getAttributeValue(EntityAttributes.ARMOR)));
        out.put("armorToughness", round(player.getAttributeValue(EntityAttributes.ARMOR_TOUGHNESS)));
        out.put("knockbackResistance", round(player.getAttributeValue(EntityAttributes.KNOCKBACK_RESISTANCE)));
        out.put("scoreboardTags", new ArrayList<>(player.getCommandTags()));
        var playerTeam = player.getScoreboardTeam();
        if (playerTeam != null) out.put("team", playerTeam.getName());
        out.put("food", player.getHungerManager().getFoodLevel());
        // Keep the semantic alias used by persisted game-test contracts. The
        // vanilla field is commonly called food, while project requirements
        // describe the same observable value as hunger.
        out.put("hunger", player.getHungerManager().getFoodLevel());
        out.put("saturation", player.getHungerManager().getSaturationLevel());
        out.put("air", player.getAir());
        out.put("experienceLevel", player.experienceLevel);
        out.put("dimension", client.world.getRegistryKey().getValue().toString());
        out.put("gamemode", client.interactionManager != null
                ? client.interactionManager.getCurrentGameMode().getName()
                : null);
        out.put("flying", player.getAbilities().flying);
        out.put("creative", player.getAbilities().creativeMode);
        out.put("onGround", player.isOnGround());
        out.put("sneaking", player.isSneaking());
        out.put("sprinting", player.isSprinting());
        out.put("mainHand", stackSummary(player.getMainHandStack()));
        out.put("offHand", stackSummary(player.getOffHandStack()));
        out.put("selectedSlot", player.getInventory().selectedSlot);
        // Keep the client inventory as an explicit source.  Server-side
        // inventory is exposed separately by GameTestApi, so relation
        // assertions can prove client/server synchronization instead of
        // accidentally comparing one duplicated object.
        out.put("inventory", inventory());
        return out;
    }

    public static Map<String, Object> inventory() {
        MinecraftClient client = MinecraftClient.getInstance();
        ClientPlayerEntity player = client.player;
        if (player == null) {
            return error("NOT_IN_WORLD", "玩家尚未进入世界");
        }
        PlayerInventory inv = player.getInventory();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("selectedSlot", inv.selectedSlot);
        out.put("main", slotList(inv, 9, 36));
        out.put("hotbar", slotList(inv, 0, 9));
        out.put("armor", slotList(inv, 36, 40));
        out.put("offhand", List.of(stackSummary(inv.getStack(40))));
        return out;
    }

    public static Map<String, Object> screen() {
        MinecraftClient client = MinecraftClient.getInstance();
        Screen screen = client.currentScreen;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("inWorld", client.player != null && client.world != null);
        // Window dimensions are part of the deterministic replay evidence and
        // must remain available while the normal HUD has no current Screen.
        out.put("scaledWidth", client.getWindow().getScaledWidth());
        out.put("scaledHeight", client.getWindow().getScaledHeight());
        out.put("windowWidth", client.getWindow().getWidth());
        out.put("windowHeight", client.getWindow().getHeight());
        if (screen == null) {
            out.put("className", null);
            out.put("title", null);
            out.put("kind", client.player != null ? "ingame" : "none");
            out.put("widgets", List.of());
            out.put("containerSlots", List.of());
            out.put("containerHandlerType", null);
            return out;
        }
        out.put("className", screen.getClass().getName());
        out.put("simpleName", screen.getClass().getSimpleName());
        out.put("title", screen.getTitle() != null ? screen.getTitle().getString() : null);
        String kind = "other";
        String simple = screen.getClass().getSimpleName();
        String className = screen.getClass().getName();
        if (isLoadingScreen(simple, className))
            kind = "loading";
        else if (screen instanceof TitleScreen)
            kind = "title";
        else if (screen instanceof SelectWorldScreen)
            kind = "select_world";
        else if (screen instanceof MultiplayerScreen)
            kind = "multiplayer";
        else if (screen.shouldPause())
            kind = "pause_or_menu";
        out.put("kind", kind);
        out.put("pausesGame", screen.shouldPause());
        out.put("widgets", widgetsOf(screen));
        // Export container slot data for HandledScreen (inventory, crafting, hopper, etc.)
        Map<String, Object> container = containerOf(screen);
        out.put("containerSlots", container.getOrDefault("slots", List.of()));
        out.put("containerHandlerType", container.get("handlerType"));
        out.put("containerSyncId", container.get("syncId"));
        out.put("cursorStack", container.get("cursorStack"));
        return out;
    }

    /**
     * Export structured slot data from a HandledScreen (PlayerScreenHandler, CraftingScreenHandler, etc.).
     * Returns: { slots, handlerType, syncId, cursorStack } or empty slots if not a HandledScreen.
     */
    private static Map<String, Object> containerOf(Screen screen) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (!(screen instanceof net.minecraft.client.gui.screen.ingame.HandledScreen<?> containerScreen)) {
            out.put("slots", List.of());
            out.put("handlerType", null);
            out.put("syncId", null);
            out.put("cursorStack", null);
            return out;
        }
        try {
            net.minecraft.screen.ScreenHandler handler = containerScreen.getScreenHandler();
            if (handler == null) {
                out.put("slots", List.of());
                out.put("handlerType", null);
                out.put("syncId", null);
                out.put("cursorStack", null);
                return out;
            }
            out.put("handlerType", handler.getType().toString());
            out.put("syncId", handler.syncId);
            // Cursor stack
            net.minecraft.item.ItemStack cursor = handler.getCursorStack();
            out.put("cursorStack", cursor.isEmpty() ? null : stackSummary(cursor));
            // Slot list
            List<Map<String, Object>> slots = new ArrayList<>();
            for (int i = 0; i < handler.slots.size(); i++) {
                net.minecraft.screen.slot.Slot s = handler.slots.get(i);
                net.minecraft.item.ItemStack stack = s.getStack();
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("index", i);
                row.put("itemId", stack.isEmpty() ? null : Registries.ITEM.getId(stack.getItem()).toString());
                row.put("count", stack.getCount());
                row.put("componentFingerprint", stack.isEmpty() ? null : stackFingerprint(stack));
                slots.add(row);
            }
            out.put("slots", slots);
        } catch (Exception e) {
            out.put("slots", List.of());
            out.put("handlerType", null);
            out.put("syncId", null);
            out.put("cursorStack", null);
        }
        return out;
    }

    private static String stackFingerprint(net.minecraft.item.ItemStack stack) {
        // Deterministic fingerprint: item id + components that affect crafting outcome
        StringBuilder sb = new StringBuilder();
        sb.append(Registries.ITEM.getId(stack.getItem()).toString());
        if (stack.getCount() != 1) sb.append(" x").append(stack.getCount());
        var customData = stack.get(net.minecraft.component.DataComponentTypes.CUSTOM_DATA);
        if (customData != null && !customData.isEmpty()) sb.append(" nbt:").append(customData.copyNbt().toString());
        if (stack.getDamage() != 0) sb.append(" d:").append(stack.getDamage());
        return sb.toString();
    }

    public static Map<String, Object> widgets() {
        MinecraftClient client = MinecraftClient.getInstance();
        Screen screen = client.currentScreen;
        Map<String, Object> out = new LinkedHashMap<>();
        if (screen == null) {
            out.put("ok", false);
            out.put("code", "NO_SCREEN");
            out.put("error", "当前没有打开的 GUI 屏幕");
            return out;
        }
        out.put("ok", true);
        out.put("screenClass", screen.getClass().getName());
        out.put("simpleName", screen.getClass().getSimpleName());
        out.put("title", screen.getTitle() != null ? screen.getTitle().getString() : null);
        out.put("scaledWidth", client.getWindow().getScaledWidth());
        out.put("scaledHeight", client.getWindow().getScaledHeight());
        out.put("widgets", widgetsOf(screen));
        return out;
    }

    private static List<Map<String, Object>> widgetsOf(Screen screen) {
        List<Map<String, Object>> list = new ArrayList<>();
        int index = 0;
        for (var element : screen.children()) {
            if (!(element instanceof net.minecraft.client.gui.widget.ClickableWidget widget))
                continue;
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("index", index++);
            row.put("type", widget.getClass().getSimpleName());
            row.put("message", widget.getMessage() != null ? widget.getMessage().getString() : "");
            row.put("x", widget.getX());
            row.put("y", widget.getY());
            row.put("width", widget.getWidth());
            row.put("height", widget.getHeight());
            row.put("active", widget.active);
            row.put("visible", widget.visible);
            row.put("centerX", widget.getX() + widget.getWidth() / 2.0);
            row.put("centerY", widget.getY() + widget.getHeight() / 2.0);
            list.add(row);
            if (list.size() >= 64)
                break;
        }
        return list;
    }

    public static Map<String, Object> look() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null || client.world == null) {
            return error("NOT_IN_WORLD", "玩家尚未进入世界");
        }
        HitResult hit = client.crosshairTarget;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        if (hit == null) {
            out.put("type", "miss");
            return out;
        }
        out.put("type", hit.getType().name().toLowerCase());
        if (hit instanceof BlockHitResult blockHit) {
            BlockPos pos = blockHit.getBlockPos();
            out.put("blockPos", Map.of("x", pos.getX(), "y", pos.getY(), "z", pos.getZ()));
            out.put("side", blockHit.getSide().asString());
            var state = client.world.getBlockState(pos);
            out.put("blockId", Registries.BLOCK.getId(state.getBlock()).toString());
        } else if (hit instanceof EntityHitResult entityHit) {
            Entity entity = entityHit.getEntity();
            out.put("entity", entitySummary(entity));
        }
        return out;
    }

    public static Map<String, Object> nearby(double radius) {
        MinecraftClient client = MinecraftClient.getInstance();
        ClientPlayerEntity player = client.player;
        World world = client.world;
        if (player == null || world == null) {
            return error("NOT_IN_WORLD", "玩家尚未进入世界");
        }
        double r = Math.max(1.0, Math.min(radius, 64.0));
        Box box = player.getBoundingBox().expand(r);
        List<Map<String, Object>> entities = new ArrayList<>();
        for (Entity entity : world.getOtherEntities(player, box)) {
            if (player.squaredDistanceTo(entity) > r * r)
                continue;
            entities.add(entitySummary(entity));
            if (entities.size() >= 64)
                break;
        }
        List<Map<String, Object>> blocks = new ArrayList<>();
        BlockPos origin = player.getBlockPos();
        int sample = Math.min(3, (int) Math.ceil(r));
        for (int dx = -sample; dx <= sample; dx++) {
            for (int dy = -1; dy <= 2; dy++) {
                for (int dz = -sample; dz <= sample; dz++) {
                    BlockPos pos = origin.add(dx, dy, dz);
                    var state = world.getBlockState(pos);
                    if (state.isAir())
                        continue;
                    Map<String, Object> b = new LinkedHashMap<>();
                    b.put("x", pos.getX());
                    b.put("y", pos.getY());
                    b.put("z", pos.getZ());
                    b.put("blockId", Registries.BLOCK.getId(state.getBlock()).toString());
                    blocks.add(b);
                    if (blocks.size() >= 48)
                        break;
                }
                if (blocks.size() >= 48)
                    break;
            }
            if (blocks.size() >= 48)
                break;
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("radius", r);
        out.put("entities", entities);
        out.put("blocks", blocks);
        return out;
    }

    /**
     * 按 UUID 查询实体详细状态（AI 目标、移动、特殊状态等）。
     * 用于验证实体行为修改（如苦力怕爆炸、末影人传送）。
     */
    public static Map<String, Object> entityDetail(String uuid) {
        MinecraftClient client = MinecraftClient.getInstance();
        ClientPlayerEntity player = client.player;
        if (player == null || client.world == null) {
            return error("NOT_IN_WORLD", "玩家尚未进入世界");
        }
        World world = client.world;
        Entity target = null;
        // 在玩家附近 128 格内查找（足够覆盖测试场景，避免全世界遍历性能问题）
        Box searchBox = player.getBoundingBox().expand(128.0);
        for (Entity e : world.getOtherEntities(player, searchBox)) {
            if (e.getUuidAsString().equals(uuid)) {
                target = e;
                break;
            }
        }
        if (target == null) {
            return error("ENTITY_NOT_FOUND", "未找到 UUID 为 " + uuid + " 的实体（玩家附近 128 格内）");
        }
        return entityDetailMap(target, player);
    }

    /**
     * 按实体类型查找最近的实体并返回详细状态。
     * type 形如 "minecraft:creeper" 或 "creeper"。
     */
    public static Map<String, Object> entityByType(String type) {
        MinecraftClient client = MinecraftClient.getInstance();
        ClientPlayerEntity player = client.player;
        if (player == null || client.world == null) {
            return error("NOT_IN_WORLD", "玩家尚未进入世界");
        }
        World world = client.world;
        // 归一化 type：允许 "creeper" 或 "minecraft:creeper"
        String normalizedType = type.contains(":") ? type : "minecraft:" + type;
        Box searchBox = player.getBoundingBox().expand(64.0);
        Entity nearest = null;
        double nearestDistSq = Double.MAX_VALUE;
        for (Entity e : world.getOtherEntities(player, searchBox)) {
            String entityId = Registries.ENTITY_TYPE.getId(e.getType()).toString();
            if (!entityId.equals(normalizedType)) {
                continue;
            }
            double dSq = player.squaredDistanceTo(e);
            if (dSq < nearestDistSq) {
                nearestDistSq = dSq;
                nearest = e;
            }
        }
        if (nearest == null) {
            return error("ENTITY_NOT_FOUND", "未找到类型为 " + normalizedType + " 的实体（玩家附近 64 格内）");
        }
        return entityDetailMap(nearest, player);
    }

    /**
     * 构造实体详细状态 Map（复用 entitySummary 基础信息 + AI/移动/特殊状态）。
     */
    private static Map<String, Object> entityDetailMap(Entity target, ClientPlayerEntity player) {
        Map<String, Object> m = new LinkedHashMap<>(entitySummary(target));

        // 移动状态
        Vec3d vel = target.getVelocity();
        m.put("velocityX", round(vel.x));
        m.put("velocityY", round(vel.y));
        m.put("velocityZ", round(vel.z));
        m.put("speed", round(vel.length()));
        m.put("onGround", target.isOnGround());
        m.put("fallDistance", round(target.fallDistance));
        m.put("yaw", round(target.getYaw()));
        m.put("pitch", round(target.getPitch()));

        // LivingEntity 通用属性
        if (target instanceof LivingEntity living) {
            // 移动速度属性
            try {
                double moveSpeed = living.getAttributeValue(EntityAttributes.MOVEMENT_SPEED);
                m.put("movementSpeed", round(moveSpeed));
            } catch (Exception ignored) {
                // 某些实体可能未注册该属性
            }
            try {
                double attackSpeed = living.getAttributeValue(EntityAttributes.ATTACK_SPEED);
                m.put("attackSpeed", round(attackSpeed));
            } catch (Exception ignored) {
            }
            try {
                double attackDamage = living.getAttributeValue(EntityAttributes.ATTACK_DAMAGE);
                m.put("attackDamage", round(attackDamage));
            } catch (Exception ignored) {
            }
            // 状态效果
            try {
                List<String> effects = new ArrayList<>();
                living.getActiveStatusEffects().forEach((effect, instance) -> {
                    // 1.21.4 中 effect 是 RegistryEntry<StatusEffect>，需要 .value() 取实际 StatusEffect
                    String effectId = Registries.STATUS_EFFECT.getId(effect.value()).toString();
                    int amplifier = instance.getAmplifier();
                    int duration = instance.getDuration();
                    effects.add(effectId + " (amp=" + amplifier + ", dur=" + duration + ")");
                });
                m.put("activeStatusEffects", effects);
            } catch (Exception ignored) {
            }
            // 是否在攻击/受伤
            m.put("hurtTime", living.hurtTime);
            m.put("maxHurtTime", living.maxHurtTime);
            m.put("deathTime", living.deathTime);
        }

        // MobEntity AI 状态
        if (target instanceof MobEntity mob) {
            try {
                LivingEntity targetEntity = mob.getTarget();
                m.put("targetEntity", targetEntity != null ? entitySummary(targetEntity) : null);
                // 用 targetEntity != null 判断是否愤怒/仇恨中
                m.put("angry", targetEntity != null);
            } catch (Exception ignored) {
                m.put("targetEntity", null);
                m.put("angry", false);
            }
            try {
                m.put("persistent", mob.isPersistent());
            } catch (Exception ignored) {
            }
            // AI 状态标志
            try {
                m.put("AiDisabled", mob.isAiDisabled());
            } catch (Exception ignored) {
            }
        }

        // CreeperEntity 特殊状态（爆炸倒计时）
        if (target instanceof CreeperEntity creeper) {
            try {
                // getClientFuseTime(float tickDelta) 返回客户端爆炸倒计时（0~1）
                float clientFuse = creeper.getClientFuseTime(0.0F);
                m.put("currentFuseTime", round(clientFuse));
            } catch (Exception ignored) {
            }
            try {
                m.put("ignited", creeper.isIgnited());
            } catch (Exception ignored) {
            }
            try {
                m.put("charged", creeper.isCharged());
            } catch (Exception ignored) {
            }
        }

        // EndermanEntity 特殊状态（愤怒/传送）
        // 1.21.4 Yarn 中 NeutralMob 接口方法为 getAngerTime()（Mojang 名 getRemainingPersistentAngerTime）
        if (target instanceof EndermanEntity enderman) {
            try {
                int angerTime = enderman.getAngerTime();
                m.put("angerTime", angerTime);
                m.put("angry", angerTime > 0);
            } catch (Exception ignored) {
            }
            try {
                // 搬运的方块状态（DATA_CARRY_STATE）
                m.put("carriedBlock", String.valueOf(enderman.getCarriedBlock()));
            } catch (Exception ignored) {
            }
        }

        return m;
    }

    public static boolean isCleanCaptureActive() {
        return CaptureGuard.isCleanCaptureActive();
    }

    /**
     * Off-client-thread clean screenshot: suppresses Observer HUD briefly so the
     * next rendered frame is completely free of AI banners/chips, then grabs the
     * framebuffer on the client thread.
     */
    public static Map<String, Object> screenshotWithCleanHud(boolean cleanHud) {
        if (!cleanHud || GamePreparation.isHudHidden()) {
            return ClientTasks.supply(GameQueries::screenshot, 15_000);
        }
        boolean acquired = CaptureGuard.tryBeginCapture();
        if (!acquired) {
            return ClientTasks.supply(GameQueries::screenshot, 15_000);
        }
        boolean previousClean = CaptureGuard.isCleanCaptureActive();
        CaptureGuard.setCleanCaptureActive(true);
        try {
            try {
                Thread.sleep(90);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            return ClientTasks.supply(GameQueries::screenshot, 15_000);
        } finally {
            CaptureGuard.setCleanCaptureActive(previousClean);
            CaptureGuard.endCapture();
        }
    }

    /**
     * Off-client-thread burst frame sequence capture for cinematic/rendering/animation
     * verification. Captures N frames at intervalMs with FPS telemetry and builds a
     * native 4-column contact-sheet.png so both AI and browser users can judge motion.
     */
    public static Map<String, Object> captureSequence(Map<String, Object> body) {
        if (!CaptureGuard.tryBeginCapture()) {
            return error("BUSY", "已有截图或录制正在进行，请稍后再试");
        }
        try {
            return captureLiveSequence(body);
        } finally {
            CaptureGuard.endCapture();
        }
    }

    private static Map<String, Object> captureLiveSequence(Map<String, Object> body) {
        int frames = 8;
        if (body.get("frames") instanceof Number n) frames = n.intValue();
        frames = Math.max(2, Math.min(24, frames));

        int intervalMs = 500;
        if (body.get("intervalMs") instanceof Number n) intervalMs = n.intValue();
        intervalMs = Math.max(120, Math.min(3000, intervalMs));

        boolean hideHud = !Boolean.FALSE.equals(body.get("hideObserverHud"));
        String rawLabel = body.get("label") == null ? "" : String.valueOf(body.get("label")).replaceAll("[^A-Za-z0-9_-]", "");
        if (rawLabel.length() > 32) rawLabel = rawLabel.substring(0, 32);

        boolean prevClean = CaptureGuard.isCleanCaptureActive();
        if (hideHud) CaptureGuard.setCleanCaptureActive(true);
        List<Map<String, Object>> captured = new ArrayList<>();
        List<Path> framePaths = new ArrayList<>();
        long seqStart = System.currentTimeMillis();
        try {
            if (hideHud) {
                try { Thread.sleep(90); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
            }
            String folderName = "seq-" + (rawLabel.isEmpty() ? "" : rawLabel + "-") + SHOT_TS.format(Instant.now());
            Path seqDir = ClientTasks.supply(() -> {
                MinecraftClient client = MinecraftClient.getInstance();
                if (client == null || client.runDirectory == null || client.player == null || client.world == null) return null;
                Path dir = client.runDirectory.toPath().resolve("modcrafting-shots").resolve(folderName);
                try {
                    Files.createDirectories(dir);
                    return dir;
                } catch (IOException e) {
                    return null;
                }
            }, 8_000);
            if (seqDir == null) {
                return error("NOT_IN_WORLD", "玩家尚未进入世界或无法创建序列截图目录");
            }

            int fpsSum = 0;
            int fpsMin = Integer.MAX_VALUE;
            int fpsMax = 0;
            for (int i = 0; i < frames; i++) {
                final int index = i;
                final Path outFile = seqDir.resolve(String.format("frame-%02d.png", index));
                Map<String, Object> frameInfo = ClientTasks.supply(() -> {
                    MinecraftClient client = MinecraftClient.getInstance();
                    if (client == null || client.getFramebuffer() == null || client.player == null || client.world == null) {
                        return error("NOT_IN_WORLD", "录制中途离开世界");
                    }
                    var image = ScreenshotRecorder.takeScreenshot(client.getFramebuffer());
                    try {
                        image.writeTo(outFile);
                        Map<String, Object> row = new LinkedHashMap<>();
                        row.put("ok", true);
                        row.put("index", index);
                        row.put("tMs", System.currentTimeMillis() - seqStart);
                        row.put("fps", client.getCurrentFps());
                        row.put("width", image.getWidth());
                        row.put("height", image.getHeight());
                        row.put("path", outFile.toAbsolutePath().toString());
                        row.put("relativePath", "modcrafting-shots/" + folderName + "/" + outFile.getFileName().toString());
                        row.put("screen", client.currentScreen == null ? null : client.currentScreen.getClass().getSimpleName());
                        return row;
                    } catch (IOException e) {
                        return error("IO_ERROR", "帧写入失败: " + e.getMessage());
                    } finally {
                        image.close();
                    }
                }, 10_000);
                if (!Boolean.TRUE.equals(frameInfo.get("ok"))) {
                    if (captured.isEmpty()) return frameInfo;
                    break;
                }
                int fps = frameInfo.get("fps") instanceof Number n ? n.intValue() : 0;
                fpsSum += fps;
                fpsMin = Math.min(fpsMin, fps);
                fpsMax = Math.max(fpsMax, fps);
                captured.add(frameInfo);
                framePaths.add(outFile);
                if (i + 1 < frames) {
                    try { Thread.sleep(intervalMs); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); break; }
                }
            }

            Path contactSheet = seqDir.resolve("contact-sheet.png");
            String contactSheetBase64 = null;
            boolean sheetOk = buildContactSheet(framePaths, contactSheet);
            if (sheetOk) {
                try {
                    byte[] sheetBytes = Files.readAllBytes(contactSheet);
                    if (sheetBytes.length <= 2_200_000) {
                        contactSheetBase64 = Base64.getEncoder().encodeToString(sheetBytes);
                    }
                } catch (IOException ignored) {
                }
            }

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            out.put("directory", seqDir.toAbsolutePath().toString());
            out.put("relativeDirectory", "modcrafting-shots/" + folderName);
            out.put("frameCount", captured.size());
            out.put("intervalMs", intervalMs);
            out.put("durationMs", System.currentTimeMillis() - seqStart);
            out.put("cleanHud", hideHud);
            out.put("fps", Map.of(
                    "avg", captured.isEmpty() ? 0 : Math.round((double) fpsSum / captured.size()),
                    "min", fpsMin == Integer.MAX_VALUE ? 0 : fpsMin,
                    "max", fpsMax
            ));
            out.put("frames", captured);
            if (sheetOk) {
                out.put("contactSheetPath", contactSheet.toAbsolutePath().toString());
                out.put("contactSheetRelativePath", "modcrafting-shots/" + folderName + "/contact-sheet.png");
                if (contactSheetBase64 != null) {
                    out.put("contactSheetBase64", contactSheetBase64);
                    out.put("mimeType", "image/png");
                }
            }
            return out;
        } finally {
            CaptureGuard.setCleanCaptureActive(prevClean);
        }
    }

    static boolean buildContactSheet(List<Path> framePaths, Path outFile) {
        if (framePaths.isEmpty()) return false;
        int cols = Math.min(4, framePaths.size());
        int rows = (framePaths.size() + cols - 1) / cols;
        int cellW = 400;
        int cellH = 225;
        int pad = 8;
        int sheetW = cols * cellW + (cols + 1) * pad;
        int sheetH = rows * cellH + (rows + 1) * pad;
        try (NativeImage sheet = new NativeImage(sheetW, sheetH, true)) {
            // Fill dark cinema background (#111318 -> ARGB 0xFF111318)
            for (int y = 0; y < sheetH; y++) {
                for (int x = 0; x < sheetW; x++) {
                    sheet.setColorArgb(x, y, 0xFF111318);
                }
            }
            for (int i = 0; i < framePaths.size(); i++) {
                int col = i % cols;
                int row = i / cols;
                int ox = pad + col * (cellW + pad);
                int oy = pad + row * (cellH + pad);
                try (var stream = Files.newInputStream(framePaths.get(i));
                     NativeImage src = NativeImage.read(stream)) {
                    int sw = src.getWidth();
                    int sh = src.getHeight();
                    if (sw <= 0 || sh <= 0) continue;
                    for (int dy = 0; dy < cellH; dy++) {
                        int sy = Math.min(sh - 1, (int) ((long) dy * sh / cellH));
                        for (int dx = 0; dx < cellW; dx++) {
                            int sx = Math.min(sw - 1, (int) ((long) dx * sw / cellW));
                            sheet.setColorArgb(ox + dx, oy + dy, src.getColorArgb(sx, sy));
                        }
                    }
                } catch (Exception ignored) {
                }
            }
            sheet.writeTo(outFile);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    public static Map<String, Object> screenshot() {
        // 防重入：截图进行中拒绝新触发
        if (CaptureGuard.isCaptureInProgress()) {
            return error("BUSY", "截图进行中，请稍后再试");
        }
        // 冷却：两次截图间至少间隔 SCREENSHOT_COOLDOWN_MS
        if (CaptureGuard.screenshotCooldownActive()) {
            return error("BUSY", "截图请求过于频繁，请稍后再试");
        }

        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.getFramebuffer() == null) {
            return error("NOT_READY", "客户端或帧缓冲未就绪");
        }
        // 严格限制：只在玩家真正进入世界、且不在加载覆盖层时截图
        if (client.player == null || client.world == null) {
            return error("NOT_IN_WORLD", "玩家尚未进入世界，无法截图");
        }
        if (client.getOverlay() != null) {
            return error("NOT_IN_WORLD", "世界正在加载中，无法截图");
        }

        if (!CaptureGuard.tryBeginCapture()) {
            return error("BUSY", "截图进行中，请稍后再试");
        }
        CaptureGuard.markScreenshotStart();
        try {
            Path dir = client.runDirectory.toPath().resolve("modcrafting-shots");
            try {
                Files.createDirectories(dir);
            } catch (IOException e) {
                return error("IO_ERROR", "无法创建截图目录: " + e.getMessage());
            }
            String name = "shot-" + SHOT_TS.format(Instant.now()) + ".png";
            Path file = dir.resolve(name);
            var image = ScreenshotRecorder.takeScreenshot(client.getFramebuffer());
            try {
                image.writeTo(file);
                Map<String, Object> out = new LinkedHashMap<>();
                out.put("ok", true);
                out.put("path", file.toAbsolutePath().toString());
                out.put("relativePath", "modcrafting-shots/" + name);
                out.put("width", image.getWidth());
                out.put("height", image.getHeight());
                byte[] bytes = Files.readAllBytes(file);
                // Cap embedded base64 for vision models (~1.5MB raw ≈ 2MB base64)
                if (bytes.length <= 1_500_000) {
                    out.put("base64", Base64.getEncoder().encodeToString(bytes));
                    out.put("mimeType", "image/png");
                } else {
                    out.put("base64", null);
                    out.put("note", "截图过大，未内嵌 base64，请使用 path 读取文件");
                }
                return out;
            } catch (IOException e) {
                return error("IO_ERROR", "截图写入失败: " + e.getMessage());
            } finally {
                image.close();
            }
        } finally {
            CaptureGuard.endCapture();
        }
    }

    public static Map<String, Object> chatRecent(int limit) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        List<Map<String, Object>> messages = new ArrayList<>();
        for (ChatBuffer.Entry e : ChatBuffer.recent(limit)) {
            messages.add(Map.of("ts", e.ts(), "kind", e.kind(), "text", e.text()));
        }
        out.put("messages", messages);
        return out;
    }

    public static Map<String, Object> sendChat(String text) {
        if (!InputGuard.ensureAiControl()) {
            return error("MANUAL_TAKEOVER_ACTIVE", "用户已手动接管游戏控制");
        }
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null || client.getNetworkHandler() == null) {
            return error("NOT_IN_WORLD", "玩家尚未进入世界，无法发送聊天");
        }
        String msg = text == null ? "" : text.trim();
        if (msg.isEmpty()) {
            return error("BAD_REQUEST", "聊天内容为空");
        }
        if (msg.startsWith("/")) {
            client.getNetworkHandler().sendChatCommand(msg.substring(1));
        } else {
            client.getNetworkHandler().sendChatMessage(msg);
        }
        ChatBuffer.add("out", msg);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("sent", msg);
        return out;
    }

    public static Map<String, Object> sendCommand(String command) {
        String cmd = command == null ? "" : command.trim();
        if (cmd.isEmpty()) {
            return error("BAD_REQUEST", "命令为空");
        }
        if (!cmd.startsWith("/")) {
            cmd = "/" + cmd;
        }
        return sendChat(cmd);
    }

    private static List<Map<String, Object>> slotList(PlayerInventory inv, int from, int to) {
        List<Map<String, Object>> list = new ArrayList<>();
        for (int i = from; i < to; i++) {
            ItemStack stack = inv.getStack(i);
            if (stack.isEmpty())
                continue;
            Map<String, Object> row = stackSummary(stack);
            row.put("slot", i);
            list.add(row);
        }
        return list;
    }

    private static Map<String, Object> stackSummary(ItemStack stack) {
        Map<String, Object> m = new LinkedHashMap<>();
        if (stack == null || stack.isEmpty()) {
            m.put("empty", true);
            return m;
        }
        m.put("empty", false);
        m.put("id", Registries.ITEM.getId(stack.getItem()).toString());
        m.put("count", stack.getCount());
        m.put("name", stack.getName().getString());
        m.put("damage", stack.getDamage());
        m.put("maxDamage", stack.getMaxDamage());
        m.put("maxCount", stack.getMaxCount());
        m.put("miningSpeedStone", round(stack.getMiningSpeedMultiplier(net.minecraft.block.Blocks.STONE.getDefaultState())));
        var food = stack.get(net.minecraft.component.DataComponentTypes.FOOD);
        if (food != null) m.put("food", Map.of("nutrition", food.nutrition(), "saturation", round(food.saturation()), "canAlwaysEat", food.canAlwaysEat()));
        // Persist a stable component payload so inventory_v1 relations cannot
        // pass while custom data/components were silently dropped.
        m.put("componentFingerprint", stack.getComponents().toString());
        return m;
    }

    private static Map<String, Object> entitySummary(Entity entity) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", Registries.ENTITY_TYPE.getId(entity.getType()).toString());
        m.put("name", entity.getName().getString());
        m.put("uuid", entity.getUuidAsString());
		m.put("tags", new ArrayList<>(entity.getCommandTags()));
        var team = entity.getScoreboardTeam();
        if (team != null) m.put("team", team.getName());
        m.put("x", round(entity.getX()));
        m.put("y", round(entity.getY()));
        m.put("z", round(entity.getZ()));
        m.put("distance", round(MinecraftClient.getInstance().player != null
                ? Math.sqrt(MinecraftClient.getInstance().player.squaredDistanceTo(entity))
                : 0));
        if (entity instanceof LivingEntity living) {
            m.put("health", living.getHealth());
            m.put("maxHealth", living.getMaxHealth());
            try { m.put("movementSpeed", round(living.getAttributeValue(EntityAttributes.MOVEMENT_SPEED))); } catch (Exception ignored) {}
            try { m.put("attackDamage", round(living.getAttributeValue(EntityAttributes.ATTACK_DAMAGE))); } catch (Exception ignored) {}
        }
        return m;
    }

    private static boolean isLoadingScreen(String simpleName, String className) {
        String s = simpleName == null ? "" : simpleName;
        String c = className == null ? "" : className;
        return s.contains("Loading")
                || s.contains("Progress")
                || s.contains("DownloadingTerrain")
                || s.contains("LevelLoading")
                || s.contains("SaveLevel")
                || c.contains("Loading")
                || c.contains("ProgressScreen")
                || c.contains("DownloadingTerrain");
    }

    private static Map<String, Object> error(String code, String message) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", false);
        out.put("code", code);
        out.put("error", message);
        return out;
    }

    private static double round(double v) {
        return Math.round(v * 1000.0) / 1000.0;
    }
}
