# Registry 客户端加固设计（网络与数据源）

- 日期：2026-11-30
- 状态：设计已确认，待实现
- 范围：`packages/modcrafting-core/src/pack/registry-client.ts`、`packages/modcrafting-core/src/pack/pack-discover.ts`、MCP/浏览器装配点
- 后续线：搜索质量、整合包流程、游戏测试运行（各自独立 spec）

## 1. 背景

当前模组发现链路存在四个系统性问题：

1. `runDiscovery` 按「查询 × 数据源」串行请求。两个数据源本可并行，却共享同一条时间线。
2. MCP 的 `modcrafting_pack_discover`、`modcrafting_pack_baseline`、`modcrafting_pack_workspace` 每次调用都新建 `RegistryClient`，导致 `minIntervalMs` 只在单次调用内生效；并发工具调用可能同时打满限流。
3. 429 / 5xx / 超时没有有界重试；429 的 `Retry-After` 被忽略。缺 key 时仍会对每个查询尝试一次 CurseForge，warning 也不包含修复步骤。
4. Modrinth / CurseForge 的 API 基址是文件内常量，无法指向镜像或代理；缓存键也不区分基址。

浏览器工作台已经是进程内懒加载单例（`browser-server.ts` 的 `discoveryReader ??=`），MCP 侧应与之对齐。

## 2. 目标与验收

- 两个数据源并行查询；健康时发现过程的墙钟时间明显缩短，排序结果与请求完成顺序无关。
- 同一进程内共享一个 registry client：相同路由的并发请求合并为一次网络调用；同一数据源在并发下仍遵守最小请求间隔。
- 429 / 5xx / 超时 / 断网有有界重试；429 尊重 `Retry-After`；失败后按规则回退缓存；错误码与可操作提示保留。
- 可通过环境变量覆盖两个 API 基址；缓存按基址隔离；非法基址只影响对应数据源。
- 未配置 CurseForge key 且该源没有任何缓存时，跳过 CurseForge、只查 Modrinth，并返回一条带修复步骤的 warning；已有缓存时继续重放缓存，缓存未命中后再停止该源。
- 所有新增测试可离线运行，不触网。

## 3. 非目标

- 不引入中文别名库、跨源同模组去重、排序权重调整（第二条线）。
- 不改进工作台进度条或面板交互（第三条线）。
- 不实现熔断、指标上报或独立 RegistryService 层（方案 C）。
- 不自动下载、共享或内置任何 API key。
- 不改变 `DiscoverResult` 的字段结构；允许 warning 文本变长。

## 4. 设计

### 4.1 `RegistryClientOptions` 扩展

```ts
interface RegistryClientOptions {
  // 现有字段保持不变
  cacheRoot: string
  fetchImpl?: typeof fetch
  ttlMs?: number
  minIntervalMs?: number
  curseforgeApiKey?: string
  userAgent?: string
  now?: () => number
  offline?: boolean

  // 新增
  endpoints?: { modrinth?: string; curseforge?: string }
  retry?: { attempts?: number; baseDelayMs?: number; maxDelayMs?: number }
  sleep?: (ms: number) => Promise<void>
}
```

默认值：`attempts = 3`（含首次），`baseDelayMs = 500`，`maxDelayMs = 30_000`，`sleep` 使用真实定时器。`now` 与 `sleep` 可注入，保证重试和限流测试离线、无真实等待。

### 4.2 并发模型

- **数据源之间并行**：`runDiscovery` 为每个可用 registry 启动一个 worker。
- **数据源内部串行**：client 内部为每个 registry 维护一条 Promise 队列；同一 registry 的请求依次执行，执行前等待 `minIntervalMs - (now - lastCall)`。这修复了当前「并发请求同时计算 wait、同时发出」的竞态。
- 不同 registry 的队列互不阻塞；一个源被限流或重试等待时，另一个源继续。

### 4.3 请求合并（in-flight coalescing）

- 每个请求的标识使用其缓存文件路径（包含 registry、基址、操作与参数）。
- 相同标识的并发请求共享同一个 Promise；网络与重试只发生一次，成功/失败对所有等待者一致。
- Promise 结束后从 map 删除；失败不缓存。
- 合并发生在限流队列之前，避免重复请求进入队列。

### 4.4 限流与重试

单次网络尝试顺序：

1. 读取缓存；未过期或 `offline` 时直接返回。
2. 命中 in-flight 则等待同一个 Promise。
3. 进入 registry 队列，等待最小间隔。
4. 发起请求，按状态决定是否重试。

重试规则：

| 情况 | 是否重试 | 说明 |
|---|---|---|
| 429 | 是 | 优先使用 `Retry-After`（整数秒或 HTTP 日期）；超过 `maxDelayMs` 时立即停止并报 `REGISTRY_RATE_LIMITED` |
| 5xx | 是 | 指数退避；耗尽后按缓存规则处理 |
| 超时 / 网络错误 | 是 | 指数退避；耗尽后按缓存规则处理 |
| 401 / 403 | 否 | `REGISTRY_UNAUTHORIZED` |
| 404 / 其他 4xx | 否 | `REGISTRY_HTTP` |
| 非 JSON 响应 | 否 | `REGISTRY_INVALID_RESPONSE` |

退避延迟：第 n 次重试等待 `min(maxDelayMs, baseDelayMs * 2^(n-1))`；若 `Retry-After` 更长则以它为准。重试在 registry 队列内进行，等待期间该源不处理新请求（符合限流语义），其他源不受影响。

`search`、`versions`、`project` 共用同一条 `fetchJson` 路径，因此缓存、请求合并、重试与基址规则对三者一致。

缓存回退规则（保持并明确现有语义）：

- 网络错误 / 超时 / 5xx 耗尽重试后：存在缓存（无论是否过期）则回退缓存；否则抛错。
- 429 耗尽重试：不回退缓存，直接报限流，避免用陈旧数据掩盖正在发生的限流。
- 401 / 403 / 404：不回退缓存。

### 4.5 缓存

- 缓存键变为 `[registry, normalizedBaseUrl, ...原有参数]`；同一路由在不同基址下互不复用。
- 缓存目录与文件命名结构不变；升级后旧缓存文件因哈希不同自然失效，无需迁移或删除。
- TTL、原子写入、offline 重放行为保持不变。

### 4.6 端点覆盖与安全

- 新增环境变量：
  - `MODCRAFTING_MODRINTH_API`
  - `MODCRAFTING_CURSEFORGE_API`
- 校验规则（创建 client 时按源逐个校验，不抛整体异常）：
  - 必须是绝对 URL；
  - 协议只允许 `https`；`http` 仅允许回环主机（`localhost`、`127.0.0.1`、`[::1]`），便于本地代理；
  - 不允许 URL 内嵌用户名/密码、查询串或片段；
  - 允许路径前缀（例如 `https://mod.mcimirror.top/curseforge`），末尾斜杠归一化。
- 非法基址使该源 `capabilities().ready = false`，`search` 抛 `REGISTRY_ENDPOINT_INVALID`；另一源继续工作。
- 文档明确：使用自定义 CurseForge 基址时，API key 会发送给该主机，只应配置可信镜像。

### 4.7 `capabilities()` 预检

`RegistryReader` 增加可选方法，现有测试 fake 不受影响：

```ts
interface RegistryCapability {
  ready: boolean
  /** 该源在缓存目录中至少有一条响应；用于判断无 key 时是否仍值得尝试重放。 */
  cached?: boolean
  code?: 'REGISTRY_MISSING_KEY' | 'REGISTRY_ENDPOINT_INVALID'
  message?: string
  remediation?: string
}

interface RegistryReader {
  search(...): Promise<RegistryProject[]>
  versions(...): Promise<RegistryVersion[]>
  project(...): Promise<RegistryProject>
  capabilities?(): Record<RegistryId, RegistryCapability>
}
```

- 缺 key：若该源没有任何缓存文件，`curseforge.ready = false`、`cached = false`；若已有缓存，`ready = true`、`cached = true`，仍可离线重放，只有缓存未命中时请求才失败。两种情况都带 `code = REGISTRY_MISSING_KEY` 与 remediation。
- 非法基址：对应源 `ready = false`，`code = REGISTRY_ENDPOINT_INVALID`。
- 未实现 `capabilities` 的 reader（测试或第三方）视为两源可用。

### 4.8 `runDiscovery` 调整

- 解析 registry 列表后先做一次 `capabilities()` 预检；不可用的源不再发起任何请求，只记录一条 warning。
- 每个可用 registry 一个 worker，按查询优先级顺序执行；单个 registry 首次请求失败（重试已耗尽）后停止该 worker 的剩余查询（fail-fast），另一个 registry 继续。
- 所有 worker 完成后统一合并去重并排序；`rankCandidates` 的确定性保持不变。
- warning 文本包含 registry、错误消息、remediation 与「本次未查询该数据源」或「已继续使用其他数据源」。
- `limit` 语义不变：每个查询的 `limit` 仍为 `input.limit ?? 10`，最终候选切片仍为 `input.limit ?? 20`。

### 4.9 插件装配

- 新增 `plugins/modcrafting-fabric/src/registry-reader.ts`：
  - `discoveryReaderFor(dataRoot: string): RegistryReader`，按规范化 `dataRoot` 记忆化，进程内单例；
  - 统一读取 key 与两个基址环境变量；
  - MCP 三个工具与浏览器工作台都使用该 helper，删除 MCP 侧每次调用新建 client 的代码。
- 环境变量在首次创建时读取；修改后需重启插件/宿主，文档说明。
- MCP 工具描述补充一句：可用 `MODCRAFTING_MODRINTH_API` / `MODCRAFTING_CURSEFORGE_API` 指向镜像。

### 4.10 文档

- `.env.example` 增加注释示例：key、两个基址、https/回环限制说明。
- `docs/install.md` 新增「模组目录 API 配置」小节：变量表、无 key 行为、镜像信任提醒、重启要求。
- 实现完成后按仓库约定在 `docs/archive/` 记录本轮改动与验证结果。

## 5. 数据流

```
discoverPack
  └─ runDiscovery
       ├─ capabilities() 预检（跳过不可用源）
       ├─ registry worker × N（并行）
       │    └─ search(query)
       │         ├─ 缓存命中 → 返回
       │         ├─ in-flight 合并 → 等待
       │         └─ registry 队列 → 限流等待 → fetch
       │              └─ 429/5xx/网络 → 退避重试 → 缓存回退/抛错
       └─ merge → dedupe → rankCandidates → gap report
```

## 6. 错误码

| 代码 | 触发 | remediation 要点 |
|---|---|---|
| `REGISTRY_MISSING_KEY` | 未配置 CurseForge key | 设置 `MODCRAFTING_CURSEFORGE_API_KEY` 或 `CURSEFORGE_API_KEY`，或只用 Modrinth |
| `REGISTRY_ENDPOINT_INVALID` | 基址不合法 | 指明具体环境变量与允许的协议/主机 |
| `REGISTRY_UNAUTHORIZED` | 401/403 | 检查 key 有效性或换回官方端点 |
| `REGISTRY_RATE_LIMITED` | 429 重试耗尽或 `Retry-After` 过长 | 等待指定时间或减少关键词 |
| `REGISTRY_OFFLINE` | 网络错误/超时耗尽且无缓存 | 检查网络/代理；可离线重放已缓存检索 |
| `REGISTRY_HTTP` | 其他非 2xx | 稍后重试 |
| `REGISTRY_INVALID_RESPONSE` | 响应非 JSON | 稍后重试；可能接口变更 |

## 7. 测试计划

全部使用 `fetchImpl` / `sleep` / `now` 注入，不触网。

`scripts/test/harness-pack-registry.test.ts`：

1. 429 + `Retry-After` 后成功：断言请求次数与注入的 sleep 时长。
2. `Retry-After` 超过上限：不继续重试，报 `REGISTRY_RATE_LIMITED`。
3. 5xx 重试后成功；5xx 耗尽且有缓存时回退缓存；无缓存时报 `REGISTRY_HTTP`。
4. 401 只请求一次并报 `REGISTRY_UNAUTHORIZED`。
5. 网络错误/超时耗尽后回退缓存；无缓存时报 `REGISTRY_OFFLINE`。
6. 相同路由并发调用只触发一次 fetch。
7. 同一 registry 的两个不同查询遵守最小间隔（注入 now/sleep）。
8. 基址覆盖：请求 URL 使用新基址；切换基址后缓存不复用；非法基址使该源不可用。
9. `capabilities()` 正确报告缺 key（有缓存 / 无缓存两种）与非法基址。

`scripts/test/harness-pack-discover.test.ts`：

1. 双源并行：两个 reader 都启动后才放行，证明并发。
2. 完成顺序颠倒时排名结果一致。
3. 预检 warning 只出现一次且包含 remediation；不可用源零请求。
4. fail-fast：失败源只请求一次，健康源跑完全部查询。
5. 无 key 且未显式指定 registries 时只查 Modrinth。

现有测试按新语义更新：缺 key 的 discovery 不再对每个查询尝试 CurseForge；warning 文本断言放宽为包含关键片段。

## 8. 兼容性

- `RegistryReader` 只增加可选方法，现有 fake 与调用方无需修改。
- `DiscoverResult` / MCP 响应结构不变；warning 文本变长，工作台按字符串展示，无需改动。
- 缓存键变化导致升级后首次检索重新请求一次；旧缓存文件保留但不再命中。
- 环境变量读取时机为 client 首次创建；运行中修改需重启。

## 9. 验收标准

- `pnpm run typecheck`
- `pnpm test`
- `pnpm run plugin:smoke`
- 无 key 且无 CurseForge 缓存时手动调用 `modcrafting_pack_discover`：Modrinth 结果正常，仅一条含修复步骤的 warning。
- 配 key 后双源正常，无 warning。
- 所有新增测试离线通过；不使用真实网络。

## 10. 风险与取舍

- **镜像信任**：自定义 CurseForge 基址会收到 API key；文档必须明确风险，且校验只允许 https/回环 http。
- **fail-fast**：单个源在一次发现中首次失败后不再尝试剩余查询，可能降低召回；有界重试已覆盖瞬时故障，后续可按需调整。
- **缺 key + 旧缓存**：有缓存时会尝试重放，缓存未命中才停止；缓存可能是旧数据，但比直接丢弃可用结果更符合离线优先原则。
- **共享单例**：环境变量修改需重启；与现有浏览器行为一致。
- **缓存冷启动**：升级后首次检索会重新请求；TTL 与离线回放不受影响。

## 11. 文件清单

- `packages/modcrafting-core/src/pack/registry-client.ts`
- `packages/modcrafting-core/src/pack/pack-discover.ts`
- `plugins/modcrafting-fabric/src/registry-reader.ts`（新增）
- `plugins/modcrafting-fabric/src/mcp-server.ts`
- `plugins/modcrafting-fabric/src/browser-server.ts`
- `.env.example`
- `docs/install.md`
- `scripts/test/harness-pack-registry.test.ts`
- `scripts/test/harness-pack-discover.test.ts`
- 实现完成后：`docs/archive/2026-11-30-registry-client-hardening.md`
