# Registry 客户端加固实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 ModCrafting 的模组目录访问具备双源并行、进程内请求合并、有界重试、可配置镜像基址与缺 key 清晰降级，同时保持排序确定性和全程离线可测。

**Architecture:** 在 `createRegistryClient` 内加入按 registry 的串行队列、in-flight 合并、重试/退避与端点校验；`runDiscovery` 改为按数据源并行 worker 并做 capabilities 预检；MCP 与浏览器共用 `discoveryReaderFor(dataRoot)` 的进程内单例。所有网络行为通过 `fetchImpl`、`now`、`sleep` 注入测试，不触网。

**Tech Stack:** Node.js 22.15+、TypeScript（`--experimental-strip-types`）、`node:test`、现有 `Response` 假实现与 registry fixtures。

**Spec:** [2026-11-30-registry-client-hardening-design.md](../specs/2026-11-30-registry-client-hardening-design.md)

**Scope:** 本计划只覆盖「网络与数据源」这一条线。搜索质量、整合包流程、游戏测试运行各自单独建计划。

---

## File Structure

- Modify: `packages/modcrafting-core/src/pack/registry-client.ts` — 端点、capabilities、缓存命名空间、队列、合并、重试、缓存回退。
- Modify: `packages/modcrafting-core/src/pack/pack-discover.ts` — 并行 worker、预检、fail-fast、warning 组装。
- Create: `plugins/modcrafting-fabric/src/registry-reader.ts` — 进程内共享 client 与 env 解析。
- Modify: `plugins/modcrafting-fabric/src/mcp-server.ts` — 三个 pack 工具改用共享 client。
- Modify: `plugins/modcrafting-fabric/src/browser-server.ts` — 工作台改用共享 client。
- Modify: `scripts/test/harness-pack-registry.test.ts` — 端点、capabilities、合并、限流、重试测试。
- Modify: `scripts/test/harness-pack-discover.test.ts` — 并行、预检、fail-fast、确定性测试。
- Modify: `.env.example`、`docs/install.md` — 环境变量与镜像说明。
- Modify: `docs/archive/README.md`，Create: `docs/archive/2026-11-30-registry-client-hardening.md` — 完成后归档。

---

## Task 1: 端点配置、capabilities 与缓存命名空间

**Files:**
- Modify: `packages/modcrafting-core/src/pack/registry-client.ts`
- Test: `scripts/test/harness-pack-registry.test.ts`

- [ ] **Step 1: Write the failing tests**

在 `scripts/test/harness-pack-registry.test.ts` 顶部把 fs 导入改为：

```ts
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
```

在文件末尾追加：

```ts
test('an endpoint override changes the request URL and keeps caches apart', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const urls: string[] = []
    const fetchImpl = (async (input: unknown) => {
      urls.push(String(input))
      return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const now = () => 1_700_000_000_000
    const mirrored = createRegistryClient({ cacheRoot, fetchImpl, minIntervalMs: 0, now, endpoints: { modrinth: 'https://mirror.example/modrinth/' } })
    await mirrored.search({ registry: 'modrinth', query: 'optimization' })
    assert.ok(urls[0].startsWith('https://mirror.example/modrinth/search?'), urls[0])

    const official = createRegistryClient({ cacheRoot, fetchImpl, minIntervalMs: 0, now })
    await official.search({ registry: 'modrinth', query: 'optimization' })
    assert.equal(urls.length, 2, 'a different endpoint must not reuse the mirror cache')
    assert.ok(urls[1].startsWith('https://api.modrinth.com/v2/search?'), urls[1])
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('http endpoints are accepted only for loopback hosts', () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const local = createRegistryClient({ cacheRoot, endpoints: { modrinth: 'http://127.0.0.1:8080/modrinth' } })
    assert.equal(local.capabilities?.().modrinth.ready, true)
    const remote = createRegistryClient({ cacheRoot, endpoints: { modrinth: 'http://mirror.example/modrinth' } })
    assert.equal(remote.capabilities?.().modrinth.ready, false)
    assert.equal(remote.capabilities?.().modrinth.code, 'REGISTRY_ENDPOINT_INVALID')
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('endpoint validation accepts https and loopback http, rejects everything else', () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const accepted = [
      'https://mirror.example/modrinth',
      'https://mirror.example/modrinth/',
      'http://localhost:8080/modrinth',
      'http://127.0.0.1:8080/modrinth',
      'http://[::1]:8080/modrinth'
    ]
    for (const endpoint of accepted) {
      const client = createRegistryClient({ cacheRoot, endpoints: { modrinth: endpoint } })
      assert.equal(client.capabilities?.().modrinth.ready, true, endpoint)
    }

    const rejected = [
      'http://mirror.example/modrinth',
      'https://user:pass@mirror.example/modrinth',
      'https://mirror.example/modrinth?token=1',
      'https://mirror.example/modrinth#fragment',
      'ftp://mirror.example/modrinth',
      'not a url'
    ]
    for (const endpoint of rejected) {
      const client = createRegistryClient({ cacheRoot, endpoints: { modrinth: endpoint } })
      assert.equal(client.capabilities?.().modrinth.ready, false, endpoint)
      assert.equal(client.capabilities?.().modrinth.code, 'REGISTRY_ENDPOINT_INVALID', endpoint)
    }
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a CurseForge endpoint override keeps the official route shape', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const urls: string[] = []
    const client = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      curseforgeApiKey: 'test-key',
      fetchImpl: (async (input: unknown) => {
        urls.push(String(input))
        return new Response(JSON.stringify(fixture('curseforge-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
      }) as typeof fetch,
      endpoints: { curseforge: 'https://mirror.example/curseforge/' }
    })
    await client.search({ registry: 'curseforge', query: 'jei', loader: 'fabric', gameVersion: '1.21.4' })
    assert.ok(urls[0].startsWith('https://mirror.example/curseforge/mods/search?'), urls[0])
    const parameters = new URL(urls[0]).searchParams
    assert.equal(parameters.get('gameId'), '432')
    assert.equal(parameters.get('classId'), '6')
    assert.equal(parameters.get('modLoaderType'), '4')
    assert.equal(parameters.get('searchFilter'), 'jei')
    assert.equal(parameters.get('gameVersion'), '1.21.4')
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('invalid API endpoints disable only that registry', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const client = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      curseforgeApiKey: 'test-key',
      fetchImpl: (async () => { throw new Error('network disabled') }) as typeof fetch,
      endpoints: { modrinth: 'ftp://mirror.example/modrinth' }
    })
    assert.equal(client.capabilities?.().modrinth.ready, false)
    assert.equal(client.capabilities?.().modrinth.code, 'REGISTRY_ENDPOINT_INVALID')
    assert.equal(client.capabilities?.().curseforge.ready, true, 'a bad Modrinth endpoint must not disable CurseForge')
    await assert.rejects(
      client.search({ registry: 'modrinth', query: 'jei' }),
      (error: unknown) => error instanceof RegistryError && error.code === 'REGISTRY_ENDPOINT_INVALID'
    )
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('missing CurseForge credentials report only replayable caches as ready', () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const now = 1_700_000_000_000
    const client = createRegistryClient({ cacheRoot, minIntervalMs: 0, now: () => now })
    const empty = client.capabilities?.().curseforge
    assert.equal(empty?.ready, false)
    assert.equal(empty?.cached, false)
    assert.equal(empty?.code, 'REGISTRY_MISSING_KEY')

    const directory = path.join(cacheRoot, 'curseforge')
    mkdirSync(directory, { recursive: true })
    const file = path.join(directory, 'cached.json')
    writeFileSync(file, '{}')
    assert.equal(client.capabilities?.().curseforge?.cached, false, 'a corrupt cache is not replayable')

    writeFileSync(file, JSON.stringify({ fetchedAt: 0, endpoint: 'https://api.curseforge.com/v1', value: {} }))
    assert.equal(client.capabilities?.().curseforge?.cached, false, 'a stale cache cannot answer a keyless online request')

    writeFileSync(file, JSON.stringify({ fetchedAt: now, endpoint: 'https://mirror.example/curseforge', value: {} }))
    assert.equal(client.capabilities?.().curseforge?.cached, false, 'a cache from another endpoint is not replayable')

    writeFileSync(file, JSON.stringify({ fetchedAt: now, endpoint: 'https://api.curseforge.com/v1', value: {} }))
    const replayable = client.capabilities?.().curseforge
    assert.equal(replayable?.cached, true)
    assert.equal(replayable?.ready, true)
    assert.equal(replayable?.code, 'REGISTRY_MISSING_KEY')
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a cached CurseForge response is replayed without a key', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const now = 1_700_000_000_000
    const warm = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      curseforgeApiKey: 'test-key',
      now: () => now,
      fetchImpl: (async () => new Response(JSON.stringify(fixture('curseforge-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch
    })
    const initial = await warm.search({ registry: 'curseforge', query: 'jei', loader: 'fabric', gameVersion: '1.21.4' })

    let calls = 0
    const keyless = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      now: () => now,
      fetchImpl: (async () => { calls++; throw new Error('network disabled') }) as typeof fetch
    })
    const replay = await keyless.search({ registry: 'curseforge', query: 'jei', loader: 'fabric', gameVersion: '1.21.4' })
    assert.deepEqual(replay, initial)
    assert.equal(calls, 0, 'a fresh cache hit must answer before the missing-key check')
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run:

```powershell
node --experimental-strip-types --test scripts/test/harness-pack-registry.test.ts
```

Expected: FAIL — `endpoints` is ignored, `client.capabilities` is not a function, or the request URL is still `https://api.modrinth.com/v2`.

- [ ] **Step 3: Implement endpoint normalization and capabilities**

In `packages/modcrafting-core/src/pack/registry-client.ts`, change the fs import to:

```ts
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
```

Add these constants after `REQUEST_TIMEOUT_MS`:

```ts
const MISSING_KEY_MESSAGE = 'CurseForge 检索需要 API Key。'
const MISSING_KEY_REMEDIATION = '设置环境变量 MODCRAFTING_CURSEFORGE_API_KEY（或 CURSEFORGE_API_KEY）后重启插件；也可以先把 registries 设为 ["modrinth"]。'
// WHATWG URL.hostname 对 IPv6 始终带方括号，`::1` 不会出现在这里。
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
```

Add above `RegistryReader`:

```ts
export interface RegistryCapability {
  /** 端点合法，且至少有一条可用路径：有凭据可联网，或当前端点有可回放的缓存。 */
  ready: boolean
  /** 当前端点写入的、在线模式下未过期（离线模式下任意）的缓存条目存在。 */
  cached?: boolean
  code?: 'REGISTRY_MISSING_KEY' | 'REGISTRY_ENDPOINT_INVALID'
  message?: string
  remediation?: string
}
```

Change `RegistryReader` to include the optional method:

```ts
export interface RegistryReader {
  search(input: RegistrySearchInput): Promise<RegistryProject[]>
  versions(input: RegistryVersionsInput): Promise<RegistryVersion[]>
  project(input: { registry: RegistryId; projectId: string }): Promise<RegistryProject>
  capabilities?(): Record<RegistryId, RegistryCapability>
}
```

Add fields to `RegistryClientOptions`:

```ts
  /** 覆盖 API 基址；只允许 https，回环地址（localhost/127.0.0.1/[::1]）可用 http。 */
  endpoints?: { modrinth?: string; curseforge?: string }
```

Extend the existing `CacheEntry` so every cache file records which base URL wrote it:

```ts
interface CacheEntry {
  fetchedAt: number
  value: unknown
  /** 写入时的规范化基址；升级前或其它端点的缓存没有匹配值，不参与能力判断。 */
  endpoint?: string
}
```

Add these helpers after `cacheKey`:

```ts
interface NormalizedEndpoint {
  baseUrl?: string
  message?: string
  remediation?: string
}

function invalidEndpoint(registry: RegistryId, envName: string, reason: string): NormalizedEndpoint {
  return {
    message: `${registry} API 基址无效：${reason}。`,
    remediation: `检查环境变量 ${envName}；只允许 https，或 localhost/127.0.0.1/[::1] 的 http。`
  }
}

function normalizeEndpoint(registry: RegistryId, value: string | undefined, fallback: string, envName: string): NormalizedEndpoint {
  if (!value?.trim()) return { baseUrl: fallback }
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return invalidEndpoint(registry, envName, '不是合法的绝对 URL')
  }
  if (url.username || url.password) return invalidEndpoint(registry, envName, '不能包含用户名或密码')
  if (url.search || url.hash) return invalidEndpoint(registry, envName, '不能包含查询串或片段')
  const loopback = LOOPBACK_HOSTS.has(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    return invalidEndpoint(registry, envName, '只允许 https（或回环地址的 http）')
  }
  return { baseUrl: url.toString().replace(/\/+$/, '') }
}
```

Inside `createRegistryClient`, immediately after `const apiKey = ...` add:

```ts
  const endpoints: Record<RegistryId, NormalizedEndpoint> = {
    modrinth: normalizeEndpoint('modrinth', options.endpoints?.modrinth, MODRINTH_API, 'MODCRAFTING_MODRINTH_API'),
    curseforge: normalizeEndpoint('curseforge', options.endpoints?.curseforge, CURSEFORGE_API, 'MODCRAFTING_CURSEFORGE_API')
  }
```

After the `lastCall` declaration add:

```ts
  function hasCacheEntries(registry: RegistryId, baseUrl: string, allowStale: boolean): boolean {
    try {
      const directory = path.join(options.cacheRoot, registry)
      if (!existsSync(directory)) return false
      return readdirSync(directory).some((name) => {
        if (!name.endsWith('.json')) return false
        const entry = readCache(path.join(directory, name))
        if (!entry || entry.endpoint !== baseUrl) return false
        return allowStale || now() - entry.fetchedAt < ttlMs
      })
    } catch {
      return false
    }
  }

  function capabilityOf(registry: RegistryId): RegistryCapability {
    const endpoint = endpoints[registry]
    if (!endpoint.baseUrl) {
      return { ready: false, cached: false, code: 'REGISTRY_ENDPOINT_INVALID', message: endpoint.message, remediation: endpoint.remediation }
    }
    const cached = hasCacheEntries(registry, endpoint.baseUrl, offline)
    if (offline) return { ready: cached, cached }
    if (registry === 'curseforge' && !apiKey) {
      return { ready: cached, cached, code: 'REGISTRY_MISSING_KEY', message: MISSING_KEY_MESSAGE, remediation: MISSING_KEY_REMEDIATION }
    }
    return { ready: true, cached }
  }

  function capabilities(): Record<RegistryId, RegistryCapability> {
    return { modrinth: capabilityOf('modrinth'), curseforge: capabilityOf('curseforge') }
  }
```

Replace the whole `fetchJson` function with:

```ts
  async function fetchJson(registry: RegistryId, route: string, keyParts: readonly unknown[]): Promise<unknown> {
    const endpoint = endpoints[registry]
    if (!endpoint.baseUrl) {
      throw new RegistryError('REGISTRY_ENDPOINT_INVALID', endpoint.message ?? 'API 基址无效。', endpoint.remediation ?? '检查环境变量。')
    }
    const baseUrl = endpoint.baseUrl
    const file = path.join(options.cacheRoot, registry, `${cacheKey([registry, baseUrl, ...keyParts])}.json`)
    const cached = readCache(file)
    if (cached && (offline || now() - cached.fetchedAt < ttlMs)) return cached.value
    if (offline) {
      throw new RegistryError('REGISTRY_OFFLINE', `${registry} 没有可用的离线缓存。`, `联网后再检索一次；缓存目录：${path.dirname(file)}`)
    }
    if (registry === 'curseforge' && !apiKey) {
      throw new RegistryError('REGISTRY_MISSING_KEY', MISSING_KEY_MESSAGE, MISSING_KEY_REMEDIATION)
    }

    const wait = minIntervalMs - (now() - (lastCall.get(registry) ?? 0))
    if (wait > 0) await sleep(wait)
    lastCall.set(registry, now())

    let response: Response
    try {
      response = await fetchImpl(`${baseUrl}${route}`, {
        headers: {
          'user-agent': userAgent,
          accept: 'application/json',
          ...(registry === 'curseforge' ? { 'x-api-key': apiKey } : {})
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      })
    } catch (cause) {
      if (cached) return cached.value
      throw new RegistryError(
        'REGISTRY_OFFLINE',
        `无法连接 ${registry}：${cause instanceof Error ? cause.message : String(cause)}`,
        '检查网络或代理后重试；已经缓存过的检索仍可离线使用。'
      )
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new RegistryError(
          'REGISTRY_UNAUTHORIZED',
          `${registry} 拒绝了请求（HTTP ${response.status}）。`,
          registry === 'curseforge' ? '检查 CurseForge API Key 是否有效，或先只用 Modrinth。' : '稍后重试。'
        )
      }
      if (response.status === 429) {
        throw new RegistryError('REGISTRY_RATE_LIMITED', `${registry} 触发限流（HTTP 429）。`, '等待一分钟再试，或减少检索关键词；限流不是“没有结果”。')
      }
      if (cached && response.status >= 500) return cached.value
      throw new RegistryError('REGISTRY_HTTP', `${registry} 返回 HTTP ${response.status}。`, '稍后重试；如果持续失败，查看插件日志中的响应摘要。')
    }

    let value: unknown
    try {
      value = await response.json()
    } catch {
      throw new RegistryError('REGISTRY_INVALID_RESPONSE', `${registry} 返回的不是 JSON。`, '稍后重试；如果持续失败，可能是接口变更。')
    }
    writeCache(file, { fetchedAt: now(), value, endpoint: baseUrl })
    return value
  }
```

Replace the URL construction in `project`, `search`, and `versions` so `fetchJson` receives only a route:

```ts
  async function project(input: { registry: RegistryId; projectId: string }): Promise<RegistryProject> {
    if (input.registry === 'modrinth') {
      const raw = await fetchJson('modrinth', `/project/${encodeURIComponent(input.projectId)}`, ['project', input.projectId])
      return modrinthProject(raw)
    }
    const raw = await fetchJson('curseforge', `/mods/${encodeURIComponent(input.projectId)}`, ['project', input.projectId])
    return curseforgeMod(raw)
  }
```

```ts
      const raw = await fetchJson('modrinth', `/search?${parameters}`, ['search', input.query, input.loader ?? '', input.gameVersion ?? '', limit, offset])
```

```ts
    const raw = await fetchJson('curseforge', `/mods/search?${parameters}`, ['search', input.query, input.loader ?? '', input.gameVersion ?? '', limit, offset])
```

```ts
      const raw = await fetchJson(
        'modrinth',
        `/project/${encodeURIComponent(input.projectId)}/version?${parameters}`,
        ['versions', input.projectId, input.loader ?? '', input.gameVersion ?? '']
      )
```

```ts
    const raw = await fetchJson(
      'curseforge',
      `/mods/${encodeURIComponent(input.projectId)}/files?${parameters}`,
      ['files', input.projectId, input.loader ?? '', input.gameVersion ?? '']
    )
```

Change the final return to:

```ts
  return { search, versions, project, capabilities }
```

- [ ] **Step 4: Run the tests to verify they pass**

Run:

```powershell
node --experimental-strip-types --test scripts/test/harness-pack-registry.test.ts
```

Expected: PASS for all registry tests, including the existing cache/offline/key/429 cases.

- [ ] **Step 5: Commit**

```powershell
git add packages/modcrafting-core/src/pack/registry-client.ts scripts/test/harness-pack-registry.test.ts
git commit -m "feat(pack): add registry endpoint overrides and capabilities" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

## Task 2: 按 registry 队列与 in-flight 合并

**Files:**
- Modify: `packages/modcrafting-core/src/pack/registry-client.ts`
- Test: `scripts/test/harness-pack-registry.test.ts`

- [ ] **Step 1: Write the failing tests**

在 `scripts/test/harness-pack-registry.test.ts` 末尾追加：

```ts
test('concurrent identical searches share one network request', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let calls = 0
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const fetchImpl = (async () => {
      calls++
      await gate
      return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const client = createRegistryClient({ cacheRoot, fetchImpl, minIntervalMs: 0 })
    const first = client.search({ registry: 'modrinth', query: 'optimization' })
    const second = client.search({ registry: 'modrinth', query: 'optimization' })
    release()
    const [a, b] = await Promise.all([first, second])
    assert.equal(calls, 1, 'identical in-flight routes must share one fetch')
    assert.deepEqual(a, b)
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('requests to one registry respect the minimum interval', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let current = 1_700_000_000_000
    const times: number[] = []
    const sleeps: number[] = []
    const fetchImpl = (async () => {
      times.push(current)
      return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const client = createRegistryClient({
      cacheRoot,
      fetchImpl,
      minIntervalMs: 250,
      now: () => current,
      sleep: async (ms) => { sleeps.push(ms); current += ms }
    })
    await Promise.all([
      client.search({ registry: 'modrinth', query: 'optimization' }),
      client.search({ registry: 'modrinth', query: 'quests' })
    ])
    assert.equal(times.length, 2)
    assert.ok(times[1] - times[0] >= 250, `expected >= 250ms spacing, got ${times[1] - times[0]}`)
    assert.ok(sleeps.includes(250))
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run:

```powershell
node --experimental-strip-types --test scripts/test/harness-pack-registry.test.ts
```

Expected: FAIL — two fetches happen for identical routes and/or the two requests start at the same timestamp.

- [ ] **Step 3: Implement the per-registry queue and in-flight map**

Add an injectable sleep option to `RegistryClientOptions` (after `minIntervalMs`):

```ts
  /** Injectable timer so throttling tests do not really wait. */
  sleep?: (ms: number) => Promise<void>
```

After the `lastCall` declaration add:

```ts
  const sleepImpl = options.sleep ?? sleep
  const queues = new Map<RegistryId, Promise<unknown>>()
  const inFlight = new Map<string, Promise<unknown>>()

  async function waitForSlot(registry: RegistryId): Promise<void> {
    const wait = minIntervalMs - (now() - (lastCall.get(registry) ?? 0))
    if (wait > 0) await sleepImpl(wait)
    lastCall.set(registry, now())
  }

  function enqueue<T>(registry: RegistryId, task: () => Promise<T>): Promise<T> {
    const previous = queues.get(registry) ?? Promise.resolve()
    const run = previous.then(task, task)
    queues.set(registry, run.then(() => undefined, () => undefined))
    return run
  }
```

In `fetchJson`, delete the old wait block:

```ts
    const wait = minIntervalMs - (now() - (lastCall.get(registry) ?? 0))
    if (wait > 0) await sleep(wait)
    lastCall.set(registry, now())
```

Replace everything from `let response: Response` to the end of the function with:

```ts
    const existing = inFlight.get(file)
    if (existing) return existing

    const pending = (async () => {
      try {
        return await enqueue(registry, async () => {
          await waitForSlot(registry)

          let response: Response
          try {
            response = await fetchImpl(`${baseUrl}${route}`, {
              headers: {
                'user-agent': userAgent,
                accept: 'application/json',
                ...(registry === 'curseforge' ? { 'x-api-key': apiKey } : {})
              },
              signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
            })
          } catch (cause) {
            if (cached) return cached.value
            throw new RegistryError(
              'REGISTRY_OFFLINE',
              `无法连接 ${registry}：${cause instanceof Error ? cause.message : String(cause)}`,
              '检查网络或代理后重试；已经缓存过的检索仍可离线使用。'
            )
          }

          if (!response.ok) {
            if (response.status === 401 || response.status === 403) {
              throw new RegistryError(
                'REGISTRY_UNAUTHORIZED',
                `${registry} 拒绝了请求（HTTP ${response.status}）。`,
                registry === 'curseforge' ? '检查 CurseForge API Key 是否有效，或先只用 Modrinth。' : '稍后重试。'
              )
            }
            if (response.status === 429) {
              throw new RegistryError('REGISTRY_RATE_LIMITED', `${registry} 触发限流（HTTP 429）。`, '等待一分钟再试，或减少检索关键词；限流不是“没有结果”。')
            }
            if (cached && response.status >= 500) return cached.value
            throw new RegistryError('REGISTRY_HTTP', `${registry} 返回 HTTP ${response.status}。`, '稍后重试；如果持续失败，查看插件日志中的响应摘要。')
          }

          let value: unknown
          try {
            value = await response.json()
          } catch {
            throw new RegistryError('REGISTRY_INVALID_RESPONSE', `${registry} 返回的不是 JSON。`, '稍后重试；如果持续失败，可能是接口变更。')
          }
          writeCache(file, { fetchedAt: now(), value, endpoint: baseUrl })
          return value
        })
      } finally {
        inFlight.delete(file)
      }
    })()
    inFlight.set(file, pending)
    return pending
```

- [ ] **Step 4: Run the tests to verify they pass**

Run:

```powershell
node --experimental-strip-types --test scripts/test/harness-pack-registry.test.ts
```

Expected: PASS — identical concurrent searches call fetch once; two different queries are at least 250ms apart.

- [ ] **Step 5: Commit**

```powershell
git add packages/modcrafting-core/src/pack/registry-client.ts scripts/test/harness-pack-registry.test.ts
git commit -m "perf(pack): coalesce and serialize registry requests" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

## Task 3: 有界重试、Retry-After 与缓存回退

**Files:**
- Modify: `packages/modcrafting-core/src/pack/registry-client.ts`
- Test: `scripts/test/harness-pack-registry.test.ts`

- [ ] **Step 1: Write the failing tests**

先把现有 429 测试改成不真实等待：

```ts
test('a 429 from a registry becomes a rate-limit error, not a silent empty result', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const client = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      curseforgeApiKey: 'test-key',
      retry: { attempts: 1 },
      fetchImpl: (async () => new Response(JSON.stringify({ error: 'slow down' }), { status: 429 })) as typeof fetch
    })
    await assert.rejects(
      client.search({ registry: 'curseforge', query: 'jei' }),
      (error: unknown) => error instanceof RegistryError && error.code === 'REGISTRY_RATE_LIMITED'
    )
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})
```

在文件末尾追加：

```ts
test('a 429 honors Retry-After before retrying', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let current = 1_700_000_000_000
    const sleeps: number[] = []
    let calls = 0
    const fetchImpl = (async () => {
      calls++
      if (calls === 1) return new Response('{}', { status: 429, headers: { 'retry-after': '1' } })
      return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const client = createRegistryClient({
      cacheRoot,
      fetchImpl,
      minIntervalMs: 0,
      now: () => current,
      sleep: async (ms) => { sleeps.push(ms); current += ms }
    })
    const result = await client.search({ registry: 'modrinth', query: 'optimization' })
    assert.equal(calls, 2)
    assert.deepEqual(sleeps, [1000])
    assert.equal(result.length, 2)
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a Retry-After beyond the retry budget fails without waiting', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let current = 1_700_000_000_000
    const sleeps: number[] = []
    let calls = 0
    const fetchImpl = (async () => {
      calls++
      return new Response('{}', { status: 429, headers: { 'retry-after': '10' } })
    }) as typeof fetch
    const client = createRegistryClient({
      cacheRoot,
      fetchImpl,
      minIntervalMs: 0,
      retry: { maxDelayMs: 500 },
      now: () => current,
      sleep: async (ms) => { sleeps.push(ms); current += ms }
    })
    await assert.rejects(
      client.search({ registry: 'modrinth', query: 'jei' }),
      (error: unknown) => error instanceof RegistryError && error.code === 'REGISTRY_RATE_LIMITED'
    )
    assert.equal(calls, 1)
    assert.deepEqual(sleeps, [])
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a 5xx is retried before succeeding', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let current = 1_700_000_000_000
    const sleeps: number[] = []
    let calls = 0
    const fetchImpl = (async () => {
      calls++
      if (calls < 3) return new Response('{}', { status: 500 })
      return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const client = createRegistryClient({
      cacheRoot,
      fetchImpl,
      minIntervalMs: 0,
      now: () => current,
      sleep: async (ms) => { sleeps.push(ms); current += ms }
    })
    const result = await client.search({ registry: 'modrinth', query: 'optimization' })
    assert.equal(calls, 3)
    assert.deepEqual(sleeps, [500, 1000])
    assert.equal(result.length, 2)
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a 401 is not retried and does not fall back to cache', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let calls = 0
    const client = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      retry: { attempts: 3 },
      fetchImpl: (async () => { calls++; return new Response('{}', { status: 401 }) }) as typeof fetch
    })
    await assert.rejects(
      client.search({ registry: 'modrinth', query: 'jei' }),
      (error: unknown) => error instanceof RegistryError && error.code === 'REGISTRY_UNAUTHORIZED'
    )
    assert.equal(calls, 1)
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('an exhausted 5xx replay the last cached response', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const now = 1_700_000_000_000
    const fixtureResponse = () => new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
    const warm = createRegistryClient({ cacheRoot, minIntervalMs: 0, now: () => now, fetchImpl: (async () => fixtureResponse()) as typeof fetch })
    const initial = await warm.search({ registry: 'modrinth', query: 'optimization' })

    const failing = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      ttlMs: 0,
      retry: { attempts: 1 },
      now: () => now,
      fetchImpl: (async () => new Response('{}', { status: 500 })) as typeof fetch
    })
    const replay = await failing.search({ registry: 'modrinth', query: 'optimization' })
    assert.deepEqual(replay, initial)
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('an exhausted network error replays the last cached response', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const now = 1_700_000_000_000
    const warm = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      now: () => now,
      fetchImpl: (async () => new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch
    })
    const initial = await warm.search({ registry: 'modrinth', query: 'optimization' })

    const failing = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      ttlMs: 0,
      retry: { attempts: 1 },
      now: () => now,
      fetchImpl: (async () => { throw new Error('connection reset') }) as typeof fetch
    })
    const replay = await failing.search({ registry: 'modrinth', query: 'optimization' })
    assert.deepEqual(replay, initial)
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('an exhausted 5xx without cache raises REGISTRY_HTTP', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const client = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      retry: { attempts: 1 },
      fetchImpl: (async () => new Response('{}', { status: 503 })) as typeof fetch
    })
    await assert.rejects(
      client.search({ registry: 'modrinth', query: 'jei' }),
      (error: unknown) => error instanceof RegistryError && error.code === 'REGISTRY_HTTP' && error.status === 503
    )
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('an exhausted network error without cache raises REGISTRY_OFFLINE', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const client = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      retry: { attempts: 1 },
      fetchImpl: (async () => { throw new Error('connection reset') }) as typeof fetch
    })
    await assert.rejects(
      client.search({ registry: 'modrinth', query: 'jei' }),
      (error: unknown) => error instanceof RegistryError && error.code === 'REGISTRY_OFFLINE'
    )
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run:

```powershell
node --experimental-strip-types --test scripts/test/harness-pack-registry.test.ts
```

Expected: FAIL — 429 has no retry, `retry` is ignored, or a 5xx does not reproduce the cache replay behavior.

- [ ] **Step 3: Implement retry, backoff and cache fallback**

Add constants after `LOOPBACK_HOSTS`:

```ts
const DEFAULT_RETRY_ATTEMPTS = 3
const DEFAULT_RETRY_BASE_DELAY_MS = 500
const DEFAULT_RETRY_MAX_DELAY_MS = 30_000
```

Add the retry field to `RegistryClientOptions`:

```ts
  retry?: { attempts?: number; baseDelayMs?: number; maxDelayMs?: number }
```

Change `RegistryError` to carry an HTTP status:

```ts
export class RegistryError extends Error {
  readonly code: string
  readonly remediation: string
  readonly status?: number
  constructor(code: string, message: string, remediation: string, status?: number) {
    super(message)
    this.name = 'RegistryError'
    this.code = code
    this.remediation = remediation
    this.status = status
  }
}
```

Add these helpers after `clampOffset`:

```ts
function backoffDelay(attempt: number, baseDelayMs: number, maxDelayMs: number): number {
  return Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1))
}

function retryAfterMs(value: string | null, nowMs: number): number {
  if (!value) return 0
  const seconds = Number(value)
  if (Number.isFinite(seconds)) return Math.max(0, Math.trunc(seconds * 1000))
  const stamp = Date.parse(value)
  return Number.isFinite(stamp) ? Math.max(0, stamp - nowMs) : 0
}
```

Inside `createRegistryClient`, add after the `sleepImpl` line from Task 2:

```ts
  const retryAttempts = Math.max(1, Math.trunc(options.retry?.attempts ?? DEFAULT_RETRY_ATTEMPTS))
  const retryBaseDelayMs = Math.max(0, Math.trunc(options.retry?.baseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS))
  const retryMaxDelayMs = Math.max(retryBaseDelayMs, Math.trunc(options.retry?.maxDelayMs ?? DEFAULT_RETRY_MAX_DELAY_MS))
```

Add these functions before `fetchJson`:

```ts
  async function requestWithRetry(registry: RegistryId, url: string): Promise<Response> {
    const headers: Record<string, string> = { 'user-agent': userAgent, accept: 'application/json' }
    if (registry === 'curseforge') headers['x-api-key'] = apiKey
    let lastError: RegistryError | undefined
    for (let attempt = 1; attempt <= retryAttempts; attempt++) {
      let response: Response
      try {
        response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
      } catch (cause) {
        lastError = new RegistryError(
          'REGISTRY_OFFLINE',
          `无法连接 ${registry}：${cause instanceof Error ? cause.message : String(cause)}`,
          '检查网络或代理后重试；已经缓存过的检索仍可离线使用。'
        )
        if (attempt < retryAttempts) {
          await sleepImpl(backoffDelay(attempt, retryBaseDelayMs, retryMaxDelayMs))
          continue
        }
        throw lastError
      }

      if (response.ok) return response

      if (response.status === 401 || response.status === 403) {
        throw new RegistryError(
          'REGISTRY_UNAUTHORIZED',
          `${registry} 拒绝了请求（HTTP ${response.status}）。`,
          registry === 'curseforge' ? '检查 CurseForge API Key 是否有效，或先只用 Modrinth。' : '稍后重试。',
          response.status
        )
      }

      if (response.status === 429) {
        const waitMs = retryAfterMs(response.headers.get('retry-after'), now())
        lastError = new RegistryError(
          'REGISTRY_RATE_LIMITED',
          `${registry} 触发限流（HTTP 429）。`,
          waitMs > 0
            ? `等待约 ${Math.ceil(waitMs / 1000)} 秒再试，或减少检索关键词；限流不是“没有结果”。`
            : '等待一分钟再试，或减少检索关键词；限流不是“没有结果”。',
          429
        )
        if (waitMs > retryMaxDelayMs || attempt >= retryAttempts) throw lastError
        await sleepImpl(waitMs > 0 ? waitMs : backoffDelay(attempt, retryBaseDelayMs, retryMaxDelayMs))
        continue
      }

      if (response.status >= 500) {
        lastError = new RegistryError(
          'REGISTRY_HTTP',
          `${registry} 返回 HTTP ${response.status}。`,
          '稍后重试；如果持续失败，查看插件日志中的响应摘要。',
          response.status
        )
        if (attempt < retryAttempts) {
          await sleepImpl(backoffDelay(attempt, retryBaseDelayMs, retryMaxDelayMs))
          continue
        }
        throw lastError
      }

      throw new RegistryError(
        'REGISTRY_HTTP',
        `${registry} 返回 HTTP ${response.status}。`,
        '稍后重试；如果持续失败，查看插件日志中的响应摘要。',
        response.status
      )
    }
    throw lastError ?? new RegistryError('REGISTRY_HTTP', `${registry} 请求失败。`, '稍后重试。')
  }

  function canReplay(error: unknown): boolean {
    return error instanceof RegistryError &&
      (error.code === 'REGISTRY_OFFLINE' || (error.code === 'REGISTRY_HTTP' && (error.status ?? 0) >= 500))
  }
```

Replace the inner body of the enqueued task from `let response: Response` to the final `return value` with:

```ts
          try {
            const response = await requestWithRetry(registry, `${baseUrl}${route}`)
            let value: unknown
            try {
              value = await response.json()
            } catch {
              throw new RegistryError(
                'REGISTRY_INVALID_RESPONSE',
                `${registry} 返回的不是 JSON。`,
                '稍后重试；如果持续失败，可能是接口变更。',
                response.status
              )
            }
            writeCache(file, { fetchedAt: now(), value, endpoint: baseUrl })
            return value
          } catch (cause) {
            if (cached && canReplay(cause)) return cached.value
            throw cause
          }
```

- [ ] **Step 4: Run the tests to verify they pass**

Run:

```powershell
node --experimental-strip-types --test scripts/test/harness-pack-registry.test.ts
```

Expected: PASS — retries, Retry-After, 401, 5xx/network cache replay all pass without real waits.

- [ ] **Step 5: Commit**

```powershell
git add packages/modcrafting-core/src/pack/registry-client.ts scripts/test/harness-pack-registry.test.ts
git commit -m "feat(pack): retry registry requests with cache fallback" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

## Task 4: 数据源并行、预检、fail-fast 与 warning

**Files:**
- Modify: `packages/modcrafting-core/src/pack/pack-discover.ts`
- Test: `scripts/test/harness-pack-discover.test.ts`

- [ ] **Step 1: Write the failing tests**

在 `scripts/test/harness-pack-discover.test.ts` 中把 reader 类型导入改为：

```ts
import { RegistryError, type RegistryReader } from '../../packages/modcrafting-core/src/pack/registry-client.ts'
```

在文件末尾追加：

```ts
test('runDiscovery queries registries concurrently', async () => {
  let started = 0
  let firstReleaseAt = -1
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const timer = setTimeout(() => {
    if (firstReleaseAt < 0) firstReleaseAt = started
    release()
  }, 1000)
  const reader: RegistryReader = {
    search: async ({ registry }) => {
      started++
      if (started === 2) {
        if (firstReleaseAt < 0) firstReleaseAt = started
        release()
      }
      await gate
      return [project({ registry, projectId: registry, slug: registry, title: registry })]
    },
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  }
  const result = await runDiscovery(reader, {
    intent: packIntentSchema.parse({ goal: 'x', features: ['quests'], mustHave: [], niceToHave: [] }),
    target,
    registries: ['modrinth', 'curseforge'],
    limit: 5
  })
  clearTimeout(timer)
  assert.equal(started, 2)
  assert.equal(firstReleaseAt, 2, 'both registries must start before either is released')
  assert.equal(result.candidates.length, 2)
})

test('an unavailable registry is skipped once and the warning carries remediation', async () => {
  const searched: string[] = []
  const reader: RegistryReader = {
    capabilities: () => ({
      modrinth: { ready: true },
      curseforge: { ready: false, cached: false, code: 'REGISTRY_ENDPOINT_INVALID', message: 'CurseForge API 基址无效。', remediation: '检查环境变量 MODCRAFTING_CURSEFORGE_API。' }
    }),
    search: async ({ registry }) => { searched.push(registry); return [] },
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  }
  const result = await runDiscovery(reader, { intent, target, registries: ['modrinth', 'curseforge'], limit: 5 })
  assert.equal(searched.includes('curseforge'), false)
  assert.equal(result.warnings.length, 1)
  assert.match(result.warnings[0], /MODCRAFTING_CURSEFORGE_API/)
  assert.match(result.warnings[0], /本次未查询该数据源/)
})

test('an unavailable CurseForge is skipped even when registries are omitted', async () => {
  const searched: string[] = []
  const reader: RegistryReader = {
    capabilities: () => ({
      modrinth: { ready: true },
      curseforge: { ready: false, cached: false, code: 'REGISTRY_MISSING_KEY', message: 'CurseForge 检索需要 API Key。', remediation: '设置环境变量 MODCRAFTING_CURSEFORGE_API_KEY。' }
    }),
    search: async ({ registry }) => { searched.push(registry); return [] },
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  }
  const result = await runDiscovery(reader, { intent, target, limit: 5 })
  assert.deepEqual([...new Set(searched)], ['modrinth'])
  assert.equal(result.warnings.length, 1)
  assert.match(result.warnings[0], /MODCRAFTING_CURSEFORGE_API_KEY/)
})

test('a failing registry stops after the first query while the other finishes', async () => {
  let curseforgeCalls = 0
  let modrinthCalls = 0
  const reader: RegistryReader = {
    search: async ({ registry }) => {
      if (registry === 'curseforge') {
        curseforgeCalls++
        throw new RegistryError('REGISTRY_MISSING_KEY', 'CurseForge 检索需要 API Key。', '设置环境变量 MODCRAFTING_CURSEFORGE_API_KEY。')
      }
      modrinthCalls++
      return []
    },
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  }
  const result = await runDiscovery(reader, {
    intent: packIntentSchema.parse({ goal: 'x', features: ['one', 'two', 'three'], mustHave: [], niceToHave: [] }),
    target,
    registries: ['modrinth', 'curseforge'],
    limit: 5
  })
  assert.equal(curseforgeCalls, 1)
  assert.equal(modrinthCalls, 3)
  assert.equal(result.warnings.length, 1)
  assert.match(result.warnings[0], /MODCRAFTING_CURSEFORGE_API_KEY/)
})

test('registry completion order does not change the ranked result', async () => {
  const projects = [quests, questHelper, sodium]
  const makeReader = (delays: Record<'modrinth' | 'curseforge', number>): RegistryReader => ({
    search: async ({ registry }) => {
      await new Promise((resolve) => setTimeout(resolve, delays[registry]))
      return projects.filter((entry) => entry.registry === registry)
    },
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  })
  const first = await runDiscovery(makeReader({ modrinth: 5, curseforge: 1 }), { intent, target, limit: 10 })
  const second = await runDiscovery(makeReader({ modrinth: 1, curseforge: 5 }), { intent, target, limit: 10 })
  const keys = (result: Awaited<ReturnType<typeof runDiscovery>>) =>
    result.candidates.map((candidate) => `${candidate.registry}:${candidate.projectId}`)
  assert.deepEqual(keys(first), keys(second))
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run:

```powershell
node --experimental-strip-types --test scripts/test/harness-pack-discover.test.ts
```

Expected: FAIL — the concurrency barrier times out, the unavailable registry is still queried, or the failing registry is queried once per keyword.

- [ ] **Step 3: Rewrite `runDiscovery`**

In `packages/modcrafting-core/src/pack/pack-discover.ts`, change the import to:

```ts
import { RegistryError, type RegistryReader } from './registry-client.ts'
```

Add near `MAX_NEAR_MISS`:

```ts
const DEFAULT_REGISTRIES: readonly RegistryId[] = ['modrinth', 'curseforge']
```

Add this helper before `runDiscovery`:

```ts
function registryWarning(registry: RegistryId, message: string, remediation: string | undefined, suffix: string): string {
  return `${registry}: ${message.trim()}${remediation ? ` ${remediation.trim()}` : ''} ${suffix}`.trim()
}
```

Replace the whole `runDiscovery` function with:

```ts
export async function runDiscovery(reader: RegistryReader, input: RunDiscoveryInput): Promise<DiscoverResult> {
  const requested: RegistryId[] = [...new Set<RegistryId>(input.registries ?? DEFAULT_REGISTRIES)]
  const queries = buildSearchQueries(input.intent, input.target)
  const projects = new Map<string, RegistryProject>()
  const warningsByRegistry = new Map<RegistryId, string>()
  const capabilities = reader.capabilities?.()

  const active: RegistryId[] = []
  for (const registry of requested) {
    const capability = capabilities?.[registry]
    if (capability && !capability.ready) {
      warningsByRegistry.set(registry, registryWarning(
        registry,
        capability.message ?? '该数据源当前不可用。',
        capability.remediation,
        '本次未查询该数据源。'
      ))
      continue
    }
    active.push(registry)
  }

  await Promise.allSettled(active.map(async (registry) => {
    for (const query of queries) {
      try {
        const found = await reader.search({
          registry,
          query,
          loader: input.target.loader,
          gameVersion: input.target.minecraft,
          limit: input.limit ?? 10
        })
        for (const project of found) projects.set(registryKey(project.registry, project.projectId), project)
      } catch (cause) {
        warningsByRegistry.set(registry, registryWarning(
          registry,
          cause instanceof Error ? cause.message : String(cause),
          cause instanceof RegistryError ? cause.remediation : undefined,
          '已继续使用其他数据源。'
        ))
        break
      }
    }
  }))

  const warnings = requested.flatMap((registry) => {
    const warning = warningsByRegistry.get(registry)
    return warning ? [warning] : []
  })

  const ranked = rankCandidates(input.intent, [...projects.values()], input.target)
  const acceptedKeys = new Set(input.acceptedProjectIds ?? [])
  const accepted = ranked.filter((candidate) => acceptedKeys.has(candidate.projectId) || acceptedKeys.has(registryKey(candidate.registry, candidate.projectId)))
  return {
    candidates: ranked.slice(0, Math.max(1, input.limit ?? 20)),
    gap: buildGapReport(input.intent, accepted, ranked),
    warnings,
    queries
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run:

```powershell
node --experimental-strip-types --test scripts/test/harness-pack-discover.test.ts
```

Expected: PASS — concurrency barrier releases at 2, unavailable registry makes zero calls, failing registry makes one call, ranking is stable across completion orders. The existing `runDiscovery merges both registries, dedupes queries and degrades per registry` test still passes unchanged: it counts `queries.length + 1` calls because CurseForge fails once while Modrinth finishes every query, and its warning regex only checks `curseforge`.

- [ ] **Step 5: Commit**

```powershell
git add packages/modcrafting-core/src/pack/pack-discover.ts scripts/test/harness-pack-discover.test.ts
git commit -m "feat(pack): run discovery per registry with preflight" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

## Task 5: 进程内共享 reader 与插件装配

**Files:**
- Create: `plugins/modcrafting-fabric/src/registry-reader.ts`
- Modify: `plugins/modcrafting-fabric/src/mcp-server.ts`
- Modify: `plugins/modcrafting-fabric/src/browser-server.ts`

- [ ] **Step 1: Create the shared reader helper**

Create `plugins/modcrafting-fabric/src/registry-reader.ts`:

```ts
import path from 'node:path'
import { createRegistryClient, type RegistryReader } from '../../../packages/modcrafting-core/src/pack/registry-client.ts'

const readers = new Map<string, RegistryReader>()

/** One registry client per process/data root, so throttling and in-flight coalescing span tool calls. */
export function discoveryReaderFor(dataRoot: string): RegistryReader {
  const resolved = path.resolve(dataRoot)
  const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved
  const existing = readers.get(key)
  if (existing) return existing

  const modrinth = process.env.MODCRAFTING_MODRINTH_API
  const curseforge = process.env.MODCRAFTING_CURSEFORGE_API
  const reader = createRegistryClient({
    cacheRoot: path.join(dataRoot, 'registry-cache'),
    curseforgeApiKey: process.env.MODCRAFTING_CURSEFORGE_API_KEY || process.env.CURSEFORGE_API_KEY,
    endpoints: {
      ...(modrinth ? { modrinth } : {}),
      ...(curseforge ? { curseforge } : {})
    }
  })
  readers.set(key, reader)
  return reader
}
```

- [ ] **Step 2: Wire MCP to the shared reader**

In `plugins/modcrafting-fabric/src/mcp-server.ts`:

Remove `createRegistryClient,` from the big core import (line 16). Add after the `openWorkbench` import:

```ts
import { discoveryReaderFor } from './registry-reader.ts'
```

In `modcrafting_pack_discover`, `modcrafting_pack_baseline`, and `modcrafting_pack_workspace`, replace each block of the form:

```ts
      const reader = createRegistryClient({
        cacheRoot: path.join(paths.dataRoot, 'registry-cache'),
        curseforgeApiKey: process.env.MODCRAFTING_CURSEFORGE_API_KEY || process.env.CURSEFORGE_API_KEY
      })
```

with:

```ts
      const reader = discoveryReaderFor(paths.dataRoot)
```

There are exactly three occurrences; all must be replaced.

- [ ] **Step 3: Wire the browser workbench to the shared reader**

In `plugins/modcrafting-fabric/src/browser-server.ts`:

Remove `createRegistryClient` and `type RegistryReader` from the long core import on line 6. Add after the `visualAssets` import:

```ts
import { discoveryReaderFor } from './registry-reader.ts'
```

Replace:

```ts
  // One cache/client per workbench instance. The browser never calls a registry
  // directly (connect-src is 'self'), so the key stays in the Node process.
  let discoveryReader: RegistryReader | undefined
  const discovery = () => discoveryReader ??= createRegistryClient({
    cacheRoot: path.join(runtime.paths.dataRoot, 'registry-cache'),
    curseforgeApiKey: process.env.MODCRAFTING_CURSEFORGE_API_KEY || process.env.CURSEFORGE_API_KEY
  })
```

with:

```ts
  // One cache/client per process. The browser never calls a registry directly
  // (connect-src is 'self'), so the key stays in the Node process.
  const discovery = () => discoveryReaderFor(runtime.paths.dataRoot)
```

`path` remains used elsewhere in the file; do not remove its import.

- [ ] **Step 4: Run typecheck, plugin build, and plugin smoke**

Run:

```powershell
pnpm run typecheck
pnpm run plugin:build
pnpm run plugin:smoke
```

Expected: all exit 0. `plugin:build` refreshes `temp/plugin-artifacts`; `plugin:smoke` then verifies the stdio MCP server still initializes and registers all tools.

- [ ] **Step 5: Commit**

```powershell
git add plugins/modcrafting-fabric/src/registry-reader.ts plugins/modcrafting-fabric/src/mcp-server.ts plugins/modcrafting-fabric/src/browser-server.ts
git commit -m "refactor(pack): share one registry reader per process" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

## Task 6: 环境变量文档与 MCP 描述

**Files:**
- Modify: `.env.example`
- Modify: `docs/install.md`
- Modify: `plugins/modcrafting-fabric/src/mcp-server.ts`

- [ ] **Step 1: Document the variables in `.env.example`**

Append after `GITEE_TOKEN=`:

```
# 可选：模组目录 API 覆盖（镜像/代理）
# 只允许 https；http 仅限 localhost / 127.0.0.1 / [::1]
# MODCRAFTING_MODRINTH_API=
# MODCRAFTING_CURSEFORGE_API=
# 可选：CurseForge 检索 key（不填时不发起 CurseForge 请求；有缓存时重放，无缓存时只用 Modrinth）
# MODCRAFTING_CURSEFORGE_API_KEY=
```

- [ ] **Step 2: Document behavior in `docs/install.md`**

Insert before `## 原生插件（可选）`:

```markdown
## 模组目录 API 配置

模组发现默认直连 Modrinth 与 CurseForge。以下环境变量写在宿主启动 ModCrafting 的环境里（修改后需重启宿主）：

| 变量 | 作用 |
|---|---|
| `MODCRAFTING_CURSEFORGE_API_KEY`（或 `CURSEFORGE_API_KEY`） | CurseForge 检索 key；不填时不发起 CurseForge 网络请求，有缓存时重放，无可用缓存时跳过该源并返回一条带修复步骤的 warning |
| `MODCRAFTING_MODRINTH_API` | 覆盖 Modrinth API 基址，例如镜像/代理 |
| `MODCRAFTING_CURSEFORGE_API` | 覆盖 CurseForge API 基址 |

- 基址只允许 `https`；`http` 仅接受 `localhost`、`127.0.0.1`、`[::1]`。
- 自定义 CurseForge 基址会收到你的 API key，只应配置可信镜像。
- 缓存按基址隔离；升级后首次检索会重新请求一次。
- 未配置 key 但本地已有 CurseForge 缓存时，仍会重放缓存的查询结果；缓存未命中后再停止该数据源。
```

- [ ] **Step 3: Update the `modcrafting_pack_discover` description**

In `plugins/modcrafting-fabric/src/mcp-server.ts`, replace:

```ts
CurseForge needs MODCRAFTING_CURSEFORGE_API_KEY; without it the call still returns Modrinth results plus a warning.
```

with:

```ts
CurseForge needs MODCRAFTING_CURSEFORGE_API_KEY; without it the call still returns Modrinth results (and replays cached CurseForge results) plus a warning. Set MODCRAFTING_MODRINTH_API or MODCRAFTING_CURSEFORGE_API to use a mirror.
```

- [ ] **Step 4: Verify**

Run:

```powershell
pnpm run typecheck
pnpm run plugin:build
pnpm run plugin:smoke
```

Expected: all exit 0.

- [ ] **Step 5: Commit**

```powershell
git add .env.example docs/install.md plugins/modcrafting-fabric/src/mcp-server.ts
git commit -m "docs(pack): document registry mirrors and key fallback" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

## Task 7: 全量验证与归档

**Files:**
- Create: `docs/archive/2026-11-30-registry-client-hardening.md`
- Modify: `docs/archive/README.md`

- [ ] **Step 1: Run the full verification**

Run:

```powershell
pnpm run typecheck
pnpm test
pnpm run plugin:build
pnpm run plugin:smoke
```

Expected: all exit 0. `pnpm test` runs the complete harness suite, including the new registry and discovery tests, without network access.

- [ ] **Step 2: Write the archive note**

Create `docs/archive/2026-11-30-registry-client-hardening.md`:

```markdown
# Registry 客户端加固（网络与数据源）

## 背景

模组发现此前按「查询 × 数据源」串行请求，MCP 每次调用新建 client 导致限流与请求合并不跨调用生效；429/5xx 无重试，API 基址写死，缺 key 的 warning 缺少修复步骤。

## 改动

- `registry-client`：按 registry 串行队列 + 跨 registry 并行、相同路由 in-flight 合并、429/5xx/超时/网络错误有界重试（尊重 `Retry-After`）、5xx/网络失败回退缓存、可配置 `MODCRAFTING_MODRINTH_API` / `MODCRAFTING_CURSEFORGE_API`（https，回环允许 http）、缓存按基址隔离、`capabilities()` 报告缺 key / 非法基址 / 是否有缓存。
- `runDiscovery`：按数据源并行 worker；不可用源预检跳过；单源首次失败后 fail-fast；warning 带 remediation 且按请求顺序稳定。
- 插件装配：新增 `discoveryReaderFor(dataRoot)` 进程内单例，MCP 与浏览器共用；缺 key 且无缓存时只查 Modrinth，有缓存时先重放。
- 文档：`.env.example` 与 `docs/install.md` 补充变量、镜像信任与重启要求。

## 验证

- `pnpm run typecheck`：通过。
- `pnpm test`：通过（含新增的 registry/discovery 离线测试）。
- `pnpm run plugin:build`：通过。
- `pnpm run plugin:smoke`：通过（在重新 build 后运行）。
- 未执行：真实镜像/代理联调、真实宿主内检索、真实网络限流演练；版本号与发布打包未改动。

触发：大功能自动归档。
```

- [ ] **Step 3: Add the archive index entry**

在 `docs/archive/README.md` 的 `# 归档索引` 下、现有 2026-11-30 条目之前插入：

```markdown
- [2026-11-30] [Registry 客户端加固：并发、重试与可配置基址](./2026-11-30-registry-client-hardening.md) — 双源并行与进程内共享 client、相同路由请求合并、429/5xx 有界重试与 Retry-After、缓存回退、按基址隔离缓存、缺 key 预检与可操作 warning；typecheck、全量回归、plugin:build 与 plugin:smoke 通过，真实镜像与宿主内检索未验收。触发：大功能自动归档。
```

- [ ] **Step 4: Commit**

```powershell
git add docs/archive/2026-11-30-registry-client-hardening.md docs/archive/README.md
git commit -m "docs(archive): record registry client hardening" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

## 验收清单

- [ ] 两个源并行查询，完成顺序不影响 `candidates` 排序。
- [ ] 相同路由的并发调用只触发一次网络请求；同一 registry 的两个请求至少间隔 `minIntervalMs`。
- [ ] 429 使用 `Retry-After`；超过 `maxDelayMs` 时立即失败；5xx/网络错误重试耗尽后回退缓存；401 不重试。
- [ ] `MODCRAFTING_MODRINTH_API` / `MODCRAFTING_CURSEFORGE_API` 生效；非 https（非回环）基址被拒绝且只影响该源。
- [ ] 缓存键包含基址；切换基址不会复用旧缓存。
- [ ] 缺 key 且无缓存时只查 Modrinth；有缓存时重放缓存；warning 含修复步骤。
- [ ] `pnpm run typecheck`、`pnpm test`、`pnpm run plugin:build`、`pnpm run plugin:smoke` 全部通过。
- [ ] 归档记录已写入并加入索引。
