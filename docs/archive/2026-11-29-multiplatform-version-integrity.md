# 多平台 / 多版本能力与证据链修复

**归档日期**：2026-11-29
**触发方式**：大功能与构建链调整自动归档
**涉及文件数**：44（Core 20、插件 3、脚本 4、测试 14、文档 3，含本归档）
**问题类型**：跨模块契约缺陷 + 构建链调整

## 背景

用户质疑：插件是否真的能制作多版本 Minecraft 模组和多平台（Fabric / NeoForge / Forge）模组；如果能力完整，为什么 README 与 Release 仍只写 Fabric + 1.21.4。

审计确认矩阵（10 个里程碑 × 3 个加载器）和生成器骨架确实存在，但「声明」「证据」「实际产物」三者在多处脱钩：一次版本同步就能静默丢掉编译证据；探针记录的是上游最新工具链而不是本次实际使用的工具链；工程物化又写死旧工具链；运行时在目标缺失时仍可能回退到 1.21.4。先修复这些真实缺口，再讨论对外文案。

## 根因分析

1. **证据与元组脱钩**：`versions:sync` 重新生成 `release.build` 时取上游最新 Gradle/插件版本，并可能丢掉 `evidence/probedAt/javaMajor`；`probe:target` 记录的是「查到的最新版本」而非本次构建实际使用的版本；`materializeVersions()` 则对 Fabric 写死 9.5.0 + Loom 1.17.12。三者任意一处漂移，`probed` 就不再证明真实构建。
2. **能力表与目录脱钩**：只传 loader+Minecraft 的 `capabilitiesFor()` 不读 catalog，裸查询与 `resolveTarget` 可能给出不同答案；`requires` 把「需要探针」也算成具体阻塞，导致批量探针把未验证格的构建失败当成「预期阻塞」而放行；`availability` 对未 probed 的 beta 仍描述为「可以构建」。
3. **运行时默认成功**：`startTest` / live Bench 在拿不到目标时回退到 1.21.4，`runtimeStatus` 只报实例准备状态，不表达「这个目标没有 Observer」。于是一个 1.20.1 工程可能被当作 1.21.4 去跑测试。
4. **工具链边界缺失**：wrapper 校验不完整（缺 `distributionUrl`、`-all.zip`、未知版本仍可能被改写）；Forge 的 Gradle 8.10.2 未进白名单；Forge 26.x 需要 JDK 25 而 ForgeGradle 6 只支持 Gradle 8，原流程会走到 Gradle 深处才失败；JDK 解析固定按 21，且已配置 JDK 会被无关的坏 `JAVA_HOME` 抢先。
5. **对外状态不诚实**：`modcrafting_targets` 不区分「上游标记可构建」与「本地已有编译证据」；MCP 错误把目标闸门误报成断言能力问题。
6. **平台层仍按 Fabric 假设**：食物 builder 方法名和 NeoForge 元数据路径写死；`mods.toml` 校验取第一个 `modId`（常来自依赖表）而不是 `[[mods]]`；非 Fabric 探针的 `--content` 只更新 `fabric.mod.json`；工作区允许把对象跨 loader「迁移」；Forge/NeoForge 只要求 JDK ≥ 目标值，不要求精确 toolchain。

## 改动清单

| 区域 | 文件 | 说明 |
| --- | --- | --- |
| 同步 | `scripts/versions-sync.mjs` | 新增 `toolchainForCell()` / `buildProofTuple()`；probed 元组原样保留；`validateLocal` 校验 evidence/probedAt/javaMajor 双向一致 |
| 目录 | `packages/modcrafting-core/src/version/catalog.json`、`catalog.generated.ts` | 30 格对齐实际工具链：Fabric ≤1.21.11 9.5.0/Loom 1.17.12、Fabric 26.x 9.8.0/Loom 1.19.4、Forge 8.10.2/6.0.54、NeoForge 9.5.0/2.0.148 |
| 能力面 | `version/capabilities.ts` | 裸查询解析 catalog；证据回退到 release 级；`requires` 只留具体阻塞，新增 `probeRequired`；26.x / Mojmap 内容与 GUI 正确 blocked；运行时标签说明 Observer 仅 1.21.4 |
| 可用性 | `version/availability.ts`、`version/targets.ts` | `maxEvidenceFor` 按证据封顶；目标列表新增 `buildEvidence` / `buildState`，与能力表逐格一致 |
| 物化 | `node.ts` | `materializeVersions()` 读取 `release.build`，保留 1.21.4 字节稳定；Gradle wrapper 校验表与镜像保留改写；preflight 增加 wrapper 版本不匹配与 Forge 26.x 结构阻塞；JDK 按目标选择且已配置 JDK 优先 |
| 运行时 | `runtime.ts`、`contracts.ts`、`fabric-bench.ts`、`fabric-bench-live.ts` | 目标缺失/不支持时 fail closed；`TARGET_RUNTIME_UNAVAILABLE`；`runtimeStatus.target` 暴露运行时闸门；live Bench 不再硬编码 1.21.4 |
| MCP | `plugins/.../mcp-server.ts`、`plan.ts`、`widget.ts` | 错误与工具描述区分目标闸门和断言问题；目标列表说明证据字段；JDK 行显示目标要求 |
| 平台内容 | `java-profile.ts`、`template-codegen.ts`、`loaders/forge-content.ts`、`loaders/neoforge-content.ts`、`content-codegen.ts` | 食物营养/饱和度方法由「世代 + 映射」共同决定；Forge/NeoForge ≤1.20.4 使用 Mojmap 的 `nutrition`/`saturationMod`，1.20.5+ 回到 `nutrition`/`saturationModifier` |
| 平台元数据 | `version/platform-metadata.ts`（新）、`node.ts`、`loaders/neoforge.ts` | NeoForge 1.20.6+ 用 `neoforge.mods.toml`、1.20.2–1.20.4 用 `mods.toml`；`loaderVersion` 改为 `[1,)`；TOML 按表解析，共享 `mods.toml` 按依赖/属性判定 loader，双文件报歧义，补齐 8 类元数据诊断；NeoForge 1.20.1 阻止并指向 Forge |
| 工作区 | `content-workspace.ts` | 清单记录并比对 stored loader；loader 切换只读且 `requiresMigration:false`；跨 loader `migrate` 在任何写入前返回 `MIGRATION_UNSUPPORTED` |
| 探针 | `scripts/probe/all.mjs`、`target.mjs` | 记录实际工具链元组；只有具体阻塞才允许 `BLOCKED_AS_EXPECTED`；非 Fabric `--content` 生成 `ContentIndex.java` 并按 loader 选总线；无 JSON 输出记 `NO_OUTPUT` 并判失败 |
| 测试 | `harness-versions-sync.test.ts`、`harness-toolchain.test.ts`、`harness-platform-metadata.test.ts`（新）及其余 11 个测试 | 覆盖同步保证据、30 格物化元组、探针记录、能力/列表一致、运行时闸门、JDK 优先级与精确 toolchain、wrapper 完整性、Forge 26.x 拒绝、食物映射矩阵、NeoForge 元数据路径、TOML 校验、跨 loader 拒绝与共享元数据 revision |
| 文档 | `docs/core-contracts.md`、`docs/archive/README.md` | 更新证据等级、编译探针、工具链、能力示例、食物映射表、NeoForge 元数据、跨 loader 语义、GUI/26.x 与运行时闸门 |

## 关键决策

- **证据绑定元组**：`probed` 只能描述「这组 Gradle/插件/JDK 真的编译过」。同步保留、探针记录、物化读取都围绕 `release.build`，任何一环换成上游最新值都视为回归。
- **具体阻塞与探针邀请分开**：`requires` 只列缺 JDK、缺工具链、缺映射这类硬条件；`probeRequired` 表达「还没验证」。批量探针因此不会把真实构建回归误判为预期失败。
- **运行时 fail closed**：目标未知、不在矩阵、没有 Observer 时一律拒绝测试；宁可让用户先明确目标，也不替用户猜 1.21.4。
- **工具链按上游约束分支**：Fabric 两套、Forge 一套、NeoForge 一套；Forge 26.x 直接拒绝而不是交给 Gradle 深处报错。Forge/NeoForge 的 toolchain 要求精确 JDK；显式 JDK 指针按优先级取第一个可用项，只有自动扫描才优先精确版本。
- **食物 API 是二维表**：「世代」决定组件形态，「映射」决定 1.20.x 的方法名；不能只按 loader 或只按版本猜。
- **跨 loader 不是迁移**：资源路径或许能复制，但入口点、注册 API 和平台元数据都要重写；拒绝并保留原文件比生成一个半迁移工程更安全。
- **对外只声称有证据的能力**：`declared` 格可以创建工程、生成配方，但不声称可构建；目标列表与能力表共用同一份证据。

## 验证方式

- `npm test`：**465/465 通过**，0 fail（2026-11-29）；新增平台元数据、食物映射、跨 loader 与精确 JDK 回归均已进入 `scripts/plugin/test.mjs`。
- `npm run plugin:typecheck`：通过。
- 未执行：NeoForge / Forge 真实 Gradle 编译（本机 maven 不可达）；Fabric 26.x 真实编译（loom 官方映射未覆盖 26.x）；1.21.4 之外的 Observer 游戏内测试（运行时不存在）；真实模型聊天与玩法验收。
- 文案更新已在后续完成：README / README.en.md 与 Release 模板改为多平台 / 多版本表述；发布资产名和安装键仍保留 Fabric 前缀以兼容既有安装。

## 经验教训

- 「有矩阵」不等于「有证据」。只要同步、探针、物化读的不是同一个元组，`probed` 就会退化成装饰。
- 把「缺什么」和「还没验」拆成两个字段，能同时让 Agent 计划和 CI 判定保持正确。
- 默认值是最隐蔽的谎言：运行时回退到 1.21.4、JDK 固定 21、wrapper 写死 9.5.0，都属于「看起来能跑」的路径。对目标相关的选择应 fail closed，并让状态接口显式暴露目标。
- 先修能力与证据，再改宣传文案；否则只是把不准确换了个说法。

## 后续修复（2026-11-29）

- `versions:check` 的 8 个 `缺少 reason` 不是数据手误：`probe:target --record` 会删除 `reason`，而同步在「probed + Observer」时会把状态算成 `supported`，等于用编译证据冒充实机验收。现在探针与同步共用 `applyProbeRecord()` / `buildOnlyReason()`，probed 单元格始终 `build-only` 并保留原因；8 个 Fabric 探针格已回填，回归测试覆盖探针记录、同步提升与目录自检。
- Release 标题与资产名去掉 `Fabric` 前缀（`ModCrafting <tag>`、`ModCrafting-Qoder-Plugin-*`、`-Multi-Host-*`、`-Release-Info-*`、`-SHA256SUMS-*`）；安装键 `modcrafting-fabric` 不变。`v0.2.4` 页面保留旧前缀资产作为 tag 内旧链接与旧 CLI 的兼容副本，CLI 对新标签先取新校验文件名、404 时回退旧名。
