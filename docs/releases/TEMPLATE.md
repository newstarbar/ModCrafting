# ModCrafting Fabric vX.Y.Z

> 一句话摘要：这个版本最值得知道的一件事。

| 项目 | 值 |
|---|---|
| 版本 | `vX.Y.Z` |
| 基线 | `vPREV`（`<commit>`） |
| 目标平台 | Windows x64 / Fabric 1.21.4 / Observer V2 |
| 运行要求 | Node.js 22.15+ |
| 发布日期 | YYYY-MM-DD |

## ✨ 新增

- **能力名** — 一句话说明它解决什么问题，必要时补关键限制。

## 🔧 变更

- **能力名** — 行为或接口发生了什么变化，用户需要做什么。

## 🐛 修复

- **问题** — 触发条件与修复后的表现。

## 📦 下载

| 资产 | 大小 | 用途 |
|---|---|---|
| `ModCrafting-Fabric-Qoder-Plugin-vX.Y.Z.zip` | — | Qoder 桌面版，Plugin 管理界面导入 |
| `ModCrafting-Fabric-Multi-Host-vX.Y.Z.zip` | — | Codex / Claude Code / Qoder CLI / WorkBuddy 插件目录 |
| `ModCrafting-Agent-Packs-vX.Y.Z.zip` | — | 各宿主 Agent Pack（扩展 / Power / starter pack） |
| `ModCrafting-MCP-vX.Y.Z.zip` | — | 仅 MCP bundle |
| `ModCrafting-Skills-vX.Y.Z.zip` | — | 仅技能 |
| `ModCrafting-Offline-vX.Y.Z.zip` | — | 离线安装包，解压后双击 `install.cmd` |
| `ModCrafting-Fabric-Release-Info-vX.Y.Z.json` | — | commit、target、Observer 指纹与打包信息 |
| `ModCrafting-Fabric-SHA256SUMS-vX.Y.Z.txt` | — | 全部资产的 SHA-256 |

一句话安装（推荐）：

```powershell
npx -y github:newstarbar/ModCrafting#vX.Y.Z install --auto --json
```

## ✅ 验证范围

- 已执行：列出实际跑过的命令与结果（测试项数、通过的检查）。
- 证据位置：候选验收记录、CI 运行链接或 `docs/hosts-verification.md`。

## ⚠️ 已知边界

- 本工作流未执行的项目（真实宿主登录聊天、实机玩法、真实网络调用等）。
- 仅按文档核对、未在真实会话中验证的宿主。
- 其他需要用户自行确认的前提。

## 升级方式

```powershell
npx -y github:newstarbar/ModCrafting#vX.Y.Z install --auto --json
npx -y github:newstarbar/ModCrafting#vX.Y.Z doctor --json
```

从 `vPREV` 升级无需手动清理；安装器按版本目录隔离，`uninstall` 只回滚自己写入的内容。

**Full Changelog**: https://github.com/newstarbar/ModCrafting/compare/vPREV...vX.Y.Z
