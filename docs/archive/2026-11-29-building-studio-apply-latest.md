# 建筑工作室 commit→apply 断链修复

**归档日期**：2026-11-29
**触发方式**：主流程修复自动归档
**涉及文件数**：14（builder-mod 5、Core 3、插件 1、测试 2、文档 3）
**功能范围**：游戏内建筑工作室的结构提交与应用链路

## 背景

能力审计发现建筑工作室的“玩家微调 → 应用”链路有一处断点：

1. `commit` 把工位保存到 `outbox/<buildId>/structure.nbt`，但 `apply` 固定读取 `inbox/<buildId>/structure.nbt`。
2. 玩家执行 `/modcrafting studio commit` 后再执行 `/modcrafting studio apply`，应用的是第一次导入的原始结构，不是刚完成的微调。
3. Agent 走 MCP `apply` 时必须手动把 commit 返回的 outbox 路径再作为 `structurePath` 传入，否则同样应用旧结构；这条规则没有写在工具描述里。
4. `apply` 读取 inbox 时没有校验 manifest 的 sha256；MCP 描述还声称存在一个并不存在的“visual building workspace”。

## 关键决策

### 用 source 语义区分“最近提交”和“显式导入”

- 新增 `StudioSource.Mode`：`INBOX` 表示使用显式准备/导入的结构，`LATEST` 表示优先使用 `outbox` 中最近一次 commit。
- 玩家命令 `open` 与 `apply` 使用 `LATEST`，因此 commit 后直接 apply 就会应用微调结果；重新 open 也会看到已提交的版本。
- `LATEST` 只在 outbox 的 `manifest.json` 存在且 `createdAt` 不早于 inbox 时选择提交。较新的显式导入不会被旧提交覆盖；structure 存在但 manifest 缺失的中断提交按“没有提交”处理，Core 与 builder 的选择一致。
- HTTP 请求的 `source` 缺省为 `inbox`，保留旧 Core 的行为；新 Core 在显式 `open` 和带 `structurePath` 的 `apply` 中发送 `source=inbox`。
- Core 在 `apply` 未提供 `structurePath` 时先读取 outbox，并复制到 inbox，再以 `source=inbox` 调用 builder。这样即使 bridge 仍是只读 inbox 的旧版本，Agent 路径也能应用最近提交。
- Core 在复制 outbox 前用它自己的 manifest 校验结构字节的 sha256，不一致时返回 `HASH_MISMATCH`；否则复制会生成一份自洽的新 inbox manifest，把被篡改的提交“洗白”。builder 读取 inbox 时仍校验 inbox manifest（manifest 没有 sha256 时跳过）。

### 保留显式结构的优先级

- 传入 `structurePath` 时始终以该文件为准，Core 会重新准备 inbox 并发送 `source=inbox`；不会因为 outbox 存在而误用旧提交。
- outbox 文件必须是普通文件（不跟随符号链接）；符号链接或缺失时回退到 inbox。

## 改动清单

| 区域 | 文件 | 说明 |
| --- | --- | --- |
| builder | `StudioSource.java`（新增） | 纯 Java 结构源选择器：`parse` 识别 `latest`，`select` 在 latest、outbox 结构+manifest 都是普通文件且不早于 inbox 时选择 outbox |
| builder | `StudioManager.java` | `open`/`apply` 接受 `StudioSource.Mode`；统一 `selectSource` 与 `verifyManifest`；结果返回 `source` |
| builder | `StudioCommands.java` | 玩家 `open`/`apply` 使用 `LATEST`；反馈显示“最近提交/导入结构”；commit 提示后续 open/apply 优先使用本次提交 |
| builder | `BuilderHttpServer.java` | open/apply 解析可选的 `source` 字段 |
| Core | `building-studio.ts` | 新增 `resolveStudioApplySource`：显式路径优先，否则解析 outbox，校验 sha256 并比较 inbox/outbox 新鲜度后标记 `fromCommit` |
| Core | `runtime.ts` | `studioApply` 使用上述解析并发送 `source`，返回 `fromCommit`；`studioOpen` 显式发送 `source=inbox` |
| 插件 | `mcp-server.ts` | 修正 `minecraft_build_studio` 描述：apply 默认使用不早于当前导入的最近 commit；不存在浏览器建筑编辑器 |
| 测试 | `harness-building-studio.test.ts` | 覆盖 outbox 解析、显式路径优先、无 commit 回退、较新导入优先、sha256 拒绝、structure-only outbox，以及 Java `StudioSource` 的编译/运行探针 |
| 测试 | `StudioSourceProbe.java`（新增） | 纯 Java 探针，验证 latest/inbox/未知 source/outbox 缺失/较新导入/缺 manifest 六种情况 |
| 文档 | `builder-mod/README.md` | 补充 teleport 命令与 source 语义，纠正 `.schem` 和“只应用到 session test world”的错误承诺 |
| 文档 | `docs/core-contracts.md` | 记录 apply 默认使用最近 commit，浏览器无建筑面板 |

## 评审修复

对抗式评审在首个提交上确认了两处缺陷，均已修复并补回归：

1. **较新的显式导入被旧提交覆盖**：原实现只要 outbox 存在就优先，Core 随后把旧提交复制回 inbox，玩家命令也会打开旧提交。现在 Core 与 builder 都要求 outbox 的 `manifest.json` 存在且 `createdAt` 不早于 inbox；较新的导入获胜，structure-only 的中断提交按“没有提交”处理。
2. **MCP apply 绕过 outbox 的 sha256 校验**：原实现把 outbox 复制成 inbox 时重新生成自洽的 manifest，被篡改的 outbox 在玩家命令下报 `HASH_MISMATCH`，在 Agent 路径下却被接受。现在 Core 在复制前用 outbox 自己的 manifest 校验结构字节，不一致直接返回 `HASH_MISMATCH`。

## 验证方式

- 定向回归：`node --experimental-strip-types --test scripts/test/harness-building-studio.test.ts` **8/8 通过**。
- 全量回归：`pnpm test` **470/470 通过**。
- 类型检查：`pnpm run typecheck` 的 plugin、widget、view 三段通过。
- Java 编译：`builder-mod\gradlew.bat -p builder-mod build --offline --no-daemon` **BUILD SUCCESSFUL**。
- Java 行为：harness 用 `javac`/`java` 编译并运行纯 `StudioSource` 探针，验证 latest 在新提交时选 outbox、较新导入时选 inbox、缺 manifest 与 outbox 缺失回退 inbox、inbox 模式与未知 source 选 inbox。

## 边界与未完成项

- 未启动 Minecraft，未在真实 1.21.4 客户端里执行 open→编辑→commit→apply→undo；Java 侧只验证了纯选择器，`StudioManager` 的方块操作仍是代码级结论。
- `runtime.studioApply` 的复制与 `source` 请求体由解析器契约间接覆盖，尚无 fake builder 的端到端 harness 测试；Core 与 builder 的选择规则目前各有一组纯函数测试。
- `commit` 先写 structure、再写 manifest，两次写入之间崩溃会留下结构新、manifest 旧的不一致 outbox；新的选择与校验会让它 fail closed（`HASH_MISMATCH`），但不会自动修复，需要重新 commit。
- 结构级游戏断言、区域扫描/结构 diff、失败归因仍未实现。
- `apply` 仍不强制目标世界是 session-owned 测试世界，只拒绝 studio 维度本身。
- 浏览器工作台仍没有建筑面板；建筑的空间预览按规格 R6 留在 Minecraft 中。
- 默认 `pnpm plugin:build` 仍不编译 builder-mod，只有 release candidate 会内嵌；该打包问题本次未改。
