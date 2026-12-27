/**
 * Minimal Modrinth reads for non-mod components, plus a hash-verified downloader.
 *
 * Mod dependency solving stays in the pack solver. This file only understands
 * the project/version/file shapes that resource packs and shader packs also use,
 * and never trusts a filename or a version number without the hash that came
 * with it.
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const DEFAULT_ENDPOINT = 'https://api.modrinth.com/v2'
const REQUEST_TIMEOUT_MS = 20_000
const CACHE_TTL_MS = 6 * 60 * 60 * 1000

function fail(code: string, message: string): never {
  throw Object.assign(new Error(message), { code })
}

export interface ModrinthAssetFile {
  url: string
  filename: string
  primary: boolean
  size: number
  hashes: { sha1?: string; sha512?: string }
}

export interface ModrinthAssetVersion {
  id: string
  projectId: string
  name: string
  versionNumber: string
  versionType: 'release' | 'beta' | 'alpha'
  datePublished: string
  gameVersions: string[]
  loaders: string[]
  files: ModrinthAssetFile[]
}

export interface ModrinthAssetProject {
  id: string
  slug: string
  title: string
  projectType: string
  license: { id?: string }
}

export interface EnhanceModrinth {
  project(projectId: string): Promise<ModrinthAssetProject>
  versions(projectId: string): Promise<ModrinthAssetVersion[]>
}

export interface AssetHashes {
  sha1?: string
  sha512?: string
}

export interface EnhanceDownloader {
  download(input: { url: string; fileName: string; hashes: AssetHashes }): Promise<{ path: string; sha256: string }>
}

function readJsonCache(file: string, now: number): unknown | undefined {
  if (!existsSync(file)) return undefined
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as { fetchedAt?: unknown; value?: unknown }
    if (typeof value.fetchedAt === 'number' && now - value.fetchedAt < CACHE_TTL_MS) return value.value
  } catch { /* stale cache is ignored */ }
  return undefined
}

function writeAtomic(file: string, bytes: string | Uint8Array): void {
  mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, bytes)
  renameSync(temporary, file)
}

function hashOf(bytes: Uint8Array, algorithm: 'sha1' | 'sha512' | 'sha256'): string {
  return createHash(algorithm).update(bytes).digest('hex')
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function normalizeFile(raw: unknown): ModrinthAssetFile | undefined {
  const record = asRecord(raw)
  if (!record) return undefined
  const url = asString(record.url)
  const filename = asString(record.filename)
  if (!url || !filename) return undefined
  const hashes = asRecord(record.hashes) ?? {}
  return {
    url,
    filename,
    primary: record.primary === true,
    size: typeof record.size === 'number' ? record.size : 0,
    hashes: {
      ...(asString(hashes.sha1) ? { sha1: asString(hashes.sha1) } : {}),
      ...(asString(hashes.sha512) ? { sha512: asString(hashes.sha512) } : {})
    }
  }
}

function normalizeVersion(raw: unknown, projectId: string): ModrinthAssetVersion | undefined {
  const record = asRecord(raw)
  if (!record) return undefined
  const id = asString(record.id)
  if (!id) return undefined
  const type = record.version_type === 'beta' || record.version_type === 'alpha' ? record.version_type : 'release'
  return {
    id,
    projectId,
    name: asString(record.name) ?? id,
    versionNumber: asString(record.version_number) ?? id,
    versionType: type,
    datePublished: asString(record.date_published) ?? '',
    gameVersions: Array.isArray(record.game_versions) ? record.game_versions.filter((item): item is string => typeof item === 'string') : [],
    loaders: Array.isArray(record.loaders) ? record.loaders.filter((item): item is string => typeof item === 'string') : [],
    files: Array.isArray(record.files) ? record.files.map(normalizeFile).filter((file): file is ModrinthAssetFile => Boolean(file)) : []
  }
}

const MAX_ENHANCE_DOWNLOAD_BYTES = 128 * 1024 * 1024
const SHA1_HEX_RE = /^[0-9a-f]{40}$/
const SHA512_HEX_RE = /^[0-9a-f]{128}$/

function validateRemoteUrl(raw: string, code: string, allowLoopback: boolean): string {
  let parsed: URL
  try { parsed = new URL(raw) } catch { fail(code, `无效的远程地址：${raw}`) }
  const host = parsed.hostname.toLowerCase()
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1'
  if (parsed.protocol === 'https:') {
    if (!allowLoopback && (isLoopback || host === '169.254.169.254' || host.startsWith('10.') || host.startsWith('192.168.') || /^172\.(1[6-9]|2\d|3[01])\./.test(host))) {
      fail(code, `拒绝访问内网或本机地址：${parsed.origin}`)
    }
    return parsed.toString()
  }
  if (parsed.protocol === 'http:' && allowLoopback && isLoopback) return parsed.toString()
  fail(code, `仅支持 HTTPS 地址：${raw}`)
}

async function readBoundedBytes(response: Response, maxBytes: number, fileName: string): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > maxBytes) {
    fail('ENHANCE_DOWNLOAD_FAILED', `${fileName} 体积超过 ${Math.round(maxBytes / 1024 / 1024)} MB 限制，已拒绝下载。`)
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength > maxBytes) fail('ENHANCE_DOWNLOAD_FAILED', `${fileName} 体积超过限制。`)
    return bytes
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        fail('ENHANCE_DOWNLOAD_FAILED', `${fileName} 体积超过 ${Math.round(maxBytes / 1024 / 1024)} MB 限制，已中止下载。`)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength }
  return out
}

export function createEnhanceModrinthClient(options: {
  cacheRoot: string
  fetchImpl?: typeof fetch
  endpoint?: string
  now?: () => number
}): EnhanceModrinth {
  const rawEndpoint = (options.endpoint ?? process.env.MODCRAFTING_MODRINTH_API ?? DEFAULT_ENDPOINT).replace(/\/+$/, '')
  const endpoint = validateRemoteUrl(rawEndpoint, 'ENHANCE_REGISTRY_INVALID', Boolean(options.endpoint || options.fetchImpl)).replace(/\/+$/, '')
  const fetchImpl = options.fetchImpl ?? fetch
  const now = options.now ?? Date.now

  async function getJson(route: string): Promise<unknown> {
    const cacheFile = path.join(options.cacheRoot, 'modrinth', `${hashOf(Buffer.from(route), 'sha256')}.json`)
    const cached = readJsonCache(cacheFile, now())
    if (cached !== undefined) return cached
    let response: Response
    try {
      response = await fetchImpl(`${endpoint}${route}`, {
        headers: { accept: 'application/json', 'user-agent': 'ModCrafting-Enhance' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      })
    } catch (cause) {
      fail('ENHANCE_REGISTRY_UNAVAILABLE', `连不上 Modrinth：${(cause as Error).message}。离线时请改用本地文件来源。`)
    }
    if (!response.ok) {
      fail('ENHANCE_REGISTRY_UNAVAILABLE', `Modrinth 返回 ${response.status}（${route}）。稍后重试，或改用本地文件来源。`)
    }
    const value = await response.json()
    writeAtomic(cacheFile, JSON.stringify({ fetchedAt: now(), value }))
    return value
  }

  return {
    async project(projectId) {
      const raw = asRecord(await getJson(`/project/${encodeURIComponent(projectId)}`))
      const id = asString(raw?.id)
      if (!raw || !id) fail('ENHANCE_REGISTRY_INVALID', `Modrinth 项目 ${projectId} 的返回无法识别。`)
      const license = asRecord(raw.license)
      return {
        id,
        slug: asString(raw.slug) ?? projectId,
        title: asString(raw.title) ?? projectId,
        projectType: asString(raw.project_type) ?? 'unknown',
        license: { ...(asString(license?.id) ? { id: asString(license?.id) } : {}) }
      }
    },
    async versions(projectId) {
      const raw = await getJson(`/project/${encodeURIComponent(projectId)}/version`)
      if (!Array.isArray(raw)) fail('ENHANCE_REGISTRY_INVALID', `Modrinth 项目 ${projectId} 的版本列表无法识别。`)
      return raw.map((item) => normalizeVersion(item, projectId)).filter((item): item is ModrinthAssetVersion => Boolean(item))
    }
  }
}

/** Download once into the cache, checking the registry hash before the bytes are accepted. */
export function createEnhanceDownloader(options: { cacheRoot: string; fetchImpl?: typeof fetch }): EnhanceDownloader {
  const fetchImpl = options.fetchImpl ?? fetch
  return {
    async download(input) {
      const sha1 = input.hashes.sha1?.toLowerCase()
      const sha512 = input.hashes.sha512?.toLowerCase()
      if (sha1 && !SHA1_HEX_RE.test(sha1)) fail('ENHANCE_HASH_INVALID', `下载 ${input.fileName} 时的 SHA-1 格式无效，已拒绝。`)
      if (sha512 && !SHA512_HEX_RE.test(sha512)) fail('ENHANCE_HASH_INVALID', `下载 ${input.fileName} 时的 SHA-512 格式无效，已拒绝。`)
      if (!sha1 && !sha512) fail('ENHANCE_HASH_MISSING', `下载 ${input.fileName} 时没有可核对的哈希，拒绝保存。`)
      const cacheKey = sha512 ?? sha1 ?? ''
      const fileName = path.basename(input.fileName)
      if (!fileName || fileName === '.' || fileName === '..') fail('ENHANCE_BAD_FILE_NAME', `注册表返回了不可用的文件名：${input.fileName}`)
      const safeUrl = validateRemoteUrl(input.url, 'ENHANCE_DOWNLOAD_FAILED', Boolean(options.fetchImpl))
      const directory = path.join(options.cacheRoot, 'enhance-files', cacheKey.slice(0, 2))
      const target = path.join(directory, cacheKey, fileName)
      if (existsSync(target)) {
        const bytes = readFileSync(target)
        const ok = (sha512 && hashOf(bytes, 'sha512') === sha512) || (sha1 && hashOf(bytes, 'sha1') === sha1)
        if (ok) return { path: target, sha256: hashOf(bytes, 'sha256') }
      }
      let response: Response
      try {
        response = await fetchImpl(safeUrl, { headers: { 'user-agent': 'ModCrafting-Enhance' }, signal: AbortSignal.timeout(60_000) })
      } catch (cause) {
        fail('ENHANCE_DOWNLOAD_FAILED', `下载 ${input.fileName} 失败：${(cause as Error).message}`)
      }
      if (!response.ok) fail('ENHANCE_DOWNLOAD_FAILED', `下载 ${input.fileName} 返回 ${response.status}（${safeUrl}）。`)
      const bytes = await readBoundedBytes(response, MAX_ENHANCE_DOWNLOAD_BYTES, fileName)
      if (sha512 && hashOf(bytes, 'sha512') !== sha512) fail('ENHANCE_HASH_MISMATCH', `${input.fileName} 的 SHA-512 与注册表记录不一致，已拒绝保存。`)
      if (!sha512 && sha1 && hashOf(bytes, 'sha1') !== sha1) fail('ENHANCE_HASH_MISMATCH', `${input.fileName} 的 SHA-1 与注册表记录不一致，已拒绝保存。`)
      writeAtomic(target, bytes)
      return { path: target, sha256: hashOf(bytes, 'sha256') }
    }
  }
}

const TYPE_FOR_KIND: Readonly<Record<string, string>> = {
  mod: 'mod',
  resourcepack: 'resourcepack',
  shaderpack: 'shader'
}

export function modrinthTypeForKind(kind: string): string | undefined {
  return TYPE_FOR_KIND[kind]
}

function versionRank(type: ModrinthAssetVersion['versionType']): number {
  return type === 'release' ? 0 : type === 'beta' ? 1 : 2
}

/** Whether a registry version can belong to a component of this kind on this target. */
export function modrinthVersionMatches(version: ModrinthAssetVersion, kind: string, target: { loader: string; minecraft: string }): boolean {
  if (!version.gameVersions.includes(target.minecraft) || version.files.length === 0) return false
  if (kind === 'mod') return version.loaders.includes(target.loader)
  if (kind === 'shaderpack') return version.loaders.some((loader) => loader === 'iris' || loader === 'optifine' || loader === 'vanilla' || loader === 'canvas' || loader === 'minecraft')
  return version.loaders.includes('minecraft') || version.loaders.includes('resourcepack') || version.loaders.includes('datapack')
}

export function selectModrinthVersion(input: {
  kind: string
  versions: readonly ModrinthAssetVersion[]
  target: { loader: string; minecraft: string }
  pinned?: string
}): { version?: ModrinthAssetVersion; problem?: 'pin-not-found' | 'none-compatible' } {
  if (input.pinned) {
    const pinned = input.versions.find((version) => version.id === input.pinned)
    if (!pinned) return { problem: 'pin-not-found' }
    return modrinthVersionMatches(pinned, input.kind, input.target) ? { version: pinned } : { problem: 'none-compatible' }
  }
  const candidates = input.versions.filter((version) => modrinthVersionMatches(version, input.kind, input.target))
  if (candidates.length === 0) return { problem: 'none-compatible' }
  candidates.sort((a, b) =>
    versionRank(a.versionType) - versionRank(b.versionType) ||
    (a.datePublished < b.datePublished ? 1 : a.datePublished > b.datePublished ? -1 : 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return { version: candidates[0] }
}

export function primaryFile(version: ModrinthAssetVersion): ModrinthAssetFile {
  return version.files.find((file) => file.primary) ?? version.files[0]
}
