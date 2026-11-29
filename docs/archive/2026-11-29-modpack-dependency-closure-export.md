# 整合包依赖闭包导出修复

**归档日期**：2026-11-29
**触发方式**：主流程修复自动归档
**涉及文件数**：8（Core 3、View 1、测试 4）
**问题类型**：跨模块契约缺陷

## 背景

2026-11-23 的整合包工作台已实现发现、底座、求解、锁文件和两种导出，离线 66 项 pack 测试通过。但用真实 Modrinth 数据做端到端验证时发现：只要包里的模组带必需依赖，`solve` 后的 `export` 一定失败。

复现路径：

```text
create(pack) -> baseline resolve(performance+qol) -> add_entries -> solve -> export(.mrpack)
```

10 个底座模组求解后锁文件有 12 条，solver 自动补了 `fabric-api`（entityculling 需要）和 `placeholder-api`（modmenu 需要）。此时 `export` 报 `PACK_LOCK_STALE`：“锁文件与清单不一致（多出 …）”。

## 根因

求解器把必需依赖闭包写进 `pack.lock.json`，但 `pack.json` 只记录用户显式声明的条目。两边对“锁条目是否属于这个包”的判定不一致：

1. `lockDrift` 把所有“锁里有、清单没有”的条目都算成 `extraInLock`；
2. `export` 见到 `extraInLock` 就判定锁文件过期；
3. 即使放宽 drift，`selectEntries` 也只遍历清单条目，自动依赖仍然不会写进 `.mrpack`；
4. 工作台据此禁用导出并提示“重新求解”，而重新求解会得到同样的锁，形成死循环。

离线测试没有暴露它：solve→export 的夹具使用无依赖模组；solver 单测覆盖闭包、export 单测覆盖导出，但两者没有连起来测。

## 关键决策

- **锁条目标记来源**：`lockedEntrySchema` 增加可选 `origin: 'declared' | 'dependency'`。旧锁缺省视为 `declared`，避免旧文件被误判为依赖。
- **drift 只报告真正的漂移**：`lockDrift` 忽略 `origin: 'dependency'` 的多余条目；被移除的声明（`declared` 或旧锁缺省）仍然计入 `extraInLock`，导出继续拒绝。
- **导出取“声明 + 依赖闭包”**：`assertLockFresh` 先验证清单中 enabled 条目与锁一致，再把锁里的 dependency 条目加入导出集合；`selectEntries` 改为直接接收锁条目，许可证与路径校验对依赖同样生效。
- **声明优先**：同一个项目既被清单声明、又被其他模组依赖时，Pass 1 先解析为 `declared`，BFS 不会把它降级为 `dependency`。
- **UI 可见**：Pack 面板显示“锁文件还包含 N 条必需依赖，导出时会自动加入”，不再只看到条目数与锁定数不一致。

## 改动清单

| 区域 | 文件 | 说明 |
| --- | --- | --- |
| 锁模型 | `packages/modcrafting-core/src/pack-model.ts` | 新增 `lockEntryOrigins` / `origin` 字段；`lockDrift` 排除 dependency 多余项 |
| 求解器 | `packages/modcrafting-core/src/pack/pack-solver.ts` | 根条目写 `declared`，BFS 依赖写 `dependency`，本地条目写 `declared` |
| 导出 | `packages/modcrafting-core/src/pack/pack-export.ts` | 导出集合加入 dependency 闭包；`selectEntries` 基于锁条目做安全与许可证校验 |
| 工作台 | `packages/modcrafting-view/src/panels/pack/PackPanel.tsx` | 展示自动依赖条目 |
| 测试 | `scripts/test/harness-pack-model.test.ts`、`harness-pack-solver.test.ts`、`harness-pack-export.test.ts`、`harness-pack-actions.test.ts` | 覆盖 origin、drift、锁内依赖导出、solve→export 链路、移除声明后的 stale |

## 验证方式

- `pnpm test`：**398/398 通过**（pack 相关 71 项）。
- `pnpm run typecheck`：plugin、widget、view 三段通过。
- `pnpm run plugin:smoke`：43 个工具、43 条 annotations、3 张 UI 卡片，`plan: PASS`，`realGame: not run`。
- 真实 Modrinth 端到端（2026-11-29）：10 个底座模组、12 条锁条目，`export` 直接产出 12 个文件的 `.mrpack`（2231 字节），无需手动把依赖写进清单；sodium 与 entityculling 的非再分发许可证只写官方下载引用并给出警告。
- 未执行：CurseForge 真实调用（需 API Key）、真实启动器导入、整合包实机启动/玩法验收。

## 边界与后续

- `.mrpack` 仍只写下载 URL + 哈希，不内联非再分发字节；Prism 实例仍不下载模组，只复制 `mods/` 内已存在且允许再分发的 jar。
- 导出覆盖层仍只收 `config/` 与 `defaultconfigs/`；资源包、光影、KubeJS 等目录不在本修复范围。
- 任务书仍只能编辑已有 FTB Quests 书；桥接/伴生工程仍是源码骨架，L3/L4 仍只输出计划/清单。
- 本次修复不改变 MCP 工具面，只修正 core 导出契约与工作台提示。

## 经验教训

- **单测都绿不等于链路成立**：两个模块各自的测试可以同时通过，但它们之间的契约（solve 写锁的闭包 vs export 读取的清单）没有任何测试覆盖。
- **离线夹具要包含真实形状**：solve→export 的夹具必须至少有一个必需依赖，否则最关键的分支永远不会执行。
- **“清单是唯一来源”需要限定词**：清单是“用户要什么”的来源，锁是“实际装什么”的来源；导出必须同时尊重两者，而不是二选一。
