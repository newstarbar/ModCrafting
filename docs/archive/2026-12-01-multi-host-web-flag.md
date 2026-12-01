# Multi-Host 包 Claude / Qoder 入口补 `--web`

**归档日期**：2026-12-01
**触发方式**：主流程修复自动归档
**涉及文件数**：3（脚本 1 + 测试 1 + 文档 1）
**版本**：0.2.8 → 0.2.9

## 背景

v0.2.8 修复"工作台从未启动"时，改了六条宿主入口：打包插件 `.mcp.json`、`validate.mjs`、`stage-claude.mjs`、CLI `EXTRA_FLAGS`、agent-pack 启动片段、npm README。发布后逐个解压发布资产核对，发现 `ModCrafting-Multi-Host-<tag>.zip` 里还有两条没覆盖：

| 包内路径 | `--web` |
| --- | --- |
| `product/plugin/.mcp.json`（Codex） | 有 |
| `workbuddy/modcrafting-workbuddy/.mcp.json` | 有 |
| `claude/modcrafting-fabric/.mcp.json` | **缺** |
| `qoder/modcrafting-fabric/.mcp.json` | **缺** |

## 根因

`scripts/plugin/stage-hosts.mjs` 的 `hostMcpConfig()` 自己拼装 Claude / Qoder 的 `.mcp.json`，没有复用其他入口的逻辑，所以 v0.2.8 的批量修改漏掉了它。测试 `harness-host-distribution.test.ts` 恰好把这个缺失的参数写进了断言（`[PLUGIN_ROOT/dist/mcp-server.js]`），等于把 bug 固化成了预期值。

## 改动

| 文件 | 说明 |
| --- | --- |
| `scripts/plugin/stage-hosts.mjs` | `hostMcpConfig` 参数追加 `'--web'` |
| `scripts/test/harness-host-distribution.test.ts` | 断言同步为带 `--web` |
| `docs/host-distribution.md` | 更正"`--web` 只出现在 WorkBuddy 包里"的错误说法 |

## 验证

- `pnpm run typecheck` 三段通过；`pnpm test` 525/525。
- `node scripts/plugin/stage-hosts.mjs --product-dir <product>` 后逐个读取两份 `.mcp.json`，确认带 `--web`。
- 解压已发布的 v0.2.8 Multi-Host ZIP 复现了缺失，修复后重新 stage 确认。

未验证：从修复后的 Multi-Host 包真实安装到 Claude Code / Qoder 并打开工作台。

## 经验教训

- **批量修改入口时先列出全部入口**：这次六个入口改完就以为覆盖了，实际第七个藏在另一个脚本里。
- **发布后解压资产核对**：打包脚本通过不代表产物正确，逐个解压发布 ZIP 才发现问题。
- **测试断言可能固化 bug**：断言写的是"当前实现"而不是"应该的行为"时，缺失的参数会被当成契约。

## 边界

- v0.2.8 已发布的坏包保留在 GitHub 上，由 v0.2.9 覆盖推荐；已下载 v0.2.8 的用户需升级。
