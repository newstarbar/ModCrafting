# ModCrafting 宣传片 · 制作说明

完全由代码生成的 120 秒概念宣传片：Remotion + Three.js + DOM/SVG 叠层，**没有录制任何游戏内实机画面**，也没有修改 ModCrafting 本体代码。

## 运行

```bash
npm install
npm run dev        # Remotion Studio 预览
npm run typecheck  # 类型检查
npm run render     # 输出 out/modcrafting-promo.mp4（1920×1080 / 30fps / H.264）
```

单帧检查：

```bash
npx remotion still src/index.ts ModCraftingPromo out/frame.png --frame=1080
```

## 时间轴

| 时间 | 段落 | 内容 |
| --- | --- | --- |
| 0–10s | Forest | 月木幽谷：史蒂夫沿小径走来，遇到悦灵，被引到中间的神树前 |
| 10–16s | Tunnel | 史蒂夫第一视角挖开树洞，走进漆黑树心，进入浏览器界面 |
| 16–25s | Workbench | 浏览器工作台初展示，点击面板 |
| 25–40s | Cottage | 从零生成一栋小屋 |
| 40–50s | Model | 模型编辑：手臂伸长、腿缩短、材质替换 |
| 50–58s | Montage | 贴图 / 配方 / 界面 / 版本四连快切 |
| 58–87s | Dragon | 意外生成巨型末影龙，仰天咆哮、甩尾扫塌小屋，破天花板飞走 |
| 87–97s | Forge | 锻造更精细的盔甲与巨剑 |
| 97–104s | Build / Exit | 从屏幕右缘跳进夜色 |
| 104–111s | Night | 月光下正面迎击，冲击波定格 |
| 111–117s | End card | 字标 / tagline / 功能点 |
| 117–120s | Post-credits | 未完待续，黑暗里的眼睛 |

所有时间点集中在 `src/constants.ts` 的 `TIMELINE`，各场景内部的节拍用场景局部时间写死。

## 音乐与音效（临时）

- `public/audio/score.wav` 是脚本合成的原创临时配乐 + 音效，**没有使用任何第三方素材**。
- 重新生成：`npm run audio`（`scripts/make-score.mjs`）。脚本按上面的时间轴逐段合成，并让镐击、UI 点击、龙吼、破顶、打铁、跃出、冲击波等音效对齐画面节拍。
- 换成正式音乐时，直接用同长度（120 秒）音频覆盖 `public/audio/score.wav` 即可；若要保留音效，可拆成音乐轨 + 音效轨，在 `src/Main.tsx` 里多加一个 `<Audio>` 并调 `volume` / `startFrom`。
- 全片响度：整体 RMS ≈ 0.09，夜间高潮 ≈ 0.20，峰值 ≈ 0.94（未削波）。

## 画面构成

- `src/scenes/*`：12 个段落组件，每个段落一个 `ThreeCanvas` 场景加 DOM 叠层。
- `src/lib/steve.ts` / `dragon.ts` / `armor.ts`：程序化角色骨架，可摆姿势、拉伸四肢、换表情。
- `src/lib/allay.ts`：由 Blockbench 源文件生成的悦灵骨架（见下节），保留 `AllayRig` 接口（`root` / `shadow` / `trail` / `update` / `setGlow`），场景代码无需改动。
- `src/lib/forest.ts`：森林生成器（可关闭框景树 / 草 / 光柱，用于夜景复用）。
- `src/ui/*.css`：工作台、字幕、片尾等界面样式；字体依赖系统的 Microsoft YaHei / PingFang SC / Cascadia Code。
- `src/Root.tsx` 里保留了每个段落的独立 Composition（`ForestPreview` … `PostPreview`），方便单独调段落。

## 史蒂夫皮肤

- 皮肤源文件：`public/skins/steve.png`，要求 64×64 经典格式（4px 手臂）。**不支持** 64×64 slim（3px 手臂）或 128×128 布局。
- 构建：`node scripts/build-skin.mjs` 读取皮肤，生成 `src/lib/steveSkinData.ts`（base64 RGBA + 干净脸部肤色 `STEVE_SKIN_TONE`，供脖子/表情补丁使用）。渲染时由此同步构建纹理，不依赖异步图片加载。
- UV 映射在 `src/lib/steve.ts` 的 `HEAD_RECTS` / `BODY_RECTS` / `*_ARM_RECTS` / `*_LEG_RECTS` 等表中；头发、衣服、裤子都直接来自皮肤，`src/lib/steve.ts` 里不再有手绘的史蒂夫配色。
- 表情（neutral / worried / shocked / determined / blink）由 `steveFaceTexture` 直接画在皮肤脸部的 8×8 像素网格上：每一笔都落在真实皮肤像素上，眼白、瞳孔、嘴、头发颜色均从皮肤本身采样。因此表情与皮肤画风一致，换皮肤后会自动适配新肤色；要调整某个表情，改对应分支里的像素坐标即可。原先的 `happy` 眯眼笑副作用太大（眼睛几乎只剩一条线），已整体删除，相关场景改用 neutral 等既有表情。
- 换皮肤流程：覆盖 `public/skins/steve.png` → 运行 `node scripts/build-skin.mjs` → `npm run typecheck` → 抽查关键帧 → `npm run render`。

## 悦灵模型（better-allay.bbmodel）

- 源文件：`public/models/better-allay.bbmodel`（Blockbench 5.0，`optifine_entity`，32×32 贴图内嵌在文件里）。
- 构建：`node scripts/build-allay-model.mjs` 解析模型并生成 `src/lib/allayModelData.ts`：21 个 cuboid 的尺寸/逐面 UV/层级组，以及贴图的原始 RGBA。换模型后重跑这条命令即可。
- `src/lib/allay.ts` 在运行时用 `BoxGeometry` 逐个还原方块；UV 按 Blockbench 的 `[x1,y1,x2,y2]` 逐面写入，贴图 `flipY=false`，所以像素画不会上下颠倒。零厚度的翅膀单独做成两片双面裁剪平面（东/西贴图各一片）。
- 模型坐标是 Blockbench 像素：整体缩放 `0.05`、下移 `0.62`，并绕 Y 轴转 180°，使原本朝北（-Z）的脸朝向 +Z，和旧骨架的朝向约定一致。
- 文件中没有关键帧动画，所以头、手臂、翅膀仍是程序化运动：`AllayPose.wing` 控制振翅幅度，头部有轻微待机摆动；`glow` / `trail` / `shadow` 沿用旧实现。
- 预览：`npx remotion still src/index.ts AllayPreview out/allay.png --frame=0`（转台；45/150 帧可看侧面/背面）。
- 注意：`.bbmodel` 自带的贴图是“红帽 / 橙色身体”配色，与用户参考图里的青色悦灵不同；参考图只用于确认外形，片中直接使用模型自带贴图。

## 末影龙（原版模型 + 品红发光鳞片）

- `src/lib/dragon.ts` 现在直接还原原版 1.21.4 的 `DragonEntityModel`：从 Loom 缓存的命名客户端 jar 里用 `javap -p -c` 反汇编 `createTexturedModelData()`，按字节码常量逐块重建立方体、UV、枢轴与旋转。5 节脖颈、12 节尾巴、两段式翅膀、四条腿和独立下颌与原版一致。
- 模型沿用原版 y 向下 / -z 朝前的坐标：整体 `rotation.x = Math.PI`、缩放 `U = 1/32`（翼展 224 px → 7.0），身体中心放在局部 y = 1.5，旧场景机位基本兼容。`DragonPose` 字段未变，`DragonScene` / `NightScene` 自动换用新模型。
- 贴图是原版 256×256 `dragon.png`（从同一客户端 jar 的 `assets/minecraft/textures/entity/enderdragon/` 取出，存放于 `public/textures/enderdragon/dragon.png`）。Remotion 帧内不能同步解码 PNG，因此 `scripts/build-dragon-texture.py` 把它转成调色板 + 索引表 `src/lib/dragonTextureData.ts`，运行时用 `atob` 还原为 `DataTexture`。换贴图后重跑该脚本。
- 鳞片特效在 `src/lib/textures.ts` 生成：在原版黑灰甲壳上叠加**稀疏**的品红像素鳞片、少量余烬与短裂纹，作为点缀而不是整身霓虹；底色只轻微压暗偏紫，保留原版贴图的甲壳质感。原版眼睛像素单独识别并提亮。自发光图与反照率图一一对齐；`NearestFilter`、无 mipmap（开了远处会糊成粉色）。
- 翼膜没有使用原版拼图（两段翼拼接处有缺口）：改为一张连续的 112×56 像素帆布贴图，主翼取 0–0.5、翼尖取 0.5–1，无接缝。膜面整体保持暗紫色，只保留细翼脉、微光后缘和少量鳞片；`emissiveIntensity` 已调低（身体 0.42 起、翼膜 0.8 起），避免整条龙发光。翼膜现在是 8×4 网格：每一帧按翼拍幅度做鼓膜起伏，翼根到翼尖、前缘到后缘都有相位差；左右翼各有独立拍动相位，翼尖再晚半拍，转弯时不再像一块硬板。
- 四肢与飞行：`DragonPose` 新增 `legTuckFront` / `legTuckHind` / `legPaddle` / `legReach` / `legSpread`。髋、膝、踝分别驱动，四腿以不同相位缓慢划水，起飞时蹬伸、咆哮时抬爪张开、俯冲时后收。翼拍加入翼尖滞后与翼膜扭转，身体随翼拍呼吸起伏；`DragonLegCheck`（6s 侧视特写）用于单独检查腿部动作。
- 颈/头/尾的次级运动：五节脖颈上有一段行进式 S 波（快慢两层叠加），头部晚半拍跟随，并会反向抵消一部分颈部摆动来稳定视线；在这个基础上，头部还会做自己的缓慢左右张望、点头与侧倾，形成相对脖子的独立旋转。十二节尾巴同时叠加快速甩尾、上下卷曲和侧滚，振幅从根部到尖端递增、相位逐节延迟，因此尾巴像鞭子而不是一根直杆。`tailCurl` 在 `tailLift` 之外再给尾尖一段渐进上卷，咆哮和起跳时尾巴能卷成参考图里的 S 形。`DragonNeckTailCheck`（8s 俯视，隐藏翅膀）用于单独检查这条运动链。
- 新增 `neckArc` 姿态：咆哮时让颈部下段少弯、上段多弯，形成 C 形仰天弧线；`jaw` 张开时头部叠加 8–10Hz 的浅颤动，避免大张嘴时像一尊静止雕像。飞行段还加入滚转倾斜、四腿错相划水（`legPaddle`）、头部左右张望和尾梢延时摆动。
- Dragon 场景演出（局部时间）：7.3s 破舱而出；7.9–8.9s 仰天咆哮，双翼铺开并高频颤动，口部喷出三圈品红冲击环（billboard 精灵），相机随头部上抬并轻微抖动；9.2–10.1s 转头注意到小屋，尾巴保持抬高向后蓄力，不再从屋顶里穿过去；10.4–10.5s 尾巴下压到屋顶高度扫过小屋；11.4–12.1s 蜷身，相机同时推近；12.2–12.55s 起跳并缩到 0.64 倍，从 5×5 破洞钻出，尾巴高卷避开洞口边缘；12.3–13.2s 相机钻到破洞正下方仰拍它消失在洞口；13.2s 硬切到天花板外，围绕破洞拉远跟拍它在星野里盘旋；15.7s 切回室内，仰拍破洞与星空后落到史蒂夫身上；20.8s 龙完全升出场景。天花板外新增 240 颗环形星场 + 96 颗集中在破洞正上方的亮星（从室内仰拍时能透过洞口看到，破洞不再是一块暗色剪影）和两团紫色星云，并给龙加了跟随补光；室内地面加了接触阴影。
- 小屋改为 0.2 单位方块搭建的体素建筑（约 300 块：石膏墙、木质转角与横梁、红瓦阶梯屋顶、门、发光窗、两棵方块树）。尾巴命中后每块按独立弹道飞散，落在岛上或飞出岛缘落到舞台地面，落地时贴地并按随机 90° 朝向摆正，形成方块瓦砾堆；旧的大块墙板/山墙碎片方案已删除。
- 两个主要 Composition 不变：
  - `DragonTurntable`（8s，悬浮转台，检查模型、翅膀和鳞片）
  - `DragonShowcase`（12s，舞台、光柱、飞行与咆哮，片尾标题与 4K 英雄镜头）
- 渲染：
  ```bash
  npx remotion render src/index.ts DragonShowcase out/ender-dragon-showcase-v8.mp4 --codec=h264 --crf=18
  npx remotion still src/index.ts DragonShowcase out/ender-dragon-4k-v8.png --frame=345 --scale=2
  npx remotion still src/index.ts DragonTurntable out/dragon-turn.png --frame=60
  npx remotion still src/index.ts DragonLegCheck out/dragon-legs.png --frame=45
  npx remotion still src/index.ts DragonNeckTailCheck out/dragon-neck-tail.png --frame=60
  ```
- 当前成片：`out/ender-dragon-showcase-v8.mp4`（12s / 1920×1080 / 30fps）与 4K 静帧 `out/ender-dragon-4k-v8.png`。v2 的自定义龙、v3 的高密度发光版、v4 的旧腿部动画、v5 的旧颈尾波动、v6 的旧头部跟随与 v7 的旧翼膜/尾型均已作废。龙段落的单独预览为 `out/dragon-preview-v10.mp4`（29s，含体素小屋倒塌、破顶、天花板外环绕与仰拍星空破洞）；正片 `out/modcrafting-promo.mp4` 已于 2026-12-07 重新渲染，包含上述龙段落。

## 月木幽谷（Moonwood Hollow）

- 开场森林不再使用程序化 `forest.ts`，而是把 `temp/scripts/forest_glade.py` 生成的 64×64×48 月木幽谷原样导进 Three.js。地图本身是数据生成的，**没有录制游戏画面**；导出脚本只读生成器，不改 ModCrafting 本体。
- 导出：`python -I scripts/build-moonwood.py` 运行生成器，做面剔除 + 环境光遮蔽 + 逐面明暗，输出 `src/lib/moonwoodData.ts`（约 4.7 MB，63,351 个方块 / 40,480 个面）。位置是 int16（1/16 方块）、法线 int8、颜色/UV uint8、索引 uint32，全部 base64。
- 场景原点在神树底块中心：`MOONWOOD_ORIGIN = [32.5, 11.0, 29.5]`，树洞朝 +Z，洞口面在 z = 2.5，树冠约 y = 29。`src/lib/moonwood.ts` 负责解码、按材质分组（solid / log / leaf / plant / carpet / glow / glass / water）、sRGB→线性顶点色、程序化方块贴图、水面与发光块；`moonwoodHeightAt` 提供双线性地形高度，角色用它贴地。
- 洞口用 15 块可破坏树皮封住（`MOONWOOD_COVER`）；Forest 结尾史蒂夫举镐时裂纹亮起，Tunnel 里第一视角把封皮一块块打飞。
- 小径直接采用生成器 `PATH` 附近的净空折线（`ForestScene` 的 `ROUTE`，换算到场景坐标）：先贴着小径西侧避开沿路的灯笼柱和残砖，再经过月环/白鹿雕像西侧，跨过浅滩上的倒木，最后停在树洞前。路线在导出数据上做过扫掠碰撞检查（躯干半径 0.42、脚以上 0.15–1.75），史蒂夫和悦灵全程不穿任何方块。
- 碰撞/贴地注意：地形顶面 = `ground_y + 1`，场景 y = 0 是树洞地板；浅滩处人物走倒木（`-0.5`）。悦灵、镜头和粒子都是时间的纯函数，保证逐帧确定性。
- 单独检查地图的临时 Composition 是 `MoonwoodProbe`（8 秒五机位）；成片不使用它，可随时从 `Root.tsx` 删除。
- Forest 的节拍：0–3.8s 斜上方跟拍史蒂夫沿小径走进月木幽谷；镜头先在他东侧，经过残砖柱时横向滑到身后（柱体变成右侧前景擦过，不再遮住人）；3.85–5.5s 近景相遇，史蒂夫抬手招呼悦灵；5.5s 硬切到池畔高机位跟拍（避开白鹿与石柱），悦灵在前引路；7.9–9.05s 镜头俯冲到树洞前；9.0–10s 停在神树前，裂纹随举镐亮起。
- Tunnel 的节拍：0–3.5s 第一视角连击挖开封皮（4 次镐击与配乐 10.6 / 11.4 / 12.2 / 13.0 的 impact 对齐，手臂/镐挂在相机空间里摆动）；3.5–4.6s 穿过洞口，地图块在洞内交接为程序化树心走廊（顶部树根、余烬、悦灵光源）；4.5–6s 树心尽头浮出浏览器窗口，闪白接到 Workbench。

## 动画与运镜打磨

- **史蒂夫**：在肢体摆位之外叠加呼吸起伏（`steve.ts` 中 `hips.position.y`）；所有手臂摆动加肘部弯折与不对称摆幅，走路时带髋部摇摆和头部微动，惊吓/跳跃时双臂不同步扬起。
- **悦灵**：`AllayPose` 新增 `pitch`（俯冲/抬头），`root.rotation.order = 'YXZ'`；待机时翅膀有分层振翅与相位差，头部领先于身体转向、手臂随振翅跟随。各场景的 `yaw` 改为朝向运动方向或朝向史蒂夫，不再用固定偏移。
- **穿模修正**：
  - 竖井段改为切面镜头：去掉近侧墙，摄像机移到井外，只保留远墙/侧墙和远角立柱，横梁只出现在上下两端。
  - 掉落土块限制在远半侧（z 为负），不再从史蒂夫脸前落下。
  - 悦灵在各场景的环绕半径/高度逐一上调，避免蹭到史蒂夫的手、肩膀和头顶（Cottage 八字环绕移到屋前，Night 改到史蒂夫左侧）。
  - Model 段把悬浮食物卡片移出伸长手臂的路径。
- **运镜**：Forest / Tunnel / Workbench / Cottage / Model / Forge / Build / Night / Dragon / End / Post 全部加入缓慢横移、轻微升降、FOV 呼吸和极小幅度的荷兰角（`camera.rotation.z`），并按节拍叠加（跳跃、破顶、冲击波时加大）。
- 关键帧抽查图在 `out/check-*.png`，用 `npx remotion still ... --frame=N` 生成。

## 说明

- 这是概念片：界面、按钮、数值均为示意，不代表最终产品 UI。
- 片中 “v0.4.1” 取自仓库当前发布版本；版本号可在 `src/scenes/EndScene.tsx`、`src/scenes/PostScene.tsx` 与对应 UI 文案里搜索替换。
- 如需竖屏 / 其他分辨率，改 `src/constants.ts` 的 `WIDTH` / `HEIGHT` 后，部分 DOM 绝对定位需要重新适配。
