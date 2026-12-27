package com.modcrafting.observer;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.client.gui.widget.TextFieldWidget;
import net.minecraft.client.option.KeyBinding;
import net.minecraft.client.util.InputUtil;
import net.minecraft.registry.Registries;
import org.lwjgl.glfw.GLFW;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public final class InputActions {
    private static final ScheduledExecutorService RELEASE_SCHEDULER = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "modcrafting-observer-input");
        t.setDaemon(true);
        return t;
    });

    /** 最近一次 Agent 点击 GUI 控件的高亮信息（供 InputGuardHud 渲染柔和高亮边框）。
     *  仅 click_at/click_widget 设置；世界内操控（preset/mouseClick/mouseMove）不设置。 */
    private static volatile ClickHighlight lastClickHighlight;

    /** 点击高亮信息（不可变）。500ms 后过期自动消失。 */
    public static final class ClickHighlight {
        public final double x, y, width, height;
        public final long expireAt;
        public ClickHighlight(double x, double y, double w, double h, long expireAt) {
            this.x = x; this.y = y;
            this.width = w; this.height = h;
            this.expireAt = expireAt;
        }
        public boolean isExpired() {
            return System.currentTimeMillis() > expireAt;
        }
    }

    public static ClickHighlight getLastClickHighlight() {
        return lastClickHighlight;
    }

    private InputActions() {}

    public static Map<String, Object> handle(Map<String, Object> body) {
        String action = str(body.get("action")).toLowerCase(Locale.ROOT);
        if (action.isEmpty()) {
            return error("BAD_REQUEST", "缺少 action");
        }
        // Backstop: no AI input may reach the game without AI control. That
        // covers manual takeover (refuse) and a guard left off — including GUI
        // actions such as inventory/container clicks — which is re-activated
        // here instead of opening a screen for a player whose input is not
        // blocked and who sees no banner.
        if (!InputGuard.ensureAiControl()) {
            return error("MANUAL_TAKEOVER_ACTIVE", "用户已手动接管游戏控制");
        }
        // Convenience: mouse_click with x/y → GUI click_at
        if ("mouse_click".equals(action) && body.get("x") != null && body.get("y") != null) {
            Map<String, Object> result = clickAt(body);
            record(result, describe("click_at", body, result));
            return result;
        }
        // press_key was used by older Agent prompts; keep it as a readable alias.
        if ("press_key".equals(action)) action = "key_press";
        Map<String, Object> result = switch (action) {
            case "key_down", "key_up", "key_press" -> keyAction(action, body);
            case "mouse_click" -> mouseClick(body);
            case "mouse_move" -> mouseMove(body);
            case "scroll" -> scroll(body);
            case "click_at" -> clickAt(body);
            case "click_widget" -> clickWidget(body);
            case "click_slot" -> clickSlot(body);
			case "set_text" -> setText(body);
            case "forward", "back", "left", "right", "jump", "sneak", "sprint",
                 "use", "attack", "inventory", "drop", "swap_hands" -> preset(action, body);
            default -> error("BAD_REQUEST", "未知 action: " + action + "。支持 key_down/key_up/key_press、mouse_click/mouse_move/scroll、click_at/click_widget/click_slot、set_text、forward/back/left/right/jump/sneak/sprint/use/attack/inventory/drop/swap_hands。");
        };
        record(result, describe(action, body, result));
        return result;
    }

    private static void record(Map<String, Object> result, String label) {
        if (!Boolean.FALSE.equals(result.get("ok"))) {
            AiActivity.record(label);
        }
    }

    /** Human-readable last-action label for the HUD banner and status endpoint. */
    private static String describe(String action, Map<String, Object> body, Map<String, Object> result) {
        return switch (action) {
            case "key_down", "key_up", "key_press" -> "按键 " + str(body.get("key"));
            case "mouse_click" -> "世界内" + ("right".equalsIgnoreCase(str(body.get("button"))) ? "右键" : "左键");
            case "mouse_move" -> "转动视角";
            case "scroll" -> "滚动滚轮";
            case "click_at" -> "点击坐标 " + str(body.get("x")) + "," + str(body.get("y"));
            case "click_widget" -> "点击控件 " + stringOr(result.get("message"), result.get("index"));
            case "click_slot" -> "点击槽位 " + stringOr(result.get("slot"), "");
            case "set_text" -> "输入文本 " + str(body.get("text"));
            case "forward" -> "向前移动";
            case "back" -> "向后移动";
            case "left" -> "向左移动";
            case "right" -> "向右移动";
            case "jump" -> "跳跃";
            case "sneak" -> "潜行";
            case "sprint" -> "疾跑";
            case "use" -> "使用/放置";
            case "attack" -> "攻击";
            case "inventory" -> "打开背包/容器界面";
            case "drop" -> "丢弃物品";
            case "swap_hands" -> "交换副手";
            default -> "预置动作 " + action;
        };
    }

    private static String stringOr(Object primary, Object fallback) {
        if (primary != null && !String.valueOf(primary).isBlank()) return String.valueOf(primary);
        return fallback == null ? "" : String.valueOf(fallback);
    }

    private static Map<String, Object> clickAt(Map<String, Object> body) {
        MinecraftClient client = MinecraftClient.getInstance();
        Screen screen = client.currentScreen;
        if (screen == null) {
            return error("NO_SCREEN", "当前没有打开的 GUI，无法点击按钮。先打开界面或按键（如 F6）。");
        }
        if (!body.containsKey("x") || !body.containsKey("y")) {
            return error("BAD_REQUEST", "click_at 需要缩放 GUI 坐标 x/y（可用 /v1/widgets 查询）");
        }
        double x = doubleVal(body.get("x"), 0);
        double y = doubleVal(body.get("y"), 0);
        int mouseButton = mouseButtonCode(str(body.get("button")));
        boolean pressed = screen.mouseClicked(x, y, mouseButton);
        screen.mouseReleased(x, y, mouseButton);
        // 记录点击高亮：使用点击坐标周围 20x20 的区域作为默认边界
        lastClickHighlight = new ClickHighlight(x - 10, y - 10, 20, 20, System.currentTimeMillis() + 500);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("action", "click_at");
        out.put("x", x);
        out.put("y", y);
        out.put("button", mouseButton);
        out.put("handled", pressed);
        out.put("screenAfter", client.currentScreen != null ? client.currentScreen.getClass().getSimpleName() : null);
        return out;
    }

    private static Map<String, Object> clickWidget(Map<String, Object> body) {
        MinecraftClient client = MinecraftClient.getInstance();
        Screen screen = client.currentScreen;
        if (screen == null) {
            return error("NO_SCREEN", "当前没有打开的 GUI");
        }
        ClickableWidget target = null;
        int matchedIndex = -1;
        int index = body.get("index") != null ? intVal(body.get("index"), -1) : -1;
        String label = str(body.get("label"));
        if (label.isEmpty()) label = str(body.get("message"));
        int i = 0;
        for (var element : screen.children()) {
            if (!(element instanceof ClickableWidget widget)) continue;
            boolean match = false;
            if (index >= 0 && i == index) match = true;
            if (!label.isEmpty()) {
                String msg = widget.getMessage() != null ? widget.getMessage().getString() : "";
                if (msg.toLowerCase(Locale.ROOT).contains(label.toLowerCase(Locale.ROOT))) {
                    match = true;
                }
            }
            if (match) {
                target = widget;
                matchedIndex = i;
                break;
            }
            i++;
        }
        if (target == null) {
            return error("NOT_FOUND", "未找到匹配控件（请先 GET /v1/widgets，用 index 或 label）");
        }
        if (!target.visible || !target.active) {
            return error("INACTIVE", "控件不可见或未激活: index=" + matchedIndex);
        }
        double x = target.getX() + target.getWidth() / 2.0;
        double y = target.getY() + target.getHeight() / 2.0;
        Map<String, Object> clickBody = new LinkedHashMap<>(body);
        clickBody.put("x", x);
        clickBody.put("y", y);
        Map<String, Object> result = clickAt(clickBody);
        // 用控件实际边界覆盖默认的 20x20 高亮，更精确地标识被点击的按钮
        lastClickHighlight = new ClickHighlight(
            target.getX(), target.getY(),
            target.getWidth(), target.getHeight(),
            System.currentTimeMillis() + 500
        );
        result.put("action", "click_widget");
        result.put("index", matchedIndex);
        result.put("message", target.getMessage() != null ? target.getMessage().getString() : "");
        return result;
    }

    /**
     * Deterministic slot click for container automation (crafting grids, result slots, inventory).
     * body: { slot: int, button?: 0|1|2 (default 0=left), shift?: bool }
     */
    private static Map<String, Object> clickSlot(Map<String, Object> body) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null) {
            return error("NOT_IN_WORLD", "玩家尚未进入世界");
        }
        int slot = intVal(body.get("slot"), -1);
        if (slot < 0) {
            return error("BAD_REQUEST", "click_slot 需要整数 slot（≥ 0）");
        }
        int button = intVal(body.get("button"), 0);
        boolean shift = boolVal(body.get("shift"));
        // Use the client's InteractionManager to click the slot through the open screen handler
        try {
            if (client.interactionManager == null) {
                return error("NO_SCREEN", "当前没有打开的容器界面，无法点击槽位");
            }
            // Verify there's an open container screen with the requested slot
            Screen screen = client.currentScreen;
            if (!(screen instanceof net.minecraft.client.gui.screen.ingame.HandledScreen<?> containerScreen)) {
                return error("NO_CONTAINER_SCREEN", "click_slot 需要打开一个容器界面（如合成台、背包）；当前界面：" + (screen != null ? screen.getClass().getSimpleName() : "null"));
            }
            var handler = containerScreen.getScreenHandler();
            if (handler == null || slot >= handler.slots.size()) {
                return error("BAD_REQUEST", "slot " + slot + " 超出当前容器范围（最大 " + (handler != null ? handler.slots.size() : 0) + "）");
            }
            var targetSlot = handler.slots.get(slot);
            // Use the network interaction manager to click the slot at screen level
            // This works for both crafting result slots and inventory slots
            client.interactionManager.clickSlot(
                handler.syncId,
                slot,
                button,
                shift ? net.minecraft.screen.slot.SlotActionType.QUICK_MOVE : net.minecraft.screen.slot.SlotActionType.PICKUP,
                client.player
            );
            return Map.of(
                "ok", true,
                "action", "click_slot",
                "slot", slot,
                "button", button,
                "shift", shift,
                "handlerSyncId", handler.syncId,
                "slotItem", targetSlot.getStack().isEmpty() ? null : Registries.ITEM.getId(targetSlot.getStack().getItem()).toString(),
                "screenAfter", screen.getClass().getSimpleName()
            );
        } catch (Exception e) {
            String detail = e.getMessage();
            if (detail == null || detail.isBlank()) detail = e.getClass().getSimpleName();
            return error("CLICK_FAILED", "click_slot 失败: " + detail + "；请先用 minecraft_widgets 检查容器界面和槽位。");
        }
    }

    /** Set a visible text field deterministically (used to name the dedicated test world). */
    private static Map<String, Object> setText(Map<String, Object> body) {
        MinecraftClient client = MinecraftClient.getInstance();
        Screen screen = client.currentScreen;
        String text = str(body.get("text"));
        if (screen == null) return error("NO_SCREEN", "当前没有 GUI，无法设置文本");
        if (text.isEmpty()) return error("BAD_REQUEST", "set_text 需要 text");
        for (var element : screen.children()) {
            if (element instanceof TextFieldWidget field) {
                field.setText(text);
                return Map.of("ok", true, "action", "set_text", "text", text, "screenAfter", screen.getClass().getSimpleName());
            }
        }
        return error("NOT_FOUND", "当前屏幕没有可编辑文本框");
    }

    private static int mouseButtonCode(String button) {
        return switch (button.toLowerCase(Locale.ROOT)) {
            case "right" -> 1;
            case "middle" -> 2;
            default -> 0;
        };
    }

    private static Map<String, Object> preset(String action, Map<String, Object> body) {
        MinecraftClient client = MinecraftClient.getInstance();
        KeyBinding binding = switch (action) {
            case "forward" -> client.options.forwardKey;
            case "back" -> client.options.backKey;
            case "left" -> client.options.leftKey;
            case "right" -> client.options.rightKey;
            case "jump" -> client.options.jumpKey;
            case "sneak" -> client.options.sneakKey;
            case "sprint" -> client.options.sprintKey;
            case "use" -> client.options.useKey;
            case "attack" -> client.options.attackKey;
            case "inventory" -> client.options.inventoryKey;
            case "drop" -> client.options.dropKey;
            case "swap_hands" -> client.options.swapHandsKey;
            default -> null;
        };
        if (binding == null) {
            return error("BAD_REQUEST", "不支持的预置动作: " + action);
        }
        int duration = intVal(body.get("durationMs"), 120);
        pressBindingAsync(binding, Math.max(16, Math.min(duration, 5000)));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("action", action);
        out.put("durationMs", duration);
        return out;
    }

    private static Map<String, Object> keyAction(String action, Map<String, Object> body) {
        String keyName = str(body.get("key"));
        if (keyName.isEmpty()) {
            return error("BAD_REQUEST", "缺少 key");
        }
        InputUtil.Key key = resolveKey(keyName);
        if (key == null) {
            return error("BAD_REQUEST", "无法解析按键: " + keyName);
        }
        MinecraftClient client = MinecraftClient.getInstance();
        Screen screen = client != null ? client.currentScreen : null;
        boolean guiHandled = false;
        if ("key_up".equals(action)) {
            KeyBinding.setKeyPressed(key, false);
            if (screen != null && key.getCategory() == InputUtil.Type.KEYSYM) {
                guiHandled = screen.keyReleased(key.getCode(), 0, 0);
            }
        } else if ("key_down".equals(action)) {
            KeyBinding.setKeyPressed(key, true);
            KeyBinding.onKeyPressed(key);
            if (screen != null && key.getCategory() == InputUtil.Type.KEYSYM) {
                guiHandled = screen.keyPressed(key.getCode(), 0, 0);
            }
        } else {
            int duration = intVal(body.get("durationMs"), 80);
            KeyBinding.setKeyPressed(key, true);
            KeyBinding.onKeyPressed(key);
            if (screen != null && key.getCategory() == InputUtil.Type.KEYSYM) {
                guiHandled = screen.keyPressed(key.getCode(), 0, 0);
                final int keyCode = key.getCode();
                RELEASE_SCHEDULER.schedule(() -> {
                    MinecraftClient c = MinecraftClient.getInstance();
                    if (c != null) {
                        c.execute(() -> {
                            KeyBinding.setKeyPressed(key, false);
                            if (c.currentScreen != null) {
                                c.currentScreen.keyReleased(keyCode, 0, 0);
                            }
                        });
                    }
                }, Math.max(16, Math.min(duration, 2000)), TimeUnit.MILLISECONDS);
            } else {
                scheduleRelease(key, Math.max(16, Math.min(duration, 2000)));
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("action", action);
        out.put("key", keyName);
        if (screen != null) {
            out.put("gui", true);
            out.put("handled", guiHandled);
            out.put("screenAfter", client.currentScreen != null ? client.currentScreen.getClass().getSimpleName() : null);
        }
        return out;
    }

    private static Map<String, Object> mouseClick(Map<String, Object> body) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.currentScreen != null) {
            return error(
                    "BAD_REQUEST",
                    "当前有 GUI 打开。请用 action=click_at（x/y）或 click_widget（index/label）点击按钮；"
                            + "或先 GET /v1/widgets 查看控件列表。"
            );
        }
        String button = str(body.get("button")).toLowerCase(Locale.ROOT);
        if (button.isEmpty()) button = "left";
        KeyBinding binding = switch (button) {
            case "right" -> client.options.useKey;
            case "middle" -> client.options.pickItemKey;
            default -> client.options.attackKey;
        };
        int duration = Math.max(10, Math.min(5_000, intVal(body.get("durationMs"), 80)));
        pressBindingAsync(binding, duration);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("action", "mouse_click");
        out.put("button", button);
        return out;
    }

    private static Map<String, Object> mouseMove(Map<String, Object> body) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null) {
            return error("NOT_IN_WORLD", "玩家尚未进入世界");
        }
        double dx = doubleVal(body.get("dx"), 0);
        double dy = doubleVal(body.get("dy"), 0);
        client.player.changeLookDirection(dx, dy);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("action", "mouse_move");
        out.put("dx", dx);
        out.put("dy", dy);
        out.put("yaw", client.player.getYaw());
        out.put("pitch", client.player.getPitch());
        return out;
    }

    private static Map<String, Object> scroll(Map<String, Object> body) {
        MinecraftClient client = MinecraftClient.getInstance();
        Screen screen = client.currentScreen;
        if (screen != null) {
            double x = body.containsKey("x") ? doubleVal(body.get("x"), screen.width / 2.0) : screen.width / 2.0;
            double y = body.containsKey("y") ? doubleVal(body.get("y"), screen.height / 2.0) : screen.height / 2.0;
            double amount = doubleVal(body.get("delta"), 1);
            boolean handled = screen.mouseScrolled(x, y, 0, amount);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            out.put("action", "scroll");
            out.put("gui", true);
            out.put("handled", handled);
            return out;
        }
        if (client.player == null) {
            return error("NOT_IN_WORLD", "玩家尚未进入世界");
        }
        int delta = intVal(body.get("delta"), 1);
        int slot = client.player.getInventory().selectedSlot - Integer.signum(delta);
        while (slot < 0) slot += 9;
        slot %= 9;
        client.player.getInventory().selectedSlot = slot;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("action", "scroll");
        out.put("selectedSlot", slot);
        return out;
    }

    private static void pressBindingAsync(KeyBinding binding, int durationMs) {
        InputUtil.Key key = resolveBoundKey(binding);
        KeyBinding.setKeyPressed(key, true);
        KeyBinding.onKeyPressed(key);
        scheduleRelease(key, durationMs);
    }

    private static void scheduleRelease(InputUtil.Key key, int durationMs) {
        RELEASE_SCHEDULER.schedule(() -> {
            MinecraftClient client = MinecraftClient.getInstance();
            if (client != null) {
                client.execute(() -> KeyBinding.setKeyPressed(key, false));
            }
        }, durationMs, TimeUnit.MILLISECONDS);
    }

    private static InputUtil.Key resolveBoundKey(KeyBinding binding) {
        try {
            return InputUtil.fromTranslationKey(binding.getBoundKeyTranslationKey());
        } catch (Exception e) {
            return binding.getDefaultKey();
        }
    }

    private static InputUtil.Key resolveKey(String name) {
        String n = name.trim().toLowerCase(Locale.ROOT);
        if (n.matches("^\\d+(?:\\.0+)?$")) {
            try {
                int code = (int) Double.parseDouble(n);
                if (code >= 0 && code <= 400) {
                    return InputUtil.Type.KEYSYM.createFromCode(code);
                }
            } catch (NumberFormatException ignored) {
                return null;
            }
        }
        if (n.matches("f([1-9]|1[0-2])")) {
            int f = Integer.parseInt(n.substring(1));
            int code = GLFW.GLFW_KEY_F1 + (f - 1);
            return InputUtil.Type.KEYSYM.createFromCode(code);
        }
        return switch (n) {
            case "w" -> InputUtil.Type.KEYSYM.createFromCode(GLFW.GLFW_KEY_W);
            case "a" -> InputUtil.Type.KEYSYM.createFromCode(GLFW.GLFW_KEY_A);
            case "s" -> InputUtil.Type.KEYSYM.createFromCode(GLFW.GLFW_KEY_S);
            case "d" -> InputUtil.Type.KEYSYM.createFromCode(GLFW.GLFW_KEY_D);
            case "space", "jump" -> InputUtil.Type.KEYSYM.createFromCode(GLFW.GLFW_KEY_SPACE);
            case "shift", "sneak" -> InputUtil.Type.KEYSYM.createFromCode(GLFW.GLFW_KEY_LEFT_SHIFT);
            case "ctrl", "control", "sprint" -> InputUtil.Type.KEYSYM.createFromCode(GLFW.GLFW_KEY_LEFT_CONTROL);
            case "e", "inventory" -> InputUtil.Type.KEYSYM.createFromCode(GLFW.GLFW_KEY_E);
            case "q", "drop" -> InputUtil.Type.KEYSYM.createFromCode(GLFW.GLFW_KEY_Q);
            case "f", "swap" -> InputUtil.Type.KEYSYM.createFromCode(GLFW.GLFW_KEY_F);
            case "escape", "esc" -> InputUtil.Type.KEYSYM.createFromCode(GLFW.GLFW_KEY_ESCAPE);
            case "enter", "return" -> InputUtil.Type.KEYSYM.createFromCode(GLFW.GLFW_KEY_ENTER);
            case "tab" -> InputUtil.Type.KEYSYM.createFromCode(GLFW.GLFW_KEY_TAB);
            default -> {
                if (n.startsWith("key.keyboard.")) {
                    yield InputUtil.fromTranslationKey(n);
                }
                try {
                    yield InputUtil.fromTranslationKey("key.keyboard." + n);
                } catch (Exception e) {
                    yield null;
                }
            }
        };
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o).trim();
    }

    private static int intVal(Object o, int def) {
        if (o instanceof Number n) return n.intValue();
        if (o instanceof String s) {
            try {
                return Integer.parseInt(s.trim());
            } catch (NumberFormatException ignored) {
                return def;
            }
        }
        return def;
    }

    private static double doubleVal(Object o, double def) {
        if (o instanceof Number n) return n.doubleValue();
        if (o instanceof String s) {
            try {
                return Double.parseDouble(s.trim());
            } catch (NumberFormatException ignored) {
                return def;
            }
        }
        return def;
    }

    private static boolean boolVal(Object o) {
        if (o instanceof Boolean b) return b;
        String s = str(o).toLowerCase(Locale.ROOT);
        return "true".equals(s) || "1".equals(s) || "yes".equals(s);
    }

    private static Map<String, Object> error(String code, String message) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", false);
        out.put("code", code);
        out.put("error", message);
        return out;
    }
}
