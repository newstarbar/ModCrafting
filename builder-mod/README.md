# ModCrafting Builder

Server-side Fabric 1.21.4 companion mod for the ModCrafting building studio.

It registers a data-driven void dimension (`modcrafting_builder:studio`), a small command set, and a loopback HTTP API used by the ModCrafting plugin. The dimension contains only the active build; the player edits it in vanilla creative mode and commits the result back to the plugin.

## Build

Requires JDK 21 and the repository Gradle wrapper:

```powershell
cd builder-mod
.\gradlew.bat build --no-daemon
```

The runtime jar is `build/libs/modcrafting-builder-0.1.0.jar`.

## Commands

```
/modcrafting studio open <buildId> [force]
/modcrafting studio open <buildId> blank <x> <y> <z>
/modcrafting studio commit [buildId]
/modcrafting studio apply <buildId> <pos> [force]
/modcrafting studio undo
/modcrafting studio exit
/modcrafting studio teleport
/modcrafting studio clear [buildId] [force]
/modcrafting studio status
```

Commands require permission level 2. In singleplayer the integrated server loads the mod automatically; on a dedicated server install it on the server only. A vanilla client can join and use the dimension because the dimension is data-driven.

`open` and `apply` prefer the latest commit in `outbox/<buildId>` when its `manifest.json` exists and its `createdAt` is not older than the imported `inbox/<buildId>` structure; a newer import therefore survives an older commit, and a structure-only outbox left by an interrupted commit is ignored. The HTTP API accepts `"source": "inbox"` to force the imported structure; omitting `source` keeps the inbox behavior for older clients.

`open <buildId> blank <x> <y> <z>` starts an empty plot of that size (1–192 per axis, volume ≤ 4,000,000) so a build can start from nothing instead of requiring an existing structure file. The HTTP API takes `"blank": true` with `"x"/"y"/"z"`; the result reports `"source": "blank"`. A blank plot still needs a `commit` before `apply` can use it.

## Boundaries

- Commit writes compressed vanilla structure NBT to `<gameDir>/modcrafting-studio/outbox/<buildId>`; `.schem` export is not implemented. Copying the committed NBT back into a project is the host Agent's job.
- `apply` writes to the player's current world and only rejects the studio dimension itself. The ModCrafting plugin normally calls it from a session-owned test world, but the builder mod does not enforce that.
- One active studio plot at a time. Opening another build clears the previous plot after a dirty check.
- Entities are not copied; block entities are preserved through the structure NBT.
- HTTP binds to `127.0.0.1` with a random bearer token and is intended for the local ModCrafting plugin.
