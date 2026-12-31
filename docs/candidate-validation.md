# 候选包验收记录

本清单区分源码构建、插件接口、浏览器、Minecraft 实机与真实宿主聊天证据。每次正式交付均须如实标注已运行项与未验收项。

## v1.0.0 候选

`release` 工作区（基线 `v0.9.0` / `320a11d`），产品版本 `1.0.0`。落地「开发过程回放」（真实 Prompt 计轮、源码图谱 ≤5 秒舒缓/三路并行巡图、原生 1080p 60fps MP4 逐帧导出、同批贴图/材质体素/材质建筑、断言 PASS 后的真实扩展实机验证与全尺寸无黑边实机舞台），Claude `UserPromptSubmit` 钩子随插件与 MCP bundle 分发并在 CLI 安装时安全合并到 `settings.json`；品牌 Logo 统一为官方图标。

| 项目 | 结果 |
|---|---|
| Core / Widget / View 类型检查 | 通过（`pnpm run typecheck`） |
| 插件回归 | 通过 **648/648**（`pnpm test`，0 失败 0 跳过） |
| CLI 安装器回归 | 265 项：264 通过、1 跳过（`pnpm run cli:test`；新增 `claude-hooks.test.mjs` 验证保留用户 hooks、幂等、卸载只删自身） |
| 插件校验 / Stage / Bundle / Smoke | `plugin:validate`、`plugin:stage`、`bundle:stage`（37 文件，含 `hooks/user-prompt-submit.mjs`）、`plugin:smoke` 通过 |
| CLI 打包 / Claude 副本 / 宿主矩阵 / Agent Packs / WorkBuddy / Bench | `cli:pack:check`、`claude:check`（含钩子防漂移）、`hosts:check`、`hosts:test`、`agent-packs:stage` / `agent-packs:validate` / `agent-packs:test`、`workbuddy:stage` / `workbuddy:validate` / `workbuddy:smoke`、`bench:fabric` 与 `bench:build` 全部通过 |
| Observer 编译与完整候选构建 | JDK 21 `build-candidate.mjs --offline` 通过（候选 `temp/candidate-artifacts/run-eWVtpe`，core bundle `62f234aa…`） |
| 产品与发布打包预检 | `bundle:stage`、`release:npm`（1.0.0 三包）、`package-offline.mjs`、`package-release.mjs --tag v1.0.0` 通过，生成 9 个 Release 资产与 SHA256SUMS |
| 真实 Minecraft 1.21.4 实机端到端验证与 1080p MP4 导出 | 通过（隔离副本工程，2 轮真实 Hook Prompt，Gradle 2/2 通过，Minecraft live `mc_test` 2/2 PASS，扩展实机验证成功录制背包 / 建筑 / 第三人称环绕；导出的 MP4 经浏览器解码为 `1920×1080`、`60fps`、完整时长可 seek，36.17 MiB） |
| 真实 GitHub Release 与 npm 1.0.0 发布核验 | 通过（`v1.0.0` tag 触发的 Release 工作流 run `52980520781`：`validate` 与 `release` 均 `success`；GitHub Release `v1.0.0` 非草稿、非预发布、Latest，9 个资产齐全，`targetCommitish=release`、tag 指向 `543119c`；npm registry 三个包 `modcrafting` / `modcrafting-mcp` / `modcrafting-skills` 的 `1.0.0` 均可下载且 `latest=1.0.0`（发布后 npm 异步审核约 8 分钟入账）；`npm pack` 三包并解包实测 CLI `--version` 输出 `1.0.0`，MCP 包 `bundle.json` 为 `1.0.0` 且包含 `hooks/user-prompt-submit.mjs`） |
| 真实宿主（Qoder 等）登录会话 Chat 端到端 / Builder 建筑工作室 / JDWP HotSwap / 全部 10 里程碑实机矩阵 | **未执行**（相关逻辑由离线测试、MCP Smoke 与 fabric@1.21.4 实机覆盖；其它里程碑按目标能力表执行） |

## v0.9.0 候选

`release` 工作区（基线 `v0.8.0` / `6265481`，含 `bee78b9` witness 机位表单/画廊、`a2cc92e` 美术方向与预设、`4385549` 核心/Observer/Builder 安全加固、`35e3f88` 工作台服务拆分与 MCP 加固、`0f34772` 技能/宿主包、`79bf856` 工作台体验与草稿保护及版本提交），产品版本 `0.9.0`。新增建筑 / 动作 / 物品 / 生物皮肤的美术生成方向与预设、工作台命令面板与草稿保护、移动端适配，并系统加固存储 / ZIP / NBT / CLI 安装器与 Observer / Builder 并发。

| 项目 | 结果 |
|---|---|
| Core / Widget / View 类型检查 | 通过（`pnpm run typecheck`） |
| 插件回归 | 通过 634/634（`pnpm test`；含新增 `harness-art-direction` 与 `harness-audit-regressions`） |
| CLI 安装器回归 | 263 项：262 通过、1 跳过（`pnpm run cli:test`） |
| 宿主矩阵与 Agent Pack 测试 | `hosts:test` 通过 40/40；`agent-packs:test` 通过 35/35 |
| 插件结构校验 / MCP Smoke / 离线 Bench | `plugin:validate`、`plugin:smoke`（`plan: PASS`，默认 16 / 全部 22 工具）、`bench:fabric`（fixture 21/21 匹配：PASS 5 / FAIL 5 / INCONCLUSIVE 11）通过 |
| 宿主矩阵 / Claude 副本 / npm 打包检查 | `hosts:check`、`claude:check`、`cli:pack:check`（47 文件，463505 字节）通过 |
| WorkBuddy / Agent Packs 打包 | `workbuddy:stage` / `workbuddy:validate` / `workbuddy:smoke`（SDK + hooks，16 工具）通过；`agent-packs:stage` / `agent-packs:validate`（11 个宿主包）通过 |
| Observer 编译与完整候选构建 | JDK 21 `build-candidate.mjs --offline` 通过（Observer V2 `2.0.0` sha `05c9c8ac…`、Builder `0.1.0` sha `76e35cb6…`，core bundle `5444d5f7…`，候选 `temp/candidate-artifacts/run-WFApDl`） |
| 产品与多宿主分发 | `bundle:stage` 指纹与候选一致（35 文件，core bundle `5444d5f7…`）；`release:npm`（0.9.0 三个包：47 / 37 / 8 文件）、`release:offline`（64 文件，7010348 字节）、`release:package --tag v0.9.0` 通过，生成 9 个 Release 资产与校验清单 |
| 真实 Minecraft 1.21.4 实机验证（本地构建 `79bf856` + 新编译 Observer/Builder） | 通过 32/32（epic-intro 工程，1600×900 档案：`mod_build build`、`mc_test` live PASS、rejoin `main` 680 帧 / 56.6 FPS / 0 丢帧 / PASS、witness `follow` 234 帧 / 58.4 FPS / PASS、`topdown` 177 帧 / 59.0 FPS / PASS、录制期间并发 snapshot/命令/status 0 丢帧、Observer HTTP 8 MiB/CORS、工作台 HTTP 与 UI 命令面板/草稿保护/报告机位标签/390px 响应式、0 控制台错误）；记录在 epic-intro `docs/verification-v0.8.0-local/` |
| 真实 Claude Desktop 会话加载本地构建并打开工作台 | 通过（新会话 `mod_environment` 返回 `0.8.0`、数据根为 epic-intro runtime，`mod_workbench` `opened:true` 打开系统浏览器；通过仅对该项目生效的 local MCP 覆盖） |
| 真实宿主（Qoder 等）登录会话 Chat 端到端 / Builder 建筑工作室 / JDWP HotSwap / headless 测试通道 | **未执行**（本机验收未逐项执行；相关逻辑由离线测试、MCP Smoke 与 WorkBuddy SDK smoke 覆盖） |
| 真实 npm 发布后的 `npx -y modcrafting@latest` | 通过（`v0.9.0` tag 触发的 Release 工作流 run `52541532314` 的 validate 与 release 均成功：三包发布成功并创建 GitHub Release（9 个资产）；registry 核对 `modcrafting` / `modcrafting-mcp` / `modcrafting-skills` 的 `0.9.0` 均存在且 `latest=0.9.0`；`npm pack` 三包并解包运行 CLI 输出 `0.9.0`，MCP 包内 `bundle.json` 版本 `0.9.0`、4 个技能，skills 包 8 文件；`publish-npm --dry-run` 复核三包均为 already published。未直接运行 `npx -y modcrafting@0.9.0`，以 registry、pack 与工作流日志验证） |

## v0.8.0 候选

`release` 工作区（基线 `v0.7.0` / `0970336`，含 `adb2c20` witness 机位与工作台浏览器自动重开、版本提交），产品版本 `0.8.0`。`capture_sequence` `mode:"frames"` 新增 `view`（`main`/`follow`/`topdown`）witness 机位；工作台实时后端在最后页签断开 90 秒后自动重开浏览器，standby 离线回看接管 8 秒内无页签重连则自动打开一次；会话档案 options.txt 写入 `inactivityFpsLimit:minimized`。

| 项目 | 结果 |
|---|---|
| Core / Widget / View 类型检查 | 通过（`pnpm run typecheck`） |
| 插件回归 | 通过 623/623（`pnpm test`；首次运行 1 例 reload 门控时序竞态失败，重跑通过） |
| CLI 安装器回归 | 263 项：262 通过、1 跳过（`pnpm run cli:test`） |
| 宿主矩阵与 Agent Pack 测试 | 通过 40/40（`pnpm run hosts:test`） |
| 插件结构校验 / MCP Smoke / 离线 Bench | `plugin:validate`、`plugin:smoke`（`plan: PASS`，默认 16 / 全部 22 工具）、`bench:fabric`（fixture 21/21 匹配）通过 |
| 宿主矩阵 / Claude 副本 / npm 打包检查 | `hosts:check`、`claude:check`、`cli:pack:check`（47 文件，456829 字节）通过 |
| Observer 编译与完整候选构建 | JDK 21 `candidate:build` 通过（Observer V2 `2.0.0`、Builder `0.1.0`，core bundle `65e7f01f…`，候选 `temp/candidate-artifacts/run-nbjYRW`） |
| 产品与多宿主分发 | `bundle:stage` 指纹与候选一致（35 文件，core bundle `65e7f01f…`）；`release:npm`（0.8.0 三个包）、`release:offline`（64 文件，6738780 字节）、`release:package --tag v0.8.0` 通过，生成 9 个 Release 资产与校验清单；`release:npm:publish --dry-run` 显示三个包待发布 |
| 真实 Minecraft 1.21.4 实机验证（witness 机位） | 通过（epic-intro 工程，自带电影镜头系统，1600×900 档案，`temp/epic-097/witness*`）：`first_join` 场景 `main` 525 / `follow` 532 / `topdown` 536 帧、`w3` 场景 `follow` 341 / `topdown` 349 / `main` 357 帧、`w2` 场景 `follow` 205 / `topdown` 207 帧、静止场景（`epicintro info`）`main` 85 / `follow` 86 / `topdown` 89 帧均为 PBO 读回、零丢帧、`analysis` PASS；`capture.json`、`frames.json.request` 与返回结果记录 `view`；高分辨率（scale 1、PNG）`rejoin` 场景 3 次录制因丢帧（`wv-rejoin-follow-hi` 98/148 丢 50、`wv-rejoin-topdown-hi` 107/149 丢 42、`w3-rejoin-topdown-hi` 87/131 丢 44）`analysis` 为 INCONCLUSIVE（帧序列不完整，非机位失败） |
| 工作台浏览器自动重开 | 自动测试覆盖（`harness-workbench-live`、`harness-workbench-viewer`）：实时重开链接含 Token / 会话 / 当前视图、冷却、已结束会话不触发、`builtin` 模式不触发、`MODCRAFTING_WORKBENCH_AUTO_REOPEN=0` 关闭；standby 无页签重连才自动打开、有页签重连跳过、opt-out 关闭。真实宿主登录会话中人工观察浏览器弹窗 **未执行** |
| 真实 npm 发布后的 `npx -y modcrafting@latest` | 通过（`v0.8.0` tag 触发的 release 工作流 run `51327078776` 发布三包；registry 核对 `modcrafting` / `modcrafting-mcp` / `modcrafting-skills` 的 `0.8.0` 均存在且 `latest=0.8.0`；`npm pack` 三包并本地 `npm install modcrafting@0.8.0` 后 bin `--version` 输出 `0.8.0`，MCP 包内 `bundle.json` 版本 `0.8.0`、skills 包 8 文件；`publish-npm --dry-run` 复核三包均为 already published。未直接运行 `npx -y modcrafting@0.8.0`，改用本地安装 bin 验证） |
| 真实宿主（Qoder 等）登录会话 Chat 端到端 | **未执行**（本版本未改动宿主聊天链路；自动测试与 MCP Smoke 通过） |

## v0.7.0 候选

`release` 工作区（基线 `94dfe9b`，含 `02e910f` P0、`df7afe6` P1、`a90c1e8` P2 与版本提交），产品版本 `0.7.0`。`capture_sequence` 新增按 tick 单步抓帧（`mode:"ticks"`）、实时全帧录制（`mode:"frames"`）、自动视觉筛查（`analysis`）与基线回归对比（`compare_captures`），并同步工作台、技能与文档。

| 项目 | 结果 |
|---|---|
| Core / Widget / View 类型检查 | 通过（`pnpm run typecheck`） |
| 插件回归 | 通过 618/618（`pnpm test`） |
| CLI 安装器回归 | 263 项：262 通过、1 跳过（`pnpm run cli:test`） |
| 宿主矩阵与 Agent Pack 测试 | 通过 40/40（`pnpm run hosts:test`） |
| 插件结构校验 / MCP Smoke / 离线 Bench | `plugin:validate`、`plugin:smoke`（`plan: PASS`，默认 16 / 全部 22 工具）、`bench:fabric`（fixture 21/21 匹配）通过 |
| 宿主矩阵 / Claude 副本 / npm 打包检查 | `hosts:check`、`claude:check`、`cli:pack:check`（47 文件，456829 字节）通过 |
| Observer 编译与完整候选构建 | JDK 21 `candidate:build` 通过（Observer V2 `2.0.0`、Builder `0.1.0`，core bundle `fceb89cb…`，候选 `temp/candidate-artifacts/run-Zb9OVB`） |
| 产品与多宿主分发 | `bundle:stage` 指纹与候选一致（35 文件，core bundle `fceb89cb…`）；`release:npm`（0.7.0 三个包）、`release:offline`、`release:package --tag v0.7.0` 通过，生成 9 个 Release 资产与校验清单；`release:npm:publish --dry-run` 显示三个包待发布 |
| 真实 Minecraft 1.21.4 实机验证（P0/P1/P2） | 通过：P0 `mode:"ticks"` 7 帧 `worldTick` 117→123 对齐、触发/慢放 5 TPS 恢复/冲突 409/触发失败自动解冻/手动接管拒绝/旧 live 与 MCP 层；P1 `mode:"frames"` 720p 截图读回 138/138 帧（帧尾 4.71ms、55.2 FPS）与 PBO 148/148 帧（1.48ms、59.1 FPS）无丢帧无回退，1080p PBO 79/79 帧（3.62ms）、截图 88/88 帧（9.30ms）、PNG 1× 24/24 帧（2.46ms），冻结场景 v1/v2 仅 ≤1/255 舍入微差，clean HUD、PNG/JPG/scale、错误恢复与 MCP 层；P2 算法探针 6/6（正常 PASS、A-B-A 闪烁、品红/黑缺失纹理、黑帧+flash、静止 INCONCLUSIVE、不完整 INCONCLUSIVE），实机 12/12（动态 PASS、冻结静止 INCONCLUSIVE、基线对比 PASS/FAIL/尺寸不一致 INCONCLUSIVE、越界拒绝、`compare.json`、MCP `compare_captures` 与 `analysis`）。验收脚本与原始结果在 `temp/tick-spike/`（本地证据，未提交） |
| 真实 npm 发布后的 `npx -y modcrafting@latest` | 通过（`v0.7.0` tag 触发的 release 工作流发布三包；registry 核对 `modcrafting` / `modcrafting-mcp` / `modcrafting-skills` 的 `0.7.0` 均存在且 `latest=0.7.0`；`npm pack` 三包并本地 `npm install modcrafting@0.7.0` 后 bin `--version` 输出 `0.7.0`，MCP 包内 `bundle.json` 版本 `0.7.0`、skills 包 8 文件；发布工作流 attempt 2 复核三包均为 already published。本机 `npx -y modcrafting@0.7.0` 直接调用受本机 npm/npx 配置限制未跑通，改用本地安装 bin 验证） |
| 真实宿主（Qoder 等）登录会话 Chat 端到端 | **未执行**（本版本未改动宿主聊天链路；自动测试与 MCP Smoke 通过） |

## v0.6.1 候选

`release` 工作区（基线 `d8db5e4` 加上本版本改动），产品版本 `0.6.1`。安装器新增 Claude Desktop 宿主（`claude-desktop`），并同步宿主矩阵与文档。

| 项目 | 结果 |
|---|---|
| Core / Widget / View 类型检查 | 通过（`pnpm run typecheck`） |
| 插件回归 | 通过 615/615（`pnpm test`） |
| CLI 安装器回归 | 263 项：262 通过、1 跳过（`pnpm run cli:test`，含 `claude-desktop` 自动识别、写入 node 绝对路径、保留其它服务器与设置、幂等、卸载与新建目录用例） |
| 宿主矩阵与 Agent Pack 测试 | 通过 40/40（`pnpm run hosts:test`） |
| 插件结构校验 / MCP Smoke / 离线 Bench | `plugin:validate`、`plugin:smoke`（`plan: PASS`，默认 16 / 全部 22 工具）、`bench:fabric`（fixture 21/21 匹配）通过 |
| 宿主矩阵 / Claude 副本 / npm 打包检查 | `hosts:check`、`claude:check`、`cli:pack:check` 通过；宿主矩阵已更新为 27 个具名宿主 + generic |
| Observer 编译与完整候选构建 | JDK 21 `candidate:build` 通过（Observer V2 `2.0.0`、Builder `0.1.0`，core bundle `f43ce8dd…`） |
| 产品与多宿主分发 | `bundle:stage` 指纹与候选一致；`release:npm`（0.6.1 三个包）、`release:offline`、`release:package --tag v0.6.1` 通过，生成 9 个 Release 资产与校验清单 |
| Claude Desktop 配置布局核对 | 官方 MCP 配置文档 + 本机 `%APPDATA%\Claude\claude_desktop_config.json` 的 `mcpServers` 结构核对；未重启真实 Claude Desktop 做会话验收 |
| 真实 Claude Desktop 重启后加载安装器版本并完成工具调用 | **未执行**（需要人工在桌面应用中确认） |
| 真实 npm 发布后的 `npx -y modcrafting@latest install --host claude-desktop` | 通过（npm 0.6.1 CLI 在隔离 HOME 中安装：下载并校验 v0.6.1 bundle，写入 `claude_desktop_config.json` 的 node 绝对路径与 `versions/0.6.1` 入口，保留其它服务器与设置，生成 `.bak` 与 `state.json`；重复安装 `unchanged`；工作台更新服务识别为 `installer` 模式且 `autoUpdateSupported=true`）；真实 Claude Desktop 重启加载仍待人工确认 |

## v0.6.0 候选

`release` 工作区（基线 `c61f3b5` 加上本版本改动），产品版本 `0.6.0`。新增可选的模组增强工作流 `mod_enhance`（离线检查、测试包装配与试玩反馈），并修复 Claude Desktop 等宿主中后台进程弹出黑色 cmd/node 窗口的问题。

| 项目 | 结果 |
|---|---|
| Core / Widget / View 类型检查 | 通过（`pnpm run typecheck`） |
| 插件回归 | 通过 615/615（`pnpm test`，含新增的 Windows 子进程无黑窗守卫） |
| CLI 安装器回归 | 260 项：259 通过、1 跳过（`pnpm run cli:test`；跳过项为仓库既有的条件用例） |
| 宿主矩阵与 Agent Pack 测试 | 通过 40/40（`pnpm run hosts:test`） |
| 插件结构校验 / MCP Smoke / 离线 Bench | `plugin:validate`、`plugin:smoke`（`plan: PASS`，默认 16 / 全部 22 工具）、`bench:fabric`（fixture 21/21 匹配）通过 |
| 宿主矩阵 / Claude 副本 / npm 打包检查 | `hosts:check`、`claude:check`、`cli:pack:check` 通过 |
| Observer 编译与完整候选构建 | JDK 21 `candidate:build` 通过（Observer V2 `2.0.0`、Builder `0.1.0`，core bundle `9fac7371…`） |
| 产品与多宿主分发 | `candidate:build` 内的 `plugin:build`、`plugin:stage`、`product:stage`、`host:stage` 通过；`bundle:stage` 指纹与候选一致 |
| npm / 离线 / 发布资产打包 | `release:npm`（0.6.0 三个包）、`release:offline`、`release:package --tag v0.6.0` 通过；生成 9 个 Release 资产与校验清单，发布说明与 `docs/releases/v0.6.0.md` 一致 |
| Windows 无黑窗验证 | 本机用新的 WMI 脚本实际拉起 `node.exe` 并枚举顶层窗口：进程存活且控制台窗口 `visible=False`（修复前同类启动 `visible=True`）；守卫测试用临时违规文件确认可拦住缺少 `windowsHide: true` 的调用 |
| `mod_enhance` 离线行为 | `harness-enhance` 覆盖保存/版本冲突/哈希固定、文件事实与未检查项、重复装配与许可证标记、用户反馈、Modrinth 资源选择与校验；不启动游戏 |
| 真实 Claude Desktop 重启后的端到端复测 | **未执行**（本机 WMI/窗口验证与自动测试通过，真实宿主会话需人工确认） |
| 真实 npm 发布后的 `npx -y modcrafting@latest` | **未执行**（需要带 `NPM_TOKEN` 的发布流程） |
| 真实游戏内验证 | **未执行**（本版本未改动 Observer 运行时行为，`mod_enhance` 也不启动游戏） |

## v0.5.0 候选

`release` 工作区（基线 `533475f` 加上本版本尚未提交的改动），产品版本 `0.5.0`。新增「源码之旅」「源码图谱」工作台能力、npm 正式安装入口与安装向导，以及工作台的插件自动检查与确认更新。

| 项目 | 结果 |
|---|---|
| Core / Widget / View 类型检查 | 通过（`pnpm run typecheck`） |
| 插件回归 | 通过 607/607（`pnpm run plugin:test`） |
| CLI 安装器回归 | 260 项：259 通过、1 跳过（`pnpm run cli:test`；跳过项为仓库既有的条件用例） |
| 宿主矩阵与 Agent Pack 测试 | 通过 40/40（`pnpm run hosts:test`） |
| 插件结构校验 / MCP Smoke / 离线 Bench | `plugin:validate`、`plugin:smoke`（`plan: PASS`，默认 16 / 全部 21 工具）、`bench:fabric`（fixture 21/21 匹配）通过 |
| 宿主矩阵 / Claude 副本 / npm 打包检查 | `hosts:check`、`claude:check`、`cli:pack:check`（47 文件，453 KB）通过 |
| Observer 编译与完整候选构建 | JDK 21 `candidate:build` 通过（Observer V2 `2.0.0`、Builder `0.1.0`，core bundle `d40945e6…`） |
| 产品与多宿主分发 | `plugin:stage`、`bundle:stage`、`host:stage`、`claude:stage` 通过，bundle 指纹一致 |
| npm / 离线 / 发布资产打包 | `release:npm`（0.5.0 三个包）、`release:offline`、`release:package --tag v0.5.0` 通过；生成 9 个 Release 资产与校验清单 |
| 工作台更新端到端（本地假 Release） | 通过：浏览器自动检查 → 提示条 → 更新弹层 → 二次确认 → 进度 → “等待重启宿主”；随包 CLI 真实下载校验，安装器 `state.json` 与宿主配置指向 `0.5.0`，`update.lock` 已清理；重复更新为 no-op |
| 真实 npm 发布后的 `npx -y modcrafting@latest` | **未执行**（需要带 `NPM_TOKEN` 的发布流程） |
| 真实宿主重启后加载新版 / 真实 TTY 向导按键 | **未执行**（服务层与纯逻辑已测，真实宿主与终端需人工确认） |
| 真实游戏内验证 | **未执行**（本版本未改动 Observer 运行时行为；仍需按实机验收记录单独确认） |

## v0.4.1 候选

`release` 工作区（基于 `19d88f7`），产品版本 `0.4.1`。将背包/容器/ESC 等界面操作纳入强制 AI 控制守卫，修复守卫 `off` 时 AI 仍写入却无提示/不屏蔽玩家输入的问题。

| 项目 | 结果 |
|---|---|
| Core / Widget / View 类型检查 | 通过（`pnpm run typecheck`） |
| 插件回归 | 通过 558/558（`pnpm test`） |
| 插件结构校验与 MCP Smoke | `plugin:validate` / `plugin:smoke` 通过（`plan: PASS`） |
| 宿主矩阵与 Claude 副本 | `hosts:check` / `claude:check` 通过 |
| Observer 编译与完整候选构建 | JDK 21 `gradlew build` 与 `candidate:build` 通过（Observer V2 `2.0.0` + Builder `0.1.0`） |
| 产品与多宿主分发 | `product:stage` / `host:stage` 通过，bundle 指纹一致 |
| 真实游戏内 GUI 守卫复现 / 工作台控制卡与横幅人工验收 | **未执行** |

## 发布候选门槛

1. **静态检查**：`pnpm run typecheck`、`pnpm test`、`pnpm run plugin:validate`、`pnpm run plugin:smoke`、`pnpm run bench:fabric` 全部通过。
2. **候选构建**：配置 JDK 21 后执行 `pnpm run candidate:build`；确认 Observer V2、Builder 与 MCP bundle 来自同次源码构建并核对 manifest 指纹。
3. **宿主包**：按需产出并校验 Qoder ZIP、WorkBuddy 包、Agent Packs 与 `claude:check` / `hosts:check`；所有 stage 命令不改写本机宿主配置。
4. **首次启动与真实玩法**：在空 session 数据目录验证从冷启动到 `canRunTests=true`，至少覆盖正例、反例与清理检查，分别记录各阶段结果。
5. **宿主端到端**：在真实宿主新会话中验证插件调用；离线单测、SDK Smoke 与旧会话均不可替代。

## 证据记录格式

记录分支与 commit、产品版本、操作入口、数据目录是否为空、准备阶段、当前界面、`bridgeReady`、`canRunTests`、测试 verdict、清理结果与产物 SHA-256。只写实测观察结果，不以浏览器可访问、桥接连通或窗口启动推断玩法通过。
