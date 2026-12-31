# 架构概览

ModCrafting 由本地 Node.js MCP 后端、可选浏览器工作台、Minecraft Observer V2 / 建筑工作室模组和外部宿主 Agent 组成；宿主负责对话、模型与代码编辑，ModCrafting 负责工程、构建、创作工作区与确定性验证。

```mermaid
flowchart LR
    Agent[Qoder / Codex / 其他 Agent] <-->|stdio MCP| Plugin[Fabric Plugin]
    Browser[可选浏览器工作台] <-->|受鉴权 HTTP| Plugin
    Plugin --> Core[ModCrafting Core]
    Core --> Project[共享多加载器工程源码]
    Core --> Session[session 专属游戏实例 / 作业 / 报告]
    Core <-->|Observer V2| Game["Minecraft 1.21.4（Observer 仅此目标）"]
```

## 模块职责

| 路径 | 职责 |
|---|---|
| `packages/modcrafting-core/` | 多加载器（Fabric / Forge / NeoForge）工程检查与创建、资源准备、session、测试配置、Gradle/游戏任务、Observer、报告与创作工作区逻辑；默认发布目标为 `fabric@1.21.4`，Observer 运行时仅该目标；AI 物品贴图的像素化、质检、候选库与 revision 保存；体素 DSL 解析、贪心网格、图集与模型编译；BuildSpec 求值、设计检查、确定性结构 NBT 读写与 CPU PNG 预览；源码之旅的 1.21.4 原创导览、本机 `sources.jar` 只读定位与按会话的 Agent 源码足迹；源码图谱的 class 文件解析（常量池与字节码，不反编译）、卡片树、关系图与模组叠加 |
| `packages/modcrafting-view/` | 配方、内容参数、AI 物品贴图、MC 界面、3D 体素模型、构建、游戏、测试及报告页面；源码之旅的图解故事、可动手小实验与实时 Agent 现场；源码图谱的嵌套卡片地图、镜头式切换动效与 Agent 现场侧栏；按 session 保存草稿 |
| `plugins/modcrafting-fabric/src/mcp-server.ts` | 工具注册和输入校验；将操作委托给 Core |
| `plugins/modcrafting-fabric/src/browser-server.ts` | Token 鉴权、静态工作台服务、按 session 查询和操作 |
| `plugins/modcrafting-fabric/src/workbench.ts` | 本地浏览器打开与链接返回 |
| `bridge-mod/` | Observer V2 的游戏内状态、输入守卫、命令和准备阶段接口（MC 1.21.4） |
| `builder-mod/` | 游戏内虚空建筑工作室模组：结构导入、提交回写、逐步搭建回放与撤销（MC 1.21.4） |
| `scripts/plugin/` | 插件构建、验证、Stage、Qoder ZIP 和候选包 |
| `scripts/bench/` | 离线案例集与可选的真实游戏回归 |

## 运行边界

Core 和工作台共享工程源码，但 session 的页面状态、游戏实例、作业、日志和报告相互隔离。所有游戏相关操作都需要 `sessionId`；省略实例时只会选择该 session 的实例。同一工程构建串行，同一工程正在运行的游戏不会被另一 session 抢占。

浏览器链接携带本地后端标识和 Token。页面关闭不停止作业；session 结束只停止该 session 拥有的任务。后端重启后，未结束作业记录为 `interrupted`，保留历史结果但不伪装为仍在运行。宿主 MCP 进程退出后，脱离宿主的只读回看进程会接管同一端口与 Token（不抢会话锁，不启动游戏），让浏览器继续以只读方式查看已保存的报告、截图与帧序列；空闲约 10 分钟后退出，也可用 `--web-viewer` 手动启动。

游戏启动准备有独立阶段：准备文件、启动客户端、等待桥接、处理首次向导、准备世界、进入世界、可测试。`bridgeReady` 仅代表 Observer 可通信；测试只有在 `canRunTests=true` 后才可执行。已有会话测试世界时，客户端启动使用 Quick Play 直接进入存档；首次启动仍走创建世界流程。

玩法验证有 live 与 headless 两条通道。需要画面、输入、HUD 或客户端界面证据时使用 live Observer；只依赖命令与服务端状态的用例可由 `gradlew runGameTest` 在一次性专用服务器上执行，报告标记 `execution:"headless"`。无头通道不支持截图、客户端输入和渲染状态，Java 变更两条通道都需要重启。测试世界内的资源重载走 `/v2/reload`，同时刷新服务端数据包与客户端资源；测试运行中、手动接管或离开测试世界时拒绝。多个独立场景用 `minecraft_test_batch` 一次提交：live 在同一测试世界顺序执行，无头把全部场景写进同一份 plan，由一次 `runGameTest` 逐个重置环境并产出逐场景报告，避免为每个用例重复启动 JVM。动态视觉取证可用 `mc_observe` 的 `capture_sequence` `mode:"ticks"`：在会话测试世界中 `/tick freeze` 并等待客户端时间同步后逐 tick 单步抓帧，每帧记录 `worldTick`/`tickOffset`，帧 PNG 异步编码落盘并生成 `contact-sheet.png` 与 `capture.json`（玩家驱动的效果可用 `tickRate` 慢放替代冻结）；`mode:"frames"` 则在录制窗口内于每帧 `GameRenderer.render` 末尾抓取全部渲染帧（默认双 PBO 延迟读回，异常自动回退 `ScreenshotRecorder`），后台有界队列异步编码写盘，队列满时丢帧记入 `droppedFrames/gaps` 而不阻塞渲染线程，产出 `frames.json`、`metrics.json`（帧间差/亮度/重复帧/关键帧）与接触表；该模式还支持 `view: "main" | "follow" | "topdown"`（默认 `main`）：`follow`/`topdown` 由 Observer 在录制窗口内以更高 Mixin 优先级把主相机临时切到独立机位（斜后上方 3/4 跟拍，或角色正上方 22 格垂直俯视，FOV 固定 60°/75°，并跳过第一人称手部渲染），即使模组自己驱动电影镜头也会被覆盖，地形/实体/粒子与模组 HUD 走同一渲染管线（帧可见性随真实相机更新），录制结束即恢复原相机；`capture.json` 与 `frames.json.request` 记录 `view`，浏览器工作台测试工坊的全帧录制表单也可选择 `view`，报告画廊读取 `capture.json` 的 `view` 在帧序列列表与逐帧检视中标注机位；`mode:"frames"` 结果同时附带 `analysis` 视觉筛查（缺失纹理品红/黑像素、黑帧、A-B-A 闪烁、单帧亮度突变；丢帧/缺口或全程静止为 INCONCLUSIVE），`/v1/capture-compare`（`mc_observe` `compare_captures`）对两个 `seq-*` 目录逐帧做基线回归对比并写入 `compare.json`；这些 verdict 只是视觉筛查/基线差异结果，不等同于玩法验收 PASS。旧 `mode:"live"` 按 `intervalMs` 抽帧仅作兼容保留。

## 构建缓存与存储

构建缓存与插件数据根分离：`dataRoot` 保存 session、日志、报告和备份，`cacheRoot` 保存 Gradle 用户目录（发行包、依赖、Loom/Minecraft、自动 JDK）与 Gradle 临时文件。解析顺序为 `MODCRAFTING_CACHE` → `GRADLE_USER_HOME` → 已保存的 `storage.json` → 已有 `data/cache` → Windows 自动选盘。自动选盘优先复用已标记的缓存盘，其次使用非系统盘上的数据目录或工程目录，系统盘低于 20 GB 时选择剩余空间最大的固定盘；选择会持久化，其他宿主通过 `.modcrafting-cache.json` 标记复用。检查状态只读，只有真实构建才创建目录。

旧缓存的迁移和清理是显式工具动作：`modcrafting_toolchain` 的 `storage` / `storage-write` / `migrate` / `clean`；`migrate` 与 `clean` 需要 `confirm=true`，清理拒绝当前活动缓存和任何未标记目录。插件不会自动搬移或删除用户缓存。

## AI 物品贴图

宿主 Agent 在同一轮对话内自动完成全流程：调用 `fabric_texture_workspace` 的 `prompt` 获取提示词包，用宿主自己的图像模型生成 PNG，再依次 `import`、`save`，工程已有对应内容对象时 `bind`；用户不需要手动执行每一步。Core 的纯 TS 管线完成背景去除、轮廓扩张、对比度感知降采样、调色板/抖动、二进制 Alpha、描边、材质换色与质量检查；浏览器“贴图”模块只作为可选的逐像素润色和二次优化入口。插件不调用任何图像模型，也不把生成图当作测试通过证据。

保存只写 `assets/<modid>/textures/item/<name>.png`，使用 `expectedRevision` / `previewRevision`、`texture.lock` 和备份；物品纹理引用通过 `bind` 复用 content workspace 的 revision 与生成流程。首版只接受 PNG、支持 16/32/64，保存后必须重新构建并重启客户端；截图只能作为视觉证据，不能自动证明美术质量。候选源图与处理结果保存在 runtime 数据根，每个纹理最多保留 20 个。

## AI 3D 体素模型

宿主 Agent 通过 `fabric_voxel_workspace` 写紧凑的语义体素 DSL（调色板 + RLE 图层 + box 原语），Core 用纯 TS 确定性编译：RLE 展开 → box 原语求值 → 贪心合并 cuboid → block model JSON 与确定性 16px 图集 PNG（噪声着色、1px gutter）→ 1.21.4 物品模型定义。插件不调用任何 3D 生成服务，二次优化（量化、降采样、去悬浮）也在编译管线内完成。

DSL 随 content 对象走 `.modcrafting/content/` 的 revision / 冲突检查 / 备份回滚；图集是受管二进制，外部改写后对象转只读。浏览器“模型”页提供 Three.js 体素画布，用户可旋转、增删体素、调色、镜像与撤销，保存同样走统一 revision 检查；含原语的对象先显式压平为图层。保存后需重新构建并重启客户端，Observer 截图只作视觉证据。

## 离线建筑工作区

宿主 Agent 通过 `fabric_build_workspace` 写紧凑的 BuildSpec（调色板 + `box`/`line`/`cylinder`/`sphere`/`dome`/`roof`/`carve`/`layers`/`blocks`/`replace`/`mirror`），Core 在不开游戏的情况下确定性编译为原版结构 NBT：

1. `generate` 用参数化生成器（cottage / tower / cone / wall / arch / roof）直接产出一份完整 spec；生成器只拼 `BuildOp`，所以产物可读、可改、可继续接手工操作。`template` 返回示例、JSON Schema、上限、生成器清单与设计指南（`build-guide.ts`），都不需要工程。
2. `validate` 依次做 schema、方块状态（有 minecraft-data 时）与设计检查：机械问题（缺屋顶、平墙、悬空、无支撑、调色板噪声）与比例问题（无台基、屋顶过平、层高不足、窗户错位）。平墙只统计朝向外部空气的面，柱梁一凸出提示就消失。
3. `compile` / `preview` 生成未压缩 NBT 与 sha256，或渲染 iso/top/front/side/sheet PNG；预览用本地客户端纹理缓存取色，缺纹理时退化为按方块名推断的颜色。
4. `save` 把 `spec.json`、`structure.nbt` 与 `reveal.json` 原子写入 `.modcrafting/builds/<buildId>/`，返回 `structurePath`；再次保存必须带上次的 `expectedRevision`。

同一份 spec 总是编译出字节一致的 NBT，revision 才有意义。`roof` 会按台阶模型给楼梯写正确的 `facing`，门/床/高植物自动补第二半。产物直接交给 `minecraft_build_studio` 的 `open`（绝对 `structurePath`）导入游戏内工位，因此 Agent 不再需要用 `setblock`/`fill` 拼建筑。

### 逐步搭建

编译期给每个格子记下"第一次被写入"的顺序（`EvaluatedBuild.order`），随 `save` 写成 `reveal.json`（`{version, size, order, steps}`）。`steps` 按 op 汇总块数与起始序号，所以回放可以停在"台基 → 墙体 → 屋顶 → 门窗"的任意一步，而不是按几何自下而上猜。

- **游戏内**：`minecraft_build_studio apply` 加 `reveal: true`（可选 `revealMs`、`blocksPerTick`）后，builder mod 在服务端 tick 上按这个顺序逐批放方块，`action=status` 轮询 `reveal.progress`。`reveal.json` 只有在列出的坐标与结构完全一致时才被采信，否则退回自下而上的几何顺序；任何写操作（open/undo/clear/再次 apply）都会取消进行中的回放，撤销快照在回放开始时已拍好，所以中途也能撤。
- **工作台**：`搭建回放` 面板（`replay`）通过浏览器服务的 `builds` / `build_replay` 两个操作读取已保存建筑，用 `three` 的 `InstancedMesh` 按同一顺序逐块显形；纹理优先从本地客户端纹理缓存内联到这次响应里；缓存缺失时按方块材质族（石砖、木板、原木、金属等）生成确定性的 16×16 像素材质图块，不再退回纯色。

## 开发过程回放（过程录制）

每个任务会话都有一条按真实时间排列的「过程回放」（`process-film.ts`），保存在 `dataRoot/films/<sessionId>/film.json`，重数据（建筑块快照等）放在同目录 `artifacts/`，不会塞进会话记录：

- **自动录制**：真实用户 Prompt 作为独立 `prompt` 片段记录（Claude Code 插件通过 `UserPromptSubmit` 钩子原样送入，服务器未启动时先写入 `prompt-inbox`，由 `mod_session create/resume/update` 认领；其他宿主可调用 `mod_session action="prompt"` 或 `create.prompt`，15 秒内重复投递自动去重）。真实消息有多少条就有多少个 `prompt` 片段与轮次（第 N 轮严格等于真实用户 Prompt 数，验证完成本身不会凭空增加轮次）。文件监听把 Java 改动记成「源码图谱 · 编写」场景（与 `mod_source` 阅读/改动卡一样都落在源码图谱上，不再出现代码编辑器片段）；保存贴图/模型（原生 JSON、体素 DSL、建筑）分别生成 `texture` / `model` / `build`；`capture_sequence` 生成 `game`；实机测试运行期间自动向 Observer 发起一个真实全帧录制窗口，测试结束后把过滤后的真实游戏帧并入 `test` 场景。`report` 场景只在 Agent 真正读取测试结果/报告时（`mc_test` 返回 `reportPath` 或浏览器打开 `report_file`）记录，不再由测试结束自动伪造。同一批（8 秒内）保存的多张贴图合并成一个 `texture` 场景同步展示。每段记录真实会话阶段 `phase` 并显示在舞台顶栏，不再生成「Agent 状态」中场过渡片段。
- **只录有变化的画面**：相同内容重复保存不会新增片段（计入 `skipped.staticScenes`）；`game`/`test` 片段在组装时按 `metrics.json` 的帧间差（或逐帧对比）丢弃静止帧、按 `screen` 跳过标题/加载画面，并把超过 1.5 秒的挂机空档压缩成短拍，最长 6 秒；Observer 全帧录制的 `FrameRecorder` 也在渲染线程侧跳过启动/加载界面与与上一保留帧几乎相同的画面（`capture.skippedStartupFrames` / `capture.skippedStaticFrames`），避免白占磁盘与内存。
- **动态制作过程**：建筑回放时长按规模自动落在 3–6 秒（`buildRevealDurationMs`）；贴图保存时保留旧版本备份，工作台贴图页「制作过程」按历史版本溶解或像素逐点显形；体素模型「搭建动画」按层自下而上显形且每个体素块用 16×16 材质图块逐块平铺（不再把整张图拉伸成纯色色块），建筑回放的材质来自客户端纹理缓存或确定性程序化材质（石砖、木板、原木、金属等）；原生模型「搭建动画」按几何体逐个弹出，都缩短到约 1.5 秒。用户 Prompt 片段以 2.2–2.8 秒动态卡片呈现（极光、粒子、逐字显现、轮次进度）。
- **源码图谱连续 Agent 巡图旅程（不展示代码、不来回循环）**：`source` 场景全程使用真实 `AtlasPanel` 卡片布局，不在舞台上展示源码文本，`film_read` 也不下发源码字段，源码片段统一限制在 **4.0–4.8 秒（最长不超过 5 秒）**。服务端 `atlas_tour` 在传入整段影片全部源码片段 `journeyScenes` 时调用 `planAtlasFilmJourney`（`core/src/source/atlas-journey.ts`）规划**一条跨场景有状态连续的巡图路线**：单线阅读片段只走 **最多 3 个舒缓节拍**（每次过渡约 650ms 以上，停留超 1 秒，最多跨 2 个层级），不连续跳卡让人头晕。改动卡、编写或需要广泛查找的片段走**三路并行查找舞台（`ParallelSourceStage`）**：「① 模组实现」「② 关联模块」「③ 原版机制」三列并排同时展开三个真实的 `AtlasStage` 卡片地图，各走各的真实路线（游标轮转避免重复），最后三列收拢汇合到定位结果卡，全程约 4.4–4.8 秒；预取所有 `levelId`/`focusId` 的真实 `AtlasNodeDetail`，不发起逐帧请求。舞台在卡片原布局上叠加精密四角取景框、关系曲线、焦点圆环与左下角固定动作说明卡（不遮挡卡片文字，阅读蓝 / 编写琥珀 / 追踪翠绿，无扫光、无 CSS 动画），右侧栏在并行模式下同步显示三条检索路径的实时进度；播放舞台不再显示底部绿色进度条。所有镜头位移、透明度、取景框、光标与连线全部由片段时钟 `timeMs` 的纯函数以内联样式/属性输出，保证在线播放与逐帧导出完全一致。
- **真实工作台画面与 1080p 高清导出**：过程回放的舞台直接挂载真实工作台组件/渲染器：源码图谱用真实 `AtlasPanel`，贴图用真实 `TextureRevealCanvas`，模型用真实 `VoxelCanvas`（`showcase` 镜头拉近）/ `McThreeViewport`，建筑用真实 `ReplayCanvas`，实机与测试播放 Observer 真实抓取的帧（自动录制改为 `scale: 1` 原生窗口分辨率，实机画面全屏铺满舞台无黑边、顶栏与底栏半透明悬浮叠加，右侧附真实断言与验证维度清单）。断言测试 PASS 后自动在同一实例追加一次真实的「扩展实机验证」（发放到主手与使用动作 → 打开背包查看 → 工程已保存建筑方块逐批在游戏里真实搭建 → 多机位环绕运镜），产出独立 `game` 实机片段（`runFilmShowcaseDemo` / `game-demo.ts`，批量测试不触发以免改变后续场景世界状态），报告用真实 `ReportsGalleryPanel` 自动打开对应报告。导出为 **1920×1080、60fps H.264 MP4** 的逐帧离线编码：导出时额外挂载一个原生 `1920×1080`（`hd`）舞台实例（不做 720p 放大，treemap、字号、WebGL 均按原生 1080p 排版，WebGL 以 1.25× 超采样缓冲渲染），按固定时间戳逐帧推进，等待真实图谱旅程 `ready`、报告与图片加载后做 DOM 快照（SVG `data:` URL foreignObject + `preserveDrawingBuffer`），由 WebCodecs `VideoEncoder` 以 High@Level 4.2（`avc1.64002A`，回退 Main@4.2 / Level 4.0）VBR 编码；码率按片长在 80MB 预算内自适应（目标容器体积 ≤68MiB，码率夹在 3.5–24 Mbps），再由 `mp4-mux.ts` 写成 fast-start MP4（每 2 秒关键帧 + `stss/stco` 索引支持拖动）。`mod_session end` 归档 `film.json` 并返回 `view=film` 链接；离线只读回看同样可读 `film_read` 与 `atlas_tour`。

## 构建与打包

`plugin:build` 将 MCP 服务及浏览器资源打成自包含入口。完整候选还需 JDK 21 构建 Observer V2，再由 `product:stage` 和 `host:stage` 生成本地交付包。Qoder ZIP 由 `plugin:qoder` 从候选包中的插件目录生成。此流程不安装宿主插件、不修改账户配置、不创建 GitHub Release。

命令和验证边界见 [命令清单](commands.md)、[Core 接口契约](core-contracts.md) 与 [候选验收](candidate-validation.md)。
