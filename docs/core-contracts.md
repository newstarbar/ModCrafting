# Core 业务与接口契约

> 精确的类型、工具 Schema、错误码和版本矩阵以源码为唯一事实来源：
> - 契约与类型：`packages/modcrafting-core/src/contracts.ts`
> - 运行时与任务：`packages/modcrafting-core/src/runtime.ts`、`sessions.ts`、`node.ts`、`storage.ts`
> - 测试协议：`packages/modcrafting-core/src/game-test.ts`、`headless.ts`、`acceptance.ts`
> - 多目标能力与方言：`packages/modcrafting-core/src/version/{catalog.json,capabilities.ts,java-profile.ts,java-dialect.ts}`、`resources/{layout.ts,transform.ts}`
> - MCP 注册与工作台：`plugins/modcrafting-fabric/src/{mcp-server.ts,browser-server.ts,mcp-app/}`
>
> 本文只记录不能直接从单个类型签名看出的跨模块不变式与硬边界。

## 1. 状态所有者与会话隔离

- **单一所有者**：同一进程内的 MCP、可选 loopback HTTP 浏览器工作台（`--web`）与 `ui://` 内联卡片（`mcp-app/`）共用同一个 `FabricRuntime`；浏览器只消费序列化状态，不自建执行器。
- **Session 归属**：会话持久化在 `dataRoot`，游戏目录位于工程的 `run/modcrafting-fabric/sessions/<sessionId>`。后端通过 PID 锁独占接管会话；重启后旧未结束任务标记 `interrupted`，绝不伪装为仍在运行。
- **工程与成员**：同工程构建全局排队；同一工程运行中的游戏不被其他 session 抢占。单模组工程不写 `.modcrafting/workspace.json`；整合包切换成员（`selectMember` / `activeMemberId`）只更新 `projectPath`，保留整合包工作区上下文。

## 2. 环境、工具链、缓存与知识资产

- **状态分离**：`environmentStatus.ok` 只反映系统工具链，不代表知识资产、桥接或测试就绪；必须分别检查 `assets`、`bridgeReady` 与 `canRunTests`。
- **JDK 解析顺序**：`toolchain.json` → `MODCRAFTING_JAVA_HOME` → `JAVA_HOME` → `PATH` → 常见目录扫描（`automaticDownload=false`）。显式不存在路径直接报错，不静默回退；`modcrafting_toolchain write` 须实际探针验证 `javac`。Fabric 允许用更高 JDK 编译低目标；Forge/NeoForge 要求与目标 `javaTarget` 精确匹配（17/21/25）。
- **构建缓存分离**：`cacheRoot` 独立于 `dataRoot`，解析顺序为 `MODCRAFTING_CACHE` → `GRADLE_USER_HOME` → `storage.json` → 已有 `data/cache` → Windows 自动选盘（优先已标记盘/非系统盘，系统盘 <20 GB 选最大固定盘）。`migrate` / `clean` 必须 `confirm=true`，拒绝清理活动缓存或未标记目录。
- **知识资产按需准备**：启动与环境诊断绝不触发下载。缺失资源返回 `ASSET_NOT_READY`（损坏为 `ASSET_INVALID`）与精确 `modcrafting_prepare_assets` 参数；`minecraft_data_lookup` 按目标 MC 版本严格匹配，缺版本返回 `KNOWLEDGE_VERSION_UNAVAILABLE` 不冒充；仅纹理缓存允许回退最近版本并标记 `exact:false`。
- **Observer V2 独立分发**：随完整插件包内嵌并每次启动校验 SHA-256，不通过知识资源下载或覆盖。

## 3. 游戏控制、准备与测试判定

- **准备门控**：`bridgeReady` 仅表示 Observer 握手连通；只有准备阶段到达 `test_ready`、`canRunTests=true` 且目标具备运行时（当前仅 `fabric@1.21.4`）才可执行游戏测试，否则以 `TARGET_RUNTIME_UNAVAILABLE` 拒绝，绝不回退到 `1.21.4`。准备总时限 300s；发现文件端口与 token 不进公开状态/报告。
- **AI 控制守卫（`/v1/input-guard`）**：三档权威状态：
  - `ai`（active=true, locked=true）：屏蔽人类键鼠/滚轮/IME 并取消 `lockCursor`，窗口可停在后台。
  - `manual`（active=true, locked=false）：用户手动接管；Core 与 Observer（HTTP 409）共同拒绝 AI 写入（`MANUAL_TAKEOVER_ACTIVE`），运行中测试在下一动作/快照前暂停（默认上限 15 分钟，超时以 `MANUAL_TAKEOVER_TIMEOUT` 结束并跳过 cleanup）。
  - `off`（active=false, locked=false）：任何 AI 写入（含背包/容器/ESC 等 GUI 动作）前须先切回 `ai`，失败抛 `AI_CONTROL_UNAVAILABLE` 且不写入。
  - F9、工作台按钮与 `minecraft_control` 写同一状态。
- **验收三态（禁止伪 PASS）**：
  - `PASS`：有效断言全部命中 + 动作后新鲜证据 + `finally` 清理成功。
  - `FAIL`：有效新鲜观测明确不匹配预期。
  - `INCONCLUSIVE`：能力不足（`CAPABILITY_UNAVAILABLE`）、环境/桥接问题（`ENVIRONMENT_UNAVAILABLE`）、证据缺失（`EVIDENCE_MISSING`）、清理失败（`CLEANUP_FAILED`）或手动接管超时。
  - `completed` 仅代表任务结束，截图仅是人工视觉证据，均不等于 `PASS`。
- **live vs headless 通道**：
  - `live`：Observer 客户端实测，支持输入、截图与 GUI，但 `HUD`、`command_result`、`trace` 与带服务端 tag 的 `entity_exists` 返回 `CAPABILITY_UNAVAILABLE`。
  - `headless`：`gradlew runGameTest` 一次性专用服务器（报告标记 `execution:"headless"`），支持命令编排、服务端实体 tag 与 `minecraft_test_batch` 单 JVM 多场景执行，不支持输入/截图/客户端界面。
  - 资源重载（`/v2/reload`）只刷新数据包与资源包；Java 变更两条通道均须重建重启。

## 4. 创作工作区与写入安全

- **统一修订保护**：配方（5 种原版 serializer）、内容参数（item/food/block/entity/tool/armor）、GUI、贴图（16/32/64 二进制 Alpha PNG）、3D 体素 DSL 与离线建筑工作区均使用 `expectedRevision`（及预览 `previewRevision`）与原子写入；冲突返回 `*_CONFLICT` 并保留草稿，外部手改的生成 Java 或受管图集自动转只读。
- **离线建筑与逐步搭建**：`fabric_build_workspace` 确定性编译 BuildSpec → 未压缩原版结构 NBT（`DataVersion=4189`）与 `reveal.json`（按首次写入顺序记录 `order` 与 `steps`）；`minecraft_build_studio` 与工作台 `搭建回放` 面板共用该顺序，`reveal.json` 与结构坐标不一致时回退自下而上几何顺序。

## 5. 多目标矩阵、方言与编译探针

- **唯一版本全序**：`version/catalog.json` 由 `pnpm run versions:sync` 生成，必须通过 `catalog.order` 比较版本（Minecraft 同时存在 `1.21.11` 与 `26.1` 两套编号，禁止字符串或数字比较）。
- **三正交投影**：生成器禁止手写 `src/main/resources` 前缀或 `net.minecraft.` 字面量，所有路径与 API 从 `ResourceLayout`（`resources/layout.ts`）、`JavaApiProfile`（`version/java-profile.ts`）与 `LoaderPlatform` 派生；`TargetModRef.resourcesRoot` 仅用于只读展示，写入必须 join 工程根。
- **Java 方言与非显而易见的映射差异**：
  - Fabric 生成器输出 1.21.2+ 现代形态，由 `version/java-dialect.ts` 确定性降级到老世代（1.21.4 为逐字节 no-op，受 `scripts/test/golden/baseline.json` 保护；`golden:update` 拒绝改写基线）。
  - 食物 API 不可仅按 MC 版本分支，必须经 `JavaApiProfile` 区分映射：
    - Yarn ≤1.20.4：`net.minecraft.item.FoodComponent` / `hunger` / `saturationModifier`
    - Mojmap ≤1.20.4：`net.minecraft.world.food.FoodProperties` / `nutrition` / `saturationMod`
    - ≥1.20.5（双映射）：`FoodComponent`（Yarn）或 `FoodProperties`（Mojmap）/ `nutrition` / `saturationModifier`
  - NeoForge / Forge 内容发射器按对象分包（`o_<name>`）并自持 `DeferredRegister`，由全量重生成的 `ContentIndex` 统一注册（总线类型分别注入 `net.neoforged.bus.api.IEventBus` 与 `net.minecraftforge.eventbus.api.IEventBus`）。
- **内容清单迁移**：清单 v2 记录 `stored target`，`readManaged` 始终按 stored target 比对（改 `gradle.properties` 不误判外部篡改）；跨 MC 版本升级需显式 `action=migrate` + `confirm=true`；**跨 loader 拒绝迁移**（`MIGRATION_UNSUPPORTED`）。
- **工具链硬约束**：
  - Fabric ≤1.21.11：Gradle 9.5.0 + Loom 1.17.12；Fabric 26.x：Gradle 9.8.0 + Loom 1.19.4（26.x 无 Yarn，走 Mojmap，当前卡上游映射覆盖）
  - Forge：Gradle 8.10.2 + ForgeGradle 6（拒绝 Gradle ≥9，故 Forge 26.x 必然 `ENVIRONMENT_UNAVAILABLE`）
  - NeoForge：Gradle 9.5.0 + ModDevGradle 2.0.148（1.20.1 指向 `forge@1.20.1`）
  - Wrapper 改写受 `GRADLE_WRAPPER_SHA256` 白名单约束，拒绝 `-all.zip` 或未知版本。
- **能力表单一真源与证据阶梯**：`capabilitiesFor(target)` 统一驱动生成/物化/探针/MCP 门控，由 `harness-capabilities.test.ts` 守住一致性。证据阶梯为 `declared`（仅代码生成）→ `build-only`（`probe:target` 真实编译通过，与 `release.build` 元组绑定）→ `supported`（含真实游戏内测试；探针绝不将单元格升为 `supported`）。
