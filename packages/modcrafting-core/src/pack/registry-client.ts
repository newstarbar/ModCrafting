/**
 * HTTP, caching and throttling for the two mod catalogues.
 *
 * The rest of the pack pipeline never calls `fetch`. It depends on the small
 * `RegistryReader` interface below, which is why every discovery and solver test
 * can run offline against recorded fixtures.
 *
 * Cache policy: the *raw* response is cached, not the normalized model, so a
 * normalization fix does not require invalidating everyone's cache. A cache hit
 * is keyed by the exact route plus parameters; a 5xx or a dropped connection
 * falls back to a cached response rather than turning a transient outage into
 * "no mods exist".
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { LoaderId } from '../version/schema.ts'
import type { RegistryId } from '../workspace-model.ts'
import { curseforgeFiles, curseforgeMod, curseforgeSearch } from './adapters/curseforge.ts'
import { modrinthProject, modrinthSearch, modrinthVersions } from './adapters/modrinth.ts'
import type { RegistryProject, RegistryVersion } from './registry-model.ts'

const MODRINTH_API = 'https://api.modrinth.com/v2'
const CURSEFORGE_API = 'https://api.curseforge.com/v1'
const LOADER_TYPES: Readonly<Record<LoaderId, number>> = { fabric: 4, neoforge: 6, forge: 1 }
const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000
const DEFAULT_MIN_INTERVAL_MS = 250
const REQUEST_TIMEOUT_MS = 20_000
const MISSING_KEY_MESSAGE = 'CurseForge 检索需要 API Key。'
const MISSING_KEY_REMEDIATION = '设置环境变量 MODCRAFTING_CURSEFORGE_API_KEY（或 CURSEFORGE_API_KEY）后重启插件；也可以先把 registries 设为 ["modrinth"]。'
// WHATWG URL.hostname always brackets IPv6, so plain '::1' never appears here.
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const DEFAULT_RETRY_ATTEMPTS = 3
const DEFAULT_RETRY_BASE_DELAY_MS = 500
const DEFAULT_RETRY_MAX_DELAY_MS = 30_000

export interface RegistrySearchInput {
  registry: RegistryId
  query: string
  loader?: LoaderId
  gameVersion?: string
  limit?: number
  offset?: number
}

export interface RegistryVersionsInput {
  registry: RegistryId
  projectId: string
  loader?: LoaderId
  gameVersion?: string
}

export interface RegistryCapability {
  /** 端点合法，且至少有一条可用路径：有凭据可联网，或当前端点有可回放的缓存。 */
  ready: boolean
  /** 当前端点写入的、在线模式下未过期（离线模式下任意）的缓存条目存在。 */
  cached?: boolean
  code?: 'REGISTRY_MISSING_KEY' | 'REGISTRY_ENDPOINT_INVALID'
  message?: string
  remediation?: string
}

export interface RegistryReader {
  search(input: RegistrySearchInput): Promise<RegistryProject[]>
  versions(input: RegistryVersionsInput): Promise<RegistryVersion[]>
  project(input: { registry: RegistryId; projectId: string }): Promise<RegistryProject>
  capabilities?(): Record<RegistryId, RegistryCapability>
}

export interface RegistryClientOptions {
  /** Directory for the raw-response cache. Created on first write. */
  cacheRoot: string
  fetchImpl?: typeof fetch
  ttlMs?: number
  /** Minimum spacing between requests to the same registry. */
  minIntervalMs?: number
  /** Injectable timer so throttling tests do not really wait. */
  sleep?: (ms: number) => Promise<void>
  curseforgeApiKey?: string
  userAgent?: string
  now?: () => number
  /** Never touch the network; a cache miss is an error, not a request. */
  offline?: boolean
  /** 覆盖 API 基址；只允许 https，回环地址（localhost/127.0.0.1/[::1]）可用 http。 */
  endpoints?: { modrinth?: string; curseforge?: string }
  retry?: { attempts?: number; baseDelayMs?: number; maxDelayMs?: number }
}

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

interface CacheEntry {
  fetchedAt: number
  value: unknown
  /** 写入时的规范化基址；升级前或其它端点的缓存没有匹配值，不参与能力判断。 */
  endpoint?: string
}

function readCache(file: string): CacheEntry | undefined {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<CacheEntry>
    return typeof parsed.fetchedAt === 'number' && 'value' in parsed ? parsed as CacheEntry : undefined
  } catch {
    return undefined
  }
}

function writeCache(file: string, entry: CacheEntry): void {
  mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, JSON.stringify(entry), 'utf8')
  renameSync(temporary, file)
}

// The key includes the normalized base URL, so upgrading or switching endpoints
// invalidates old cache entries once and leaves any leftover files ignored.
function cacheKey(parts: readonly unknown[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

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
  // Rebuild from origin + path only: a bare '?' or '#' leaves `search`/`hash`
  // empty while `toString()` keeps the delimiter, which would corrupt every
  // route appended to the base.
  return { baseUrl: `${url.origin}${url.pathname}`.replace(/\/+$/, '') }
}

function clampLimit(value: number | undefined): number {
  const limit = value ?? 10
  return Math.min(50, Math.max(1, Math.trunc(limit)))
}

function clampOffset(value: number | undefined): number {
  return Math.max(0, Math.trunc(value ?? 0))
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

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

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export function createRegistryClient(options: RegistryClientOptions): RegistryReader {
  const fetchImpl = options.fetchImpl ?? fetch
  const now = options.now ?? (() => Date.now())
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS
  const minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS
  const offline = options.offline === true
  const userAgent = options.userAgent ?? 'ModCrafting Fabric plugin'
  const apiKey = options.curseforgeApiKey?.trim() ?? ''
  const lastCall = new Map<RegistryId, number>()
  const sleepImpl = options.sleep ?? sleep
  const retryAttempts = Math.max(1, Math.trunc(finiteOr(options.retry?.attempts, DEFAULT_RETRY_ATTEMPTS)))
  const retryBaseDelayMs = Math.max(0, Math.trunc(finiteOr(options.retry?.baseDelayMs, DEFAULT_RETRY_BASE_DELAY_MS)))
  const retryMaxDelayMs = Math.max(retryBaseDelayMs, Math.trunc(finiteOr(options.retry?.maxDelayMs, DEFAULT_RETRY_MAX_DELAY_MS)))
  const queues = new Map<RegistryId, Promise<unknown>>()
  const inFlight = new Map<string, Promise<unknown>>()
  const endpoints: Record<RegistryId, NormalizedEndpoint> = {
    modrinth: normalizeEndpoint('modrinth', options.endpoints?.modrinth, MODRINTH_API, 'MODCRAFTING_MODRINTH_API'),
    curseforge: normalizeEndpoint('curseforge', options.endpoints?.curseforge, CURSEFORGE_API, 'MODCRAFTING_CURSEFORGE_API')
  }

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

  async function waitForSlot(registry: RegistryId): Promise<void> {
    const wait = minIntervalMs - (now() - (lastCall.get(registry) ?? Number.NEGATIVE_INFINITY))
    if (wait > 0) await sleepImpl(wait)
    lastCall.set(registry, now())
  }

  function enqueue<T>(registry: RegistryId, task: () => Promise<T>): Promise<T> {
    const previous = queues.get(registry) ?? Promise.resolve()
    const run = previous.then(task, task)
    queues.set(registry, run.then(() => undefined, () => undefined))
    return run
  }

  async function requestWithRetry(registry: RegistryId, url: string, hasCache = false): Promise<Response> {
    const headers: Record<string, string> = { 'user-agent': userAgent, accept: 'application/json' }
    if (registry === 'curseforge') headers['x-api-key'] = apiKey
    let lastError: RegistryError | undefined
    for (let attempt = 1; attempt <= retryAttempts; attempt++) {
      // Throttle every attempt, not just the first, so a retry cannot race the
      // next queued query against the registry's minimum interval.
      await waitForSlot(registry)
      let response: Response
      try {
        response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
      } catch (cause) {
        lastError = new RegistryError(
          'REGISTRY_OFFLINE',
          `无法连接 ${registry}：${cause instanceof Error ? cause.message : String(cause)}`,
          '检查网络或代理后重试；已经缓存过的检索仍可离线使用。'
        )
        // A replayable cache makes network retries pointless: one attempt, then
        // replay, instead of burning the budget on repeated timeouts. Transient
        // HTTP failures (5xx / 429 with Retry-After) still get the full budget.
        if (hasCache || attempt >= retryAttempts) throw lastError
        await sleepImpl(backoffDelay(attempt, retryBaseDelayMs, retryMaxDelayMs))
        continue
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
        // Without a server-provided Retry-After, retrying after a guessed delay
        // would contradict the "wait a minute" guidance, so fail now.
        if (waitMs <= 0 || waitMs > retryMaxDelayMs || attempt >= retryAttempts) throw lastError
        await sleepImpl(waitMs)
        continue
      }

      lastError = new RegistryError(
        'REGISTRY_HTTP',
        `${registry} 返回 HTTP ${response.status}。`,
        '稍后重试；如果持续失败，查看插件日志中的响应摘要。',
        response.status
      )
      // Only 5xx is transient; other 4xx statuses fail straight away.
      if (response.status < 500 || attempt >= retryAttempts) throw lastError
      await sleepImpl(backoffDelay(attempt, retryBaseDelayMs, retryMaxDelayMs))
    }
    throw lastError ?? new RegistryError('REGISTRY_HTTP', `${registry} 请求失败。`, '稍后重试。')
  }

  function canReplay(error: unknown): boolean {
    return error instanceof RegistryError &&
      (error.code === 'REGISTRY_OFFLINE' || (error.code === 'REGISTRY_HTTP' && (error.status ?? 0) >= 500))
  }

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

    // Same route already in flight: join the leader instead of queueing a duplicate.
    const existing = inFlight.get(file)
    if (existing) return existing

    const pending = (async () => {
      try {
        return await enqueue(registry, async () => {
          try {
            // A replayable cache only short-circuits network-error retries; the
            // attempt budget stays intact for transient HTTP failures.
            const response = await requestWithRetry(registry, `${baseUrl}${route}`, cached !== undefined)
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
        })
      } finally {
        inFlight.delete(file)
      }
    })()
    inFlight.set(file, pending)
    return pending
  }

  async function project(input: { registry: RegistryId; projectId: string }): Promise<RegistryProject> {
    if (input.registry === 'modrinth') {
      const raw = await fetchJson('modrinth', `/project/${encodeURIComponent(input.projectId)}`, ['project', input.projectId])
      return modrinthProject(raw)
    }
    const raw = await fetchJson('curseforge', `/mods/${encodeURIComponent(input.projectId)}`, ['project', input.projectId])
    return curseforgeMod(raw)
  }

  async function search(input: RegistrySearchInput): Promise<RegistryProject[]> {
    const limit = clampLimit(input.limit)
    const offset = clampOffset(input.offset)
    if (input.registry === 'modrinth') {
      const facets: string[][] = [['project_type:mod']]
      if (input.loader) facets.push([`categories:${input.loader}`])
      if (input.gameVersion) facets.push([`versions:${input.gameVersion}`])
      const parameters = new URLSearchParams({
        query: input.query,
        limit: String(limit),
        offset: String(offset),
        facets: JSON.stringify(facets)
      })
      const raw = await fetchJson('modrinth', `/search?${parameters}`, ['search', input.query, input.loader ?? '', input.gameVersion ?? '', limit, offset])
      return modrinthSearch(raw)
    }

    const parameters = new URLSearchParams({
      gameId: '432',
      classId: '6',
      searchFilter: input.query,
      sortField: '2',
      sortOrder: 'desc',
      pageSize: String(limit),
      index: String(offset)
    })
    if (input.gameVersion) parameters.set('gameVersion', input.gameVersion)
    if (input.loader) parameters.set('modLoaderType', String(LOADER_TYPES[input.loader]))
    const raw = await fetchJson('curseforge', `/mods/search?${parameters}`, ['search', input.query, input.loader ?? '', input.gameVersion ?? '', limit, offset])
    return curseforgeSearch(raw)
  }

  async function versions(input: RegistryVersionsInput): Promise<RegistryVersion[]> {
    if (input.registry === 'modrinth') {
      const parameters = new URLSearchParams()
      if (input.loader) parameters.set('loaders', JSON.stringify([input.loader]))
      if (input.gameVersion) parameters.set('game_versions', JSON.stringify([input.gameVersion]))
      const raw = await fetchJson(
        'modrinth',
        `/project/${encodeURIComponent(input.projectId)}/version?${parameters}`,
        ['versions', input.projectId, input.loader ?? '', input.gameVersion ?? '']
      )
      const owner = await project({ registry: 'modrinth', projectId: input.projectId })
      return modrinthVersions(raw, owner)
    }

    const owner = await project({ registry: 'curseforge', projectId: input.projectId })
    const parameters = new URLSearchParams({ pageSize: '50' })
    if (input.gameVersion) parameters.set('gameVersion', input.gameVersion)
    if (input.loader) parameters.set('modLoaderType', String(LOADER_TYPES[input.loader]))
    const raw = await fetchJson(
      'curseforge',
      `/mods/${encodeURIComponent(input.projectId)}/files?${parameters}`,
      ['files', input.projectId, input.loader ?? '', input.gameVersion ?? '']
    )
    return curseforgeFiles(raw, owner)
  }

  return { search, versions, project, capabilities }
}
