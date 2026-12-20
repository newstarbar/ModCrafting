# 候选包验收记录

本清单区分源码构建、插件接口、浏览器、Minecraft 实机与真实宿主聊天证据。每次正式交付均须如实标注已运行项与未验收项。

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
