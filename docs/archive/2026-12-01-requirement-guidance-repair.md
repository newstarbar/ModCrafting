# 需求引导修复：复用现成模组、MC 语言翻译、工作台先开、建筑工作室

**归档日期**：2026-12-01
**触发方式**：主流程修复自动归档
**涉及文件数**：约 28（技能 4 + 模板 3 + Core 4 + 插件 2 + builder 5 + 脚本 5 + 文档 4 + 测试 2）
**版本**：0.2.7 → 0.2.8

## 背景

用户用"做一个完全复刻《三角洲行动》的整合包"实测一次（会话 `三角洲行动复刻整合包`，950 条消息），提出四条引导问题：

1. 机制没有起到规划引导作用，倾向自己造，不去改现成模组。
2. 没有把需求翻译成 MC 开发语言，没有逐条确认。
3. 没有第一时间启动可视化浏览器。
4. 做建筑时没有使用建筑模块的特殊功能。

对照会话记录与代码，四条都有具体根因。

## 根因

| 反馈 | 根因 | 证据 |
| --- | --- | --- |
| 1 自造不复用 | `pack_discover` 首次调用 schema 报错（`targetId` 放进 `intent`、`domain` 超 60 字）；第二次把中文能力名当 `features`，返回 0 候选；代理据此写"没有现成模组 → 自研" | 会话第 119、122 行 |
| 2 未翻译未逐条确认 | `modcrafting-plan` §2 只有 8 行粗表；流程是 5 个选择题 → 8 段方案卡 → 一次"确认" | 技能原文 |
| 3 工作台打不开 | Claude 插件 `.mcp.json`、安装器 `EXTRA_FLAGS`、agent-pack 启动片段都没有 `--web`，`browser` 从未启动 | 会话第 176 行 `WORKBENCH_DISABLED` |
| 4 建筑不用工作室 | 4 个技能与宿主规则从未提到 `minecraft_build_studio`；`open` 必须传已存在的结构文件，无法从零开工位 | `skills/**`、`StudioManager.open` |

## 改动

### 技能层

| 文件 | 说明 |
| --- | --- |
| `modcrafting-plan/SKILL.md` | §0 改为"先开工作台再看现场"；§2 换成四列逐条翻译表 + MC 现成机制清单 + 逐条确认规则；§3 写死英文检索词、`targetId` 顶层字段、0 候选换词重试；新增 §3.5 建筑走 `minecraft_build_studio`；§5 改为"让工作台跟着方案走"；常见错误补 6 条 |
| `modcrafting-start/SKILL.md` | 首次使用顺序改为 session → 开工作台 → 环境检查；模块路由加 `build`；新增"建筑与地图"段 |
| `fabric-mod-development/SKILL.md` | 新增建筑工作室用法与"先查原版机制再写 Java" |
| `rules.mjs`、Gemini/Qwen/Kiro 模板 | 同步新规则：先开工作台、逐条翻译、英文检索词、建筑走工作室 |

### 运行层

| 文件 | 说明 |
| --- | --- |
| `plugins/modcrafting-fabric/.mcp.json`、`scripts/plugin/validate.mjs` | 打包插件 MCP 入口加 `--web`，校验同步 |
| `scripts/plugin/stage-claude.mjs` | Claude 插件 `.mcp.json` 加 `--web`，README 同步 |
| `packages/modcrafting-cli/lib/configs.mjs` | 安装器 `claude` 分支加 `--web` |
| `scripts/hosts/stage-agent-packs.mjs`、`scripts/release/package-npm.mjs` | 各宿主启动片段与 npm README 加 `--web` |
| `packages/modcrafting-core/src/pack-model.ts` | `packIntentSchema` 接受 `targetId` 别名（弃用兼容），`domain` 上限 60 → 120 |
| `packages/modcrafting-core/src/pack/pack-discover.ts` | `targetId` 顶层可选 + `superRefine` 中文报错；中文 intent 且 0 候选时追加英文检索提示 |
| `plugins/modcrafting-fabric/src/mcp-server.ts` | `pack_discover` 描述写清英文检索词与 `targetId` 位置；`minecraft_build_studio` 的 `open` 支持 `size` |

### 建筑工作室空白工位

| 文件 | 说明 |
| --- | --- |
| `builder-mod/.../StudioSize.java`（新增） | 纯尺寸校验：单轴 1–192、体积 ≤ 4,000,000 |
| `StudioManager.java` | `open` 增加 `blankSize` 重载；空白工位清空并设尺寸，`source="blank"` |
| `BuilderHttpServer.java` | `/v1/studio/open` 接受 `blank: true` + `x/y/z` |
| `StudioCommands.java` | `/modcrafting studio open <id> blank <x> <y> <z>` |
| `packages/modcrafting-core/src/building-studio.ts` | 新增 `validateStudioSize`（与 Java 同一套限制） |
| `packages/modcrafting-core/src/runtime.ts` | `studioOpen` 接受 `size`，与 `structurePath` 二选一 |
| `scripts/test/fixtures/java/.../StudioSizeProbe.java`（新增） | Java 尺寸探针 |
| `scripts/test/harness-building-studio.test.ts` | 新增空白工位用例，同时校验 TS 与 Java 规则 |

## 关键决策

- **工作台先开、方案后做**：实测里工作台在方案草稿之后才调用，而且因为没 `--web` 必然失败。改为第一动作，失败也不阻塞方案。
- **逐条确认取代一次确认**：用户明确说"得一条条和用户确认清楚"，所以 §2 从表格改成"每条需求一行 + 逐条点头"。
- **检索词英文写死在技能里**：0 候选的根因是中文检索词匹配不到英文描述，靠提示不够，必须写成硬规则。
- **`--web` 覆盖所有宿主**：用户选择一致性优先；代价是 `validate.mjs` 的入口期望值要一起改。
- **空白工位用 `size` 而不是"空结构文件"**：避免生成一个全空气的 NBT 骗过校验，语义更直接，Core 与 builder 共用一套尺寸限制。
- **`targetId` 用弃用别名而不是直接报错**：代理会持续犯这个错，报错只会多一轮往返。

## 验证方式

- `pnpm run typecheck`：plugin / widget / view 三段通过。
- `pnpm test`：**514/514 通过**（含新增空白工位与检索语言用例）。
- `pnpm run cli:test`：249 通过 / 1 跳过。
- `pnpm run hosts:test`：39/39 通过（含 `--web` 片段断言）。
- `pnpm run plugin:smoke`：44 工具、工作台启用、`--web-only` 引导通过。
- `pnpm run plugin:validate`、`pnpm run claude:check`、`pnpm run hosts:check`、`pnpm run agent-packs:validate`：通过。
- `pnpm run candidate:build --offline`：bench / builder / observer / plugin / product / host 全链通过。
- `plugin:qoder --source <product>/plugin`：生成 0.2.8 Qoder ZIP。
- builder-mod `gradlew build --offline`：BUILD SUCCESSFUL。

未执行：真实 Minecraft 游戏内空白工位 open→搭建→commit→apply 验收；真实 Claude Code 插件重载后的工作台打开验收。

## 边界与后续

- 空白工位不支持 `.schem` 导入，仍只接受 vanilla structure NBT。
- `pack_discover` 的排序算法未改，只改了提示与参数兼容。
- 工作台仍是系统浏览器模式；宿主内置浏览器需要 `--workbench=builtin`（WorkBuddy 已有）。
- 建筑空间预览仍在 Minecraft 中，浏览器没有建筑面板。

## 经验教训

- **能力存在但入口没开，等于不存在**：工作台代码齐全，但所有宿主启动参数都没带 `--web`，实测里一次都没打开过。
- **检索工具的提示必须写在工具描述和技能两处**：只写描述，代理可能不读；只写技能，schema 报错时已经浪费一轮。
- **"逐条确认"要写成流程，不能写成建议**：用户反馈的核心是流程太粗，不是文案不好。
- **从零可用的入口比"导入现有"更常见**：建筑工具只支持导入，实际场景几乎都是从零开始。
