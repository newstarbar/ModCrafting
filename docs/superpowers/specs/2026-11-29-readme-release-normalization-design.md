# README 与 Release 说明规范化

- 日期：2026-11-29
- 分支：`release`
- 状态：已确认，待实现
- 相关：`README.md`、`README.en.md`、`docs/releases/`、`CHANGELOG.md`、`scripts/release/package-release.mjs`

## 1. 问题

当前 GitHub 首页与 Release 页面不符合常见开源项目惯例，具体表现为：

1. `README.md` 首屏被 28 行宿主表占据；安装命令在 60 行之后。
2. 只有中文，没有语言切换入口。
3. 工具数量写死为 36，实际 `registerTool` 为 43。
4. Badge 只有 4 个，缺少版本与社区信号。
5. 缺少 `CONTRIBUTING.md`、`SECURITY.md`、`CHANGELOG.md`、Issue/PR 模板。
6. `PROMPT.md`、`docs/install.md`、`docs/qoder-user-guide.md` 残留旧版本号与旧工具数。
7. Release 说明有三种不同排版：打包器兜底模板（v0.1.8）、手写 A 版（v0.2.1）、手写 B 版（v0.2.3）；均无 `What's Changed`、PR 列表与 `Full Changelog` 比较链接。
8. `v0.2.0` 存在 tag 但无 Release，版本历史有空洞且无解释。
9. 仓库 description 中英混杂，topics 为空。

## 2. 约束

- `pnpm run hosts:check` 会逐字节比对 `README.md` 中 `<!-- hosts:begin -->` 与 `<!-- hosts:end -->` 之间的内容，并与 `docs/install.md`、`docs/hosts.md` 交叉校验。宿主表**内容不可改**，只能调整其在 README 中的位置与包裹方式。
- `scripts/plugin/stage-qoder.mjs` 把 `docs/qoder-user-guide.md` 复制为插件 README；`stage-hosts.mjs` 复制 `docs/host-distribution.md`。这两个文件是分发产物来源，修改需保持其作为独立文档可读。
- `docs/releases/<tag>.md` 是 Release 正文的来源，存在即优先于打包器模板。
- 已发布 Release 的回填会修改 GitHub 上公开页面，需用户明确授权。

## 3. 设计

### 3.1 README 结构

中文为主，英文摘要置顶，完整英文版单独成文件。顺序按“30 秒内完成安装”排列：

1. Logo、标题、一句话定位
2. Badge 行：CI、Release 版本、Node、Minecraft、License、PRs welcome
3. 语言切换：`[简体中文](README.md) | [English](README.en.md)`
4. 英文摘要（4 行）
5. 一句话安装（可直接复制的代码块）
6. 能力概览（4 条 bullet，替代原大表）
7. 演示截图（复用 `plugins/modcrafting-fabric/modcrafting.png`）
8. 支持的 Agent 宿主：整体包入 `<details>`，内部保留 `hosts:begin/end` 标记与表格原文
9. 快速开始：手动安装、离线安装、验证
10. 第一次使用
11. 工作原理
12. 环境要求
13. 开发与验证
14. 文档导航
15. 贡献
16. 许可与声明

`README.en.md` 只覆盖定位、安装、能力、宿主数量与文档链接，不做全文翻译，避免两份文档长期漂移。

### 3.2 Release 说明模板

新增 `docs/releases/TEMPLATE.md`，固定骨架：

```
# ModCrafting Fabric vX.Y.Z
> 一句话摘要
版本元信息表：版本 / 基线 commit / 目标平台 / Node 要求 / 发布日期
## ✨ 新增
## 🔧 变更
## 🐛 修复
## 📦 下载
资产表：文件名 / 大小 / 用途
## ✅ 验证范围
## ⚠️ 已知边界
## 升级方式
**Full Changelog**: https://github.com/newstarbar/ModCrafting/compare/vPREV...vCURRENT
```

`scripts/release/package-release.mjs` 的兜底模板同步改为该骨架，使未编写自定义说明的版本也输出一致结构。

### 3.3 历史回填

- 重排 `docs/releases/v0.2.3.md`、`docs/releases/v0.2.1.md`：内容保留，补元信息表、资产大小表、compare 链接。
- 新增 `docs/releases/v0.1.8.md`，内容取自打包器兜底模板的实际发布正文。
- `v0.2.0` 不补 Release（无资产），在 CHANGELOG 中标注为“tag 已创建但工作流验证失败，未发布”。
- 用 `gh release edit --notes-file` 回填 `v0.2.3`、`v0.2.1`、`v0.1.8` 三个已发布页面。

### 3.4 CHANGELOG

新增 `CHANGELOG.md`，Keep a Changelog 格式，回填 `0.2.3`、`0.2.1`、`0.1.8` 与 `0.2.0` 的未发布状态。此后每次发版先写 CHANGELOG，再抽取为 Release 说明。

### 3.5 社区文件

- `CONTRIBUTING.md`：基于 `release` 分支、CI 门禁清单、PR 描述要求、旧 Desktop 改动不接收。
- `SECURITY.md`：漏洞报告渠道与范围（loopback 服务、安装器写配置、插件包）。
- `.github/ISSUE_TEMPLATE/bug_report.yml`、`feature_request.yml`、`config.yml`。
- `.github/PULL_REQUEST_TEMPLATE.md`。
- 不新增 `CODE_OF_CONDUCT.md`：单作者项目，空壳文件无实际约束力。

### 3.6 元数据与残留

- 修正 `PROMPT.md`（`v0.2.1` → `release`/最新版）、`docs/install.md`（`0.1.8` 示例）、`docs/qoder-user-guide.md`（`0.1.6` 与 36 工具）。
- 仓库 description 改为英文主句 + 中文副句。
- topics：`minecraft`、`fabric`、`mcp`、`ai-agent`、`mod-development`、`claude-code`、`codex`、`cursor`。

## 4. 验收

1. `pnpm run hosts:check` 通过（宿主表未漂移）。
2. `pnpm run cli:test` 通过（未触及安装器逻辑）。
3. README 内所有相对链接可解析。
4. `gh release view` 三个版本的正文结构一致。
5. `gh api repos/newstarbar/ModCrafting` 显示新 description 与 topics。

## 5. 不做

- 不改任何 MCP 工具、安装器逻辑、打包资产命名。
- 不补 `v0.2.0` Release。
- 不改写旧 Desktop 的 `v1.0.0`、`v1.0.1` 页面。
