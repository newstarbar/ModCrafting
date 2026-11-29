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

## Quick start

Give this to your agent:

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

Exit codes: `0` success, `1` usage error, `2` ambiguous or no host detected, `3` config conflict, `4` download or checksum failure, `5` unsupported host.

> Behind a corporate proxy: Node's `fetch` ignores `HTTPS_PROXY`. Use `ModCrafting-Offline-<tag>.zip` from the release page instead.

## What it does

- **Projects and builds** — inspect or scaffold a Fabric 1.21.4 project, look up Minecraft data, wiki pages and Fabric docs, run Gradle builds and read back failures.
- **Visual authoring** — edit content parameters, recipes, GUI screens, item textures, 3D voxel models and entity appearance in a local browser workbench. Drafts are isolated per session and never written back automatically.
- **In-game validation** — Observer V2 enters a dedicated test instance, prepares a world, runs assertions and returns a `PASS` / `FAIL` / `INCONCLUSIVE` report that separates setup failures from assertion failures.
- **Inline cards** — session status, project checks, build progress and test reports render directly inside the host conversation.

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
