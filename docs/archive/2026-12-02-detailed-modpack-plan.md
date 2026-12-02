# 方案工作流 v2：双文件、源码复盘、底座包迭代

**归档日期**：2026-12-02
**触发方式**：主流程修复自动归档
**涉及文件数**：5（技能 1、Claude 生成副本 1、测试 1、归档与索引 2）

## 背景

上一轮把 `modcrafting-plan` §4 改成了“方案阶段一次填满”的完整计划表。实测反馈暴露了三个问题：

1. 整合包开发中途本来就可以边做边想，不应该在开工前把所有模组和内容定死；正确做法是先做一个粗糙的底座包，再按试玩结果迭代。
2. 方案要专业：开发前应结合用户描述和目标版本的 Minecraft 源码做深度复盘，不能凭记忆判断原版机制。
3. 一份文档不能同时给用户和 Agent 看：需要拆成“用户版大白话摘要”和“Agent 版完整开发指导”两个文件。

## 调研摘要

调研了 Fabric 官方教程、FTB 的整合包设计流程、GGServers 的实战工作流和通用模组逆向工程方法论，提炼出以下做法：

| 来源 | 关键做法 | 落到本技能 |
|---|---|---|
| [Fabric Wiki：阅读 Minecraft 源代码](https://wiki.fabricmc.net/zh_cn:tutorial:reading_mc_code) | 生成源码；按类、调用关系、注册表查原版实现；复杂 Mixin 要看字节码 | §3.6 强制源码复盘，要求写类/方法/注册表/数据路径证据 |
| [Fabric Wiki：模组编写技巧](https://fabricmc.net/wiki/zh_cn:tutorial:modding_tips) | 优先 Fabric API 扩展；避免 `@Overwrite`/`@Redirect`/`@ModifyConstant`；注入成员加唯一前缀 | Agent 版实现设计写清钩子选择和风险 |
| [Fabric Wiki：映射](https://fabricmc.net/wiki/zh_cn:tutorial:mappings) | Yarn/Intermediary 的作用；换版本先更新映射 | 复盘第一步锁定版本和映射 |
| [FTB：Principles in Design of FTB Modpacks](https://forum.feed-the-beast.com/threads/mod-chain.165957/post-1776016) | 先用 Unstable 测试包找问题；初始包只做粗配置；硬性模组截止日；2–4 周 Beta；服务器稳定性优先 | 底座包只做最小配置；Beta 前冻结模组清单 |
| [FTB：Mod Pack Releases](https://forum.feed-the-beast.com/threads/mod-pack-releases.58206/) | Alpha 快速加内容 → Beta 功能完整且模组冻结 → Stable/Recommended | 阶段 0–5 的 Alpha/Beta/稳定版划分 |
| [FTB Infinity Evolved 访谈](https://forum.feed-the-beast.com/threads/modpack-spotlight-ftb-infinity-evolved-an-interview-with-tfox83.136161) | 私服 Alpha 上“玩 2 小时、开发 2 小时”循环，边玩边加减模组 | 迭代循环：试玩 → 保留/替换/砍掉 → 更新方案 |
| [GGServers：如何做连贯、平衡、耐玩的整合包](https://ggservers.com/blog?p=3088) | 先性能基线再加内容；按波次加模组；统一配方/矿石/掉落；干净实例和服务器 soak 测试 | 底座包含性能/界面基础；内容按波次加；测试矩阵 |
| [universal-modder 逆向工程方法论](https://github.com/rehan-remade/universal-modder/blob/6a8865ae171b406f50892c7f46fc5f45655269eb/.agents/skills/reverse-engineering/SKILL.md) | 规则零：读真实代码/数据，不猜；先垂直切片，再批量；反编译产物不进仓库 | 源码证据表、垂直切片、反编译源码只读 |

## 改动

### 技能层

`modcrafting-plan/SKILL.md`：

- 新增 §3.6“开发前源码复盘（必做）”：锁定版本/映射，逐条查原版类/注册表/数据路径/事件钩子，候选模组查源码/文档/配置，写“需求 × 源码证据”表；没有证据就标“未验证”，并写验证方法和最晚阶段。
- §4 重写为“两份方案文件”：
  - `.modcrafting/plan.md`：用户版大白话摘要，不含类名、工具名、schema、长模组清单。
  - `.modcrafting/plan.agent.md`：Agent 版完整开发指导，含源码证据、底座包 manifest、完整模组/内容清单、配置/任务/地图、阶段验收、测试矩阵、风险/回滚、决策日志、进度。
- 整合包改为“粗糙底座包 + 边做边想”：
  - 底座包 = 锁定版本/加载器/Java + 性能/界面基础 + 核心玩法 5–10 个模组 + 最小配置 + 测试世界/专用服务器检查；粗糙、内部用、不上发布。
  - 其余模组允许 `候选`/`待验证`，写清验证方法和最晚决定阶段；核心循环所需模组必须在方案确认时定下。
  - 阶段 0 底座包 → 1 核心循环垂直切片 → 2 内容波次 → 3 功能完整 → 4 Beta/稳定化 → 5 发布/更新；Beta 前冻结模组清单，世界生成在 1.0 前锁定。
  - 迭代循环：试玩 1–2 小时 → 记录保留/替换/砍掉 → 更新 Agent 版 → 里程碑更新用户版。
- 单模组改为“垂直切片 + 迭代”：先做最小可玩内容，再补完整内容、兼容/平衡、发布准备。
- 增加测试矩阵、决策日志、待验证/待决策清单、两个文件的同步规则和 7 问自检。
- 词典补充底座包、垂直切片、源码复盘、决策日志、内容冻结、用户版/Agent 版；常见错误补充“没做源码复盘”“用户版写成技术文档”“底座包做成完整包”等。
- 末尾增加“专业做法参考”，链接到上述公开资料。

`plugins/modcrafting-claude/skills/modcrafting-plan/SKILL.md` 由 `pnpm run claude:stage` 生成，不手改。

### 测试

`scripts/hosts/agent-packs.test.mjs` 的契约测试改为检查：

- 两个文件名 `plan.md` / `plan.agent.md`；
- 源码复盘、需求 × 源码证据、底座包、垂直切片、边做边想、迭代、内容冻结、决策日志、用户版/Agent 版、测试矩阵等关键词；
- 禁止退回“方案阶段就把整包规划完整”“方案确认前必须填满”“固定 8 段”。

## 关键决策

- **底座包不是完整包**：底座只要证明版本、性能、核心循环可行；完整内容按波次迭代，避免开工前过度设计。
- **允许候选，但不允许没有验证计划**：非核心模组可以是候选/待验证，但必须写清验证方法和最晚决定阶段。
- **用户版和 Agent 版分开**：用户版负责拍板，Agent 版负责实现；同一轮内同步，不能互相矛盾。
- **源码是唯一事实来源**：方案里的“能做/不能做”必须有类/注册表/数据路径证据；工具结果不是授权。
- **不新增运行时 schema**：两个方案文件仍是 Markdown，不引入机器解析，避免和工作台强耦合。
- **测试分层**：服务端 GameTest 不能冒充客户端验证；渲染/输入/界面/计时类问题要客户端测试或手动清单。

## 验证方式

- `pnpm run hosts:test`：40/40 通过，含更新后的双文件/底座包契约测试。
- `pnpm run claude:stage`、`pnpm run claude:check`：通过，Claude 插件副本与源技能一致。
- `pnpm run plugin:validate`、`pnpm run agent-packs:validate`：通过。

未执行：真实宿主重载后用同一句整合包需求跑一次“源码复盘 → 两份方案 → 底座包”的完整实测；真实 Minecraft 源码检索和游戏内底座包验收也未在本轮执行。

## 边界与后续

- 本期只改技能、测试与归档，不改 MCP 工具、工作台面板或数据结构。
- 方案质量仍取决于源码是否可读、候选模组信息是否真实、用户是否回答关键问题；这些都要在 Agent 版里标“已验证/未验证”。
- 后续可考虑把底座包 manifest 和决策日志做成工作台可勾选的面板，但本期不做。
