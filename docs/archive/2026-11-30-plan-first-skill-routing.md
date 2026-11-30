# 方案先行：模组/整合包入口技能与防截胡

**归档日期**：2026-11-30
**触发方式**：主流程修复自动归档
**涉及文件数**：约 27（新增 3、修改 24）
**问题类型**：Agent 技能路由 / 新手需求确认

## 背景

实测会话里，用户只说了一句“做一个完全复刻《三角洲行动》的整合包”，代理先加载了通用 `superpowers:brainstorming`，并打开了通用可视化辅助页，而不是 ModCrafting 的工作台。用户随后提出：制作单模组或整合包前，应先和用户确认需求；把用户的描述翻译成能真正做出来的 MC 语言；判断能否直接使用、参考或修改现成模组；用可视化工具展示；表述要方便新手理解。

这次修复只改 Agent 入口与方案流程，不改整合包求解、浏览器面板或游戏测试实现。

## 根因

1. `modcrafting-start` 的描述只有“做模组/物品/配方/界面”，没有“整合包 / modpack / 复刻 / 还原”等词。“做一个复刻某游戏的整合包”在技能选择阶段没有命中 ModCrafting。
2. 整合包能力（发现、清单、底座、桥接、分级改造）已经存在 MCP 工具和浏览器面板，但技能层没有入口，Agent 即使选中 ModCrafting 也不知道该走哪条线。
3. 宿主规则只写“先读 `modcrafting-start`”，没有“新制作需求先确认方案”和“不要先用通用 brainstorming”的路由。

## 改动

| 区域 | 文件 | 说明 |
| --- | --- | --- |
| 新技能 | `plugins/modcrafting-fabric/skills/modcrafting-plan/SKILL.md` | 入口技能：防截胡、需求确认、MC 翻译、现成模组复用判断、8 段方案卡、打开现有工作台、说人话词典 |
| 入口技能 | `modcrafting-start/SKILL.md` | 描述加入整合包/复刻/还原；正文加“新制作请求先定方案”，补齐 discover/pack/quest 面板路由 |
| 开发技能 | `fabric-mod-development/SKILL.md` | 新制作请求先走 `modcrafting-plan`；整合包走 pack 工具链，不按单工程硬做 |
| 技能清单 | `packages/modcrafting-cli/lib/hosts.mjs`、`scripts/plugin/skill-meta.mjs`、`scripts/plugin/stage-qoder.mjs` | `SKILL_NAMES` 增加 `modcrafting-plan`；Qoder 打包改为复用同一份 `SKILL_NAMES`，避免再次漂移 |
| 宿主规则 | `packages/modcrafting-cli/lib/rules.mjs`、Gemini/Qwen/Kiro 模板 | 新制作/复刻/整合包先读 `modcrafting-plan`；不要先用通用 brainstorming；单模组与整合包分流 |
| 宿主入口 | WorkBuddy agent/workflow/commands、Qoder inspect、CLI `mc-inspect` | 入口命令提示“先确认需求与方案”；工作台命令补齐 discover/pack/baseline/bridge/transform/quest 模块 |
| 文档 | `docs/install.md`、`docs/distribution.md`、CLI README | 技能数 3 → 4，bundle skills 列表同步 |
| 测试 | `scripts/hosts/agent-packs.test.mjs` | 新增“每个技能存在 + plan 技能带防截胡路由”的校验；夹具补第 4 个技能 |
| 测试 | `packages/modcrafting-cli/test/helpers.mjs`、`scripts/test/harness-qoder-plugin.test.ts` | 测试 bundle 与 Qoder 夹具补 `modcrafting-plan` |

## 关键决策

- **新增入口技能，而不是把方案流程塞进 `modcrafting-start`**：`modcrafting-start` 已经承担新手引导、工作台、环境与 session 约定；再塞需求确认会过长，也无法在技能选择阶段用独立描述抢到“整合包/复刻”请求。
- **描述里直接写“Use FIRST”和“不要先用通用 brainstorming”**：Claude Code 没有全局技能优先级字段，能做的是让本项目技能的描述更具体，并在宿主规则里写明替代关系。已经加载通用技能时，正文要求切换。
- **方案阶段不建工程、不装模组**：新目录先只出方案卡；用户确认后才 scaffold 或创建空 `pack.json`。方案文件 `.modcrafting/plan.md` 在目录存在后写入，避免挡住脚手架的空目录检查。
- **复用现有工作台**：整合包用 `overview` 展示阶段，确认后打开 `discover`/`pack`；单模组用 `overview`，确认后进 `content`。这次不新增独立“方案”面板，先把入口和流程跑通。
- **许可证是一等约束**：方案里直接把“直接用 / 改配置 / 桥接 / L1 / L2 / L3-L4 / 自研”写清楚；不可再分发的产物只留本地，不把“参考”说成“复制”。

## 验证方式

- **RED（修改前）**：用实测会话作为失败基线；另用同一句“做一个完全复刻《三角洲行动》的整合包”做选择测试，旧技能描述下代理选择 `superpowers:brainstorming`，理由是“开放式的大型创作需求，需要先澄清范围、玩法与可行性”。
- **GREEN（修改后）**：同一提示、加入新的 `modcrafting-plan` 描述后，代理选择 `modcrafting-plan`，理由是“专门覆盖 MC 整合包与复刻/还原玩法的需求确认阶段，比通用 brainstorming 更对口”。
- `pnpm run hosts:test`：39/39 通过（含新增技能路由校验）。
- `pnpm run cli:test`：249 通过 / 1 跳过。
- `pnpm run claude:check`：通过，Claude 插件副本已包含 `modcrafting-plan`。
- `pnpm run plugin:validate`：通过。
- `pnpm run plugin:stage` 与 `pnpm run workbuddy:stage`：通过；WorkBuddy 包包含 4 个共享技能，`modcrafting-plan` 已注入 `allowed-tools` 与 `user-invocable`。
- Qoder 打包测试 5/5，宿主分发测试 6/6。

未执行：真实 Claude Code 插件重新加载后的新会话实测、真实 Minecraft 游戏内验收。本次没有改 MCP 工具或游戏运行时，这两项不作为本次结论。

## 边界与后续

- 本次没有新增工作台“方案”面板；`.modcrafting/plan.md` 不会在浏览器里渲染，方案主要在聊天中展示，工作台只显示当前阶段和推荐模块。
- 技能选择仍由描述匹配决定；如果某个宿主仍然先加载了通用技能，宿主规则会要求改用 `modcrafting-plan`，但无法从协议层强制。
- 没有升版本；下次发版时按 AGENTS.md 同步根 `package.json`、插件 `plugin.json`、`compatibility.json`，再重跑候选构建与宿主分发。

## 经验教训

- **触发词是产品的一部分**：能力存在但描述里没有用户会说的词，Agent 就找不到入口。“整合包 / 复刻 / 还原”必须和“模组 / 物品 / 配方”一样出现在入口描述里。
- **MCP 能力需要技能层入口**：工具和面板齐全，不等于 Agent 知道什么时候用；技能要把“发现 → 清单 → 底座 → 桥接 → 改造”串成一条线。
- **先用真实失败提示做对照测试**：同一个提示，旧描述选通用技能、新描述选本项目技能，比只读文档更能证明路由修好了。
- **防截胡要写在描述和规则两处**：只写正文不够，因为正文只有在技能被加载后才生效；只写描述也不够，因为其他宿主可能不按描述选技能。
