# 更新日志

本文件记录 ModCrafting `release` 发布主线的所有发行版本。格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 `X.Y.Z`：Z 为本地验证更新，Y 为 GitHub 发行版变更，X 为大版本更新（见 [AGENTS.md](AGENTS.md#版本号)）。

每个版本的完整说明见 `docs/releases/<tag>.md`，GitHub Release 页面与之对应。

## [1.0.0] - 2026-12-31

开发过程回放正式落地的大版本：把真实的用户 Prompt、源码图谱巡图、贴图 / 模型 / 建筑创作、真实 Minecraft 测试与报告按时间顺序编成一支可回放、可导出 1080p 60fps MP4 的「开发过程纪录片」，全部来自真实工作台组件与真实游戏运行，不画假图、不写死循环流程；同时将过程回放升级为轮次严格等于真实 Prompt 数，并让自动 Prompt 记录覆盖通过插件市场或 `npx` CLI 安装的 Claude Code 用户。

### 新增

- **开发过程回放（`film` 面板）** — 每个任务会话自动录制一条按真实时间排列的过程回放（`process-film.ts`），归档在 `dataRoot/films/<sessionId>/film.json`：Prompt、源码图谱读写 / 改动、同批贴图、原生 / 体素模型、建筑、实机画面、游戏测试、报告速览混编呈现；舞台只挂载真实工作台组件（`AtlasPanel`、`TextureRevealCanvas`、`VoxelCanvas`、`McThreeViewport`、`ReplayCanvas`、`ReportsGalleryPanel` 与 Observer 真实抓帧），自动跳过静止画面、启动 / 加载画面并压缩挂机空档；不包含代码编辑器片段和「Agent 状态」中场过渡卡片。会话结束（`mod_session end`）自动归档并返回 `view=film` 工作台链接，离线只读回看同样可看。
- **真实 Prompt 记录与「轮次 = Prompt 数」** — `prompt` 片段用极光 / 粒子 / 逐字显现卡片在约 2.4 秒内展示真实用户消息；`summary.iterations` 严格等于 `prompt` 片段数（不再由验证动作虚增轮次）。支持四种投递通道：Claude `UserPromptSubmit` 钩子（服务器未启动时写 `prompt-inbox`，建 / 恢复会话时认领）、浏览器 `/api/action` `user_prompt`、MCP 工具 `mod_session(action="prompt")` 与 `mod_session(action="create", prompt)`；15 秒内重复投递自动去重。
- **Claude `UserPromptSubmit` 钩子随包分发与 CLI 自动安装** — 钩子脚本随插件与 MCP bundle 打包（`hooks/user-prompt-submit.mjs`）。通过官方插件 `/plugin install` 安装时走 `${CLAUDE_PLUGIN_ROOT}/hooks/hooks.json`；通过 `npx -y modcrafting@1.0.0 install --host claude` 安装时 CLI 自动把钩子脚本复制到数据目录 `hooks/` 并安全合并进 `~/.claude/settings.json`（保留用户已有 hooks，幂等不重复，卸载只移除 ModCrafting 自己那一条）；钩子优先匹配当前工程 `cwd` 对应的活跃会话数据根，避免 CLI 安装与插件安装数据根不一致导致漏投。
- **原生 1080p · 60fps MP4 逐帧导出** — 过程回放面板「导出 MP4 视频 · 1080p 60fps」挂载独立原生 `1920×1080` 舞台（不做低分辨率放大，treemap / 字号原生 1080p 排版，WebGL 1.25× 超采样），按固定时间戳逐帧推进并用 WebCodecs `VideoEncoder` 编码 H.264（High@Level 4.2 `avc1.64002A` 优先，VBR 码率按 80 MB 预算自适应，目标容器 ≤68 MiB，一般 30–60 MB），由内置 `mp4-mux.ts` 封装 fast-start MP4（每 2 秒关键帧，`stss/stco` 索引支持拖动），不使用实时录屏、不掉帧。加入渲染错误边界、SVG 解码超时兜底与不受后台 `requestAnimationFrame` 暂停影响的 `MessageChannel` 调度，用户切到别的窗口导出也不会卡死。
- **体素模型与建筑预览材质补齐** — `VoxelCanvas` 新增 `presentation="showcase"` 与按体素材质图块逐块平铺的材质（`renderPreviewTile`，不影响编译产物 golden）；建筑回放缺少客户端纹理缓存时回退到确定性程序化材质图块（石砖、木板、原木、金属、玻璃、树叶等），预览不再是无材质纯色块。
- **扩展实机验证录制** — 单次显式会话 live 测试断言 PASS 后，自动在同一游戏实例追加真实「扩展实机验证」（`runFilmShowcaseDemo` / `game-demo.ts`：发放到主手与使用动作 → 打开真实背包查看 → 工程已保存建筑按 BuildSpec 在游戏内分批 `/fill` 搭建 → 第三人称环绕走位拍摄 → 背包复核），产出独立 `game` 实机片段；自动抓帧改为原生窗口分辨率 `scale: 1`，实机舞台全屏铺满无黑边并浮现实时核验清单。

### 变更

- **源码图谱片段：≤5 秒、不展示代码、并行查找** — 源码片段不再展示源码文本（`film_read` 剥离代码字段，舞台不含代码视图或扫光），统一限制在 4.0–4.8 秒（不超过 5 秒）。阅读片段只走最多 3 个舒缓节拍（不连续闪卡）；编写 / 改动卡片段走三路并行查找舞台 `ParallelSourceStage`：「模组实现」「关联模块」「原版机制」三列真实 `AtlasStage` 卡片地图同时推进各自路线，最后收拢汇合到锁定目标卡。右栏同步显示 Agent 图谱轨迹 / 三路检索状态与改动卡状态流转。
- **源码图谱祖先链与材料预览修复** — 模组卡片 `trail` 沿真实 `owner` 关系补齐「Minecraft → 你的模组 → 文件 → 类」祖先链，跨域跳转与缩放方向准确；编译产物 `renderTile` 保持原样以保全资源 golden。
- **界面品牌 Logo 统一** — 工作台顶栏、贴图工作台、过程回放舞台（含导出的 MP4）与浏览器标签页 favicon 统一使用官方 ModCrafting 图标（草方块 + 镐锤 + 代码括号），替换原占位的绿底「M」方块；提供 `/logo.png` 与内嵌 data URL，离线与快照导出一致。
- **技能同步** — `modcrafting-start` 技能补充：Claude 已通过钩子自动记录 Prompt，其它宿主（或钩子未触发时）收到新任务消息须调用 `mod_session(action="prompt", prompt=...)` 原样上报，不要虚构或改写用户消息。

### 修复

- **导出 MP4 画面丢失 / 卡顿 / 卡死** — 移除每帧重复克隆的隐藏预加载 `<img>`（避免每帧重编解码数十张全尺寸图）；跨层切换改用显式前后层内联样式驱动，避免 WAAPI 动画在 DOM 快照克隆时丢失过渡；修复 `film-plan` 空值展开导致的渲染崩溃（新增 `FilmExportErrorBoundary`，异常立即中止并报原因）。
- **实机测试画面模糊与留白** — 自动测试抓帧从 `scale: 0.5`（640×360）改为原生 `scale: 1`（1280×720）；帧过滤剔除启动画面与静止帧（`FrameRecorder` 在渲染侧按 32×18 亮度签名过滤静止帧与启动屏幕，并在 `capture.json` 中报告跳过数量）。
- **重复代码与代码片段残留** — 文件监听产生的「写代码」场景统一归入「源码图谱 · 编写」卡片地图；`code` 类型不再出现在回放列表中。

## [0.9.0] - 2026-12-29

创作与体验升级：新增建筑 / 动作 / 物品 / 生物皮肤的美术生成方向与预设，工作台加入命令面板、草稿保护与移动端适配，并对核心存储、ZIP/NBT、CLI 安装器与 Observer/Builder 并发做了系统加固。

### 新增

- **美术生成方向与预设** — 新增 [`docs/art-direction.md`](docs/art-direction.md)，把可执行的美术原则与开源许可核对写进生成器与工作台：
  - **建筑**：`BUILD_GUIDE` 改为「先体量、后细部」的规则（屋顶四带、出檐 1–2 格、台基/墙裙纵深、60-30-10 配色），`roof` 新增 `eaveBlock` 檐口饰带；新增设计 lint（`ROOF_FLUSH` 无出檐、`ROOF_BLENDS` 屋面与墙同材、`PALETTE_MONOCHROME` 少于 3 种方块）；7 种材质风格与 `cottage`/`lodge`/`pagoda`/`bridge` 等预设全面升级；`mc_build_workspace` 的 `template` 返回指南、参考与全部生成器。
  - **动作**：生物外观新增可选 `appearance.animations` 关键帧（`idle/walk/attack/use/hurt/manual` 触发，任意深度骨骼的 `rotation|translation|scale` 轨道与 `linear|smooth` 缓动）；生成的 `ContentEntity` 提供 `playAnimation`/`stopAnimation`，`swingHand`、受伤与使用物品自动触发对应动作；新增 `humanoid`/`quadruped`/`bird`/`golem` 骨架预设与动作预设，工作台 3D 预览可播放与切换。
  - **物品图标与手持模型**：`mod_texture` 新增 `synthesize`（14 种物品原型 × 16 种材质色系，支持 16/32/64 像素与像素画质检，返回 `candidateId`）；内容对象新增 `held: { archetype, material }`，保存时把图标挤出为体素手持模型、套用原版 `item/handheld` 变换并生成图集。
  - **生物皮肤**：按 UV 面逐块绘制主题皮肤（10 套主题 × `plain/spots/stripes/scales` 纹样），工作台「生物外观」支持套用骨架与动作预设、按主题绘制自定义部件皮肤。
- **工作台命令面板与快速跳转** — 顶部新增「快速跳转」按钮与 `Ctrl/⌘+K` 命令面板：模糊搜索面板、常用操作与任务会话，`↑/↓` 选择、`Enter` 执行、`Esc` 关闭、`Tab` 焦点循环；条目带「当前 / 未保存 / 需工程」徽标；可直接切换深浅主题或切换会话。
- **工作台草稿保护** — 在规划、模板内容、贴图与音频、GUI 画板、配方与语言、界面布局、3D 模型、任务书等面板有未保存修改时，侧栏导航显示未保存圆点，命令面板同步标注「未保存」；此时切换面板或会话会弹出确认条，可「留在当前面板」保留草稿或「放弃草稿并继续」；AI 自动跳转也会暂缓并提示用户手动前往。
- **工作台 witness 机位选择与画廊标注** — 测试工坊的全帧录制表单新增「机位」下拉（默认视角 / 斜后上方跟拍 / 正上方俯视），请求体带 `view`，结果栏显示本次机位；浏览器工作台 `reports_catalog` 读取 `capture.json` 的 `view`（顶层或 `capture.view`），报告画廊在帧序列列表（标题前加「【跟拍】/【俯视】」）、逐帧检视标题与元信息 pill 中标注机位；离线只读回看同样生效，没有 `view` 的旧序列保持原样。
- **WorkBuddy 钩子按动作分级风险** — 高风险提示改为按子动作判断（例如 `mod_project` 仅 `scaffold`、`mc_client` 仅 `run/stop`、`mc_test` 仅 `start/batch`、`mod_environment` 仅 `prepare_assets`/`storage_migrate`/`storage_clean`），只读子动作不再触发多余权限提示；`mc_test` 的 `template` 不再注入会话参数；会话引导改用新工具名 `mod_session` / `mod_environment` / `mod_workbench`。

### 变更

- **Observer / Builder 运行时并发与健壮性** — Observer 的命令、快照、查询与热重载统一经 `ClientTasks` / 服务端任务派发到客户端/服务端线程，`GamePreparation` 状态改为 `volatile` 并在服务端线程切换游戏模式；`FrameRecorder` 统计同步、`PboFrameReader` 恢复 `GL_PACK_ALIGNMENT`、`GameQueries` 截图护栏 `finally`、`CaptureCompareApi` 真实路径、`ReloadApi` 服务端配方计数、`InputActions` 时长钳制（10–5000ms）一并修正；Bridge HTTP 请求体上限 8 MiB 并移除通配 CORS 响应头；Builder 的 HTTP 服务与工作室状态并发加固。
- **核心存储 / 归档 / 路径安全加固** — ZIP 读取校验 CRC-32 并限制条目与总解压体积（防 ZIP 炸弹）；结构 NBT 按无符号 16 位读取字符串并限制解压体积 64 MiB；会话锁可回收陈旧 0 字节锁、校验 sessionId 格式、事件/状态原子写入；存储迁移拒绝与当前缓存相同或嵌套的目录；知识资源与增强组件下载增加体积、超时、重定向与归档条目越界校验；`plan.name` 的报告目录名做路径清洗；`mod_texture` 候选保存统一要求 `textureId`/`texturePath` 与 `previewRevision`；构建作业输出有界、进程树终止更可靠、Java 热替换与游戏测试增加并发/接管守卫、`save_copy` 使用暂存目录原子落盘；平台工程校验支持 Unix `gradlew`。
- **CLI 安装器加固** — 新增 `--no-network`（及 `MODCRAFTING_NO_NETWORK` 环境变量）与 `--timeout` 校验；下载限制 250 MB 并拒绝不安全的协议降级重定向；TOML 解析忽略多行字符串内的伪表头并保持 CRLF 幂等；ZIP 拒绝符号链接条目；Windows 委托命令参数安全引用；更新锁按 PID 判断陈旧并可在退出时释放；卸载与状态记录更严谨。
- **浏览器工作台服务拆分与接口收敛** — `browser-server.ts` 拆分为 `browser-actions.ts` / `browser-reports.ts` / `http-utils.ts`；工作台提供 `/favicon.ico`（不再因 401 产生控制台噪音）；媒体 Range 越界返回 `416` 与 `content-range: bytes */N`；媒体与 `report_file` 只允许当前会话的产物根目录（直播模式的媒体额外允许当前工程内文件），跨会话读取被拒绝；离线 viewer 不写 `.events.json`；认证密钥以 `O_EXCL` 原子创建；SSE 断线自动重连（指数退避）并在标签页重新可见时立即同步；客户端对空响应/非 JSON 响应给出明确错误并合并并发 bootstrap 重连。
- **MCP 服务与工具面** — 服务端注册全局 instructions；启动参数 `--web-port` / `--viewer-port` / `--viewer-parent` 越界返回 `INVALID_ARGUMENT`；工具处理器的意外异常统一转为结构化 `{ok:false, code, error}`（`isError:true`）而不是断开连接；会话结束后不再记录待处理反馈；`mod_source` 标注为可访问外部状态、`mc_observe` 不再标记幂等；大量工具 schema 补充参数说明；插件更新服务、项目监听器与会话事件写入的竞态/泄漏修复。
- **工作台界面细节** — 单个面板崩溃时显示友好错误卡与「重新加载面板」按钮（技术堆栈折叠）；错误提示统一中文化（后端已重启、只读回看、版本冲突、测试世界未就绪、无法连接本地工作台等）；`localStorage`/`sessionStorage` 读写包裹异常保护（沙箱 iframe / 隐私模式）；成功提示 6.5 秒自动消失；视口 ≤700px 时侧栏收起为底部移动导航且无横向溢出；多处编辑器补齐只读、草稿与可访问性标签。
- **技能、提示词与宿主包** — `fabric-game-validation`、`fabric-mod-development`、`modcrafting-plan`、`modcrafting-start`、`texture-authoring` 技能更新并同步到 Claude 插件副本与 Agent Packs（Gemini CLI、Qwen Code、Kiro、WorkBuddy、Qoder 命令）：就绪门控与等待上限、witness 机位、Code-First 查真签名与源码之旅、`mod_*` 工具命名、贴图/手持模型/动作/建筑工作流；`PROMPT.md` 扩展支持的宿主列表。

### 修复

- **结构 NBT 长字符串读错** — 字符串长度曾按有符号短整型读取，>= 32768 字节的字符串解析失败；改为无符号 16 位读取，并限制解压总体积以防 gzip 炸弹。
- **ZIP 读取未校验 CRC 与体积** — 损坏或被篡改的条目会被静默接受、压缩炸弹可能耗尽内存；现在校验 CRC-32 并限制条目/总解压体积，CLI ZIP 同时拒绝符号链接条目。
- **陈旧会话锁卡住恢复** — 进程崩溃留下的 0 字节锁文件会让会话长期无法恢复；超过宽限期的陈旧锁现在可被安全回收。
- **存储迁移可能破坏缓存** — 目标目录与当前缓存相同或互相嵌套时可能删掉正在使用的缓存；现在直接拒绝并给出提示。
- **工作台接口越权与噪音** — 跨会话 `report_file` 曾可读取其他会话报告、越界 Range 返回 200、favicon 401 刷控制台；现按会话根目录限制并返回正确状态码。
- **规划报告路径穿越** — `plan.name` 含 `../` 时报告可能写出报告目录；现在对 `planId` 做安全字符清洗。
- **草稿丢失与误跳转** — 有未保存编辑时切换面板/会话或 AI 自动跳转会直接丢弃草稿；新增确认条与暂缓跳转。
- **崩溃面板与生硬报错** — 单个面板异常会显示整段堆栈，网络错误只显示 `TypeError: Failed to fetch`；现在给出可操作的中文说明与重试入口。

## [0.8.0] - 2026-12-23

观察与协作体验升级：`capture_sequence` 的 `mode:"frames"` 新增 Observer 层 witness 机位（`view:"follow"|"topdown"`），工作台浏览器在页签关闭或宿主进程退出后会自动重开。

### 新增

- **witness 机位（`capture_sequence` `view:"follow"|"topdown"`）** — `mode:"frames"` 新增 `view` 参数（默认 `"main"`）：录制窗口内由 Observer 在每帧渲染时把主相机临时切到独立机位——`follow` 为角色斜后上方 3/4 跟拍（落在方块内会自动抬高避让，FOV 60°），`topdown` 为角色正上方 22 格垂直俯视（朝向随角色、FOV 75°）；`Camera.update` 与 `GameRenderer.getFov`/`renderHand` 以更高 Mixin 优先级接管，即使模组自己驱动电影镜头/视野也会被覆盖，且不渲染第一人称手部。录制结束（含异常路径）自动恢复原相机；地形/实体/粒子/模组 HUD 走同一渲染管线，`metrics`、`analysis`、接触表与 `main` 完全一致；`capture.json`、`frames.json.request` 与返回结果记录 `view`，非法值返回 `BAD_REQUEST`。
- **工作台浏览器自动重开（实时后端）** — 最后一个工作台页签断开后，若 90 秒宽限窗口内没有页签重连（刷新与普通断线都落在窗口内），后端会用同一链接（含 Token、会话、后端标识与当前视图）自动再打开一次系统浏览器；约 2 分钟冷却防止连发，已结束的会话不触发。`--workbench=builtin|link` 模式不会拉起系统浏览器；`MODCRAFTING_WORKBENCH_AUTO_REOPEN=0` 可整体关闭。
- **离线回看自动打开** — 宿主 MCP 进程退出、standby 离线回看进程接管端口后，若约 8 秒内没有任何页签重连（浏览器多半随会话一起关了），回看进程会自动用原链接打开一次系统浏览器进入只读回看；有页签重连则跳过。

### 变更

- **`capture_sequence` 请求体新增 `view`** — `mc_observe` 工具 schema、浏览器动作 schema 与 Observer `/v1/capture-sequence` 新增 `view: "main" | "follow" | "topdown"`（默认 `main`）；`main` 行为与之前一致。
- **会话测试档案 options.txt** — 写入 `inactivityFpsLimit:minimized`，1.21.2+ 默认的 "Reduce FPS when=AFK" 在 60 秒无输入后把帧率降到 30 FPS，会拖慢无人值守的全帧录制；改为仅最小化时限帧。
- **技能与文档** — `fabric-game-validation` 技能（Fabric 与 Claude 副本）补充 witness 机位用法；`docs/architecture.md`、`docs/browser-view.md` 同步说明 witness 机位与自动重开行为。

### 修复

- **无人值守全帧录制在 1.21.2+ 被 AFK 限帧** — 1.21.2+ 默认 `inactivityFpsLimit=afk` 在 60 秒无输入后把渲染帧率降到 30 FPS，导致长时 `mode:"frames"` 录制中段掉帧；会话测试档案现在写入 `inactivityFpsLimit:minimized`。

## [0.7.0] - 2026-12-22

游戏效果取证升级：`capture_sequence` 新增按 tick 单步抓帧（`mode:"ticks"`）与实时全帧录制（`mode:"frames"`），并在录制结果上提供自动视觉筛查（`analysis`）与基线回归对比（`capture-compare`）。

### 新增

- **按 tick 单步抓帧（`mode:"ticks"`）** — `mc_observe` 的 `capture_sequence` 新增 `mode:"ticks"`：在会话测试世界中 `/tick freeze` 并等待客户端与服务端时间同步后逐帧 `/tick step 1t`，每帧在 `GameRenderer.render` 末尾抓取并记录 `worldTick`/`tickOffset`/`step`/`renderFrame`/`tickDelta`；支持 `preRoll`（0–3）、`triggerCommands`（≤8 条，拒绝管理命令与 `tick` 命令）、`tickRate` 1–20 慢放模式、最多 120 帧；PNG 编码与写盘移出渲染线程；异常、手动接管或触发失败时自动解冻/恢复 tick rate，目录写入 `capture.json` 并生成 4 列接触表。旧 `mode:"live"` 间隔抽帧保留兼容。
- **实时全帧录制（`mode:"frames"`）** — 录制窗口（`durationMs` 200–15000、`maxFrames` 60–1800）内抓取每个渲染帧（默认 `scale:0.5`、`format:"jpg"`，支持 `png` 与 `1/0.25` 缩放）：默认双 PBO（pixel-pack-buffer）延迟一帧读回，创建/读回异常自动回退 `ScreenshotRecorder`；有界异步编码队列（队列满丢帧记入 `droppedFrames`/`gaps`，不阻塞渲染线程；2GB 磁盘配额）；返回 `capture`（renderFrames/capturedFrames/droppedFrames/gaps/avgFps/renderMs/queueHighWater/readback 等）、`metrics`（diffSeries/diffPrev2Series/changedRatioSeries/brightnessSeries/duplicateFrames/maxDiffFrame/keyFrames）并落盘 `frames.json`、`metrics.json`、`capture.json`、关键帧与接触表。
- **自动视觉筛查（`analysis`）** — 基于帧序列指标输出 `scope:"visual_screen"` 的 PASS/FAIL/INCONCLUSIVE：检测疑似缺失纹理（品红/黑棋盘像素）、黑帧、A-B-A 单帧闪烁、单帧亮度突变；丢帧/缺口/截断或画面全程静止（需存在超过通道阈值的变化像素）为 INCONCLUSIVE。`verdict` 仅为视觉筛查结果，不等同于玩法验收 PASS。
- **基线回归对比（`mc_observe compare_captures` / `POST /v1/capture-compare`）** — 对 `modcrafting-shots/seq-*` 下两个序列目录逐帧对齐比较（`baselineDirectory`/`candidateDirectory`/`tolerance` 0–64，默认 2.0），返回 PASS/FAIL/INCONCLUSIVE、maxDiffFrame/maxDiffValue/worstFrames/diffSeries，并在候选目录写入 `compare.json`；仅允许 `modcrafting-shots` 下的 `seq-*` 目录（拒绝路径越界）。
- **工作台序列播放与筛查展示** — 测试工坊新增“实时全帧录制”模式（时长/帧上限/缩放/格式/读回/触发命令）与视觉筛查 verdict 展示；报告画廊序列查看器新增播放/暂停、0.25× 慢放、逐帧/关键帧跳转、关键帧星标、帧间差/亮度显示、`metrics.json` 视觉筛查结果展示。

### 变更

- **`capture_sequence` 接口扩展** — `mc_observe` 与浏览器动作 schema 新增 `mode`（`live`/`ticks`/`frames`）、`preRoll`、`triggerCommands`、`tickRate`、`durationMs`、`maxFrames`、`scale`、`format`、`readback`；`frames` 上限按模式区分（ticks 120、live 24）。ticks/frames 模式要求测试世界、AI 控制且无进行中的游戏测试；`live` 保持原行为。
- **Observer 运行时** — 新增 `GameRenderer.render` 末尾 Mixin 与帧时钟；`CaptureGuard` 统一截图与序列互斥（单帧截图保留 500ms 冷却，序列抓帧不受该冷却限制）；`ObservationTrace.cursors()` 提供 `traceCursors` 时间轴切片。
- **技能与文档** — `fabric-game-validation`/`modcrafting-plan` 技能（Fabric 与 Claude 副本）补充 `mode:"ticks"`/`mode:"frames"` 与 `compare_captures` 用法；`docs/architecture.md`、`docs/browser-view.md` 同步说明。

### 修复

- 本版本以新增能力为主，未单独记录既有版本缺陷修复条目。

## [0.6.1] - 2026-12-21

安装器新增 Claude Desktop 宿主支持：Claude Desktop 的 MCP 配置改由安装器写入与记账，工作台即可对它提供“更新到最新版”和一键更新。

### 新增

- **Claude Desktop 宿主（`claude-desktop`）** — `npx -y modcrafting@latest install --host claude-desktop` 会写入 `%APPDATA%\Claude\claude_desktop_config.json`（macOS 为 `~/Library/Application Support/Claude/claude_desktop_config.json`，Linux 为 `~/.config/Claude/claude_desktop_config.json`）中的 `modcrafting-fabric` 条目：使用 node 绝对路径，带独立 `MODCRAFTING_DATA` 与 `--web`，合并时保留其它 MCP 服务器与设置，写入前备份为 `.bak`，并在 `state.json` 记录安装，供 `update` 与工作台自动更新使用。`--auto` 可通过 `%APPDATA%\Claude` 目录自动识别；只写 MCP 配置，不写 Skills / Rules / Commands / Hooks。
- **宿主矩阵更新** — 宿主总数更新为 27 个具名宿主 + `generic`，README、安装指南、宿主矩阵、宿主验证记录与离线包说明同步加入 Claude Desktop。

### 变更

- **Claude Desktop 与 Claude Code 区分** — 两者是不同宿主：`claude` 仍是 Claude Code，`claude-desktop` 管理桌面应用的 `claude_desktop_config.json`。

### 修复

- **定时 probe 工作流失败** — `.github/workflows/probe.yml` 固定的 pnpm 9 与 `packageManager: pnpm@10.34.7` 冲突（`Multiple versions of pnpm specified`），每次定时运行都在安装阶段失败；现已对齐到 `pnpm/action-setup@v6` + `10.34.7`，并同步 checkout / setup-node / setup-java 版本。release 工作流里 npm 发布步骤的名称改为 `Publish npm packages (when NPM_TOKEN is configured)`，不再误导为“skipped”。

## [0.6.0] - 2026-12-21

新增可选的模组增强工作流 `mod_enhance`：为已构建模组记录增强变体，做离线可证检查，并装配本机测试包与试玩单；同时修复在 Claude Desktop 等宿主中后台进程弹出黑色 cmd/node 窗口的问题。

### 新增

- **模组增强工作流 `mod_enhance`（整合包工具组）** — 围绕已构建模组（锚点）记录增强变体，组件支持其他模组、资源包、光影包、普通文件与粘合配置；来源可以是本地文件或 Modrinth 项目。提供 `read`、`save`、`check`、`stage`、`feedback` 五个动作：
  - `save` 在保存时按磁盘字节写入锚点与本地组件 SHA-256，并保留自定义字段与 `expectedRevision` 冲突检查；记录存放在工程 `.modcrafting/enhancements/<id>/`。
  - `check` 只报告可从产物字节复现的事实（模组元数据与依赖、Mixin 目标共享观察、资源/模型/语言文件引用、重复数据文件、配置键差异等），无法判断的项目明确标为未检查，不给出“兼容”结论。
  - `stage` 按类型把锚点、模组、资源包、光影包与文件和粘合配置装配到本机测试包并生成试玩单；许可证未确认可再分发的组件明确标为仅本机试玩。不启动游戏、不修改第三方文件或启动器设置。
  - `feedback` 只追加记录用户试玩结果（`improved` / `no_effect` / `worse` / `broken` / `note`），不冒充自动验证。
- **Modrinth 资源来源校验** — 资源包/光影包/模组组件可按 Modrinth 项目选择匹配目标版本的文件，按哈希校验下载，整合包类模组依赖沿用既有求解器。

### 变更

- **工具面** — 可选整合包工具组新增 `mod_enhance`：默认核心工具保持 16 个，全部工具 `--toolsets=all` 由 21 个增加到 22 个；`tool-count`、Smoke 断言同步。
- **Windows 子进程约定** — `AGENTS.md` 新增「Windows 无黑窗」规则，要求所有 `node:child_process` 调用显式带 `windowsHide: true`，WMI 后台启动必须带隐藏窗口信息。

### 修复

- **后台进程弹出黑色控制台窗口（Windows / Claude Desktop）** — 离线工作台备用查看进程通过 `Win32_Process.Create` 从 WMI 服务启动时没有隐藏窗口信息，会为 `node.exe` 创建可见控制台窗口；现在传入 `Win32_ProcessStartup.ShowWindow = 0`（SW_HIDE）并校验 `ReturnValue`，失败时回退到隐藏的 detached spawn。`modcrafting-mcp` npm 启动 shim 与仓库内其余 `spawn` / `execFile` / `execFileSync` / `spawnSync` 调用均已补齐 `windowsHide: true`。
- **防回归守卫** — 新增 `scripts/test/harness-process-windows.test.ts` 并接入 `pnpm test`：扫描仓库子进程调用，缺少 `windowsHide: true` 或 WMI 启动未隐藏窗口时直接失败。

## [0.5.0] - 2026-12-20

新增 Minecraft 源码可视化（源码之旅、源码图谱）、npm 正式安装入口与安装向导，以及工作台里的插件自动检查与确认更新。

### 新增

- **源码之旅（工作台面板）** — 三条原创白话图解故事（一帧游戏、右键方块、物品注册）配合 SVG 示意图与动手小实验，再按需展开真实源码并保留周围上下文；支持白话别名与类名查找。Agent 通过 `mod_source` 上报正在阅读的类/方法/行范围与原因，工作台把“Agent 说在做什么”和文件改动、关联构建/测试作业分开展示，源码来自本机匹配的 `sources.jar`，首次缺失仅由用户点击或 `mod_source prepare` 启动 `genSources`。
- **源码图谱（工作台面板）** — 把本机 Minecraft 游戏包与本工程 Java 画成 `领域 → 包 → 类 → 方法/字段` 的嵌套卡片地图，卡片面积随代码量变化；方法级调用/读取/写入/构造关系与 `extends`/`implements`/Mixin 目标来自真实字节码解析（不反编译、不联网、不写工程），支持镜头式切换动效、Agent 现场高亮与只读回看。
- **npm 正式安装入口与交互向导** — `npx -y modcrafting@latest` 在终端进入安装向导：自动检测宿主、空格勾选、确认后安装；`install` 未点名宿主时同样提供选择器。颜色、spinner 遵守 `NO_COLOR`/`CI`，`--json` 保持纯 JSON。GitHub npx 与离线包保留为备用入口。
- **CLI 最新版发现与更新** — `modcrafting update` 查询 GitHub 最新正式版，已是最新时不下载不改配置；新增 `update --check` 只检查不写盘，`update --bundle-version <v>` 可固定版本，`MODCRAFTING_RELEASE_API` 可指向镜像。
- **工作台插件更新** — 顶栏版本胶囊自动检查 GitHub 最新正式版（6 小时缓存 + ETag，不阻塞启动，`MODCRAFTING_UPDATE_CHECK=0` 或界面开关可关闭）；发现新版时出现可忽略提示条。确认后在后台调用随包安装器下载、校验并更新宿主配置，显示进度与各宿主重启提示；不静默安装、不停止任务、不自动重启。只对安装器管理的副本提供自动更新；开发目录、npx 临时目录、宿主原生插件与离线回看会禁用更新，并在弹层里显示当前运行入口路径与对应原因（仓库本地构建明确提示重新构建后重启，而不是给出无效的更新命令）。

### 变更

- **安装文档与模板** — 主命令改为 `npx -y modcrafting@latest`（Agent 使用 `install --auto --json`），README、安装指南、PROMPT、宿主矩阵与 Claude/Agent Pack 模板同步更新；GitHub npx 作为 npm 不可用时的备用入口。
- **bundle 与 npm 包携带 CLI** — 运行时 bundle 增加 `cli/`（零依赖 CLI 原样拷贝与版本清单），`modcrafting-mcp` 一并包含，供工作台的确认更新直接调用，不再依赖本机 npx。
- **工作台版本入口** — 顶栏新增版本胶囊与“版本与更新”弹层，展示当前/最新版本、更新说明、自动检查开关与重启说明；后端重启或 SSE 重连后自动刷新状态。
- **项目级安装器目录与本地更新测试** — 后端可从运行入口路径推断安装器目录，项目本地安装（如 `epic-intro/.modcrafting/installer`）的宿主条目无需额外设置 `MODCRAFTING_HOME`，更新子进程固定使用同一目录；新增 `pnpm run dev:update-fixture`，在 `127.0.0.1` 提供仅版本号更高的测试 Release 与校验清单，用于在本地走通检查 → 确认 → 更新 → 等待重启的完整流程。
- **新增工作台接口** — `GET /api/plugin-update`、动作 `plugin_update_check` / `plugin_update_install` / `plugin_update_preferences` 与 SSE 事件 `plugin_update`；回看模式保持只读。
- **工具面** — 默认核心工具保持 16 个（含新增的 `mod_source`），全部工具 21 个；`tool-count`、技能与 Smoke 断言同步。

### 修复

- 本版本以新增能力为主，未单独记录既有版本缺陷修复条目。

## [0.4.1] - 2026-12-17

新增独立贴图工作台，并修复 Observer 在界面操作时绕过 AI 控制守卫的问题；本版本同时收录自 `v0.4.0` 以来合入 `release` 的工作台、Code-First 与运行时改进。

### 新增

- **独立贴图工作台 `modcrafting-texture`** — 面向只需要修改贴图的用户，独立于完整插件安装。只注册 `mod_texture`（列出、读取、保存、提示词、导入、预览）和 `texture_workbench`（打开浏览器工作台）两个工具，产物中不含构建、游戏、配方、模型、整合包或物品绑定工具。
- **贴图专用浏览器工作台** — 复用原生贴图编辑器和 AI 图生像素流水线，隐藏音频页签与“绑定到物品”；写入只经过贴图函数，限定 `assets/<modid>/textures/`，保留 revision 冲突检查与备份。
- **贴图与内容绑定解耦** — 绑定逻辑移到独立的 `texture-bind.ts` 集成，完整版行为不变；纯贴图链路不再依赖内容工作区。
- **工作台与创作能力（自 v0.4.0 累计）** — 交互式 Plan Mode、报告画廊、协作中心、宿主退出后的只读离线回看；Code-First Mojmap 脚手架、工程扫描、原生资源层与类路径索引；受控 Gradle daemon 与 JDWP 热替换。

### 变更

- **贴图工具实现共享** — 完整版与贴图专用入口共用 `mod_texture` 的实现和工具定义。
- **发布资产新增贴图插件** — 新增 `ModCrafting-Texture-<tag>.zip`，发布资产由 8 个增加到 9 个。

### 修复

- **界面操作曾绕过控制守卫** — 守卫处于 `off`（启动竞态、激活静默失败或被显式关闭）时，`/v1/input`、聊天、命令、玩家状态与资源重载仍会执行，但既不显示横幅也不屏蔽玩家键鼠；打开背包、工作台、ESC 等界面正好落在这条路径上。Observer 的每个 AI 写入口现在先 `ensureAiControl()`：manual 拒绝，off 自动切回 ai；Core 在每次 AI 写入、长任务预检与测试动作前也会重新读取守卫状态并主动激活，激活失败返回 `AI_CONTROL_UNAVAILABLE`，不会无保护执行。
- **界面内控制提示** — AI 模式下打开任意界面时，横幅显示当前界面名与“玩家键鼠已屏蔽”；释放光标不再只在没有界面时生效。
- **预置动作标签** — 最近操作显示为可读中文（打开背包/容器界面、丢弃物品、交换副手等），不再只写“预置动作 inventory”。
- **贴图工作台刷新与页签切换** — 工作台令牌按数据目录持久保存并记住上次工程，刷新页面不会再丢失访问权限或工程；从 AI 页签切回贴图页时画布会重新绘制。

## [0.4.0] - 2026-12-04

让 AI 真正"会盖房子"：不开游戏就能把 BuildSpec 编译成结构、看图、按规范挑毛病，并看着它按写下的顺序一块块搭起来。

### 新增

- **离线建筑工作区 `fabric_build_workspace`** — Agent 不开游戏就能写紧凑的 BuildSpec（11 种操作：box / line / cylinder / sphere / dome / roof / carve / blocks / layers / replace / mirror），做设计检查、渲染 iso/top/front/side/sheet PNG 预览，并确定性编译为原版结构 NBT（`DataVersion=4189`，同一份 spec 永远字节一致）。`save` 原子写入 `.modcrafting/builds/<buildId>/`，`structurePath` 直接交给建筑工作室。工具数 46 → 47。
- **设计规范与比例检查** — `template` 返回设计指南（剪影 → 明暗 → 色相 → 纵深 → 纹理 → 细部）与调色板含义；新增 `NO_PLINTH`、`ROOF_SHALLOW`、`LOW_STOREY`、`WINDOW_MISALIGNED` 四条比例警告，每条都带改法。
- **六个参数化生成器** — cottage / tower / cone / wall / arch / roof，四种材质风格。`generate` 直接产出一份带台基、墙角柱、腰线、对齐窗户和正确屋顶坡度的完整 spec，测试对每个生成器断言零警告。
- **逐步搭建（游戏内）** — 编译期记下每格"第一次被写入"的顺序并写成 `reveal.json`；`minecraft_build_studio` 的 `apply` 加 `reveal: true`（可选 `revealMs` / `blocksPerTick`）后，builder mod 在服务端 tick 上按该顺序逐批放方块，`action=status` 轮询 `reveal.progress`。
- **搭建回放面板（工作台）** — 新增 `搭建回放` 面板，用 `three` 的 InstancedMesh 按同一顺序逐块显形，支持播放 / 暂停 / 下一步 / 按操作停 / 速度与进度拖动；纹理只从本地客户端缓存内联，缺失时用平均色。

### 变更

- **建筑工作流** — `fabric-mod-development` 与 `modcrafting-plan` 改为"先 generate，再 validate，警告清零再 save"，不再从空白 spec 或空白工位硬写；Claude 插件技能镜像同步重新生成。
- **工具数 46 → 47** — 新增 `fabric_build_workspace`，其余 46 个工具签名不变。

### 修复

- **平墙提示无法消除** — `FLAT_WALL` 只统计朝向外部空气的面，柱梁凸出后提示即消失；此前把空心墙内表面也算作立面。
- **片段被误报悬空** — 整份 spec 都在 y>0 时视为待合并片段，不报 `FLOATING`。
- **拱门 / 城墙 / 圆锥塔被误报缺屋顶** — `NO_ROOF` 改为"存在围合壳体且几何顶部敞开"才触发。
- **窗户错位误报** — 按立面 + 2D 连通玻璃团块统计，2×2 的窗是一扇窗而不是四个错误。

## [0.2.10] - 2026-12-01

把多个游戏测试用例收敛为一次调用，并让无头通道共享一个 GameTest JVM。

### 新增

- **批量游戏测试 `minecraft_test_batch`** — 一次运行 1–20 个独立场景并返回紧凑结论表。live 通道在同一测试世界顺序执行；无头通道把全部场景写入同一份 plan，由一次 `runGameTest` 逐场景 reset、执行和采集证据。每个场景仍按单测的断言、新鲜证据和 cleanup 规则判定，缺失场景保持 `INCONCLUSIVE`；完整 acceptance 写入组合报告 `reportPath`。
- **真实双场景无头探针** — 在 `iron_ticket` 探针工程中一次 `runGameTest` 运行 `block_equals` 与 `inventory_contains` 两个场景，均 PASS，测试批次约 2.7 秒。

### 变更

- **MCP 工具数 45 → 46** — 新增 `minecraft_test_batch`，同步更新 Fabric / Claude 验证技能、WorkBuddy hooks 与命令、README、核心契约和归档。
- 版本号 0.2.9 → 0.2.10 — 根 `package.json`、Fabric Codex 插件、Fabric 兼容清单、Claude 插件、marketplace 与发布说明同步。

### 修复

- 本版无独立修复项。

## [0.2.9] - 2026-12-01

修复 v0.2.8 发布包里的工作台入口缺口，并发布上一版之后完成的实测提速 P2/P3。

### 修复

- **Multi-Host 包的 Claude / Qoder 入口缺少 `--web`** — `stage-hosts.mjs` 的 `hostMcpConfig` 自己拼启动参数，没有跟随其他五个入口一起更新，导致从 `ModCrafting-Multi-Host-<tag>.zip` 安装的 Claude Code 与 Qoder 用户工作台仍然打不开（`modcrafting_open_workbench` 返回 `WORKBENCH_DISABLED`）。这是 v0.2.8 未覆盖的最后一条路径。

### 新增

- **Quick Play 进测试世界** — `minecraft_run_client` 在 `saves/ModCrafting Test World/level.dat` 已存在时追加 `--quickPlaySingleplayer`，跳过标题界面与世界列表；首次启动仍走创建流程，实例状态记录 `quickPlay`。
- **安全资源重载** — 新增 `minecraft_reload_assets` 与 Observer `POST /v2/reload`，只改贴图、模型、语言、配方或战利品表时无需重启客户端；仅在会话测试世界、AI 控制中且无运行中测试时允许，手动接管或测试中途一律拒绝。
- **无头 GameTest 通道** — 纯服务端可验证的用例改走 `gradlew runGameTest`，不占用图形客户端；`minecraft_test_start` 增加 `mode: "auto" | "live" | "headless"`，报告标记 `execution: "headless"`，不伪造客户端证据。工具总数 44 → 45。

### 变更

- 版本号 0.2.8 → 0.2.9 — 根 `package.json`、Fabric Codex 插件、Claude 插件与 marketplace 同步；README 与文档的 MCP 工具数改为 45。

## [0.2.8] - 2026-12-01

按真实实测反馈修复引导链路：先开工作台、逐条翻译 MC 机制、先查现成模组、建筑走建筑工作室。

### 新增

- **建筑工作室空白工位** — `minecraft_build_studio` 的 `open` 接受 `size`（单轴 1–192，体积 ≤ 4,000,000）新建空白工位，`/modcrafting studio open <id> blank <x> <y> <z>` 与 HTTP `blank` 字段同步；此前只能导入已存在的结构文件，无法从零开始建造。
- **中文检索提示** — `modcrafting_pack_discover` 在 intent 以中文为主且 0 候选时，提示改用英文规范能力名重试。

### 变更

- **工作台默认启用** — 打包插件、Claude 插件、安装器 `claude` 分支、agent-pack 启动片段与 npm README 都带上 `--web`；此前除 Qoder/WorkBuddy 外，`modcrafting_open_workbench` 一律返回 `WORKBENCH_DISABLED`。
- **`modcrafting-plan`** — 接到制作需求先开工作台；§2 改为逐条翻译表（需求 / MC 现成机制 / 是否写 Java / 默认做法）并逐条确认；§3 写死英文检索词、`targetId` 顶层字段与 0 候选换词重试；新增 §3.5 建筑与地图走 `minecraft_build_studio`。
- **`modcrafting-start` / `fabric-mod-development` / 宿主规则** — 同步工作台优先、建筑路由与"先查原版机制再写 Java"。
- **`pack_discover` 参数** — `targetId` 同时接受顶层与 `intent` 内（弃用别名），`domain` 上限 60 → 120，缺少 `targetId` 时返回中文说明。

## [0.2.7] - 2026-12-01

首个发布 v0.2.6 功能集的构建：`v0.2.6` 的 tag 在插件回归阶段失败，未生成 GitHub Release；本版修复该回归后重新发布。

### 修复

- 修正“AI 控制先于世界准备”回归测试的时序竞态：先等待准备请求出现，再断言守卫激活早于准备，避免在激活与准备之间观察到半完成状态。

## [0.2.6] - 2026-12-01

AI 实测窗口后台运行：不抢焦点、不捕获系统鼠标，支持手动接管与交还。

### 新增

- **后台测试窗口** — Observer 创建窗口时关闭 `GLFW_FOCUSED` / `GLFW_FOCUS_ON_SHOW`，从浏览器前台启动时游戏窗口出现在后台。
- **三档游戏控制** — `/v1/input-guard` 提供 `ai` / `manual` / `off`；AI 模式下屏蔽人类键鼠、滚动与输入法并取消 `lockCursor`，窗口切到后台仍可继续测试。
- **手动接管** — 游戏内 F9、工作台控制卡、MCP `minecraft_control`（工具数 43→44）三处入口；manual 下 AI 输入/命令/studio 变更被 `MANUAL_TAKEOVER_ACTIVE` 拒绝，测试在下一个动作或快照前暂停，交还后继续。
- **控制状态与提示** — `GameRuntimeStatus.control` 暴露模式、最近 AI 操作与暂停中的测试；游戏内横幅与窗口标题显示“AI 控制中 / 手动接管”，工作台游戏与测试模块显示控制卡。

### 变更

- 准备流程在 V2 握手后、首次 `/v2/test-preparation` 之前启用 AI 控制模式，失败即终止准备，避免无保护运行测试。
- 手动接管暂停默认上限 15 分钟（`manualTakeoverLimitMs`）；超时以 `MANUAL_TAKEOVER_TIMEOUT` 结束并跳过 cleanup，报告顶层注明 `manualTakeover` 暂停统计。
- `minecraft_test_start` 在 manual 下预检拒绝；浏览器 takeover 的 take/release 与 Agent `minecraft_control` 记录到协作事件流。

### 修复

- 旧测试组件握手失败时仍只收到 `/v2/capabilities` 探测，不会在版本不匹配前访问 `/v1/input-guard`。

## [0.2.5] - 2026-11-30

方案先行入口技能：新制作、复刻或整合包请求先确认需求与方案，再决定直接用、改配置、桥接或自研现成模组。

### 新增

- **`modcrafting-plan` 入口技能** — 用最多 5 个新手问题确认需求，把描述翻译成 MC 能实现的玩法，判断现成模组直接用 / 改配置 / 桥接 / L1 / L2 / L3-L4 / 自研，生成 8 段方案卡与 `.modcrafting/plan.md`；用户确认方案前不写代码、不建工程、不装模组。
- **整合包 / 复刻请求先定方案** — `modcrafting-start`、`fabric-mod-development`、Gemini / Qwen / Kiro 规则、CLI `mc-inspect`、Qoder inspect、WorkBuddy agent / commands / workflow 都要求先走 `modcrafting-plan`，不要先用通用 brainstorming；方案阶段用现有 `overview` / `discover` / `pack` / `content` 工作台展示。

### 变更

- 共享技能从 3 个增加到 4 个；`modcrafting-plan` 随 CLI、Qoder、WorkBuddy 和 Agent Packs 一起分发，安装文档与分发文档同步。
- Release 标题与资产名去掉 `Fabric` 前缀：`ModCrafting-Qoder-Plugin-*`、`ModCrafting-Multi-Host-*`、`ModCrafting-Release-Info-*`、`ModCrafting-SHA256SUMS-*`；安装键 `modcrafting-fabric` 与既有安装目录保持不变。CLI 先请求新校验文件名，404 时回退旧的 Fabric 前缀名，老版本仍可安装。

### 修复

- `versions:check` 不再因 build-only 单元格缺少 `reason` 而失败：编译探针记录时保留原因说明，`versions:sync` 也不会仅凭编译证据把带 Observer 的目标提升为 `supported`；8 个 Fabric 探针格补回原因。

## [0.2.4] - 2026-11-29

多平台 / 多版本能力与证据链修复：目标矩阵覆盖 10 个 Minecraft 里程碑 × Fabric / NeoForge / Forge，构建证据、运行时与内容工作区按目标 fail closed。

### 新增

- 30 格目标矩阵：10 个 Minecraft 里程碑（1.20.1–26.3）× Fabric / NeoForge / Forge；目标列表与能力表共用同一份构建证据。当前 8 个 Fabric 里程碑为 build-only，其余为 declared，暂无 supported 目标。
- NeoForge 元数据适配：1.20.6+ 写 `META-INF/neoforge.mods.toml`，1.20.2–1.20.4 写 `META-INF/mods.toml`；`loaderVersion` 使用 FML 的 `[1,)` 范围。
- 平台元数据校验：TOML 按表解析，区分 `[[mods]]` 与依赖表，报告 modId 不匹配、依赖缺失、loader 歧义等诊断。
- 食物生成按「世代 + 映射」选择字段：Yarn ≤1.20.4 用 `hunger` / `saturationModifier`，Mojmap ≤1.20.4 用 `nutrition` / `saturationMod`，1.20.5+ 统一为 `nutrition` / `saturationModifier`。
- 非 Fabric 探针支持 `--content` 生成内容类并刷新 `ContentIndex.java`，按 loader 选择总线导入。

### 变更

- `createProject` 覆盖 Fabric、Forge 与 NeoForge 1.20.2+；NeoForge 1.20.1 阻止创建并指向 `forge@1.20.1`。
- 构建证据与 `release.build` 元组绑定：版本同步、探针和物化使用同一组 Gradle / 插件 / JDK，避免 `probed` 失效。
- 未取得构建证据的目标统一标记为 `declared`，并单独给出 `probeRequired`；批量探针不再把真实构建失败当作预期阻塞。
- 目标缺少 Observer 时运行时 fail closed，返回 `TARGET_RUNTIME_UNAVAILABLE`，不再回退到 1.21.4。
- Forge / NeoForge 要求精确 JDK toolchain；显式 JDK 指针按优先级取第一个可用项，自动扫描才优先精确版本。
- 内容工作区记录 loader，跨 loader 切换只读，`migrate` 在写入前返回 `MIGRATION_UNSUPPORTED`。
- README / README.en.md 与 Release 模板改为多平台 / 多版本表述，补充目标矩阵、构建证据与游戏内测试边界；发布资产名和安装键仍保留 Fabric 前缀以兼容既有安装。

### 修复

- 修正建筑工作室 `commit` 后 `apply` 仍读取原始 inbox、导致玩家游戏内微调不生效的问题：玩家 `open`/`apply` 使用不早于当前导入的最近一次提交（outbox），Core 在没有显式 `structurePath` 时自动回读 outbox 并兼容旧 builder；Core 在复制前校验 outbox 的 manifest sha256，较新的显式导入不会被旧提交覆盖。
- 修正 `versions:sync` 丢失 `evidence` / `probedAt` / `javaMajor`，以及探针记录上游最新而非实际工具链的问题。
- 修正 NeoForge 1.20.1 被错误当作可创建目标、`loaderVersion` 被当成 Java 版本、共享 `mods.toml` 取错 `modId` 的问题。
- 修正非 Fabric 探针 `--content` 只更新 `fabric.mod.json`、无 JSON 输出仍被判成功的问题。
- 修正 Gradle wrapper 校验不完整、Forge 26.x 走到 Gradle 深处才失败，以及已配置 JDK 被无关 `JAVA_HOME` 抢占的问题。

## [0.2.3] - 2026-11-29

Agent 适配扩展到 26 个具名宿主 + `generic`，新增 Agent Packs 发布资产。

### 新增

- 11 个新宿主：Gemini CLI、Kiro、Qwen Code、Amazon Q Developer CLI、Goose、Crush、Cline、Roo Code、Junie、Zed、Warp。
- `ModCrafting-Agent-Packs-<tag>.zip`：11 个宿主包（Gemini/Qwen 扩展、Kiro Power、8 个 starter pack），各含共享 bundle、三份 Skills、`pack.json` 与安装说明。
- 分层能力模型：MCP / Skills / Rules / Commands / Hooks / Native 由同一能力描述驱动，只写官方确认的机制；Kiro 可选全局 SessionStart 钩子（默认关闭）。
- 托管写入器：通用 JSON / TOML；Goose 零依赖 YAML 定位式补丁；Zed 扁平 `context_servers`；Cline `~/.cline/data/settings`；Roo Code VS Code globalStorage；Warp `~/.warp/.mcp.json`。
- 宿主矩阵由 `hosts.mjs` 生成，`pnpm run hosts:check` 在 CI 拦截漂移。

### 变更

- `ModCrafting-Fabric-Multi-Host-<tag>.zip` 加入 WorkBuddy 插件目录。
- 安装器开始跟踪 rules、commands 与 hooks 条目，`uninstall` 回滚更精确。
- 宿主配置改由能力视图读取，移除 Gemini 桥接层。

### 修复

- Goose YAML 定位：flow 锚点与别名键、plain 标量引号、多行标量缩进、空值键后无缩进 flow 等解析问题；无法安全定位时失败关闭。
- Kiro 钩子改为 v1 JSON 格式；`KIRO_HOME` 被正确遵循，无效值回退而非写坏配置。
- 修正 Zed 的 macOS 路径；Cline 的 `CLINE_DIR`、`CLINE_DATA_DIR`、`CLINE_MCP_SETTINGS_PATH` 显式覆盖优先于旧 globalStorage。
- 收紧 Agent Packs 输出清理范围，加固输出路径与校验完整性。
- Windows 上委托宿主 CLI 时改用 `cmd.exe`，避免 Node 24 弃用警告污染 `--json` 输出。

## [0.2.1] - 2026-11-23

从单个 Fabric 模组开发扩展到整合包创作、求解与导出。不内置启动器、账号或下载管理。

### 新增

- 双源发现：想法 → 结构化意图 → Modrinth / CurseForge 检索（无 CurseForge Key 时降级并给出修复指引）→ 候选评分、覆盖度、缺口与 nearMiss 报告。
- 通用底座：按目标版本选择性能/画面/操作类模组，拒绝改变原版玩法的分类、纯服务端项与互斥组合。
- 确定性求解与锁：BFS 依赖闭包，产出 `DECLARED_INCOMPATIBLE`、`MISSING_DEPENDENCY`、`PINNED_VERSION_UNAVAILABLE` 等 finding；`pack.lock.json` 固定版本与哈希。
- 导出 `.mrpack` 与 Prism/MultiMC 实例目录；`redistributable=false` 条目只写引用。
- 桥接 Mod 生成：可编译的 Fabric 桥接工程，不修改第三方 jar。
- 分级改造 L1–L4，带授权门与 `.modcrafting/transform-audit.jsonl` 审计。
- 工作台三栏 shell，新增实例 scope 与 Discover、Pack、Baseline、Bridge、Transform 面板。
- 7 个整合包 MCP 工具，工具总数达到 43。

### 变更

- 生成逻辑改由多目标版本目录驱动。

### 修复

- Windows 上委托宿主 CLI 改用 `cmd.exe` 调用。
- 测试不再依赖本地 `temp/` 目录；golden 夹具按 LF 检出。

## [0.2.0] - 未发布

tag `v0.2.0` 已创建，但 Release 工作流在验证阶段失败（干净 Windows runner 缺少 `temp/` 目录、golden 夹具被检出为 CRLF），**未发布任何资产**。功能内容与 `0.2.1` 一致，请使用 `0.2.1`。

## [0.1.8] - 2026-11-16

`release` 主线首个带完整多宿主安装器与分发产物的版本。

### 新增

- 多宿主安装器：`install --auto` 自动检测宿主，写入 MCP 配置、复制技能、记录状态；`uninstall` 精确回滚。
- 分发产物：Qoder 插件 ZIP、Multi-Host 插件包、MCP bundle、Skills 包、离线安装包与 SHA-256 清单，由 Actions 在版本 tag 上构建。
- 纹理与体素工作室：AI 物品贴图、生物外观编辑器、通用纹理画板、3D 体素模型工作室与建筑工作室。
- 幂等 Release 发布：同一 tag 重跑走 `gh release upload --clobber` 并重新断言远端状态。

### 变更

- 产品形态从 Electron 桌面应用转为 Fabric Core/MCP + 可选浏览器工作台；`release` 不再包含旧 Desktop 安装链路。
- 采用 `X.Y.Z` 版本语义。

### 修复

- `claude:check` 不再受 CRLF/LF 影响。
- 稳定 Windows 验证环境。

## 旧版 Desktop（`v1.0.x`）

`v1.0.0`、`v1.0.1` 属于已归档的 Electron 桌面应用，源码保留在 `main` 分支，不在本发布主线中维护。安装包与自动更新链路已废弃。

[Unreleased]: https://github.com/newstarbar/ModCrafting/compare/v0.4.1...release
[0.4.1]: https://github.com/newstarbar/ModCrafting/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/newstarbar/ModCrafting/compare/v0.3.0...v0.4.0
[0.2.10]: https://github.com/newstarbar/ModCrafting/compare/v0.2.9...v0.2.10
[0.2.9]: https://github.com/newstarbar/ModCrafting/compare/v0.2.8...v0.2.9
[0.2.8]: https://github.com/newstarbar/ModCrafting/compare/v0.2.7...v0.2.8
[0.2.7]: https://github.com/newstarbar/ModCrafting/compare/v0.2.6...v0.2.7
[0.2.6]: https://github.com/newstarbar/ModCrafting/compare/v0.2.5...v0.2.6
[0.2.5]: https://github.com/newstarbar/ModCrafting/compare/v0.2.4...v0.2.5
[0.2.4]: https://github.com/newstarbar/ModCrafting/compare/v0.2.3...v0.2.4
[0.2.3]: https://github.com/newstarbar/ModCrafting/compare/v0.2.1...v0.2.3
[0.2.1]: https://github.com/newstarbar/ModCrafting/compare/v0.1.8...v0.2.1
[0.1.8]: https://github.com/newstarbar/ModCrafting/commits/v0.1.8
