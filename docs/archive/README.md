# 归档索引

- [2026-12-04] [界面操作纳入 AI 控制守卫](./2026-12-04-gui-guard-coverage.md) — 修复“AI 仍在操控 MC，却没有提示、也不屏蔽玩家输入”的偶发问题：根因是守卫 `off` 时所有 AI 写入口仍执行；Observer 每个写入口（含背包/容器/ESC 等 GUI 动作、玩家状态、资源重载）先 `ensureAiControl()`（manual 拒绝、off 自动切回 ai），Core 每次写入与测试动作前主动激活并在失败时抛 `AI_CONTROL_UNAVAILABLE`；界面内横幅显示当前界面名，光标释放不再限于无界面时；558/558 回归与完整候选构建通过，真实游戏内 GUI 复现未执行。触发：主流程修复自动归档。

- [2026-12-04] [逐步搭建：按编译顺序回放建筑](./2026-12-04-reveal-replay.md) — 编译期为每格记下首次写入顺序并写成 `reveal.json`；builder mod 的 `apply` 加 `reveal: true` 后按该顺序在 tick 上逐批放块（过期 sidecar 回退几何顺序，任何写操作可取消）；工作台新增 `搭建回放` 面板，用 `three` 的 InstancedMesh 回放同一顺序，纹理只从本地客户端缓存内联；工具数保持 47；typecheck、builder compileJava、24+10+10+20 项定向测试与 556 项回归通过，真实游戏内回放与面板点击未验收。触发：大功能自动归档。

- [2026-12-04] [设计规范与参数化生成器](./2026-12-04-design-guide-and-generators.md) — 新增六个生成器（cottage/tower/cone/wall/arch/roof，四种材质风格），`generate` 直接产出完整且零警告的 BuildSpec；`template` 返回设计指南与调色板含义；设计检查补 `NO_PLINTH`/`ROOF_SHALLOW`/`LOW_STOREY`/`WINDOW_MISALIGNED`，并修掉平墙统计内部面、片段被报悬空、拱门/城墙被报缺屋顶三处误报；typecheck、20 项建筑测试与 549 项回归通过，真实游戏内验收未执行。触发：大功能自动归档。

- [2026-12-03] [离线建筑工作区：BuildSpec → 结构 NBT → 游戏内工位](./2026-12-03-offline-build-workspace.md) — 新增 `fabric_build_workspace`：Agent 不开游戏就能写 BuildSpec、做设计检查（平墙/缺屋顶/悬空）、渲染 PNG 预览，并确定性编译为原版结构 NBT 保存到 `.modcrafting/builds/`，`structurePath` 直接交给 `minecraft_build_studio`；工具数 46 → 47，技能与 agent pack 改为先离线编译再进工作室；typecheck、16 项新测试与 544 项回归、47 工具冒烟通过，真实游戏内 open/apply 未验收。触发：大功能自动归档。

- [2026-12-02] [开发前方案优化：集中确认、分级证据与开发交接](./2026-12-02-predevelopment-planning-refinement.md) — 保留逐条需求核对并集中确认；区分只读调研与确认后源码生成/探针；补充证据级别、缺口验证与已有方案续做；底座启动与核心切片分开验收，取消模组数量和启动时长硬指标。触发：方案主流程优化。

- [2026-12-02] [方案工作流 v2：双文件、源码复盘、底座包迭代](./2026-12-02-detailed-modpack-plan.md) — `modcrafting-plan` 改为两份方案文件：`plan.md` 用户版大白话摘要 + `plan.agent.md` Agent 版完整开发指导；新增开发前源码复盘（类/注册表/数据路径证据）、粗糙底座包（性能/界面基础 + 核心玩法 5–10 个 + 最小配置）、垂直切片、内容波次、Beta 冻结、决策日志与测试矩阵；调研 Fabric Wiki、FTB、GGServers 与通用逆向工程做法并写入参考；40/40 宿主测试、Claude 副本、插件与 agent-pack 校验通过，真实宿主重载与游戏内底座包验收未执行。触发：主流程修复自动归档。

- [2026-12-01] [批量游戏测试：一次调用多个用例与单 JVM 无头执行](./2026-12-01-test-batch-speed.md) — 新增 `minecraft_test_batch`（1–20 个场景）：live 在同一测试世界顺序执行，无头把全部场景交给同一个 `runGameTest` JVM 并逐场景重置/采集/判定；返回紧凑结论表、完整报告写 `reportPath`，缺失场景仍为 INCONCLUSIVE；typecheck、529 项回归、46 工具冒烟、宿主/WorkBuddy 检查通过，真实 Gradle 双场景探针 PASS，真实图形客户端 live 批量未验收。触发：主流程与测试链路调整自动归档。

- [2026-12-01] [无头 GameTest、Quick Play 与安全资源重载](./2026-12-01-headless-gametest-and-reload.md) — 已有测试世界用 Quick Play 跳过标题；测试世界内 `/v2/reload` 同时刷新服务端数据包与客户端资源；`minecraft_test_start` 增加 `mode` auto/live/headless，服务端可验证用例走 `runGameTest`，真实 Gradle 探针报告 PASS；typecheck、525 项回归、45 工具冒烟、宿主/版本/Claude 检查通过，真实客户端 Quick Play 与完整 MCP 无头链路未验收。触发：主流程与测试链路调整自动归档。

- [2026-12-01] [Multi-Host 包 Claude / Qoder 入口补 `--web`](./2026-12-01-multi-host-web-flag.md) — v0.2.8 改了六条宿主入口却漏掉 `stage-hosts.mjs` 的 `hostMcpConfig`，从 Multi-Host 包安装的 Claude/Qoder 用户工作台仍返回 `WORKBENCH_DISABLED`；补参数、收紧断言、更正文档说法；525 项回归与重新 stage 核对通过，真实安装未验收。触发：主流程修复自动归档。

- [2026-12-01] [需求引导修复：复用现成模组、MC 语言翻译、工作台先开、建筑工作室](./2026-12-01-requirement-guidance-repair.md) — 技能改为"先开工作台 → 逐条翻译 MC 机制并确认 → 英文检索词重试 → 建筑走工作室"；所有宿主 MCP 入口补 `--web`，`pack_discover` 接受顶层 `targetId` 并对中文 0 候选给出重试提示；建筑工作室新增 `blank` 空白工位；514 项回归、typecheck、44 工具冒烟、候选构建与 Qoder 打包通过，真实游戏空白工位与 Claude 插件重载未验收。触发：主流程修复自动归档。

- [2026-12-01] [Minecraft 实测提速：服务端等待与 Gradle 配置缓存](./2026-12-01-mc-live-test-speed.md) — 构建/准备/测试状态支持 `waitMs` 服务端等待与 `brief` 小状态，`minecraft_test_start` 默认等 10 秒直接拿 verdict；进游戏迭代改用 `classes`，Gradle 8+ 开启配置缓存并保留 `--no-daemon` 的进程树归属；typecheck、510 项回归、44 工具冒烟与宿主/版本检查通过，真实游戏首用验收未重跑。触发：主流程与构建链调整自动归档。

- [2026-12-01] [AI 实测窗口后台运行与手动接管](./2026-12-01-background-ai-control.md) — 测试窗口后台出现不抢焦点，`/v1/input-guard` 三档控制（ai/manual/off）屏蔽人类键鼠并取消 `lockCursor`；F9、工作台与 MCP `minecraft_control`（44 工具）统一接管/交还，manual 下 AI 写入被拒、测试有界暂停并在报告注明；Observer 构建、typecheck、509 项回归、插件打包与真实游戏首用验收通过，F9/焦点等人工交互清单未执行。触发：大功能自动归档。

- [2026-11-30] [Registry 客户端加固：并发、重试与可配置基址](./2026-11-30-registry-client-hardening.md) — 双源并行与进程内共享 client、相同路由请求合并、5xx 与带 Retry-After 的 429 有界重试、缓存回退、按基址隔离缓存、缺 key 预检与可操作 warning；typecheck、全量回归、plugin:build 与 plugin:smoke 通过，真实镜像与宿主内检索未验收。触发：大功能自动归档。

- [2026-11-30] [方案先行：模组/整合包入口技能与防截胡](./2026-11-30-plan-first-skill-routing.md) — 新增 `modcrafting-plan` 入口技能，串联需求确认、MC 翻译、现成模组复用判断与 8 段方案卡；`modcrafting-start`、宿主规则和 CLI/Qoder/WorkBuddy 入口补齐整合包/复刻触发与防截胡路由；同一“三角洲整合包”提示的选择测试由 brainstorming 改为 modcrafting-plan；39/39 宿主测试、249 项 CLI 测试、Claude/Qoder/插件校验通过，真实宿主重载与游戏验收未执行。触发：主流程修复自动归档。

- [2026-11-29] [建筑工作室 commit→apply 断链修复](./2026-11-29-building-studio-apply-latest.md) — 玩家 commit 后的微调不再被 apply 旧 inbox 覆盖：玩家命令使用不早于当前导入的最近一次 outbox 提交，Core 无显式结构时自动回读 outbox 并兼容旧 builder，复制前校验 outbox 的 manifest sha256，较新的导入与缺失 manifest 的中断提交都有明确回退；470/470 回归、typecheck 与 builder `build` 通过，真实 Minecraft 未执行。触发：主流程修复自动归档。

- [2026-11-29] [多平台 / 多版本能力与证据链修复](./2026-11-29-multiplatform-version-integrity.md) — 同步/探针/物化共用同一份 `release.build` 元组，能力表区分具体阻塞与 `probeRequired`，运行时对无 Observer 目标 fail closed，wrapper 校验与 Forge 26.x 结构阻塞补齐；平台层补齐食物映射、NeoForge 元数据路径、TOML 校验、跨 loader 拒绝与非 Fabric 探针内容注入；465/465 回归、typecheck 通过，NeoForge/Forge/26.x 真实编译与 1.21.4 之外的游戏测试未执行。触发：大功能与构建链调整自动归档。

- [2026-11-29] [工作台协作闭环：修订感知刷新、双向事件与成员选择](./2026-11-29-workbench-collaboration.md) — `/api/state` 四个修订指纹驱动面板按需重读且不覆盖草稿；Agent 与浏览器共用一个来源标记的事件流和“协作”面板；整合包成员选择器与 Agent `activeMemberId` 走同一套切换逻辑；414/414 回归、typecheck 与 43 工具冒烟通过，真实宿主点击验收未执行。触发：大功能自动归档。

- [2026-11-29] [整合包工作台可见性修复](./2026-11-29-modpack-workbench-visibility.md) — 会话按绑定路径自动识别 `modpack`（`workspace.json` → 有效工程 → `pack.json`），成员工程的构建/启动/配置不再把工作台降级为单模组；402/402 回归、typecheck 与 43 工具冒烟通过，真实宿主点击验收未执行。触发：主流程修复自动归档。

- [2026-11-29] [整合包依赖闭包导出修复](./2026-11-29-modpack-dependency-closure-export.md) — 锁条目增加 declared/dependency 来源，drift 不再把 solver 补出的必需依赖判成过期，导出自动带上依赖闭包；398/398 回归、真实 Modrinth 10 模组/12 文件 `.mrpack` 验证通过。触发：主流程修复自动归档。

- [2026-11-23] [整合包创作、分级改造与三栏工作台](./2026-11-23-modpack-authoring-and-tiered-transform.md) — 双源发现/底座/求解/锁/`.mrpack`+Prism 导出、桥接工程、L1–L4 许可证门与审计、三栏 shell 与实例 scope；366/366 回归、43 工具冒烟通过，真实网络/编译/实机未验收。触发：大功能自动归档。

- [2026-11-16] [多渠道安装与分发](./2026-11-16-installer-distribution.md) — 零依赖 CLI（15 宿主适配）、`bundle.json` 单一运行时契约、npm 三包、MCP/Skills/Offline 三类新 Release 资产、GitHub 与 QQ 群一句话安装；57 项 CLI 测试与分发相关回归通过，真实 `npx github:` 待干净 runner 冒烟。触发：大功能自动归档。

- [2026-11-08] [WorkBuddy 生态适配](./2026-11-08-workbuddy-adapter.md) — 插件包 + 专家包双形态、Hooks 三件套（会话预热/会话守卫/输出瘦身）、`ui://` 内联卡片、工作台走宿主内置浏览器、`--plan` 无头回归；三宿主 36 工具零回归，内联卡片与专家市场待真实宿主验收。触发：新增宿主与主流程调整自动归档。

- [2026-10-26] [AI 3D 体素模型专项功能](./2026-10-26-ai-voxel-model.md) — `fabric_voxel_workspace` 语义体素 DSL + 确定性编译（贪心网格/图集/PNG）+ Three.js 体素画布；方块/物品首轮闭环；128/131 回归（3 项为既有无关失败）。触发：大功能自动归档。

- [2026-10-26] [知识库随工程存放](./2026-10-26-project-knowledge-storage.md) — 四个知识工具与工作区校验支持 projectPath，知识资源默认存入工程 `.modcrafting/`，后端目录兜底；122/123 回归（1 项为既有未跟踪残留）。触发：主流程存储位置变更自动归档。

- [2026-10-19] [Fabric Plugin GitHub Actions 与 Release 规则](./2026-10-19-plugin-github-release.md) — 将 CI 改为当前插件与工作台验证；按版本 tag 构建 Observer V2、Qoder 桌面 ZIP 和跨宿主发布包，显式校验分支/版本并保留旧 Desktop Release 历史。

- [2026-10-18] [测试实例准备、任务会话隔离与工作台重排](./2026-10-18-test-session-workbench.md) — session 配置和归属、真实首次启动自动进专用世界、Agent 推荐的单工作区及窄屏导航；插件 114/114 回归与首次启动真实玩法验收。触发：运行时、Agent 行为及工作台流程大改自动归档。

- [2026-10-18] [Qoder 实测问题的整链修复](./2026-10-18-qoder-experience-repair.md) — 配套桥接组件随包、Java/缓存一致性、按需资源、浏览器工程定位与通俗引导；113 项回归及真实游戏 2 正例/2 反例匹配。触发：复杂修复与交付流程调整自动归档。

- [2026-10-16] [Core/MCP 重构分支交付](./2026-10-16-core-mcp-git-delivery.md) — Git 导出/共享 Store 复建、提交范围与草稿 PR 边界；统一 CSS 行尾以稳定 bundle 哈希。触发：构建修正自动归档。

- [2026-10-16] [R4 MC 界面创作工作台](./2026-10-16-mc-gui-workbench.md) — 三类布局/六类组件、原生 Screen/HUD、安全写回与 22 工具；实机正反例、持久化和绘制顺序修复，独立可体验候选。触发：核心创作模块自动归档。

- [2026-10-16] [浏览器 MC 贴图读取修复](./2026-10-16-browser-minecraft-textures.md) — 本机客户端缓存准备、模型继承/工程纹理、配方槽位与新建预览；98 项回归，60/60 首屏解码与安装后验证。触发：核心素材链路修复自动归档。

- [2026-10-16] [R3 内容参数工作台](./2026-10-16-content-parameter-workbench.md) — 六类参数/纹理与安全写回、21 工具、9 PASS / 3 预期 FAIL 及补验 3 PASS，独立可体验候选；Qoder 新版聊天保留待验收。触发：核心创作模块自动归档。

- [2026-10-15] [配方工坊与真实游戏合成](./2026-10-15-recipe-creator-workbench.md) — Web 拖放/保存/冲突保护、20 工具、两次实际合成 PASS 与两项反例 FAIL；保留后续创作能力和 Qoder 新版聊天验收。触发：核心创作模块自动归档。

- [2026-10-15] [真实桌面宿主接入](./2026-10-15-real-desktop-host-integration.md) — 记录此前 Codex 原生连接与 Qoder 登录桌面只读调用，区分隔离 CLI 验收。

- [2026-10-15] [本地候选固化与真实模组首次使用验收](./2026-10-15-candidate-real-mod-validation.md) — 源码提交 74e8504、独立 Store 安装/82 项验证、Observer 源码组装与真实兑换物品 2 PASS / 2 FAIL，Qoder 调用继续待验收。触发：Core/构建/验收流程自动归档。

- [2026-10-15] [Desktop 默认入口退役与工程路径迁移](./2026-10-15-desktop-retirement.md) — 独立迁移/读回、默认 Core/MCP 入口与旧自动发布退出；80/80 回归、真实 Gradle 构建、45 文件交付。兼容源码/数据与 Qoder 调用项保留。触发：Core/构建/发布调整自动归档。

- [2026-10-14] [转型阶段重规划](./2026-10-14-transformation-replan.md) — P2/P3 已本地验收，P4 分发开发完成；73/73 回归、Codex/Claude 原生调用与浏览器备用、三宿主禁用保留数据；Qoder 已连接 19 工具，调用待登录环境，P5 未开始。触发：工作主线、核心/构建与展示/分发模块自动归档。

- [2026-10-14] [P2 统一验收摘要与 Fabric-Bench MVP](./2026-10-14-acceptance-fabric-bench.md) — 离线 21/21、实机 10/10 预期匹配与基线对照；历史 Desktop 改动按新路线单列审阅。触发：Core/CI 变动自动归档。

- [2026-10-13] [Codex 宿主与真实 Fabric/游戏验收](./2026-10-13-codex-live-mcp-validation.md) — 相对 cwd 修复宿主入口；真实构建及 PASS/FAIL/CLEANUP_FAILED 三条游戏路径通过。触发：集成缺陷/配置修改自动归档。

- [2026-10-13] [P1 独立 MCP 底座与可信验收](./2026-10-13-mcp-foundation-p1.md) — 白名单 Stage、SDK 协议烟测、无伪 PASS 与 finally 清理、独立插件 CI；39 项定向回归通过，真实游戏未验证。触发：Core/构建修改自动归档。

- [2026-10-13] [pnpm Worktree 迁移与基线隔离](./2026-10-13-pnpm-worktree-baseline.md) — Store 硬链接、独立原生产物、npm 基线对照及打包启动/依赖版本修复；保留 CI 既存失败。触发：构建流程修改自动归档。

- [2026-10-05] [上下文窗口归因可视化](./2026-10-05-context-attribution-visualization.md) — 状态栏占比条改为分类分段堆叠 + 明细浮层，诊断导出新增 `### 上下文占用账目`；拉取式读控制器快照、锚定 API prompt_tokens、CJK 修正、exact/near 重复检测与 `unaccounted` 诚实残差。触发：新增核心可观测性模块。

- [2026-10-05] [Skill 技能模块落地](./2026-10-05-skill-module.md) — `SKILL.md` 指令包 + `read_skill` 按需加载；能力声明即门控（`knowledge.read` 全程放行）、md-tree-store 通用覆盖层、electron-free 核心便于单测、`resources/` 需强制入库。触发：新增核心模块。

- [2026-10-05] [Harness 反复错误根因修复](./2026-10-05-harness-repeated-failure-root-causes.md) — 嵌套 Mixin `targets=`、证据门跨步采纳与 `evidence_deadlock` 诚实轮次、计划锁定白名单按能力派生、成员未命中提示嵌套类、`reasoning_content` 通用连续性。触发：修复复杂 bug + 调整 Agent 行为规则。

- [2026-10-04] [默认单厂多模型路由（伴厂专家槽）](./2026-10-04-home-companion-routing.md) — DeepSeek 单厂默认含多模态；伴厂仅补短板/第三方检测；游戏测试模型待评测。触发：产品路由策略重构。

- [2026-10-04] [模型配置入口收敛（4→2）](./2026-10-04-model-config-entry-simplify.md) — 输入区日常选择 + 设置中心连接/高级；退役侧栏重复 API 表单。触发：UX 重构。

- [2026-10-04] [模型路由信号-决策升级](./2026-10-04-model-routing-signal-decision.md) — 规则+可选模型信号、角色×难度档位、真实委派与失败冷却；不引入外部路由运行时。触发：核心 Harness 重构。

- [2026-08-18] [Harness 工具调用管线 Pi 式分层重构](./2026-08-18-harness-tool-pipeline-pi-layering.md) — 按 Provider / Agent Loop / 工具策略分层，修复 index/ID 流式聚合、统一工具快照、协议错误语义、MiniMax Anthropic 适配和可恢复降级。触发：核心 Harness 重构。

- [2026-08-18] [Harness 原子交付与自愈闭环重构](./2026-08-18-harness-atomic-self-healing.md) — 以影子工作区、结构化 BuildReport、诊断驱动修复和持久化 checkpoint 保证验证后原子交付，并支持中断恢复。触发：大功能自动。

- [2026-08-13] [Game-test INCONCLUSIVE recovery](./2026-08-13-game-test-inconclusive-recovery.md) — 将无效测试规格、环境故障与视觉审核从通用澄清链路中分离，并加入有界自动修复与场景版本追踪。

- [2026-08-12] [ModCrafting Fabric Codex 插件抽离](./2026-08-12-modcrafting-fabric-plugin.md) - 新增可独立安装的 Fabric 1.21.4 Codex 插件、共享 Node 核心与本地 MCP；触发：核心模块重构。

- [2026-08-11] [Harness 可靠性重构会话总复盘](./2026-08-11-harness-reliability-session-retrospective.md) — 系统梳理确定性游戏测试、会话恢复、分类与步骤推进、Test Lab、运行态 UX 和去除样例过拟合的完整演进链。触发：开发者主动。

- [2026-08-10] [Harness Test Lab and repair-safety recovery](./2026-08-10-harness-test-lab.md) — real Electron automation, stdio MCP, replay regression, bounded repair scope, and the 2026-08-11 sample-overfitting recovery.

- [2026-08-10] **Agent 对话与游戏测试会话恢复** — 修复计划步骤迁移后遗留的 Mixin 证据推进和 MiniMax 意图分类全量兜底。触发：自动。

- [2026-08-09] [确定性游戏内测试 V2](./2026-08-09-deterministic-game-test-v2.md) — 将“启动/截图即成功”改为宿主控制的 Arrange → Act → Assert → Cleanup 状态机；触发：核心 Harness 重构。

- [2026-08-09] **Harness 工具策略与取消链路重构** — 统一能力目录与超时策略，消除工具白名单漂移和悬挂调用。触发：自动。
- [2026-08-04] **移除 Gitee 下载依赖 · GitHub + gh.xmly.dev 代理加速重构** — 统一 GitHub 资产下载走 gh.xmly.dev 反代，环境产物不再上传 Gitee，Gitee 仅保留 Setup/Portable 浏览器备用入口。触发：自动。
- [2026-08-02] **环境下载、Fabric 初始化与打包可靠性修复** — 统一完整 JDK 在线初始化、离线验证、结构化诊断与 Windows 产物门禁。触发：自动。
- [2026-07-30] **修复 Release 资源生成目录** — 干净的 GitHub Actions 工作区会创建生成索引所需的父目录。触发：自动。

- [2026-08-11] [游戏测试运行时依赖与假就绪修复](./2026-08-11-game-test-runtime-readiness.md) — 基础模组、Observer V2 与运行时就绪契约。

归档规则见 [../archiving.md](../archiving.md)。新条目按日期倒序添加。
