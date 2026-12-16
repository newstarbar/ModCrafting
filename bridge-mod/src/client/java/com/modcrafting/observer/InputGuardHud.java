package com.modcrafting.observer;

import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.rendering.v1.HudRenderCallback;
import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.text.Text;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Prominent control banner for {@link InputGuard}, drawn in-world and over
 * every screen.
 *
 * <p>The banner is the user-visible proof that the AI is really driving the
 * game. It also explains that the window may stay in the background and that
 * F9 toggles manual takeover. Nothing is drawn while the guard is off.
 */
public final class InputGuardHud {
    private static final int AI_COLOR = 0xFF4A90D9;
    private static final int MANUAL_COLOR = 0xFFFFB300;
    private static final int TEXT_COLOR = 0xFFF0F2F5;

    private InputGuardHud() {}

    public static void register() {
        HudRenderCallback.EVENT.register(InputGuardHud::renderHud);
        ScreenEvents.AFTER_INIT.register((client, screen, scaledWidth, scaledHeight) -> {
            ScreenEvents.afterRender(screen).register((scr, context, mouseX, mouseY, delta) -> {
                render(context, client);
            });
        });
        ClientTickEvents.END_CLIENT_TICK.register(InputGuardHud::tick);
        ModCraftingObserverClient.LOGGER.info("InputGuard HUD registered");
    }

    private static void renderHud(DrawContext context, RenderTickCounter tickCounter) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.currentScreen != null) return;
        render(context, client);
    }

    private static void render(DrawContext context, MinecraftClient client) {
        if (client == null || client.getWindow() == null) return;
        if (GameQueries.isCleanCaptureActive() || GamePreparation.isHudHidden()) return;
        if (InputGuard.isActive()) {
            drawControlBanner(context, client);
        }
        // The Agent click highlight fades independently of the banner.
        drawClickHighlight(context, client);
    }

    /** Top-left banner: mode, last AI action and the F9 hint. */
    private static void drawControlBanner(DrawContext context, MinecraftClient client) {
        boolean manual = InputGuard.isManual();
        int accent = manual ? MANUAL_COLOR : AI_COLOR;
        // A container screen is centered and starts near the top of the screen, so
        // the four-line banner would cover its first rows. On any screen the banner
        // collapses to one line that keeps the essential facts (mode, screen name,
        // blocked input) and still clears the top of the GUI.
        if (client.currentScreen != null) {
            Text compact = manual
                    ? Text.translatable("hud.modcrafting_observer.manual_compact")
                    : Text.translatable("hud.modcrafting_observer.ai_compact", screenName(client.currentScreen));
            drawBanner(context, client, List.of(compact), accent);
            return;
        }
        List<Text> lines = new ArrayList<>();
        lines.add(Text.translatable(manual
                ? "hud.modcrafting_observer.manual_title"
                : "hud.modcrafting_observer.ai_title"));
        if (!manual) {
            Map<String, Object> activity = AiActivity.snapshot();
            if (activity != null && activity.get("at") instanceof Number at) {
                long seconds = Math.max(0, (System.currentTimeMillis() - at.longValue()) / 1000);
                lines.add(Text.translatable(
                        "hud.modcrafting_observer.ai_last",
                        String.valueOf(activity.get("label")),
                        seconds));
            }
        }
        lines.add(Text.translatable(manual
                ? "hud.modcrafting_observer.manual_hint"
                : "hud.modcrafting_observer.ai_hint"));
        drawBanner(context, client, lines, accent);
    }

    /**
     * A screen title is not always set: the creative inventory reports an empty
     * title, which used to render "当前界面： · 玩家键鼠已屏蔽" with no name.
     */
    private static String screenName(Screen screen) {
        Text title = screen.getTitle();
        String name = title != null && !title.getString().isBlank() ? title.getString() : null;
        if (name == null && "CreativeInventoryScreen".equals(screen.getClass().getSimpleName())) {
            name = Text.translatable("screen.modcrafting_observer.creative_inventory").getString();
        }
        if (name == null) name = screen.getClass().getSimpleName();
        // Keep the one-line banner within the screen width on any GUI scale.
        return name.length() > 16 ? name.substring(0, 15) + "…" : name;
    }

    private static void drawBanner(DrawContext context, MinecraftClient client, List<Text> lines, int accent) {
        var tr = client.textRenderer;
        int pad = 8;
        int x = 8;
        int y = 8;
        int lineHeight = tr.fontHeight + 2;
        int width = 0;
        for (Text line : lines) width = Math.max(width, tr.getWidth(line));
        int boxWidth = width + pad * 2;
        int boxHeight = pad * 2 + lines.size() * lineHeight;
        context.fill(x, y, x + boxWidth, y + boxHeight, 0xA0000000);
        context.fill(x, y, x + 4, y + boxHeight, accent);
        // 1px border, drawn with fills so the banner reads on any background.
        context.fill(x, y, x + boxWidth, y + 1, accent);
        context.fill(x, y + boxHeight - 1, x + boxWidth, y + boxHeight, accent);
        context.fill(x + boxWidth - 1, y, x + boxWidth, y + boxHeight, accent);
        int textY = y + pad;
        for (int index = 0; index < lines.size(); index++) {
            context.drawTextWithShadow(tr, lines.get(index), x + pad, textY, index == 0 ? accent : TEXT_COLOR);
            textY += lineHeight;
        }
    }

    /** Soft highlight (500ms fade) for Agent GUI clicks; world actions are not highlighted. */
    private static void drawClickHighlight(DrawContext context, MinecraftClient client) {
        InputActions.ClickHighlight hl = InputActions.getLastClickHighlight();
        if (hl == null || hl.isExpired()) return;

        int border = AI_COLOR;
        int x = (int) hl.x;
        int y = (int) hl.y;
        int w = (int) hl.width;
        int h = (int) hl.height;

        context.fill(x - 1, y - 1, x + w + 1, y + 1, border);
        context.fill(x - 1, y + h - 1, x + w + 1, y + h + 1, border);
        context.fill(x - 1, y, x + 1, y + h, border);
        context.fill(x + w - 1, y, x + w + 1, y + h, border);
    }

    private static void tick(MinecraftClient client) {
        if (!InputGuard.isActive() || client == null || client.getWindow() == null) {
            return;
        }
        // Keep the cursor free while AI is controlling: the OS cursor must never
        // be captured by the test window, including while an inventory, container
        // or settings screen is open.
        if (InputGuard.isLocked() && client.mouse != null && client.mouse.isCursorLocked()) {
            client.mouse.unlockCursor();
        }
    }
}
