# 需求引导修复设计：复用现成模组、MC 语言翻译、工作台先开、建筑工作室

**日期**：2026-12-01
**状态**：待实施
**来源**：实测会话 `三角洲行动复刻整合包`（950 条消息）的四条用户反馈

## 背景

用户实测一次"做一个完全复刻《三角洲行动》的整合包"后，提出四条引导问题：

1. 机制没有起到规划引导作用，倾向自己造，不去改现成模组。
2. 没有把用户需求翻译成 MC 开发语言，没有一条条和用户确认。
3. 没有第一时间启动可视化浏览器。
4. 做建筑相关时，没有使用当前插件对应建筑模块的特殊功能。

对照会话记录与 `release` 分支代码，四条都能定位到具体根因，不是笼统的"引导写得不够好"。

## 根因（证据）

| 反馈 | 根因 | 证据 |
| --- | --- | --- |
| 1 自造不复用 | `pack_discover` 首次调用 schema 报错（`targetId` 放进 `intent`、`domain` 超 60 字）；第二次把中文能力名当 `features`，返回 0 候选；代理据此写"没有现成模组 → 自研" | 会话第 119、122 行 |
| 2 未翻译未逐条确认 | `modcrafting-plan` §2 只有一张 8 行粗表；实际流程是 5 个选择题 → 8 段方案卡 → 用户点"确认" | `modcrafting-plan/SKILL.md` §1–§2 |
| 3 工作台打不开 | Claude 插件 `.mcp.json` 与安装器 `EXTRA_FLAGS` 都没有 `--web`，`browser` 从未启动 | 会话第 176 行 `WORKBENCH_DISABLED`；`scripts/plugin/stage-claude.mjs`、`packages/modcrafting-cli/lib/configs.mjs:22` |
| 4 建筑不用工作室 | 4 个技能与宿主规则从未提到 `minecraft_build_studio`；且 `open` 必须传已存在的 structure NBT，无法从零开工位 | `plugins/modcrafting-fabric/skills/**`、`builder-mod/.../StudioManager.java:124` |

## 设计

### A. 技能层

#### A1. 工作台提前

`modcrafting-plan` 新增 §0.5：接到制作/复刻/整合包请求后，先创建或恢复 session，立即调用 `modcrafting_open_workbench`（`view=overview`），再进入现场检查。工作台失败时返回可复制链接并继续，不阻塞方案。

`modcrafting-start` 的"首次使用"顺序同步：打开工作台是第 1 步，环境检查紧随其后。

#### A2. 逐条翻译与确认

`modcrafting-plan` §2 改为"逐条翻译表"，四列：

| 用户需求 | MC 现成机制 | 是否要写 Java | 默认做法 |
| --- | --- | --- | --- |

机制候选必须覆盖：计分板/队伍、属性修饰符、战利品表、数据包（进度/函数/谓词）、配方、结构/拼图、命令与命令方块、原版生物 AI/刷怪规则、资源包、维度与传送、Boss 条与标题。

规则：

- 每条需求单独一行，逐条向用户确认，不能只给一段总结。
- 默认"能用现成机制就不写 Java"；写 Java 必须写出"为什么现成机制不够"。
- 只确认一次汇总不算数；用户逐条点头后才进入 §3 检索。

#### A3. 检索规则

`modcrafting-plan` §3 增补：

- `features` 必须是英文规范能力名（如 `extraction shooter`、`persistent stash`），中文需求先翻译再检索。
- `targetId` 是 `pack_discover` 的顶层字段，不放进 `intent`；`domain` ≤ 60 字符。
- 已知项目名放进 `keywords`，如 `["tacz","timeless and classics","ftb quests"]`。
- 0 候选先判定为检索词问题：换 2–3 组英文词重试；仍为 0 才可写"没有现成模组"。
- 写"自研"前必须列出已检索的词、排除了哪些候选、排除理由（版本/加载器/许可证）。

#### A4. 建筑路由

`modcrafting-plan` 新增 §3.5 建筑与地图：

- 建筑、地图、场景、结构、撤离点布局，先走 `minecraft_build_studio`：`open` 开虚空工位 → 玩家或 AI 在工位内搭/改 → `commit` → `apply` 到测试世界。
- 不允许用大量 `setblock`/`fill` 在测试世界里硬搭建筑。
- 新建建筑用 `open` 的 `size` 参数开空白工位（见 D）。
- 结构文件可从玩家现有世界导出后再 `open`。

`modcrafting-start` 的模块路由加 `build`；`fabric-mod-development` 加一段建筑说明。

### B. 工作台默认可用（所有宿主）

- `scripts/plugin/stage-claude.mjs`：生成的 `.mcp.json` args 追加 `--web`。
- `packages/modcrafting-cli/lib/configs.mjs`：`EXTRA_FLAGS` 增加 `['claude', ['--web']]`。
- `plugins/modcrafting-fabric/.mcp.json`：`args` 改为 `["./dist/mcp-server.js", "--web"]`。
- `scripts/plugin/validate.mjs`：期望 args 同步为两项。
- `modcrafting_open_workbench` 描述补"新任务开始时先调用"。

### C. 检索体验

- `pack_discover` 的 zod 校验失败由 MCP 层转成中文 remediation：`targetId` 必须是顶层字段、`domain` 不超过 60 字。
- `discoverPack` 在 intent 含大量 CJK 且 coverage=0 时，`warnings` 追加"检索词可能是中文，请改用英文规范能力名重试"。

### D. 建筑工作室空白工位

- builder-mod：`open` 支持 `blank` 模式，带 `size`（`x/y/z`，1–192，体积 ≤ 4,000,000）。
  - HTTP：`/v1/studio/open` 接受 `blank: true` 与 `size: [x,y,z]`。
  - 命令：`/modcrafting studio open <id> blank <x> <y> <z>`。
  - 空白工位清空并设好尺寸，`baselineHash` 记录空工位哈希，commit 正常产出结构。
- Core：`studioOpen` 接受 `size`；`structurePath` 与 `size` 二选一；`size` 时不写 inbox。
- MCP：`minecraft_build_studio` 的 `open` 允许 `size` 代替 `structurePath`；描述同步。
- 测试：`StudioSource` 探针之外，补 `StudioFiles`/`StudioManager` 的尺寸校验纯函数探针，`harness-building-studio` 补空工位路径。

### E. 版本与验证

- 版本 0.2.7 → 0.2.8，同步根 `package.json`、`plugins/modcrafting-fabric/.codex-plugin/plugin.json`、`compatibility.json`。
- 验证：`pnpm run typecheck`、`pnpm test`、`pnpm run cli:test`、`pnpm run hosts:test`、`pnpm run claude:check`、`pnpm run plugin:validate`、`pnpm run builder:build`。
- 不启动 Minecraft，不做真实游戏验收；在归档里写明。

## 边界

- 不新增浏览器面板；建筑空间预览仍在游戏内。
- 不改 `pack_discover` 的排序算法，只改提示与错误可读性。
- 空白工位不支持导入 `.schem`；仍只接受 vanilla structure NBT。
- 技能改动会影响所有宿主，需重跑 agent-pack 校验。

## 验收标准

1. 同一句"做一个完全复刻《三角洲行动》的整合包"，代理第一动作是开工作台，第二动作是逐条翻译表，第三动作是英文词检索；0 候选时会重试而不是直接自研。
2. Claude Code 通过插件安装后 `modcrafting_open_workbench` 返回 `ok:true` 而不是 `WORKBENCH_DISABLED`。
3. `minecraft_build_studio` 可只凭 `buildId` + `size` 开空白工位，commit 后 apply 到测试世界成功。
4. 全部上述测试通过。
