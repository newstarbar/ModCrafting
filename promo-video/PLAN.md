# ModCrafting 正式宣传片 · 制作方案（66s 紧凑版）

> 本文档为 **Gemini 网页端 + MCP** 后续制作宣传片的交接与执行方案，已对齐仓库 `README.md` 与 `docs/core-contracts.md` 的真实产品边界，并完成信息脱敏。

## 1. 目标与规格

| 项目 | 设定 |
|---|---|
| 成品规格 | **66 秒**（目标区间 60–75s）/ **1920×1080** / **30fps** / H.264（`libx264`, `crf=18`） |
| 投放场景 | GitHub README 封面外链播放 + B 站横屏展示 |
| 技术栈 | **Remotion 4.0 + Three.js 0.170 + DOM/SVG 叠层**（`promo-video/` 独立工程，与根仓库旧 `promo/` 互不干扰） |
| 主角与线索 | **史蒂夫 + 悦灵**主角组合；「一句话到进游戏」纯产品旅程（提示词 → 生成 → 构建 → 进游戏验证），以**末影龙**作为最终高潮作品 |
| 配乐 | `scripts/make-score.mjs` 程序合成配乐与音效（无第三方版权素材），可后续替换为正式音乐 |

## 2. 真实产品边界约束（禁止虚构）

所有界面文案、功能标签与版本矩阵必须严格符合仓库当前真实能力：

1. **真实工作台模块**：仅使用产品实际模块——`概览`、`内容`、`贴图`、`配方`、`界面 (GUI)`、`模型`、`构建`、`搭建回放`、`游戏`、`测试`、`报告`。
2. **多目标矩阵（30 格 = 10 里程碑 × 3 加载器）**：
   - **已真实编译（`build-only`）**：8 个 Fabric 里程碑（`1.20.1 / 1.20.4 / 1.20.6 / 1.21.1 / 1.21.4 / 1.21.5 / 1.21.8 / 1.21.11`）。
   - **已实现未验证（`declared`）**：Forge、NeoForge 与 `26.x`（其中 NeoForge 无 `1.20.1`）。禁止标注“全版本支持”或 `supported`。
   - **游戏内实机测试（Observer V2）**：仅 `fabric@1.21.4` 内置，其他目标需构建后人工验收；测试报告包含「通过 / 失败 / 证据不足」三态。
3. **版本与安装信息**：片尾不写死易过时的具体版本号（或抽为配置常量），重点展示仓库地址与一键安装命令：
   `npx -y github:newstarbar/ModCrafting#release install --auto`

---

## 3. 剧本与分镜（66 秒紧凑主线）

基于 `NOTES.md` 现有 120s 概念片资产，**砍掉与主线无关的拖沓段落（如冗长的开场跑图、独立树洞挖矿、未完待续彩蛋）**，压缩为一条紧凑的「一句话 → 进游戏」产品旅程：

| 时间 | 时长 | 段落 | 画面与产品叙事 | 复用 / 改造基础 |
|---|---|---|---|---|
| 0–6s | 6s | **01 · 提示词入场** | 史蒂夫与悦灵在工作台前就位；Agent 对话框输入一句话需求，46 个 MCP 工具与工作区会话同步激活 | 复用 `WorkbenchScene` + 重绘真实 `概览/会话` 面板 |
| 6–15s | 9s | **02 · 生成小屋（搭建回放）** | 调用 `fabric_build_workspace` 与 `搭建回放`，橡木/白墙/陶瓦方块按真实施工顺序从零搭出森林小屋 | 压缩改造 `CottageScene`（15s → 9s），对齐真实 `搭建回放` 模块 |
| 15–23s | 8s | **03 · 模型编辑（搞笑高光）** | 切到 `模型` 页：悦灵捣乱拉长史蒂夫右臂（`arm_r` × 4.0）够食物面板饼干、缩短腿长变成企鹅步，随后一键还原并同步 | 压缩改造 `ModelScene`（10s → 8s），保留核心喜剧节奏 |
| 23–30s | 7s | **04 · 四连快切（真实模块）** | `贴图`（16/32/64 像素画板）→ `配方`（合成台/熔炉）→ `界面`（Yarn Fabric GUI 积木拼装）→ `构建矩阵`（30 格按 `build-only` / `declared` 真实点亮） | 改造 `MontageScene`（8s → 7s），修正矩阵状态与真实模块标签 |
| 30–46s | 16s | **05 · 高潮作品：末影龙** | 从 `模型/内容` 生成巨型末影龙实体，仰天咆哮、甩尾扫塌体素小屋并破顶飞入夜空星野 | 精剪 `DragonScene`（29s → 16s：保留破舱、咆哮、扫塌小屋、破顶仰拍，删去冗余过渡） |
| 46–53s | 7s | **06 · 锻造装备** | 切入 `内容 + 配方 + 模型` 联动锻造：64px 龙裔盔甲与巨剑逐件装配到史蒂夫身上 | 压缩改造 `ForgeScene`（10s → 7s） |
| 53–60s | 7s | **07 · 构建并进游戏验证** | 触发 Gradle `build` → `BUILD SUCCESSFUL`，跃入夜色世界（`fabric@1.21.4` Observer V2 在线），月光下正面迎击末影龙，冲击波定格并弹出测试 `PASS` 报告 | 合并压缩 `BuildScene` + `NightScene`（14s → 7s），补齐构建→实机验证闭环 |
| 60–66s | 6s | **08 · 片尾定版** | `ModCrafting` 体素 Logo + Slogan「和 AI Agent 一起制作、构建并验证 Minecraft 模组」+ 支持加载器与一键安装命令 | 改造 `EndScene`（去除写死版本号与虚构标签） |

---

## 4. 现有可复用资产清单

`promo-video/` 已包含完整的 Remotion + Three.js 骨架与高精度程序化资产，可直接修改与渲染：

- **时间轴与配置**：`src/constants.ts`（`TIMELINE`）、`src/Main.tsx`、`src/Root.tsx`（含各场景独立 Preview Composition）
- **3D 角色与场景库（`src/lib/`）**：
  - `steve.ts` / `steveSkinData.ts`：64×64 经典皮肤 + 5 种表情 + 呼吸/步态/肘部弯折动画
  - `allay.ts` / `allayModelData.ts`：Blockbench 模型还原（21 cuboid + 振翅/拖尾/发光）
  - `dragon.ts` / `dragonTextureData.ts` / `textures.ts`：原版 1.21.4 末影龙骨架 + 8×4 动态翼膜 + 品红发光鳞片
  - `armor.ts`：64px 盔甲与巨剑模型
  - `moonwood.ts` / `moonwoodData.ts`：64×64×48 体素场景数据与地形高度查询
- **UI 叠层（`src/ui/`）**：`WorkbenchUI.tsx`、`ModelHUD.tsx`、`DragonHUD.tsx`、`ForgeUI.tsx` 及对应 CSS（需按第 2 节真实模块重画精简）
- **音频脚本**：`scripts/make-score.mjs`（需同步更新为 66s 时间轴节拍与音效）

---

## 5. 在 Gemini 网页端通过 MCP 接续制作的步骤

1. **环境准备**（在 `promo-video/` 目录下）：
   ```bash
   npm ci
   npm run audio      # 生成 public/audio/score.wav
   npm run typecheck  # 确认 TypeScript 编译通过
   ```
2. **调整时间轴与场景**：
   - 修改 `src/constants.ts` 中的 `DURATION_SECONDS = 66` 与 `TIMELINE` 各段起止秒数；
   - 按第 3 节精剪 `DragonScene.tsx`、`CottageScene.tsx`、`ModelScene.tsx`、`ForgeScene.tsx`，合并 `BuildScene.tsx` + `NightScene.tsx`；
   - 按第 2 节更新 `src/ui/WorkbenchUI.tsx`、`MontageScene.tsx`（30 格矩阵真实证据等级）与 `EndScene.tsx`（Slogan 与安装命令）。
3. **重编配乐**：
   - 同步修改 `scripts/make-score.mjs` 的 `DURATION` 与各段打击点时间戳，重跑 `npm run audio`。
4. **单帧抽检与成片导出**：
   ```bash
   npx remotion still src/index.ts ModCraftingPromo out/check.png --frame=990
   npm run render     # 输出 out/modcrafting-promo.mp4 (1920x1080 / 30fps / H.264)
   ```
