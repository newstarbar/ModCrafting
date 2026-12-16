# 参与贡献

感谢你愿意改进 ModCrafting。这个项目以 `release` 分支为发布主线，`main` 只保留旧版 Electron Desktop 的历史代码。

## 开始之前

- **分支**：所有 PR 基于 `release`，不要向 `main` 提交新产品实现。
- **范围**：旧 Desktop、旧 Harness、旧安装器、旧发布脚本和 Desktop 用户数据迁移链路不接收。
- **架构**：先读 [AGENTS.md](AGENTS.md)，再读 [架构说明](docs/architecture.md) 与 [Core 接口契约](docs/core-contracts.md)。

## 环境

| 依赖 | 版本 |
|---|---|
| Node.js | 22.15+ |
| pnpm | 10.34.7 |
| JDK 21 | 仅候选构建与真实游戏测试需要 |

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm run typecheck
pnpm test
```

## 改动前的检查

1. 在 `packages/modcrafting-core` 和插件里找到现有调用点，再决定改哪里；MCP 层保持薄适配。
2. 涉及宿主安装器的改动，同步更新 `packages/modcrafting-cli/lib/hosts.mjs` 并运行 `pnpm run hosts:matrix`。
3. 涉及分发包的改动，确认 `pnpm run claude:check` 不会因插件清单漂移失败。

## 提交前必须通过

```powershell
pnpm run typecheck
pnpm test
pnpm run plugin:build
pnpm run plugin:validate
pnpm run plugin:smoke
pnpm run cli:test
pnpm run cli:pack:check
pnpm run hosts:check
pnpm run hosts:test
pnpm run claude:check
```

CI 还会跑 `workbuddy:*`、`agent-packs:*` 与离线 `bench:fabric`，建议本地一并执行。

## 提交信息

使用 `type(scope): 摘要` 形式，例如：

```
fix(hosts): 修正 Goose YAML flow 锚点解析
feat(cli): 接入 Kiro 宿主与可选钩子
docs(release): 统一 Release 说明模板
```

常用 type：`feat`、`fix`、`docs`、`refactor`、`test`、`chore`。scope 取模块名（`hosts`、`cli`、`core`、`view`、`release` 等）。

## PR 要求

PR 描述里请写清：

1. **问题** — 改之前是什么行为，为什么不对。
2. **改动** — 做了什么，涉及哪些模块。
3. **验证** — 实际执行了哪些命令，结果如何。没跑的项目要明确写“未验证”。
4. **边界** — 这次没覆盖什么，需要后续确认什么。

真实游戏玩法、宿主登录聊天和真实网络调用无法由离线 Smoke 替代；涉及这些的改动，请在 PR 中说明证据来源或明确标注未验证。

## 不要提交

`.env`、API Key、个人路径、`node_modules/`、`temp/`、`runtime/`、本地游戏存档。只提交本次改动涉及的文件。

## 报告问题

普通缺陷与功能建议走 [Issues](https://github.com/newstarbar/ModCrafting/issues)。安全漏洞请按 [SECURITY.md](SECURITY.md) 私下报告。
