# ModCrafting vX.Y.Z

> 一句话摘要：这个版本最值得知道的一件事。

| 项目 | 值 |
|---|---|
| 版本 | `vX.Y.Z` |
| 基线 | `vPREV`（`<commit>`） |
| 目标平台 | Windows x64 / Fabric · NeoForge · Forge（Minecraft 1.20.1–26.3 的 10 个里程碑）/ Observer V2（仅 fabric@1.21.4） |
| 运行要求 | Node.js 22.15+ |
| 发布日期 | YYYY-MM-DD |

## ✨ 新增

- **能力名** — 一句话说明它解决什么问题，必要时补关键限制。

## 🔧 变更

- **能力名** — 行为或接口发生了什么变化，用户需要做什么。

## 🐛 修复

- **问题** — 触发条件与修复后的表现。

## 📦 下载安装

不用命令行的话，直接点下面的文件下载；用 Claude Code、Codex、Cursor 这类工具，复制一行命令更省事。

```powershell
npx -y github:newstarbar/ModCrafting#vX.Y.Z install --auto --json
```

| 你用的是 | 下载 |
|---|---|
| **Claude Code / Codex / Cursor / Copilot** | 不用下载，运行上面那行命令即可 |
| **不想碰命令行** | [`ModCrafting-Offline-vX.Y.Z.zip`](https://github.com/newstarbar/ModCrafting/releases/download/vX.Y.Z/ModCrafting-Offline-vX.Y.Z.zip)（— MB）—— 解压后双击 `install.cmd` |
| **Qoder 桌面版** | [`ModCrafting-Fabric-Qoder-Plugin-vX.Y.Z.zip`](https://github.com/newstarbar/ModCrafting/releases/download/vX.Y.Z/ModCrafting-Fabric-Qoder-Plugin-vX.Y.Z.zip)（— MB）—— 在 Qoder 里「插件 → 上传插件」 |
| **WorkBuddy / CodeBuddy** | [`ModCrafting-Fabric-Multi-Host-vX.Y.Z.zip`](https://github.com/newstarbar/ModCrafting/releases/download/vX.Y.Z/ModCrafting-Fabric-Multi-Host-vX.Y.Z.zip)（— MB） |
| **Gemini CLI / Kiro / Cline / Zed 等** | [`ModCrafting-Agent-Packs-vX.Y.Z.zip`](https://github.com/newstarbar/ModCrafting/releases/download/vX.Y.Z/ModCrafting-Agent-Packs-vX.Y.Z.zip)（— MB）—— 内含各宿主的安装包 |
| **只要 MCP / 只要技能** | [`ModCrafting-MCP-vX.Y.Z.zip`](https://github.com/newstarbar/ModCrafting/releases/download/vX.Y.Z/ModCrafting-MCP-vX.Y.Z.zip)（— MB）/ [`ModCrafting-Skills-vX.Y.Z.zip`](https://github.com/newstarbar/ModCrafting/releases/download/vX.Y.Z/ModCrafting-Skills-vX.Y.Z.zip)（— KB） |
| **想核对文件没下坏** | [`ModCrafting-Fabric-SHA256SUMS-vX.Y.Z.txt`](https://github.com/newstarbar/ModCrafting/releases/download/vX.Y.Z/ModCrafting-Fabric-SHA256SUMS-vX.Y.Z.txt) —— 一般用不上 |

构建信息（commit、target、Observer 指纹）在 [`ModCrafting-Fabric-Release-Info-vX.Y.Z.json`](https://github.com/newstarbar/ModCrafting/releases/download/vX.Y.Z/ModCrafting-Fabric-Release-Info-vX.Y.Z.json)。

## ✅ 验证范围

- 已执行：列出实际跑过的命令与结果（测试项数、通过的检查）。
- 证据位置：候选验收记录、CI 运行链接或 `docs/hosts-verification.md`。

## ⚠️ 已知边界

- 截至本版本，只有 8 个 Fabric 里程碑取得真实 Gradle 编译证据，暂无 supported 目标；Forge、NeoForge 与 26.x 的实际构建边界按能力表填写。
- 截至本版本，游戏内自动测试仅覆盖 `fabric@1.21.4`；其他目标需构建后人工验收。
- 随包 Skills 与默认示例仍以 Fabric 1.21.4 为主线；其他加载器通过 MCP 工具直接使用。
- 发布资产名与安装键保留 `ModCrafting-Fabric-*` / `modcrafting-fabric` 以兼容既有安装，不代表只支持 Fabric。
- 本工作流未执行的项目（真实宿主登录聊天、实机玩法、真实网络调用等）。
- 仅按文档核对、未在真实会话中验证的宿主。
- 其他需要用户自行确认的前提。

## 升级方式

```powershell
npx -y github:newstarbar/ModCrafting#vX.Y.Z install --auto --json
npx -y github:newstarbar/ModCrafting#vX.Y.Z doctor --json
```

从 `vPREV` 升级不用手动清理旧文件；每个版本放在自己的目录里，`uninstall` 只删它自己写过的内容。

**Full Changelog**: https://github.com/newstarbar/ModCrafting/compare/vPREV...vX.Y.Z
