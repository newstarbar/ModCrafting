package com.modcrafting.builder;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Picks the structure file for a studio open/apply operation. */
final class StudioSource {
    enum Mode { INBOX, LATEST }

    record Selection(Path file, String source) {}

    /** Manifest files are written by this mod and by the plugin; only createdAt is needed here. */
    private static final Pattern CREATED_AT = Pattern.compile("\"createdAt\"\\s*:\\s*\"([^\"]+)\"");

    private StudioSource() {}

    static Mode parse(String raw) {
        return "latest".equals(raw) ? Mode.LATEST : Mode.INBOX;
    }

    /**
     * LATEST uses a real commit (structure plus manifest) only when it is not older than
     * the imported inbox. A newer import therefore survives an older commit, and a
     * structure-only outbox left by an interrupted commit is ignored.
     */
    static Selection select(Path inboxFile, Path outboxFile, Mode mode) {
        if (mode == Mode.LATEST && isRegularFile(outboxFile) && isRegularFile(manifest(outboxFile)) && !isOlder(outboxFile, inboxFile)) {
            return new Selection(outboxFile, "outbox");
        }
        return new Selection(inboxFile, "inbox");
    }

    private static boolean isOlder(Path outboxFile, Path inboxFile) {
        if (!isRegularFile(inboxFile)) return false;
        return timestamp(outboxFile) < timestamp(inboxFile);
    }

    private static long timestamp(Path structureFile) {
        Long created = createdAt(structureFile);
        if (created != null) return created;
        try {
            return Files.getLastModifiedTime(structureFile, LinkOption.NOFOLLOW_LINKS).toMillis();
        } catch (IOException error) {
            return 0L;
        }
    }

    private static Long createdAt(Path structureFile) {
        Path manifest = manifest(structureFile);
        if (!isRegularFile(manifest)) return null;
        try {
            Matcher matcher = CREATED_AT.matcher(Files.readString(manifest, StandardCharsets.UTF_8));
            if (!matcher.find()) return null;
            return Instant.parse(matcher.group(1)).toEpochMilli();
        } catch (IOException | DateTimeParseException error) {
            return null;
        }
    }

    private static Path manifest(Path structureFile) {
        Path parent = structureFile.getParent();
        return parent == null ? null : parent.resolve("manifest.json");
    }

    private static boolean isRegularFile(Path file) {
        return file != null && Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS);
    }
}
