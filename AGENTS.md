# AGENTS.md

`release` 是当前发布主线（Core/MCP + 可选浏览器工作台）；`main` 仅作只读历史保留，不要向 `main` 合并新产品实现，也不要将旧 Electron、旧 Harness 或 Desktop 迁移链路恢复到 `release`。

## 模块边界

- `packages/modcrafting-core/`：工程、session、配置、构建、Minecraft 运行时、测试、内容/建筑/体素/贴图/整合包逻辑。
- `plugins/modcrafting-fabric/`：薄 MCP 适配层、工具 Schema、内联卡片与浏览器工作台服务；业务逻辑放 Core。
- `packages/modcrafting-view/`：React 浏览器工作台；不引入第二套 UI 框架。
- `packages/modcrafting-cli/`：零运行时依赖的多宿主安装器（`bin` + `lib` + `test`）；**禁止添加 `prepare` 脚本或 `dist/`**，否则 `npx github:` 与 npm 打包会坏。
- `plugins/modcrafting-agent-packs/`：各宿主 Agent Pack 模板；共享 bundle 与 skills 由 `scripts/hosts/stage-agent-packs.mjs` 注入。
- `bridge-mod/`、`builder-mod/`：Minecraft 1.21.4 Observer V2 与建筑工作室模组（构建需系统 JDK 21）。
- `scripts/`：构建、测试、Stage、宿主矩阵、Bench 与发布脚本。
- 详细边界见 [`docs/architecture.md`](docs/architecture.md) 与 [`docs/core-contracts.md`](docs/core-contracts.md)。

## 核心不变式

- **Session 归属**：每个任务显式创建或恢复 `sessionId`；游戏、配置、日志、报告和停止操作必须校验归属，不使用全局“最近实例”。
- **测试就绪门控**：`bridgeReady` 仅代表通信连通，不等于环境就绪；测试必须等待 `canRunTests=true`，失败时报告阶段、阻塞原因与当前界面。
- **配置与草稿安全**：配置仅在显式请求时保存为工程默认，运行中修改仅对下次启动生效；工作台草稿不自动写盘，写回统一走 revision 冲突检查。
- **用户可读输出**：面向新手的 MCP 描述与错误优先说明“发生了什么、下一步怎么做”，避免只抛内部术语。
- **Windows 无黑窗**：任何 `node:child_process` 调用（`spawn` / `spawnSync` / `execFile` / `execFileSync` / `exec` / `execSync`，包括生成器模板里的代码）都必须显式带 `windowsHide: true`；Windows 上通过 `Win32_Process.Create` 启动脱离父进程的后台进程时，必须传入 `Win32_ProcessStartup` 且 `ShowWindow = 0`（SW_HIDE），不得省略启动信息。宿主（尤其 Claude Desktop）没有可见控制台，漏掉就会在用户前台弹出黑色 cmd/node 窗口；`scripts/test/harness-process-windows.test.ts` 会扫描仓库，缺项直接判失败。
- **验收证据分层**：区分离线单测/Smoke、真实游戏运行与真实宿主端到端验收；未执行的项直接标未验证，不混为一谈。

## 验证与版本

- 所有命令以 `package.json` 为准。常规验证：`pnpm run typecheck`、`pnpm test`、`pnpm run plugin:smoke`；改动 CLI/宿主/清单时补跑 `cli:test`、`cli:pack:check`、`hosts:check`、`claude:check`。游戏运行与 `candidate:build` 需系统 JDK 21（`JAVA_HOME`）。
- 版本号 `X.Y.Z`：`Z` = 本地验证迭代，`Y` = GitHub 发行版变更，`X` = 大版本。
- 升版本只手改两处：根 `package.json` 与 `plugins/modcrafting-fabric/.codex-plugin/plugin.json`，再跑 `pnpm run plugin:build` 自动生成 `compatibility.json`（已 gitignore，勿手改）。分发链按 `plugin:stage` → `bundle:stage` → `claude:stage` → `release:npm` → `release:package` 顺序重跑，并通过 `claude:check`。
- 正式发布（打 `vX.Y.Z` 标签）由 `release.yml` 自动完成 GitHub Release + npm；随后运行 `pnpm run release:qq -- --tag vX.Y.Z`（CI 也会上传工作流产物），按 [`docs/qq-group.md`](docs/qq-group.md) 的目录规范在回复里交付**可复制粘贴的 QQ 群公告文本**、**QQ 群文件资源包与上传目录**（每个一级文件夹每版只放一个带版本号的文件，保留最近 2 个正式版，新版上传并从第 3 个版本起清理最老版本，不把散文件平铺进文件夹）、以及**本次上传/清理对照与旧置顶**。QQ 没有开放上传接口，群文件与公告由用户手动上传/发布。

## 安全与交付底线

- `candidate:build`、`plugin:qoder` 与各类 stage 脚本只写本地 `temp/`，不自动修改宿主配置、打 tag、push 或发布。
- 按用户要求或在明确对齐的验证节点提交（`type(scope): summary`，提交前跑相关检查）；只暂存本次明确修改的文件，不动工作区其他未提交改动。
- 禁止提交 `.env`、密钥、本机绝对路径、`node_modules/`、`temp/`、`runtime/` 或本地游戏存档。
- 未经用户明确确认，禁止 `git push` 或创建 PR。
