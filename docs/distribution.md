# 分发产物与发布流程

一份已验证的运行时 bundle，四条出口。所有出口共用 `bundle.json` 契约，版本号只在根 `package.json` 维护。

## 依赖关系

```
plugin:build      → plugins/modcrafting-fabric/dist/mcp-server.js
plugin:stage      → temp/plugin-artifacts/modcrafting-fabric   （8 文件 + skills 白名单）
bundle:stage      → temp/bundle-artifacts/modcrafting-bundle   （+ bundle.json 指纹清单）
candidate:build   → temp/candidate-artifacts/run-*/{product,distribution,candidate.json}
release:npm       → temp/npm-artifacts/{modcrafting,modcrafting-mcp,modcrafting-skills}-<v>.tgz
release:offline   → temp/offline-artifacts/ModCrafting-Offline-v<v>.zip
release:qq        → temp/qq-artifacts/<tag>/{announcement.txt,待上传/安装包/ModCrafting-<tag>.zip,待上传/演示视频/…,qq-kit.json}
agent-packs:stage → temp/agent-packs                            （11 个宿主的原生包/starter pack）
release:package   → 9 个 Release 资产（含 SHA256SUMS 与 Release-Info）
```

`bundle:stage` 必须在 `plugin:stage` 之后、`release:package` 之前运行；CI 已按此顺序接线。

资产可重入：`pnpm run release:upload -- --directory <本地 release 目录> --tag v0.1.8`。Release 不存在时创建，已存在时用 `gh release upload --clobber` 覆盖并重新断言 Latest/prerelease；上传前会按 `SHA256SUMS` 逐个校验 9 个文件。

QQ 群交付在 GitHub Release 与 npm 之后执行：`pnpm run release:qq -- --tag vX.Y.Z` 生成可直接粘贴的群公告（≤600 字）、每版单文件的 QQ 安装包（解压一次即用，可选插件收在包内 `可选插件/`）与上传目录，详见 [`docs/qq-group.md`](qq-group.md)；`release.yml` 在每次发布末尾自动生成同名工作流产物。

## bundle.json 契约

```json
{
  "bundleVersion": 1,
  "name": "modcrafting-fabric",
  "version": "0.1.8",
  "minecraft": "1.21.4",
  "entry": "dist/mcp-server.js",
  "skills": ["fabric-game-validation", "fabric-mod-development", "modcrafting-plan", "modcrafting-start"],
  "cli": "cli/bin/modcrafting.mjs",
  "dataPlaceholder": "MODCRAFTING_DATA",
  "files": { "dist/mcp-server.js": "<sha256>", "cli/bin/modcrafting.mjs": "<sha256>", "...": "..." }
}
```

安装器在解包到 `versions/<version>/` 之前校验每个文件的 SHA-256；任一不符即中止，不写宿主配置。

`cli/` 是 `packages/modcrafting-cli/{bin,lib}` 的原样拷贝，外加一个只含 `name/version/type` 的 `cli/package.json`（让 `cliVersion()` 能读到版本）。工作台里的“更新插件”会用当前 bundle 自带的这份 CLI 执行 `update --bundle-version <最新版> --json`，因此不依赖本机 npm/npx，也不需要把安装逻辑写第二份。`stage-bundle` 把它计入 `bundle.json` 哈希，`package-npm` 把它一并放进 `modcrafting-mcp`，离线和 MCP Release 资产随整个 bundle 自动携带。

## npm 包

| 包 | 内容 | 用途 |
|---|---|---|
| `modcrafting` | 根仓库 `files` 白名单（CLI + PROMPT.md + docs/install.md） | `npx -y modcrafting@latest`（向导）或 `install ...`，与 `npx github:...` 同一份代码 |
| `modcrafting-mcp` | `dist/mcp-server.js`、assets、skills、cli、bundle.json、启动 shim | 宿主 `.mcp.json` 里用 `npx -y modcrafting-mcp@<v> --web`（`--web` 才会启动可视化工作台） |
| `modcrafting-skills` | 4 个 `SKILL.md` + `index.json` | 只想要技能时使用 |

三者的 `version` 在打包时从根 `package.json` 注入，没有第四个需要手动 bump 的文件。`modcrafting` 是文档里的主安装入口，GitHub npx 与离线包作为备用；仓库目前尚未把 `modcrafting` 发布到 npm，正式发布需要仓库配置 `NPM_TOKEN` 并执行 release 工作流。

发布由 `.github/workflows/release.yml` 在 GitHub Release 创建之后执行，`NPM_TOKEN` 缺失时整步跳过；`publish-npm.mjs` 会先 `npm view` 判断版本是否已存在，重跑 tag 不会 403。工作台的自动检查读取同一个 GitHub Release 的 `releases/latest`，所以 CLI 的 `update`、`update --check` 与工作台始终看到同一个“最新版”。

## Release 资产

| 资产 | 用途 |
|---|---|
| `ModCrafting-Qoder-Plugin-<tag>.zip` | Qoder 扩展面板导入 |
| `ModCrafting-Multi-Host-<tag>.zip` | Codex / Claude Code / Qoder CLI / WorkBuddy 插件目录 |
| `ModCrafting-Agent-Packs-<tag>.zip` | 11 个宿主的原生包/starter pack、安装说明与 `pack.json` |
| `ModCrafting-Texture-<tag>.zip` | 独立贴图工作台插件 `modcrafting-texture`（只编辑贴图，可与完整版分开安装） |
| `ModCrafting-MCP-<tag>.zip` | 仅 MCP bundle（安装器联网下载的就是它） |
| `ModCrafting-Skills-<tag>.zip` | 仅技能包 |
| `ModCrafting-Offline-<tag>.zip` | QQ 群离线包（CLI + bundle + 启动脚本 + PROMPT.md） |
| `ModCrafting-Release-Info-<tag>.json` | 版本、commit、target、Observer 指纹、验收边界 |
| `ModCrafting-SHA256SUMS-<tag>.txt` | 全部资产的 SHA-256，安装器据此校验下载 |

资产名带 tag 后缀是有意为之：安装器按 `<Name>-<tag>.zip` 拼 URL。`v0.2.4` 及更早的 tag 使用 `ModCrafting-Fabric-*` 前缀；安装器会先找新名 `ModCrafting-SHA256SUMS-*`，404 时回退旧名，因此老版本仍可下载。安装键 `modcrafting-fabric` 保持不变。

## 版本 bump 清单

`X.Y.Z`：Z = 本地验证轮次，Y = 发行版变更，X = 大版本。

1. 根 `package.json.version`
2. `plugins/modcrafting-fabric/.codex-plugin/plugin.json.version`
3. `pnpm run plugin:build`（重新生成 `compatibility.json`，不要手改）
4. `pnpm run plugin:stage && pnpm run bundle:stage`
5. `pnpm run candidate:build`（需要 JDK 21 与 `JAVA_HOME`）
6. `pnpm run product:stage` → `pnpm run host:stage`
7. `pnpm run release:npm` / `release:offline` / `release:package`
8. 推 `vX.Y.Z` tag

CLI 没有自己的版本文件：`modcrafting --version` 直接读根 `package.json`，`install` 默认下载与 CLI 同版本的 bundle。

## 本地边界

以上命令只写 `temp/` 与显式 `--output-root`，不推送 tag、不创建 Release、不发布 npm、不修改宿主配置。真正安装只发生在用户运行 `modcrafting install` 时。
