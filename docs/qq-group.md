# QQ 群发布与文件管理

QQ 群文件只允许在根目录新建一级文件夹，文件夹内不能再建子文件夹。所以规则是：**根目录只保留固定分类的一级文件夹；每个文件夹里每个正式版只放一个带版本号的文件；每个文件夹保留最近 2 个正式版，发布更新版本时上传新文件并从第 3 个版本起删掉最老版本。** 不把每版的多个散文件平铺进同一个文件夹，也不按版本在根目录堆文件夹。

## 目录规范

| 一级文件夹 | 放什么 | 文件命名 | 更新策略 |
|---|---|---|---|
| `ModCrafting 安装包` | 放最近 **2 个正式版**的安装包（每个版本一个文件）：`ModCrafting-<tag>.zip`。解压后根目录即 `install.cmd` / `install.sh` / `cli/` / `bundle/`，其他宿主插件 ZIP 与校验清单在包内 `可选插件/` 子文件夹 | `ModCrafting-<tag>.zip`，版本号只在文件名里 | 新版本发布：上传新 `ModCrafting-<new>.zip`；若已有 2 个版本，删除最老的 `ModCrafting-<old>.zip`。更早的版本在 GitHub Release 永久保留 |
| `ModCrafting 演示视频` | 放最近 **2 个正式版**的成片 MP4（每个版本一个文件） | `ModCrafting-开发过程回放-<tag>-1080p60.mp4` | 新版本发布：上传新 MP4；若已有 2 个版本，删除最老的 MP4；raw、中间导出、哈希命名文件永不上传 |
| `MC壁纸` | 现有 9 个壁纸 | 维持现状 | 不动 |

根目录与群文件规则：

- **根目录只出现一级文件夹**（`ModCrafting 安装包`、`ModCrafting 演示视频`、`MC壁纸`），不放任何 zip / mp4 / txt 散文件。
- 一个正式版在群里只占 **2 个文件**：一个安装包 `ModCrafting-<tag>.zip` + 一个演示视频 `ModCrafting-开发过程回放-<tag>-1080p60.mp4`。每个文件夹最多同时保留最近 **2 个正式版**（2 个 zip / 2 个视频），发第 3 个正式版时删掉最老的 1 个版本——既能回退上一版，也不会无限累积。
- 安装包内部用 ZIP 子目录组织（ZIP 内不受 QQ 目录限制）：离线安装内容直接放包根目录，Qoder / Texture / Multi-Host / MCP / Skills 收进 `可选插件/`，**不再把 8 个 Release 资产散着拖进 QQ 文件夹**。
- 容量：群文件 10 GB；群里长期只有 3 个文件夹、约 110 MB 内容（2 个安装包 ~36 MB + 2 个成片 ~72 MB + 壁纸），不需要靠频繁删版本来预防“乱”。
- 不上传：raw 抓帧 / 录屏原片、中间导出、构建日志、未发布版本、本机配置或游戏存档、带哈希文件名的临时文件（例如 `00060a98…_raw.mp4`）。

## 安装包内部结构（解压一次即用）

`ModCrafting-<tag>.zip` 由 `release:qq` 生成，来源是已发布的 Release 资产（先逐个校验 `SHA256SUMS`，再把官方 Offline 包解开放到包根目录）：

```text
ModCrafting-vX.Y.Z.zip
├─ install.cmd / install.sh        # 解压后双击即装（需要 Node.js 22.15+）
├─ PROMPT.md / README.md / LICENSE
├─ cli/ / bundle/                   # 与官方 ModCrafting-Offline-<tag>.zip 内容一致
├─ ModCrafting-更新说明-<tag>.txt    # 安装说明 + 更新内容
└─ 可选插件/
   ├─ ModCrafting-Qoder-Plugin-<tag>.zip
   ├─ ModCrafting-Texture-<tag>.zip
   ├─ ModCrafting-Multi-Host-<tag>.zip
   ├─ ModCrafting-MCP-<tag>.zip
   ├─ ModCrafting-Skills-<tag>.zip
   └─ ModCrafting-SHA256SUMS-<tag>.txt
```

群成员只需要解压一次 `ModCrafting-<tag>.zip`，打开文件夹双击 `install.cmd`；可选插件在 `可选插件/` 里，不占 QQ 群文件列表。Agent Packs（75 MB）与 Release Info 仍只在 GitHub Release（或 CI 工作流产物）提供。

## 群公告规范

- QQ 公告输入框限制 **1–600 字**。`release:qq` 按 UTF-16 长度校验 `≤ 600`（emoji 计 2 个单元，比 QQ 的计数更保守）。
- 置顶永远只保留 2 条：`欢迎来到 ModCrafting!` + **最新正式版公告**。发布新版时勾选「置顶公告」发布新公告，同时取消旧版本公告的置顶或删除它，不再堆叠。
- 公告来源优先级（脚本自动选择）：
  1. `docs/releases/qq/<tag>.txt` —— 人工打磨的文案（推荐；模板见 [`docs/releases/qq/TEMPLATE.txt`](releases/qq/TEMPLATE.txt)）。超 600 字会直接报错，不会静默截断。
  2. 没有专属文件时，自动从 `docs/releases/<tag>.md` 的「新增 / 变更 / 修复」小节抽取要点，并收敛到 600 字以内（兜底）。
- 必备要素：版本号 + 🎉、3–5 条亮点、`群文件「ModCrafting 安装包」下载 ModCrafting-<tag>.zip，解压后双击里面的 install.cmd（推荐）`、一行 `npx` 命令、GitHub Release 链接；不要在公告里为单个宿主（如 Qoder）单列下载条目，可选插件说明留在包内 `更新说明` 即可。

## 每次发布流程

1. 按 [`AGENTS.md`](../AGENTS.md) 的版本规则升版本、跑检查并提交；写 `docs/releases/<tag>.md`（和可选的 `docs/releases/qq/<tag>.txt`）。
2. 打 `vX.Y.Z` 标签并推送。`.github/workflows/release.yml` 自动完成：`candidate:build` → `bundle:stage` → `release:package` → **GitHub Release** → **npm 发布**（`modcrafting` / `modcrafting-mcp` / `modcrafting-skills`）→ `release:qq` 并上传工作流产物 `ModCrafting-QQ-vX.Y.Z`。
3. 需要本地交付时运行：

```powershell
pnpm run release:qq -- --tag vX.Y.Z
# 已有 release:package 输出目录时可离线复用，并附带成片：
pnpm run release:qq -- --tag vX.Y.Z --release-dir "<release 输出目录>" --video "<成片.mp4>"
```

- 不带 `--release-dir` 时，脚本用 `gh release download` 只下载需要的资产，并逐个与 `ModCrafting-SHA256SUMS-<tag>.txt` 核对 SHA-256；带 `--release-dir` 时直接校验本地 release 目录，不会联网。`--video` 可省略，仅复制不改码率、不重新编码。
- 输出目录默认 `temp/qq-artifacts/<tag>/`：

| 产物 | 用途 |
|---|---|
| `announcement.txt` | 直接复制粘贴到 QQ 群公告窗口 |
| `待上传/安装包/ModCrafting-<tag>.zip` | 上传到 QQ 一级文件夹 `ModCrafting 安装包`；一个版本只有这一个文件 |
| `待上传/演示视频/ModCrafting-开发过程回放-<tag>-1080p60.mp4` | 给了 `--video` 才有；上传到 `ModCrafting 演示视频` |
| `qq-kit.json` | 机器可读回执：公告字数、包内布局、文件大小、SHA-256、路径 |

4. 助手交付时必须在回复里直接给出：**可复制的公告全文**、**每个 QQ 文件夹本次上传哪一个文件、是否需要删除最老版本及删除哪个文件**、**旧置顶替换提醒**。
5. QQ 没有开放的上传文件 / 发布公告接口，最后一步由用户手动上传并粘贴公告；脚本和助手只负责生成与校验，不操作 QQ 客户端。

## v1.0.0 迁移与清理（对应 2026-12-31 群文件现状）

| 现状 | 处理 |
|---|---|
| `Plugin插件包——ModCrafting`（只有 10/21 的 `modcrafting-fabric-qoder.zip`，旧版 Qoder 单文件） | 新建一级文件夹 `ModCrafting 安装包`，**只上传 `temp/qq-artifacts/v1.0.0/待上传/安装包/ModCrafting-v1.0.0.zip` 这 1 个文件**；确认后删除旧文件夹（若客户端支持重命名，直接改名即可） |
| `ModCrafting离线环境配置包`（空文件夹，0 文件） | 删除；离线安装已并入 `ModCrafting-v1.0.0.zip` 根目录，不再需要单独入口 |
| 根目录 `real-film-1080p.mp4`（36.2 MB） | 新建一级文件夹 `ModCrafting 演示视频`，上传 `待上传/演示视频/ModCrafting-开发过程回放-v1.0.0-1080p60.mp4`，然后删除根目录旧文件 |
| 根目录 `00060a98e73aee3984dbfd013cfe198e_raw.mp4`（68.1 MB raw） | 直接删除，raw / 中间产物不进群文件 |
| `MC壁纸`（9 个文件） | 保留不动 |
| 置顶 `ModCrafting v0.9.0 已发布 🎉` | 取消置顶或删除，替换为 v1.0.0 公告并置顶；保留 `欢迎来到 ModCrafting!` |

清理完成后，根目录只剩 3 个一级文件夹；两个项目文件夹里各只有 1 个文件（v1.0.0）。后续版本按「保留最近 2 个正式版」滚动：

- 发 `v1.1.0`：上传 `ModCrafting-v1.1.0.zip` 与新成片；**不删除**，文件夹里同时保留 `v1.0.0` 和 `v1.1.0`（共 2 个版本）。
- 发 `v1.2.0`：上传 `ModCrafting-v1.2.0.zip` 与新成片；删除最老的 `v1.0.0`，保留 `v1.1.0` 和 `v1.2.0`。
- 之后每次发版都上传新版并删除最老的一版，每个文件夹始终只有最近 **2 个正式版**；`release:qq` 回执里的 `retention.keepLatestVersions` 固定为 `2`。
