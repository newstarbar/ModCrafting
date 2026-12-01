package com.modcrafting.observer;

import java.util.LinkedHashMap;
import java.util.Map;

/** Last successful AI action, surfaced in the HUD banner and status endpoint. */
public final class AiActivity {
    private static final int MAX_LABEL = 48;
    private static volatile String label;
    private static volatile long at;

    private AiActivity() {}

    public static void record(String value) {
        if (value == null) return;
        String text = value.trim();
        if (text.isEmpty()) return;
        if (text.length() > MAX_LABEL) text = text.substring(0, MAX_LABEL) + "…";
        label = text;
        at = System.currentTimeMillis();
    }

    public static Map<String, Object> snapshot() {
        String value = label;
        if (value == null) return null;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("label", value);
        out.put("at", at);
        return out;
    }
}
