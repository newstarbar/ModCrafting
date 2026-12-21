# ModCrafting

[![CI](https://github.com/newstarbar/ModCrafting/actions/workflows/plugin.yml/badge.svg?branch=release)](https://github.com/newstarbar/ModCrafting/actions/workflows/plugin.yml)
[![Release](https://img.shields.io/github/v/release/newstarbar/ModCrafting?display_name=tag)](https://github.com/newstarbar/ModCrafting/releases/latest)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.15-3c873a?logo=node.js&logoColor=white)](https://nodejs.org)
[![Minecraft](https://img.shields.io/badge/minecraft-1.20.1--26.3-62b47a)](https://www.minecraft.net)
[![License](https://img.shields.io/badge/license-GPL--3.0-blue)](LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](CONTRIBUTING.md)

<p align="center"><img src="plugins/modcrafting-fabric/modcrafting.png" width="340" alt="ModCrafting 浏览器工作台"></p>

**和 AI Agent 一起制作、构建并验证多版本 Minecraft 模组（Fabric / NeoForge / Forge）。**

简体中文 | [English](README.en.md)

> **English** — ModCrafting gives AI coding agents (Claude Code, Codex, Cursor, Qoder and 20+ others) 46 MCP tools and a local browser workbench for Minecraft mod development across Fabric, NeoForge and Forge, with 10 target milestones from 1.20.1 to 26.3. It does **not** ship the game, a launcher, or an account system.
>
> Install: `npx -y modcrafting@latest install --auto --json` (interactive: `npx -y modcrafting@latest`)

## 支持范围与证据

**30 格目标矩阵 = 10 个 Minecraft 里程碑 × Fabric / NeoForge / Forge。** 它们共用同一套 MCP 工具和工作台，但「能生成」不等于「已验证」：

| 能力 | 当前范围 |
|---|---|
| 工程与配方 | 10 个里程碑 × 3 个加载器（NeoForge 1.20.1 除外，请改用 `forge@1.20.1`） |
| 内容生成 | `item` / `block` / `food`：Fabric（非 26.x）、Forge、NeoForge 1.20.2+；`tool` / `armor` / `entity`：1.21.2+ 的 Yarn Fabric；GUI：Yarn Fabric |
| 构建验证 | 8 个 Fabric 里程碑为 build-only（真实 Gradle 编译）；Forge、NeoForge 与 26.x 仍为 declared，暂无 supported 目标；Forge 26.x 还受 ForgeGradle 6 / Gradle 8 限制 |
| 游戏内测试 | 仅 `fabric@1.21.4`（内置 Observer V2）；其他目标目前没有内置 Observer，构建后需人工验收 |

构建证据覆盖：`fabric@1.20.1`、`1.20.4`、`1.20.6`、`1.21.1`、`1.21.4`、`1.21.5`、`1.21.8`、`1.21.11`。

> 证据等级：`declared`（已实现、未真实编译）→ `build-only`（真实编译通过、未实机验收）→ `supported`（完整实机验收）。目前没有 `supported` 目标。

> 「已实现但未验证」的目标可能构建失败或需要手工修工具链；具体证据与阻塞原因以目标列表和[能力表](docs/core-contracts.md)为准。随包 Skills 与默认示例仍以 Fabric 1.21.4 为主线，其他加载器请让 Agent 直接调用 MCP 工具。发布资产名保留 `ModCrafting-Fabric-*` 是为了兼容既有安装，不代表只支持 Fabric。

## 下载安装

不知道该下哪个？看这张表就够了。

| 你用的是 | 你需要做什么 |
|---|---|
| **Claude Code**、Codex、Cursor、Copilot | 不用下载文件，复制一行命令到终端运行：[一行命令安装](#一行命令安装) |
| **不想碰命令行** | 下载 [离线安装包（4.8 MB）](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.10/ModCrafting-Offline-v0.2.10.zip)，解压后双击 `install.cmd` |
| **Qoder 桌面版** | 下载 [Qoder 插件包（1.7 MB）](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.10/ModCrafting-Qoder-Plugin-v0.2.10.zip)，在 Qoder 里「插件 → 上传插件」选中它 |
| **WorkBuddy / CodeBuddy** | 下载 [多宿主插件包（7.0 MB）](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.10/ModCrafting-Multi-Host-v0.2.10.zip)，按压缩包内 README 复制到插件目录 |
| **Gemini CLI / Kiro / Cline / Zed 等** | 下载 [Agent Packs（50.0 MB）](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.10/ModCrafting-Agent-Packs-v0.2.10.zip)，内含各宿主的安装包 |
| **只想接 MCP，或只要技能** | [MCP 包（4.5 MB）](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.10/ModCrafting-MCP-v0.2.10.zip) / [技能包（57 KB）](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.10/ModCrafting-Skills-v0.2.10.zip) |
| **想核对文件没下坏** | [SHA-256 校验值](https://github.com/newstarbar/ModCrafting/releases/download/v0.2.10/ModCrafting-SHA256SUMS-v0.2.10.txt)，一般用不上 |

> 以上链接指向 `v0.2.10`。想换版本或看全部文件，去 [Releases 页面](https://github.com/newstarbar/ModCrafting/releases)。

### 一行命令安装

装好 [Node.js 22.15+](https://nodejs.org) 后，在终端运行：

```powershell
npx -y modcrafting@latest                                         # 交互向导：检测宿主、勾选并确认后安装
npx -y modcrafting@latest install --auto                          # 自动认你的 AI 工具
npx -y modcrafting@latest install --host claude                   # 也可以直接点名，可重复
npx -y modcrafting@latest update --check                          # 只检查有没有新版本
npx -y modcrafting@latest doctor --json                           # 检查装好没有
```

也可以把这句话直接发给 Agent，让它自己装：

```
请安装 ModCrafting：运行 npx -y modcrafting@latest install --auto --json，
按返回的 restartHint 重启我当前的宿主，再运行 doctor --json 确认没有 problems。
```

安装器只改你的 AI 工具配置里的 `modcrafting-fabric` 一项，改之前先备份成 `.bak`；不想要了运行 `uninstall` 就能干净还原。你原来的其它 MCP 服务器、模型设置和聊天记录都不受影响。

启动可视化工作台后，顶栏的版本胶囊会自动检查 GitHub 上的最新正式版；有更新时点开即可查看说明、确认更新到新版本，再按提示重启宿主生效（不会静默安装或自动重启）。也可以随时运行 `npx -y modcrafting@latest update`。

> npm 不可用或需要固定源码版本时，可用备用入口 `npx -y github:newstarbar/ModCrafting#release ...`，命令与上面完全一致。

### 离线安装

公司代理或网络不通时，用上面表里的离线安装包：解压后双击 `install.cmd`，或者把包里的 `PROMPT.md` 发给 Agent 让它照做。

### 确认装好了

```powershell
npx -y modcrafting@latest doctor --json
```

看到 `ok: true` 且 `problems` 为空就是成功了。如果在 AI 工具里找不到工具，先重启它，再对照 `doctor` 输出的 `config.file` 检查配置文件。

## 它能做什么

- **写模组** — 帮你检查或新建 Fabric / NeoForge / Forge 工程（10 个 Minecraft 里程碑），查 Minecraft 数据、Wiki 与 Fabric 文档，跑 Gradle 构建并告诉你哪里报错。
- **画东西** — 在本地浏览器里调内容参数、配配方、做 GUI 界面、画物品贴图、捏 3D 体素模型和实体外观；草稿按任务隔离，不会偷偷写回你的工程。GUI 仅 Yarn 映射的 Fabric，Fabric 26.x 的内容生成暂不可用。
- **验效果** — 对 `fabric@1.21.4` 自动开一个独立的测试存档，进游戏跑断言，最后给出「通过 / 失败 / 证据不足」三种结论，并把「环境没准备好」和「功能真坏了」分开告诉你；其他目标需构建后人工验收。
- **边聊边看** — 会话状态、工程检查、构建进度和测试结果可以直接显示在对话里，不用来回切窗口。

不确定的、别人改过的 Java 文件默认只读。截图、连上了游戏、构建成功，都不能算「功能验证通过」。

## 支持的 Agent 宿主

安装器支持 **27 个具名宿主 + generic**，每个宿主都按它官方文档确认过的方式写入，不会瞎猜路径。

<details>
<summary>展开完整宿主矩阵（27 个具名宿主 + generic）</summary>

<!-- hosts:begin -->
| 宿主 | `--host` | MCP | Skills | Rules | Commands | Hooks | Native | 状态 |
|---|---|---|---|---|---|---|---|---|
| Claude Code | `claude` | ✓ | ✓ | — | — | — | ✓ | 已验证 |
| Claude Desktop | `claude-desktop` | ✓ | — | — | — | — | — | 已验证 |
| OpenAI Codex CLI | `codex` | ✓ | ✓ | — | — | — | ✓ | 已验证 |
| Cursor | `cursor` | ✓ | ✓ | — | — | — | — | 已验证 |
| GitHub Copilot CLI | `copilot` | ✓ | ✓ | — | — | — | — | 已验证 |
| Qoder | `qoder` | ✓ | ✓ | — | — | — | ✓ | 已验证 |
| Gemini CLI | `gemini` | ✓ | ✓ | ✓ | ✓ | — | ✓ | 按文档核对 |
| Cline | `cline` | ✓ | — | ✓ | ✓ | — | ✓ | 按文档核对 |
| Roo Code | `roo` | ✓ | — | ✓ | ✓ | — | ✓ | 按文档核对 |
| Devin Desktop (Windsurf) | `devin-desktop` | ✓ | ✓ | — | — | — | — | 已验证 |
| Devin CLI | `devin` | ✓ | ✓ | — | — | — | — | 已验证 |
| OpenCode | `opencode` | ✓ | ✓ | — | — | — | — | 已验证 |
| Trae | `trae` | ✓ | ✓ | — | — | — | — | 按文档核对 |
| WorkBuddy | `workbuddy` | ✓ | ✓ | — | — | — | ✓ | 已验证 |
| CodeBuddy Code | `codebuddy` | ✓ | ✓ | — | — | — | ✓ | 已验证 |
| Kimi Code CLI | `kimi` | ✓ | — | — | — | — | — | 按文档核对 |
| Kiro | `kiro` | ✓ | ✓ | ✓ | — | ✓ | ✓ | 按文档核对 |
| Qwen Code | `qwen` | ✓ | ✓ | ✓ | ✓ | — | ✓ | 按文档核对 |
| Amazon Q Developer CLI | `amazon-q` | ✓ | — | ✓ | — | — | ✓ | 按文档核对 |
| Goose | `goose` | ✓ | — | ✓ | — | — | ✓ | 按文档核对 |
| Crush | `crush` | ✓ | — | ✓ | — | — | ✓ | 按文档核对 |
| Junie | `junie` | ✓ | — | ✓ | — | — | ✓ | 按文档核对 |
| Zed | `zed` | ✓ | — | ✓ | — | — | ✓ | 按文档核对 |
| Warp | `warp` | ✓ | — | ✓ | — | — | ✓ | 按文档核对 |
| Pi | `pi` | ✓ | ✓ | — | — | — | — | 已验证 |
| ZCode | `zcode` | ✓ | ✓ | — | — | — | — | 已验证 |
| DeepSeek Harness (dsh) | `dsh` | 官方命令 | — | — | — | — | ✓ | 官方命令 |
| Antigravity | `antigravity` | ✓ | ✓ | — | — | — | — | 已验证 |
| 其它 MCP 客户端 | `generic` | 指定文件 | — | — | — | — | — | 按文档核对 |
<!-- hosts:end -->

</details>

- **已验证** — 配置路径和字段按官方文档核对过。
- **按文档核对** — 只在目录已经存在时才写入，不会新建猜测的路径；这不等于在真实宿主里试过。
- **官方命令** — 交给宿主自己的命令行去装。

完整路径、技能目录和排错见 [安装指南](docs/install.md)，每个宿主的核对来源见 [宿主验证记录](docs/hosts-verification.md)。

## 第一次使用

1. 让 Agent 新建或检查一个 Minecraft 工程，并说明目标加载器和版本，例如 `fabric@1.21.4`、`neoforge@1.21.4` 或 `forge@1.20.1`：空文件夹是正常的，表示「可以在这里新建」。
2. 说「打开工作台」。Agent 会开一个任务会话并给你本机链接；内容、贴图、配方、界面、模型各有独立页面。
3. 需要原版数据或 Wiki 时，Agent 会按需下载到工程的 `.modcrafting/` 目录，不会一口气全拉下来。
4. 想真机验证就说「跑一次游戏测试」：先准备实例，再执行断言，最后给你三态报告。目前只有 `fabric@1.21.4` 内置 Observer；其他目标需构建后人工验收。

## 环境要求

| 依赖 | 版本 | 用途 |
|---|---|---|
| Node.js | 22.15+ | 运行 MCP、安装器与工作台 |
| pnpm | 10.34.7 | 仅源码开发需要 |
| JDK | 17 / 21 / 25 | 按目标选择：1.20.1 / 1.20.4 用 17，1.20.6–1.21.11 用 21，26.x 用 25；内置 Observer 测试使用 21 |
| Minecraft | 1.20.1–26.3 的 10 个里程碑（Fabric / NeoForge / Forge） | 默认验证目标 `fabric@1.21.4`，Windows x64 |

## 工作原理

- **MCP 后端** — 一个自包含的 `dist/mcp-server.js`（只用 Node 内置模块），通过 stdio 通信，同时承载 46 个 MCP 工具和工作台。
- **浏览器工作台** — 只监听本机 loopback，带一次性 token 和 Origin 校验，草稿、日志、报告按任务隔离。
- **Observer V2** — 仅随 `fabric@1.21.4` 提供：用一个独立的测试实例进入专用世界，按 `准备 → 操作 → 断言 → 清理` 推进，报告区分通过、失败和证据不足；其他目标没有内置运行时，游戏测试会 fail closed。

## 开发与验证

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm run typecheck && pnpm test
pnpm run plugin:build && pnpm run plugin:validate && pnpm run plugin:stage
pnpm run bundle:stage && pnpm run cli:test && pnpm run cli:pack:check && pnpm run claude:check
pnpm run plugin:smoke && pnpm run workbuddy:stage && pnpm run workbuddy:smoke
pnpm run bench:fabric
```

Stage 脚本只写 `temp/`，不改宿主配置；唯一会写宿主配置的是用户自己运行的 `modcrafting install`。版本号规则和发版流程见 [Release 规则](RELEASE.md) 与 [分发产物](docs/distribution.md)。

## 文档

- [安装指南](docs/install.md) — 27 个具名宿主的配置路径、技能目录与排错
- [分发产物与发布流程](docs/distribution.md) — bundle 契约、npm 包、Release 资产
- [命令清单](docs/commands.md) — 构建、测试、候选包与游戏验证
- [宿主分发](docs/host-distribution.md) — Stage 与安装器的职责边界
- [架构与模块边界](docs/architecture.md) — Core、MCP、浏览器与 Observer
- [Core 接口契约](docs/core-contracts.md) — session、游戏准备、配置与测试 Schema
- [浏览器工作台](docs/browser-view.md) — 页面、草稿、鉴权与 session 隔离
- [GitHub Actions 与 Release 规则](RELEASE.md) — CI 门禁、tag 与资产
- [更新日志](CHANGELOG.md) — 按版本记录新增、变更与修复
- [文档导航](docs/README.md)

## 贡献

请基于 `release` 分支提交 PR。CI 会跑类型检查、插件回归、安装器测试、MCP 协议 Smoke、WorkBuddy 钩子与离线 Bench；PR 描述里请写清复现步骤和实际跑过的验证项。旧 Desktop 相关改动不接收。

详见 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。问题与建议走 [Issues](https://github.com/newstarbar/ModCrafting/issues)。

## 许可与声明

GPL-3.0，见 [LICENSE](LICENSE)；随包第三方组件见 [THIRD_PARTY_NOTICES.txt](plugins/modcrafting-fabric/THIRD_PARTY_NOTICES.txt)。

ModCrafting 与 Mojang/Microsoft 无官方关联，不包含 Minecraft 游戏本体。使用需遵守 Minecraft 最终用户许可协议。
