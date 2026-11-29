package com.modcrafting.builder;

import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;

/** Picks the structure file for a studio open/apply operation. */
final class StudioSource {
    enum Mode { INBOX, LATEST }

    record Selection(Path file, String source) {}

    private StudioSource() {}

    static Mode parse(String raw) {
        return "latest".equals(raw) ? Mode.LATEST : Mode.INBOX;
    }

    static Selection select(Path inboxFile, Path outboxFile, Mode mode) {
        if (mode == Mode.LATEST && isRegularFile(outboxFile)) return new Selection(outboxFile, "outbox");
        return new Selection(inboxFile, "inbox");
    }

    private static boolean isRegularFile(Path file) {
        return file != null && Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS);
    }
}
