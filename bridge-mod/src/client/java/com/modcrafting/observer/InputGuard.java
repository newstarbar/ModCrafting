package com.modcrafting.observer;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.GameMenuScreen;
import org.lwjgl.glfw.GLFW;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * In-process control guard for AI self-test.
 *
 * <p>Three modes drive both the native-input mixins and the HUD:
 * <ul>
 *   <li>{@code ai}: the AI controls the client. Human keyboard/mouse/scroll/char
 *       input is blocked, cursor capture is blocked, and a prominent banner is
 *       shown so the window can never be mistaken for normal play.</li>
 *   <li>{@code manual}: the user took over. Human input works normally and the
 *       AI write paths are refused by the bridge and by Core.</li>
 *   <li>{@code off}: not an automated test client. An AI write endpoint never
 *       runs in this state: it re-activates {@code ai} first via
 *       {@link #ensureAiControl()}, so the AI can never drive the game without
 *       the banner and without human input being blocked.</li>
 * </ul>
 */
public final class InputGuard {
    public enum Mode { OFF, AI, MANUAL }

    private static volatile Mode mode = Mode.OFF;
    private static volatile long since;

    private InputGuard() {}

    public static void register() {
        ModCraftingObserverClient.LOGGER.info("InputGuard registered");
    }

    public static boolean isActive() {
        return mode != Mode.OFF;
    }

    public static boolean isLocked() {
        return mode == Mode.AI;
    }

    public static boolean isManual() {
        return mode == Mode.MANUAL;
    }

    public static Mode getMode() {
        return mode;
    }

    public static synchronized void setMode(Mode next) {
        if (next == null || next == mode) return;
        Mode previous = mode;
        mode = next;
        since = System.currentTimeMillis();
        MinecraftClient client = MinecraftClient.getInstance();
        if (client != null) {
            // Entering AI control must resume the integrated server; the pause
            // menu is the only screen that stops it, so close only that. This
            // also covers an {@code off -> ai} switch, which happens when an AI
            // write auto-activates a guard that was left off.
            if (next == Mode.AI && client.currentScreen instanceof GameMenuScreen) {
                client.setScreen(null);
            }
            if (next != Mode.AI && client.mouse != null && client.mouse.isCursorLocked()) {
                client.mouse.unlockCursor();
            }
            try {
                client.updateWindowTitle();
            } catch (Exception ignored) {
                // The window may not exist yet during very early startup.
            }
        }
        ModCraftingObserverClient.LOGGER.info("InputGuard mode -> {} (previous {})", next, previous);
    }

    /**
     * Gate every AI write path (input, chat, commands, player state, reload)
     * before it touches the game.
     *
     * <p>The guard must be in {@code ai} mode while the AI drives: only then is
     * human keyboard/mouse input blocked and the banner shown. A client left
     * {@code off} (startup race, silently failed activation, or an explicit
     * off) is moved back into {@code ai} instead of accepting unprotected
     * writes. Manual takeover is authoritative and is never overridden.</p>
     *
     * <p>Must be called on the client thread: switching to {@code ai} may close
     * the pause menu.</p>
     *
     * @return true when the caller may proceed; false only in manual mode.
     */
    public static synchronized boolean ensureAiControl() {
        if (mode == Mode.MANUAL) return false;
        if (mode != Mode.AI) setMode(Mode.AI);
        return true;
    }

    /** @return true when the guard is now in manual mode. */
    public static boolean toggleManual() {
        Mode next = mode == Mode.AI ? Mode.MANUAL : mode == Mode.MANUAL ? Mode.AI : Mode.OFF;
        setMode(next);
        return next == Mode.MANUAL;
    }

    public static String windowTitleSuffix() {
        return switch (mode) {
            case AI -> " · AI 控制中";
            case MANUAL -> " · 手动接管";
            default -> "";
        };
    }

    public static Map<String, Object> snapshot() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("mode", mode.name().toLowerCase(Locale.ROOT));
        out.put("active", isActive());
        out.put("locked", isLocked());
        out.put("since", since);
        out.put("ready", GamePreparation.isReady());
        out.put("lastAction", AiActivity.snapshot());
        MinecraftClient client = MinecraftClient.getInstance();
        Map<String, Object> window = new LinkedHashMap<>();
        window.put("focused", client != null && client.getWindow() != null && client.isWindowFocused());
        out.put("window", window);
        return out;
    }

    public static Map<String, Object> apply(Map<String, Object> body) {
        Object rawMode = body.get("mode");
        if (rawMode != null) {
            Mode parsed = parseMode(String.valueOf(rawMode));
            if (parsed == null) return badRequest("mode 必须是 ai、manual 或 off");
            setMode(parsed);
            return snapshot();
        }
        // Legacy {active,locked}: active=true defaults to locked, as before.
        boolean hadActive = body.containsKey("active");
        boolean hadLocked = body.containsKey("locked");
        if (hadActive && !asBool(body.get("active"))) {
            setMode(Mode.OFF);
        } else if (hadActive && hadLocked) {
            setMode(asBool(body.get("locked")) ? Mode.AI : Mode.MANUAL);
        } else if (hadActive || (hadLocked && asBool(body.get("locked")))) {
            setMode(Mode.AI);
        } else if (hadLocked) {
            setMode(Mode.MANUAL);
        }
        return snapshot();
    }

    /**
     * F9 is intercepted raw by {@code KeyboardMixin} before this check; it stays
     * unblocked here as well so the takeover key can never be swallowed.
     */
    public static boolean shouldBlockKey(int key) {
        if (!isLocked()) return false;
        return key != GLFW.GLFW_KEY_F9;
    }

    private static Mode parseMode(String value) {
        return switch (value.trim().toLowerCase(Locale.ROOT)) {
            case "ai" -> Mode.AI;
            case "manual" -> Mode.MANUAL;
            case "off" -> Mode.OFF;
            default -> null;
        };
    }

    private static Map<String, Object> badRequest(String message) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", false);
        out.put("code", "BAD_REQUEST");
        out.put("error", message);
        return out;
    }

    private static boolean asBool(Object value) {
        if (value instanceof Boolean b) return b;
        if (value instanceof Number n) return n.intValue() != 0;
        if (value == null) return false;
        return Boolean.parseBoolean(String.valueOf(value));
    }
}
