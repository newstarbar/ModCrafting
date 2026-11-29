# ModCrafting

[![CI](https://github.com/newstarbar/ModCrafting/actions/workflows/plugin.yml/badge.svg?branch=release)](https://github.com/newstarbar/ModCrafting/actions/workflows/plugin.yml)
[![Release](https://img.shields.io/github/v/release/newstarbar/ModCrafting?display_name=tag&sort=semver)](https://github.com/newstarbar/ModCrafting/releases/latest)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.15-3c873a?logo=node.js&logoColor=white)](https://nodejs.org)
[![Minecraft](https://img.shields.io/badge/minecraft-1.21.4-62b47a)](https://www.minecraft.net)
[![License](https://img.shields.io/badge/license-GPL--3.0-blue)](LICENSE)

<p align="center"><img src="plugins/modcrafting-fabric/modcrafting.png" width="720" alt="ModCrafting workbench"></p>

**Build, test and validate Minecraft Fabric mods together with an AI agent.**

[简体中文](README.md) | English

ModCrafting gives AI coding agents (Claude Code, Codex, Cursor, Qoder and 20+ others) **43 MCP tools** and a **local browser workbench** for Minecraft Fabric 1.21.4 development. The agent handles conversation, planning and Java code; ModCrafting handles project inspection, Minecraft data lookup, content/recipe/GUI/texture/voxel editing, Gradle builds, game preparation and validation reports.

It does **not** ship the game, a launcher, or an account system. ModCrafting is not affiliated with Mojang or Microsoft.

## Download

| You use | What to do |
|---|---|
| **Claude Code**, Codex, Cursor, Copilot | Run the one-line command below — no download needed |
| **Prefer not to use a terminal** | [Offline installer (4.9 MB)](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.3/ModCrafting-Offline-v0.2.3.zip) — unzip and double-click `install.cmd` |
| **Qoder desktop** | [Qoder plugin (1.7 MB)](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.3/ModCrafting-Fabric-Qoder-Plugin-v0.2.3.zip) — import via Plugins → Upload Plugin |
| **WorkBuddy / CodeBuddy** | [Multi-host bundle (7.3 MB)](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.3/ModCrafting-Fabric-Multi-Host-v0.2.3.zip) |
| **Gemini CLI, Kiro, Cline, Zed, …** | [Agent Packs (51.7 MB)](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.3/ModCrafting-Agent-Packs-v0.2.3.zip) |
| **MCP only / skills only** | [MCP (4.7 MB)](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.3/ModCrafting-MCP-v0.2.3.zip) / [Skills (54 KB)](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.3/ModCrafting-Skills-v0.2.3.zip) |
| **Verify a download** | [SHA-256 checksums](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.3/ModCrafting-Fabric-SHA256SUMS-v0.2.3.txt) |

All links point to `v0.2.3`. See the [Releases page](https://github.com/newstarbar/ModCrafting/releases) for other versions.

## Quick start

Requires [Node.js 22.15+](https://nodejs.org). Give this to your agent:

```
Install ModCrafting: run npx -y github:newstarbar/ModCrafting#release install --auto --json,
restart my current host as indicated by restartHint, then run doctor --json and confirm there are no problems.
```

Or run it yourself:

```powershell
npx -y github:newstarbar/ModCrafting#release install --auto          # detect hosts automatically
npx -y github:newstarbar/ModCrafting#release install --host cursor   # or name a host, repeatable
npx -y github:newstarbar/ModCrafting#release doctor --json           # read-only health check
```

The installer writes exactly one `modcrafting-fabric` entry into your host config, backs it up as `.bak` first, and `uninstall` rolls back precisely what it wrote. Other MCP servers, model settings and chat history are untouched.

> Behind a corporate proxy: Node's `fetch` ignores `HTTPS_PROXY`. Use the offline installer from the table above instead.

### Offline install

Unzip the offline package and double-click `install.cmd`, or hand its `PROMPT.md` to your agent.

### Confirm it worked

```powershell
npx -y github:newstarbar/ModCrafting#release doctor --json
```

`ok: true` with an empty `problems` list means success. If the host shows no tools, restart it first, then check `config.file` from the `doctor` output.

## What it does

- **Write mods** — inspect or scaffold a Fabric 1.21.4 project, look up Minecraft data, wiki pages and Fabric docs, run Gradle builds and read back failures.
- **Draw things** — tune content parameters, build recipes, lay out GUI screens, paint item textures, sculpt 3D voxel models and entity appearance in a local browser workbench. Drafts are isolated per session and never written back behind your back.
- **Check the result** — spin up a dedicated test world, run assertions in-game and get a `PASS` / `FAIL` / `INCONCLUSIVE` verdict that keeps "the environment wasn't ready" separate from "the feature is broken".
- **Watch it live** — session status, project checks, build progress and test reports render inside the conversation, so you don't have to switch windows.

Unknown or externally modified Java files stay read-only. A screenshot, a successful bridge connection or a successful build is not gameplay acceptance.

## Supported hosts

The installer covers **26 named hosts plus `generic`**, driven by a single capability description across MCP / Skills / Rules / Commands / Hooks / Native. Only mechanisms confirmed by a host's official documentation are written.

See the full matrix in the [Chinese README](README.md#支持的-agent-宿主). Per-host config paths and troubleshooting: [install guide](docs/install.md) (Chinese).

## Requirements

| Dependency | Version | Purpose |
|---|---|---|
| Node.js | 22.15+ | MCP server, installer, workbench |
| pnpm | 10.34.7 | Source development only |
| JDK 21 | 21.x | Building Observer, running real game tests |
| Minecraft | 1.21.4 (Fabric) | Current validation target, Windows x64 |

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
