# 美术生成方向与开源参考

这份文档记录建筑、动作、物品贴图、手持模型和生物模型五个模块的审美规则来源、许可核对，以及它们在 Core 中的落点。所有实现均为本项目原创；没有复制第三方源码、贴图或文本，原版资源只通过用户本机游戏路径读取，不进入仓库，也不随模组再分发。

## 1. 开源参考与法律边界（2026-12-24 通过 GitHub API 核对）

| 参考 | 许可 | 我们借鉴的内容 | 是否引入代码/素材 |
| --- | --- | --- | --- |
| [GDPC / GDMC](https://github.com/avdstaaij/gdpc) | MIT | 按场地生成聚落、先满足比赛评审的“可读性”与功能性的思路 | 否，仅概念 |
| [Procedural Structures Mod](https://github.com/RikkTheGaijin/procedural-structures-mod) | CC0-1.0 | 圆塔、穹顶、桥、悬挑、浮岛等参数化原型，以及按主题整套换色的做法 | 否，仅概念 |
| [Craftmatic 架构说明](https://github.com/tribixbite/craftmatic) | MIT（代码）；其内置 Faithful 贴图为 CC-BY-SA，**未使用** | `地基 → 墙 → 楼板 → 楼梯 → 房间 → 屋顶 → 烟囱 → 风格装饰 → 景观` 的生成顺序 | 否，仅流程 |
| [GeckoLib](https://github.com/bernie-g/geckolib) | MIT | 关键帧动画、缓动、并发/分层动画状态的组织方式 | 否，仅概念；本项目自己生成 `ContentAnimations` |
| [ItemTransformHelper（维护分支）](https://github.com/ThexXTURBOXx/ItemTransformHelper) | Unlicense | 交互调整物品在 GUI/第一人称/第三人称/掉落物/展示框中的 `display` 变换 | 否；数值另行对照本机 `item/handheld.json` |
| [pixel-style-texture-generation](https://github.com/Perarisu/pixel-style-texture-generation) | MIT | 像素图标的格点构图、明暗选色与居中检查 | 否，仅概念 |
| [minecraft-numen 建造知识](https://github.com/Dwinovo/minecraft-numen) | LGPL-3.0 | 屋顶四带、坡度、墙面纵深与室内陈设比例的**背景研究** | 否，未复制任何文本/代码/素材 |
| [Blockbench](https://github.com/JannisX11/blockbench) | GPL-3.0 | 盒式 UV 与模型约定的一般背景 | 否 |

风险控制：
- 只把 MIT / CC0 / Unlicense 材料作为可自由借鉴的来源；LGPL/GPL 项目只用于读思路，不复制代码或文档措辞。
- 不打包任何第三方贴图、模型或截图；`synthesize` 的像素图全部由本项目代码按语义角色绘制。
- 原版方块 ID、纹理路径和 `item/handheld` 变换值在运行时从用户本机游戏/JAR 读取或参照，不把 Mojang 资源写进仓库。

## 2. 建筑：从“方盒子”到可读的体量

拆解出的可执行原则（已写入 `BUILD_GUIDE` 和生成器）：

1. **先体量，后细部**：主屋 + 侧翼/门廊/塔楼/交叉山墙，先让 3 秒剪影有高低变化。
2. **屋顶四带**：`ridgeBlock`（屋脊压顶）、`eaveBlock`（檐口饰带）、`endBlock`（山墙填充）、檐口板/檐底（soffit）。`roof` op 新增 `eaveBlock`；檐口斜坡与下层瓦面分开着色。
3. **出檐 1–2 格**：给墙面投下真实阴影；平顶必须有女儿墙与压顶。
4. **墙面纵深**：台基两层（底层石作 + 外扩 1 格的墙裙圈）、墙裙/腰线、转角柱/扶壁/壁柱、门窗内凹、门窗侧板。
5. **比例与对齐**：可走动净高 ≥3；门 2 高 + 门框 + 雨棚 + 两级台阶；窗 1×2，同一层同一 `y`，按 3 格节奏成列。
6. **配色 60-30-10**：3–5 种材质，屋面与墙体必须有明度差；风化只落在台基/墙脚，概率 0.03–0.1。
7. **过程**：`template` → `generate`（`cottage`/`lodge`/`pagoda`/`bridge`/`manor`/`tower`/`cone`/`wall`/`arch`/`roof`/`terrain`）→ `validate` → `preview`（iso/front/side/sheet）→ `save` → 游戏内 `mc_build_studio open/apply`。

对应代码：
- `packages/modcrafting-core/src/build-guide.ts`：`BUILD_GUIDE`、`BUILD_REFERENCES`、各生成器说明。
- `packages/modcrafting-core/src/build-spec.ts`：`roof.eaveBlock`；新增设计 lint：`ROOF_FLUSH`（无出檐）、`ROOF_BLENDS`（屋面与墙同材）、`PALETTE_MONOCHROME`（少于 3 种方块）；修正楼梯/台阶屋顶斜向相接被误报 `FLOATING` 的问题。
- `packages/modcrafting-core/src/build-generators.ts`：7 种风格（medieval/rustic/classic/modern/nordic/eastern/desert），新增强化版 cottage/lodge/pagoda/bridge/tower/cone/wall/arch/roof/manor；每份预设都必须通过 lint，参数极端值（48×48、24 宽 8 层塔、96 长 16 高墙等）也有测试。
- 工作台入口：`mc_build_workspace` 的 `template` 返回指南、参考与全部生成器。

## 3. 动作：关键帧 + 触发层

- 生物外观新增可选 `appearance.animations`：
  - `duration` 秒，`loop`，`trigger ∈ {idle, walk, attack, use, hurt, manual}`；
  - 轨道 `{ bone, type: rotation|translation|scale, keys: [{ time, value:[x,y,z], easing: linear|smooth }] }`；
  - 关键帧必须从 0 开始、到 `duration` 结束并严格递增；`bone` 必须指向现有部件；比例 `scale=1` 为原大。
- 语义：`idle` 常驻循环；`walk` 按步幅强度混合，并取代同骨骼的旧步态；`attack/use/hurt` 自动/手动触发；`manual` 用 Java `playAnimation("wave")` 调用。`swingHand` 自动触发首个 attack 动作，受伤与使用物品分别触发 hurt/use，一次性动作结束后自动回 idle。
- 生成代码：`ContentEntity` 用 `DataTracker` 同步动作名/经过 tick/持续时间；`ContentEntityRenderState` 把状态交给渲染器；`ContentAnimations` 直接按骨骼 id 取 `ModelPart`，因此肘、膝、腰、尾、翼等任意深度子关节都可驱动（原版 AnimationHelper 只查根的直接子级）。
- 预设骨架：`humanoid`、`quadruped`、`bird`、`golem`；每套附带 idle/walk/attack/hurt 等起始关键帧。`content template` 返回 `rigPresets`、`animationPresets`、`animationGuide`；工作台“生物外观”里可以套用整套动作并在 3D 预览播放。

## 4. 物品贴图与手持模型

- **物品图标**（`item-art.ts`）：14 个原型（sword/dagger/spear/pickaxe/axe/shovel/hoe/hammer/staff/bow/shield/potion/food/gem），支持 16/32/64 原生网格；固定左下→右上对角线、独立握柄/护手或刃头、1 px 深色描边与透明留白；16 个材质色系（iron/gold/diamond/netherite/amethyst/emerald/ruby/copper/obsidian/frost/ember/jade/royal/crimson/wood/stone）。32/64 会细分并加入克制的材质颗粒，避免质检判成最近邻放大。
- `mod_texture` 新增 `synthesize`：根据 `textureId` + `archetype` + `material`（或描述推断）直接产出候选，返回 `candidateId`、`image`、质检、`rows` 与 `heldModel` 建议；`prompt` 也会返回同一套构图规范与 `synthesis` 参数，便于宿主有图像模型时二选一。
- **手持模型**（`held-models.ts`）：将同一张 16×16 图标语义网格挤出为 3 通道深的体素模型（主体 2 格、握柄/饰件 3 格、描边/弦 1 格），再交给既有 `voxel` 编译链路生成模型 JSON 与图集。物品模型在 16³ 模型空间中居中（z 轴 6.5–9.5），`display` 采用原版 `item/handheld` 的 GUI/地面/固定/第一人称/第三人称数值。
- 内容对象新增 `held: { archetype?, material?, description? }`（仅 item/food/tool，和 `voxel` 互斥）；保存时自动替换平面 `item/handheld` 模型，并保留 1.21.4 `items/<name>.json` 定义与图集纹理。`voxel_template` 对 item 直接给出三维钻石剑示例。

## 5. 生物模型与皮肤

- 新骨架预设（`entity-appearance.ts`）四套；`entity-art.ts` 的 `paintEntityAppearanceSkin` 按 UV 面逐块绘制：受光顶面、压暗底面、面间接缝、腹部面板、爪口袖口、羽/尾横纹、耳内色与头部五官（眼睛、瞳孔、眉毛、鼻口），并按 `plain/spots/stripes/scales` 四种纹样生成 10 套主题（forest/frost/ember/abyss/royal/stone/jade/gold/sakura/shadow）。
- 工作台：选择骨架与主题后可“应用预设（含动作）”，也可对现有自定义部件“按主题绘制皮肤”；新增动作预设下拉、添加/整套套用/清空动作，3D 预览支持动作播放与切换，并显示动作时间。删改/重命名部件时会自动清理或重映射动画轨道。
- 已用本机 Yarn 1.21.4 映射 JAR 实际 `javac` 编译生成的四足动画实体（`ContentEntity`/`ContentEntityModel`/`ContentAnimations`/`ContentEntityRenderState`/`ContentEntityRenderer`），确认 `DataTracker`、`initDataTracker`、`updateRenderState` 和 `swingHand` 覆写签名可用。

## 6. 验证入口

- `pnpm run typecheck`
- `node --experimental-strip-types --test --test-concurrency=1 scripts/test/harness-art-direction.test.ts`
- `pnpm test`（已把 `harness-art-direction.test.ts` 加入 `scripts/plugin/test.mjs`）
- `pnpm run plugin:build` / `pnpm run view:typecheck` / `pnpm run plugin:smoke`（按发布改动范围执行）
