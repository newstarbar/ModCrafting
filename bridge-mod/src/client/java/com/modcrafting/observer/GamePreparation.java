package com.modcrafting.observer;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.AccessibilityOnboardingScreen;
import net.minecraft.client.gui.screen.ConfirmScreen;
import net.minecraft.client.gui.screen.MessageScreen;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.TitleScreen;
import net.minecraft.client.gui.screen.world.BackupPromptScreen;
import net.minecraft.client.gui.screen.world.CreateWorldScreen;
import net.minecraft.client.gui.screen.world.WorldCreator;
import net.minecraft.client.gui.widget.ButtonWidget;
import net.minecraft.client.network.ClientPlayerEntity;
import net.minecraft.nbt.NbtCompound;
import net.minecraft.nbt.NbtIo;
import net.minecraft.nbt.NbtSizeTracker;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.integrated.IntegratedServerLoader;
import net.minecraft.world.GameMode;
import net.minecraft.util.WorldSavePath;
import net.minecraft.world.Difficulty;
import net.minecraft.world.level.storage.LevelStorage;
import net.minecraft.text.TranslatableTextContent;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/** Drives first-run dismissal and the native Minecraft test-world creation/load flow. */
public final class GamePreparation {
    public static final String TEST_WORLD = "ModCrafting Test World";
    private static final String OWNER_FILE = ".modcrafting-owner.json";
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();
    private static volatile String sessionId;
    private static volatile Map<String, Object> profile = Map.of();
    private static volatile Map<String, Object> mapProfile = Map.of();
    private static volatile String phase = "idle";
    private static volatile String blockedReason;
    private static volatile String recoveryAction;
    private static int onboardingAttempts;
    private static int createScreenTicks;
    private static boolean openingCreateScreen;
    private static boolean loadingWorld;
    private static volatile boolean ready;
    private static volatile boolean failed;
    private static volatile boolean hideObserverHud;
    private static Screen lastConfirmedScreen;
    private static final Set<String> EXPERIMENTAL_TITLE_KEYS = Set.of(
            "selectWorld.backupQuestion.experimental",
            "selectWorld.backupWarning.experimental",
            "selectWorld.backupQuestion.customized",
            "selectWorld.backupWarning.customized",
            "selectWorld.warning.experimental.title",
            "selectWorld.experimental.title",
            "selectWorld.experimental.details",
            "selectWorld.versionQuestion"
    );
    private static final Set<String> PROCEED_BUTTON_KEYS = Set.of(
            "gui.proceed",
            "gui.continue",
            "gui.yes",
            "selectWorld.experimental.confirm",
            "selectWorld.backupSkip",
            "selectWorld.backupJoinSkipButton",
            "selectWorld.backupJoinConfirmButton",
            "selectWorld.versionJoinButton"
    );

    private GamePreparation() {}

    /**
     * Allows automatic bypass of experimental-world dialogs strictly when AI control is active
     * (never during manual takeover) and either test preparation is in progress or the run
     * directory already owns a session-marked ModCrafting Test World (covering --quickPlaySingleplayer).
     */
    public static boolean isAutoAcceptAllowed(MinecraftClient client) {
        if (InputGuard.isManual()) return false;
        if (sessionId != null && !ready && !failed) return true;
        if (client == null || client.runDirectory == null) return false;
        Path owner = client.runDirectory.toPath().resolve("saves").resolve(TEST_WORLD).resolve(OWNER_FILE);
        return Files.isRegularFile(owner);
    }

    public static Map<String, Object> begin(Map<String, Object> request) {
        String requestedSession = string(request.get("sessionId"));
        Object rawProfile = request.get("profile");
        if (requestedSession.isBlank() || !(rawProfile instanceof Map<?, ?> map)) {
            return error("BAD_REQUEST", "准备测试世界需要 sessionId 和 profile。", "prepare_files", "重新读取当前会话的测试配置。", null);
        }
        if (sessionId != null && !sessionId.equals(requestedSession) && !ready && !failed) {
            return error("SESSION_CONFLICT", "这个 Minecraft 实例已被另一个会话占用。", phase, "在原会话停止该游戏后再继续。", screenSnapshot());
        }
        if (!requestedSession.equals(sessionId)) reset();
        sessionId = requestedSession;
        profile = (Map<String, Object>) map;
        hideObserverHud = Boolean.TRUE.equals(profile.get("hideObserverHud"));
        Object rawMap = profile.get("map");
        mapProfile = rawMap instanceof Map<?, ?> nested ? (Map<String, Object>) nested : Map.of();
        phase = "handling_first_run";
        return status();
    }

    /** True when the test profile requests suppressing Observer's in-game HUD banners. */
    public static boolean isHudHidden() {
        return hideObserverHud;
    }

    /** True once the session-owned test world is ready; used for hints only, not authorization. */
    public static boolean isReady() {
        return ready;
    }

    public static Map<String, Object> status() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("sessionId", sessionId);
        out.put("phase", phase);
        out.put("ready", ready);
        out.put("failed", failed);
        out.put("blockedReason", blockedReason);
        out.put("recoveryAction", recoveryAction);
        out.put("screen", screenSnapshot());
        out.put("worldName", TEST_WORLD);
        return out;
    }

    public static void tick(MinecraftClient client) {
        // Never drive the world while the user holds manual control.
        if (InputGuard.isManual()) return;
        Screen screen = client.currentScreen;
        if (screen instanceof AccessibilityOnboardingScreen onboarding) {
            if (onboardingAttempts >= 2) {
                fail("首次辅助功能向导重复出现，自动处理已停止。", "保留当前界面与启动日志，确认游戏版本和配置文件是否完整。");
                return;
            }
            onboardingAttempts++;
            client.options.onboardAccessibility = false;
            client.options.write();
            onboarding.close();
            if (sessionId != null) phase = "handling_first_run";
            return;
        }
        if (screen == null && client.player == null) {
            if (sessionId != null) phase = "waiting_title_screen";
            return;
        }
        if (sessionId == null || ready) return;
        // Self-recovery: if preparation previously marked failed (e.g. an unknown
        // transient screen), once the player is actually standing inside the owned
        // test world with no modal screen blocking, recover to test_ready instead
        // of leaving canRunTests permanently dead.
        if (failed && (client.player == null || client.world == null || client.getServer() == null || screen != null)) {
            return;
        }

        ClientPlayerEntity player = client.player;
        MinecraftServer server = client.getServer();
        if (player != null && client.world != null && server != null) {
            Path worldRoot = worldRoot(server);
            if (worldRoot == null) {
                fail("Minecraft 没有报告当前存档目录。", "保留当前画面和游戏日志；检查世界是否已完成加载。");
                return;
            }
            if (!TEST_WORLD.equals(worldRoot.getFileName().toString())) {
                fail("当前进入的存档不是 ModCrafting 专用测试世界。", "返回标题界面后使用当前会话的游戏启动入口。普通存档不会被修改。");
                return;
            }
            try {
                applyWorldProfile(server, player);
                Path owner = worldRoot.resolve(OWNER_FILE);
                Map<String, Object> marker = new LinkedHashMap<>(readMarker(owner));
                if (marker.isEmpty()) {
                    marker.put("sessionId", sessionId);
                    marker.put("worldName", TEST_WORLD);
                    marker.put("createdAt", System.currentTimeMillis());
                    Files.writeString(owner, GSON.toJson(marker), StandardCharsets.UTF_8);
                }
                if (!sessionId.equals(string(marker.get("sessionId")))) {
                    fail("测试地图属于其他任务会话。", "请在这个会话的独立游戏目录中创建测试地图。");
                    return;
                }
                ready = true;
                failed = false;
                phase = "test_ready";
                blockedReason = null;
                recoveryAction = null;
            } catch (Exception error) {
                fail("无法写入测试地图归属标记：" + message(error), "检查当前测试目录是否可写；不要改动原始存档。");
            }
            return;
        }

        String simpleName = screen == null ? "" : screen.getClass().getSimpleName();
        if (isLoadingScreen(screen)) {
            phase = "loading_world";
            return;
        }
        if (screen instanceof CreateWorldScreen createScreen) {
            configureAndCreate(createScreen);
            return;
        }
        if (screen instanceof TitleScreen || screen instanceof net.minecraft.client.gui.screen.world.SelectWorldScreen) {
            openOrCreate(client, screen);
            return;
        }
        if (screen instanceof ConfirmScreen || screen instanceof BackupPromptScreen) {
            if (acceptExperimentalWarning(screen)) return;
            fail("游戏停在无法识别的确认界面：" + simpleName + " · " + (screen.getTitle() == null ? "" : screen.getTitle().getString()), "保留当前画面和任务日志；确认是否有额外的首次启动提示或模组弹窗。");
            return;
        }
        lastConfirmedScreen = null;
        if (screen != null) fail("游戏停在无法识别的界面：" + simpleName, "保留当前画面和任务日志；确认是否有额外的首次启动提示或模组弹窗。");
    }

    /**
     * Layer-2 fallback: if any mod or vanilla path opens a ConfirmScreen or BackupPromptScreen
     * for experimental/customized world settings on our dedicated test world, match by
     * language-independent TranslatableTextContent keys (not localized text substrings) and
     * click the proceed/skip button at most once per screen instance.
     */
    private static boolean acceptExperimentalWarning(Screen screen) {
        if (screen == lastConfirmedScreen) return true;
        String titleKey = translationKey(screen.getTitle());
        String titleText = screen.getTitle() == null ? "" : screen.getTitle().getString().toLowerCase(Locale.ROOT);
        boolean isExperimentalDialog = EXPERIMENTAL_TITLE_KEYS.contains(titleKey)
                || titleKey.contains("experimental")
                || titleKey.contains("backupQuestion")
                || titleText.contains("experimental")
                || titleText.contains("实验");
        // BackupPromptScreen opened during active test-world load is always the world-load backup gate.
        if (!isExperimentalDialog && !(screen instanceof BackupPromptScreen && loadingWorld)) return false;

        ButtonWidget fallback = null;
        for (var child : screen.children()) {
            if (!(child instanceof ButtonWidget button) || !button.active || !button.visible) continue;
            String key = translationKey(button.getMessage());
            // Prefer "skip backup / proceed / continue" over "create backup" to keep test startup fast and deterministic.
            if (PROCEED_BUTTON_KEYS.contains(key)) {
                lastConfirmedScreen = screen;
                phase = "entering_world";
                button.onClick(button.getX() + button.getWidth() / 2.0, button.getY() + button.getHeight() / 2.0);
                return true;
            }
            if (fallback == null && !"gui.cancel".equals(key) && !"gui.back".equals(key) && !"gui.no".equals(key)) {
                fallback = button;
            }
        }
        if (fallback != null) {
            lastConfirmedScreen = screen;
            phase = "entering_world";
            fallback.onClick(fallback.getX() + fallback.getWidth() / 2.0, fallback.getY() + fallback.getHeight() / 2.0);
            return true;
        }
        return false;
    }

    private static String translationKey(net.minecraft.text.Text text) {
        if (text == null) return "";
        if (text.getContent() instanceof TranslatableTextContent translatable) return translatable.getKey();
        return "";
    }

    public static boolean isTestWorld(MinecraftServer server) {
        if (server == null || sessionId == null) return false;
        Path worldRoot = worldRoot(server);
        if (worldRoot == null) return false;
        if (!TEST_WORLD.equals(worldRoot.getFileName().toString())) return false;
        Map<String, Object> marker = readMarker(worldRoot.resolve(OWNER_FILE));
        return sessionId.equals(string(marker.get("sessionId"))) && TEST_WORLD.equals(string(marker.get("worldName")));
    }

    private static void openOrCreate(MinecraftClient client, Screen parent) {
        try {
            // Vanilla builds LevelStorage on runDirectory/saves; using runDirectory alone makes every restart miss the existing test world.
            LevelStorage storage = LevelStorage.create(client.runDirectory.toPath().resolve("saves"));
            if (storage.levelExists(TEST_WORLD)) {
                Path target = storage.resolve(TEST_WORLD);
                Map<String, Object> marker = readMarker(target.resolve(OWNER_FILE));
                if (!sessionId.equals(string(marker.get("sessionId")))) {
                    fail("测试地图目录存在，但没有当前会话的归属标记。", "为该会话选择一个空的游戏目录；现有地图不会被覆盖。");
                    return;
                }
                configureCopiedWorld(target);
                loadingWorld = true;
                phase = "entering_world";
                new IntegratedServerLoader(client, storage).start(TEST_WORLD, () -> fail("Minecraft 取消了测试世界加载。", "检查地图是否损坏后再继续。"));
                return;
            }
            if (openingCreateScreen) return;
            openingCreateScreen = true;
            phase = "preparing_world";
            CreateWorldScreen.show(client, parent);
        } catch (Exception error) {
            fail("无法打开 Minecraft 世界列表：" + message(error), "检查独立游戏目录中的 saves 文件夹是否可读写。");
        }
    }

    private static void configureAndCreate(CreateWorldScreen screen) {
        createScreenTicks++;
        WorldCreator creator = screen.getWorldCreator();
        try {
            creator.setWorldName(TEST_WORLD);
            creator.setSeed(string(mapProfile.getOrDefault("seed", "0")));
            creator.setCheatsEnabled(bool(profile.get("allowCommands"), true));
            String selectedMode = string(profile.getOrDefault("gameMode", "creative")).toUpperCase(java.util.Locale.ROOT);
            creator.setGameMode("CREATIVE".equals(selectedMode) ? WorldCreator.Mode.CREATIVE : WorldCreator.Mode.SURVIVAL);
            creator.setDifficulty(Difficulty.valueOf(string(profile.getOrDefault("difficulty", "peaceful")).toUpperCase(java.util.Locale.ROOT)));
            String terrain = string(mapProfile.getOrDefault("terrain", "flat"));
            Optional<WorldCreator.WorldType> selected = java.util.stream.Stream.concat(creator.getNormalWorldTypes().stream(), creator.getExtendedWorldTypes().stream())
                    .filter(value -> value.preset() != null && value.preset().getKey().map(key -> ("minecraft:" + terrain).equals(key.getValue().toString())).orElse(false))
                    .findFirst();
            if (selected.isEmpty()) {
                fail("Minecraft 没有提供所选地图地形：" + terrain, "选择默认平地或普通地形后再启动。");
                return;
            }
            creator.setWorldType(selected.get());
            for (var child : screen.children()) {
                if (!(child instanceof ButtonWidget button) || button.getMessage() == null) continue;
                if (!(button.getMessage().getContent() instanceof TranslatableTextContent text) || !"selectWorld.create".equals(text.getKey())) continue;
                if (!button.active || !button.visible) {
                    fail("创建测试地图按钮当前不可用。", "检查游戏日志和世界创建配置。");
                    return;
                }
                phase = "creating_world";
                loadingWorld = true;
                openingCreateScreen = false;
                button.onClick(button.getX() + button.getWidth() / 2.0, button.getY() + button.getHeight() / 2.0);
                return;
            }
            if (createScreenTicks > 4) fail("世界创建页面没有找到稳定标识为 selectWorld.create 的按钮。", "保留当前界面和日志；请检查该 Minecraft 版本的创建页面变化。");
        } catch (Exception error) {
            fail("应用测试世界配置失败：" + message(error), "检查 Minecraft 版本和测试配置，再在当前会话重试。");
        }
    }

    private static Map<String, Object> screenSnapshot() {
        try { return GameQueries.screen(); }
        catch (Exception ignored) { return Map.of("ok", false, "kind", "unknown"); }
    }

    /** The source save is already a session-owned copy created by Core. */
    private static void configureCopiedWorld(Path worldDirectory) throws IOException {
        Path levelDat = worldDirectory.resolve("level.dat");
        NbtCompound root = NbtIo.readCompressed(levelDat, NbtSizeTracker.ofUnlimitedBytes());
        NbtCompound data = root.getCompound("Data");
        if (data.isEmpty()) throw new IOException("level.dat has no Data compound");
        String selectedMode = string(profile.getOrDefault("gameMode", "creative")).toUpperCase(java.util.Locale.ROOT);
        int mode = switch (selectedMode) { case "CREATIVE" -> 1; case "ADVENTURE" -> 2; default -> 0; };
        String selectedDifficulty = string(profile.getOrDefault("difficulty", "peaceful")).toUpperCase(java.util.Locale.ROOT);
        int difficulty = switch (selectedDifficulty) { case "EASY" -> 1; case "NORMAL" -> 2; case "HARD" -> 3; default -> 0; };
        data.putInt("GameType", mode);
        data.putByte("Difficulty", (byte) difficulty);
        data.putBoolean("allowCommands", bool(profile.get("allowCommands"), true));
        root.put("Data", data);
        NbtIo.writeCompressed(root, levelDat);
    }

    private static void applyWorldProfile(MinecraftServer server, ClientPlayerEntity clientPlayer) {
        Difficulty difficulty = Difficulty.valueOf(string(profile.getOrDefault("difficulty", "peaceful")).toUpperCase(java.util.Locale.ROOT));
        GameMode gameMode = GameMode.valueOf(string(profile.getOrDefault("gameMode", "creative")).toUpperCase(java.util.Locale.ROOT));
        java.util.UUID playerUuid = clientPlayer.getUuid();
        server.execute(() -> {
            server.getSaveProperties().setDifficulty(difficulty);
            server.setDifficulty(difficulty, true);
            server.getSaveProperties().setGameMode(gameMode);
            var serverPlayer = server.getPlayerManager().getPlayer(playerUuid);
            if (serverPlayer != null) serverPlayer.changeGameMode(gameMode);
        });
    }

    private static Path worldRoot(MinecraftServer server) {
        Path levelDat = server.getSavePath(WorldSavePath.LEVEL_DAT);
        return levelDat == null ? null : levelDat.getParent();
    }

    private static boolean isLoadingScreen(Screen screen) {
        if (screen == null) return false;
        String simpleName = screen.getClass().getSimpleName();
        if (simpleName.contains("Loading") || simpleName.contains("Progress") || simpleName.equals("DownloadingTerrainScreen")) return true;
        // Minecraft 1.21.4 uses a buttonless MessageScreen while its initial resources finish loading.
        // Wait on this native screen type instead of treating its localized message as an error or selector.
        return screen instanceof MessageScreen && screen.children().stream().noneMatch(ButtonWidget.class::isInstance);
    }

    private static Map<String, Object> readMarker(Path path) {
        try {
            Map<String, Object> value = GSON.fromJson(Files.readString(path, StandardCharsets.UTF_8), Map.class);
            return value == null ? Map.of() : value;
        }
        catch (Exception ignored) { return Map.of(); }
    }

    private static Map<String, Object> error(String code, String reason, String blockedPhase, String recovery, Map<String, Object> screen) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", false); out.put("code", code); out.put("error", reason); out.put("phase", blockedPhase);
        out.put("blockedReason", reason); out.put("recoveryAction", recovery); out.put("screen", screen);
        return out;
    }

    private static void fail(String reason, String recovery) {
        failed = true; ready = false; phase = "failed"; blockedReason = reason; recoveryAction = recovery;
        ModCraftingObserverClient.LOGGER.warn("Test world preparation failed at {}: {}", phase, reason);
    }

    private static void reset() {
        phase = "idle"; blockedReason = null; recoveryAction = null; onboardingAttempts = 0; createScreenTicks = 0;
        openingCreateScreen = false; loadingWorld = false; ready = false; failed = false;
        lastConfirmedScreen = null;
        mapProfile = Map.of();
    }

    private static String string(Object value) { return value == null ? "" : String.valueOf(value); }
    private static boolean bool(Object value, boolean fallback) { return value instanceof Boolean b ? b : fallback; }
    private static String message(Throwable error) { return error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage(); }
}
