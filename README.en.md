# ModCrafting

[![CI](https://github.com/newstarbar/ModCrafting/actions/workflows/plugin.yml/badge.svg?branch=release)](https://github.com/newstarbar/ModCrafting/actions/workflows/plugin.yml)
[![Release](https://img.shields.io/github/v/release/newstarbar/ModCrafting?display_name=tag)](https://github.com/newstarbar/ModCrafting/releases/latest)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.15-3c873a?logo=node.js&logoColor=white)](https://nodejs.org)
[![Minecraft](https://img.shields.io/badge/minecraft-1.20.1--26.3-62b47a)](https://www.minecraft.net)
[![License](https://img.shields.io/badge/license-GPL--3.0-blue)](LICENSE)

<p align="center"><img src="plugins/modcrafting-fabric/modcrafting.png" width="340" alt="ModCrafting workbench"></p>

**Build, test and validate Minecraft mods across Fabric, NeoForge and Forge with an AI agent.**

[简体中文](README.md) | English

ModCrafting gives AI coding agents (Claude Code, Codex, Cursor, Qoder and 20+ others) **46 MCP tools** and a **local browser workbench** for Minecraft mod development across Fabric, NeoForge and Forge, with 10 target milestones from 1.20.1 to 26.3. The agent handles conversation, planning and Java code; ModCrafting handles project inspection, Minecraft data lookup, content/recipe/GUI/texture/voxel editing, Gradle builds, game preparation and validation reports.

It does **not** ship the game, a launcher, or an account system. ModCrafting is not affiliated with Mojang or Microsoft.

## Support and evidence

**30 target cells = 10 Minecraft milestones × Fabric / NeoForge / Forge.** They share the same MCP tools and workbench, but "can generate" is not the same as "verified":

| Area | Current scope |
|---|---|
| Projects & recipes | 10 milestones × 3 loaders, except NeoForge 1.20.1 (use `forge@1.20.1`) |
| Content | `item` / `block` / `food` for Fabric (except 26.x), Forge and NeoForge 1.20.2+; `tool` / `armor` / `entity` for 1.21.2+ Yarn Fabric; GUI for Yarn Fabric |
| Build evidence | 8 Fabric milestones are build-only (real Gradle compile); Forge, NeoForge and 26.x are still declared; no target is supported yet (full gameplay acceptance). Forge 26.x is also blocked by ForgeGradle 6 / Gradle 8 |
| In-game tests | `fabric@1.21.4` only (bundled Observer V2); other targets have no bundled Observer and need manual acceptance after a build |

Build-probed Fabric milestones: `1.20.1`, `1.20.4`, `1.20.6`, `1.21.1`, `1.21.4`, `1.21.5`, `1.21.8`, `1.21.11`.

> Evidence ladder: `declared` (implemented, not really compiled) → `build-only` (real compile passed, no gameplay acceptance) → `supported` (full gameplay acceptance). No target is `supported` yet.

> "Implemented but unverified" targets may still fail to build or need manual toolchain work. Check the target list and [capability table](docs/core-contracts.md) for evidence and blockers. The bundled Skills and default examples remain Fabric 1.21.4-first; for other loaders, ask the agent to call the MCP tools directly. Release assets keep the `ModCrafting-Fabric-*` prefix for install compatibility; that does not mean Fabric-only.

## Download

| You use | What to do |
|---|---|
| **Claude Code**, Codex, Cursor, Copilot | Run the one-line command below — no download needed |
| **Prefer not to use a terminal** | [Offline installer (4.8 MB)](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.10/ModCrafting-Offline-v0.2.10.zip) — unzip and double-click `install.cmd` |
| **Qoder desktop** | [Qoder plugin (1.7 MB)](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.10/ModCrafting-Qoder-Plugin-v0.2.10.zip) — import via Plugins → Upload Plugin |
| **WorkBuddy / CodeBuddy** | [Multi-host bundle (7.0 MB)](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.10/ModCrafting-Multi-Host-v0.2.10.zip) |
| **Gemini CLI, Kiro, Cline, Zed, …** | [Agent Packs (50.0 MB)](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.10/ModCrafting-Agent-Packs-v0.2.10.zip) |
| **MCP only / skills only** | [MCP (4.5 MB)](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.10/ModCrafting-MCP-v0.2.10.zip) / [Skills (57 KB)](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.10/ModCrafting-Skills-v0.2.10.zip) |
| **Verify a download** | [SHA-256 checksums](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.10/ModCrafting-SHA256SUMS-v0.2.10.txt) |

All links point to `v0.2.10`. See the [Releases page](https://github.com/newstarbar/ModCrafting/releases) for other versions.

## Quick start

Requires [Node.js 22.15+](https://nodejs.org). Give this to your agent:

```
Install ModCrafting: run npx -y modcrafting@latest install --auto --json,
restart my current host as indicated by restartHint, then run doctor --json and confirm there are no problems.
```

Or run it yourself:

```powershell
npx -y modcrafting@latest                                         # interactive guide: detect, pick, confirm
npx -y modcrafting@latest install --auto                          # detect hosts automatically
npx -y modcrafting@latest install --host cursor                   # or name a host, repeatable
npx -y modcrafting@latest update --check                          # check for a newer release
npx -y modcrafting@latest doctor --json                           # read-only health check
```

The installer writes exactly one `modcrafting-fabric` entry into your host config, backs it up as `.bak` first, and `uninstall` rolls back precisely what it wrote. Other MCP servers, model settings and chat history are untouched.

The browser workbench also checks GitHub Releases automatically: its header version pill shows newer versions, lets you review notes and update after a confirmation, then tells you which hosts to restart. It never installs silently or restarts a host. From a terminal, `npx -y modcrafting@latest update` does the same. If npm is unavailable, `npx -y github:newstarbar/ModCrafting#release ...` remains supported with identical commands.

> Behind a corporate proxy: Node's `fetch` ignores `HTTPS_PROXY`. Use the offline installer from the table above instead.

### Offline install

Unzip the offline package and double-click `install.cmd`, or hand its `PROMPT.md` to your agent.

### Confirm it worked

```powershell
npx -y modcrafting@latest doctor --json
```

`ok: true` with an empty `problems` list means success. If the host shows no tools, restart it first, then check `config.file` from the `doctor` output.

## What it does

- **Write mods** — inspect or scaffold Fabric, NeoForge and Forge projects across 10 Minecraft milestones, look up Minecraft data, wiki pages and Fabric docs, run Gradle builds and read back failures.
- **Draw things** — tune content parameters, build recipes, lay out GUI screens, paint item textures, sculpt 3D voxel models and entity appearance in a local browser workbench. Drafts are isolated per session and never written back behind your back. GUI is Yarn-mapped Fabric only, and Fabric 26.x content generation is not available yet.
- **Check the result** — for `fabric@1.21.4`, spin up a dedicated test world, run assertions in-game and get a `PASS` / `FAIL` / `INCONCLUSIVE` verdict that keeps "the environment wasn't ready" separate from "the feature is broken"; other targets need manual acceptance after a build.
- **Watch it live** — session status, project checks, build progress and test reports render inside the conversation, so you don't have to switch windows.

Unknown or externally modified Java files stay read-only. A screenshot, a successful bridge connection or a successful build is not gameplay acceptance.

## Supported hosts

The installer covers **27 named hosts plus `generic`**, driven by a single capability description across MCP / Skills / Rules / Commands / Hooks / Native. Only mechanisms confirmed by a host's official documentation are written.

See the full matrix in the [Chinese README](README.md#支持的-agent-宿主). Per-host config paths and troubleshooting: [install guide](docs/install.md) (Chinese).

## Requirements

| Dependency | Version | Purpose |
|---|---|---|
| Node.js | 22.15+ | MCP server, installer, workbench |
| pnpm | 10.34.7 | Source development only |
| JDK | 17 / 21 / 25 | Per target: 1.20.1 / 1.20.4 use 17, 1.20.6–1.21.11 use 21, 26.x uses 25; bundled Observer tests use 21 |
| Minecraft | 10 milestones from 1.20.1 to 26.3 (Fabric / NeoForge / Forge) | Default validation target `fabric@1.21.4`, Windows x64 |

## Documentation

Most project documentation is written in Chinese. Start here:

- [README (中文)](README.md) — full guide
- [Architecture](docs/architecture.md) — Core, MCP, browser and Observer boundaries
- [Distribution](docs/distribution.md) — bundle contract, npm packages, release assets
- [Commands](docs/commands.md) — build, test, candidate packaging and game validation
- [Changelog](CHANGELOG.md)

## Contributing

Pull requests target the `release` branch. See [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: [SECURITY.md](SECURITY.md).

## License

GPL-3.0 — see [LICENSE](LICENSE). Third-party notices ship in [THIRD_PARTY_NOTICES.txt](plugins/modcrafting-fabric/THIRD_PARTY_NOTICES.txt).
