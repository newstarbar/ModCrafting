import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import path from 'node:path'
import { readStructureNbt } from './structure-nbt.ts'

export const STUDIO_PROTOCOL = 1
export const STUDIO_DISCOVERY = 'modcrafting-builder.json'
const ID = /^[a-z0-9_]{1,64}$/
const MAX_STRUCTURE_BYTES = 64 * 1024 * 1024
const STUDIO_API = /^\/v1\/studio\/(status|open|commit|apply|undo|exit|clear|teleport)$/

export class StudioError extends Error {
  readonly code: string
  constructor(code: string, message: string) { super(message); this.name = 'StudioError'; this.code = code }
}

export type StudioDiscovery = { port: number; token?: string; protocol?: number; modVersion?: string; dimension?: string }
export type StudioResult = { ok: boolean; status: number; data: Record<string, unknown>; error?: string }
export type StudioOutbox = { directory: string; structurePath: string; manifest: Record<string, unknown> }
export type StudioApplySource = { source: 'inbox' | 'latest'; structurePath?: string; fromCommit: boolean }

/**
 * Choose the structure an apply should use. An explicit path always wins; otherwise
 * the latest in-game commit (outbox) is copied into inbox so builders that only
 * read inbox still see the edited structure. The commit is used only when it is not
 * older than the imported inbox, and only after its manifest sha256 matches the
 * structure bytes: a newer import survives an older commit, and a tampered commit is
 * rejected instead of being laundered through a freshly minted inbox manifest.
 */
export function resolveStudioApplySource(gameDirectory: string, buildId: string, structurePath?: string): StudioApplySource {
  assertBuildId(buildId)
  if (structurePath) return { source: 'inbox', structurePath, fromCommit: false }
  const outbox = readStudioOutbox(gameDirectory, buildId)
  if (!outbox) return { source: 'latest', fromCommit: false }
  const inboxCreatedAt = readStudioInboxCreatedAt(gameDirectory, buildId)
  const outboxCreatedAt = studioTimestamp(outbox.structurePath, outbox.manifest)
  if (inboxCreatedAt !== null && outboxCreatedAt !== null && outboxCreatedAt < inboxCreatedAt) return { source: 'inbox', fromCommit: false }
  verifyStudioOutbox(outbox)
  return { source: 'inbox', structurePath: outbox.structurePath, fromCommit: true }
}

function readStudioInboxCreatedAt(gameDirectory: string, buildId: string): number | null {
  const directory = path.join(studioRoot(gameDirectory), 'inbox', buildId)
  const structurePath = path.join(directory, 'structure.nbt')
  try {
    const value = lstatSync(structurePath)
    if (value.isSymbolicLink() || !value.isFile()) return null
  } catch {
    return null
  }
  return studioTimestamp(structurePath, readStudioManifest(path.join(directory, 'manifest.json')))
}

function studioTimestamp(structurePath: string, manifest: Record<string, unknown> | null): number | null {
  if (typeof manifest?.createdAt === 'string') {
    const parsed = Date.parse(manifest.createdAt)
    if (Number.isFinite(parsed)) return parsed
  }
  try { return statSync(structurePath).mtimeMs } catch { return null }
}

function readStudioManifest(manifestPath: string): Record<string, unknown> | null {
  try { return JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown> } catch { return null }
}

function verifyStudioOutbox(outbox: StudioOutbox): void {
  const expected = typeof outbox.manifest.sha256 === 'string' ? outbox.manifest.sha256 : null
  if (!expected) return
  const actual = createHash('sha256').update(readFileSync(outbox.structurePath)).digest('hex')
  if (actual !== expected) throw new StudioError('HASH_MISMATCH', 'outbox 结构文件与 manifest 的 sha256 不一致，请重新 commit。')
}

export function studioRoot(gameDirectory: string): string {
  return path.join(gameDirectory, 'modcrafting-studio')
}

export const STUDIO_MAX_AXIS = 192
export const STUDIO_MAX_VOLUME = 4_000_000

/**
 * Size rules for a blank studio plot. Kept here so the MCP layer, the runtime and
 * the tests share one definition; the builder mod validates the same limits again.
 */
export function validateStudioSize(size: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  const { x, y, z } = size
  for (const value of [x, y, z]) {
    if (!Number.isInteger(value) || value < 1 || value > STUDIO_MAX_AXIS) throw new StudioError('INVALID_SIZE', `空白工位每个方向必须是 1–${STUDIO_MAX_AXIS} 的整数。`)
  }
  if (x * y * z > STUDIO_MAX_VOLUME) throw new StudioError('INVALID_SIZE', `空白工位体积不能超过 ${STUDIO_MAX_VOLUME.toLocaleString('en-US')}。`)
  return { x, y, z }
}

export function assertBuildId(value: string): string {
  if (typeof value !== 'string' || !ID.test(value)) throw new StudioError('INVALID_BUILD_ID', 'buildId 必须是小写字母、数字或下划线（1-64 位）。')
  return value
}

export function readStudioDiscovery(gameDirectory: string): StudioDiscovery | null {
  try {
    const value = JSON.parse(readFileSync(path.join(gameDirectory, STUDIO_DISCOVERY), 'utf8')) as StudioDiscovery
    return typeof value?.port === 'number' && Number.isInteger(value.port) && value.port >= 1 && value.port <= 65535 ? value : null
  } catch {
    return null
  }
}

export function isAllowedStudioApiPath(apiPath: string): boolean {
  return STUDIO_API.test(apiPath)
}

export async function studioRequest(discovery: StudioDiscovery, method: 'GET' | 'POST', apiPath: string, body?: Record<string, unknown>, timeoutMs = 120_000): Promise<StudioResult> {
  if (!isAllowedStudioApiPath(apiPath)) return { ok: false, status: 0, data: {}, error: 'studio path is not allowed' }
  return new Promise((resolve) => {
    const payload = body ? JSON.stringify(body) : undefined
    const request = httpRequest({
      host: '127.0.0.1', port: discovery.port, path: apiPath, method, timeout: timeoutMs,
      headers: { ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}), ...(discovery.token ? { authorization: `Bearer ${discovery.token}` } : {}) }
    }, (response) => {
      const chunks: Buffer[] = []
      response.on('data', (part: Buffer | string) => { chunks.push(typeof part === 'string' ? Buffer.from(part) : part) })
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let data: Record<string, unknown> = {}
        try { data = JSON.parse(text) } catch { data = { text } }
        resolve({ ok: (response.statusCode || 500) < 400 && data.ok !== false, status: response.statusCode || 0, data, error: typeof data.error === 'string' ? data.error : undefined })
      })
    })
    request.on('error', (error) => resolve({ ok: false, status: 0, data: {}, error: String(error) }))
    request.on('timeout', () => request.destroy(new Error('studio request timed out')))
    if (payload) request.write(payload)
    request.end()
  })
}

export function prepareStudioInbox(gameDirectory: string, buildId: string, structurePath: string): { directory: string; structurePath: string; manifestPath: string; sha256: string; size: number } {
  assertBuildId(buildId)
  if (!path.isAbsolute(structurePath)) throw new StudioError('INVALID_STRUCTURE_PATH', '结构文件必须使用绝对路径。')
  const source = path.resolve(structurePath)
  if (!existsSync(source)) throw new StudioError('STRUCTURE_MISSING', '结构文件不存在：' + source)
  const sourceStat = lstatSync(source)
  if (sourceStat.isSymbolicLink() || !sourceStat.isFile()) throw new StudioError('STRUCTURE_INVALID', '结构文件必须是普通文件，不能是链接。')
  if (sourceStat.size <= 0 || sourceStat.size > MAX_STRUCTURE_BYTES) throw new StudioError('STRUCTURE_INVALID', '结构文件大小必须在 1 字节到 64MB 之间。')
  const bytes = readFileSync(source)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const root = studioRoot(gameDirectory)
  const directory = path.join(root, 'inbox', buildId)
  ensureDirectory(root)
  ensureDirectory(path.join(root, 'inbox'))
  ensureDirectory(directory)
  const target = path.join(directory, 'structure.nbt')
  const manifest = path.join(directory, 'manifest.json')
  refuseLink(target)
  refuseLink(manifest)
  writeAtomic(target, bytes)
  // The reveal order travels with the structure so the builder mod can replay the
  // compiler's op order. It is advisory: the mod ignores it unless it lists exactly
  // the positions in this structure, so a stale copy cannot place phantom blocks.
  const reveal = path.join(directory, 'reveal.json')
  refuseLink(reveal)
  const revealSource = path.join(path.dirname(source), 'reveal.json')
  const revealBytes = readRevealSidecar(revealSource)
  if (revealBytes) writeAtomic(reveal, revealBytes)
  else if (existsSync(reveal)) unlinkSync(reveal)
  writeAtomic(manifest, Buffer.from(JSON.stringify({ version: 1, buildId, sha256, size: bytes.length, createdAt: new Date().toISOString() }, null, 2) + '\n', 'utf8'))
  return { directory, structurePath: target, manifestPath: manifest, sha256, size: bytes.length }
}

/** A sibling `reveal.json` is only copied when it is a small regular file. */
function readRevealSidecar(file: string): Buffer | null {
  try {
    const value = lstatSync(file)
    if (value.isSymbolicLink() || !value.isFile() || value.size <= 0 || value.size > 32 * 1024 * 1024) return null
    const bytes = readFileSync(file)
    JSON.parse(bytes.toString('utf8'))
    return bytes
  } catch {
    return null
  }
}

export function readStudioOutbox(gameDirectory: string, buildId: string): StudioOutbox | null {
  assertBuildId(buildId)
  const directory = path.join(studioRoot(gameDirectory), 'outbox', buildId)
  const structurePath = path.join(directory, 'structure.nbt')
  const manifestPath = path.join(directory, 'manifest.json')
  if (!existsSync(structurePath) || !existsSync(manifestPath)) return null
  if (lstatSync(structurePath).isSymbolicLink() || lstatSync(manifestPath).isSymbolicLink()) throw new StudioError('STUDIO_PATH_UNSAFE', 'outbox 包含链接，已拒绝读取。')
  if (!statSync(structurePath).isFile() || statSync(structurePath).size > MAX_STRUCTURE_BYTES) throw new StudioError('STUDIO_OUTBOX_INVALID', 'outbox 结构文件无效或过大。')
  let manifest: Record<string, unknown> = {}
  try { manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown> } catch { /* manifest is advisory; the structure file is authoritative */ }
  return { directory, structurePath, manifest }
}

export type StudioProjectSync = {
  buildId: string
  structurePath: string
  structureSha256: string
  size: [number, number, number]
  blockCount: number
  revealRemoved: boolean
}

/**
 * Write a committed plot back into the project build that opened it.
 *
 * The studio is the void dimension where a building is displayed and adjusted;
 * without this step an in-game edit only reached the game's outbox, while the
 * project kept the old `structure.nbt` — so the next open, replay or apply showed
 * the pre-edit building again. The edited NBT replaces the project structure in
 * place, and the compiler's reveal order is dropped because it no longer matches
 * the edited geometry (replay then falls back to bottom-up). `spec.json` stays as
 * the authored intent; `studio.json` records that the artifact was edited in game.
 */
export function adoptStudioStructure(projectPath: string, buildId: string, structurePath: string): StudioProjectSync | null {
  assertBuildId(buildId)
  const directory = path.join(projectPath, '.modcrafting', 'builds', buildId)
  if (!existsSync(directory) || !existsSync(path.join(directory, 'spec.json'))) return null
  const directoryStat = lstatSync(directory)
  if (directoryStat.isSymbolicLink() || !directoryStat.isDirectory()) throw new StudioError('STUDIO_PATH_UNSAFE', '项目建筑目录不是普通目录，已拒绝写回。')
  const target = path.join(directory, 'structure.nbt')
  if (existsSync(target) && lstatSync(target).isSymbolicLink()) throw new StudioError('STUDIO_PATH_UNSAFE', '项目 structure.nbt 是链接，已拒绝写回。')
  const bytes = readFileSync(structurePath)
  if (!bytes.length || bytes.length > MAX_STRUCTURE_BYTES) throw new StudioError('STUDIO_OUTBOX_INVALID', '工位提交的结构文件无效或过大。')
  const parsed = readStructureNbt(bytes)
  writeAtomic(target, bytes)
  const reveal = path.join(directory, 'reveal.json')
  let revealRemoved = false
  if (existsSync(reveal) && !lstatSync(reveal).isSymbolicLink()) { unlinkSync(reveal); revealRemoved = true }
  const structureSha256 = createHash('sha256').update(bytes).digest('hex')
  const marker = {
    version: 1, buildId, source: 'studio-commit', editedAt: new Date().toISOString(),
    structureSha256, size: parsed.size, blockCount: parsed.blocks.length
  }
  writeAtomic(path.join(directory, 'studio.json'), Buffer.from(JSON.stringify(marker, null, 2) + '\n', 'utf8'))
  return { buildId, structurePath: target, structureSha256, size: parsed.size, blockCount: parsed.blocks.length, revealRemoved }
}

function ensureDirectory(directory: string): void {
  if (existsSync(directory)) {
    const value = lstatSync(directory)
    if (value.isSymbolicLink() || !value.isDirectory()) throw new StudioError('STUDIO_PATH_UNSAFE', 'studio 目录不是普通目录。')
    return
  }
  mkdirSync(directory, { recursive: true })
}

function refuseLink(file: string): void {
  if (existsSync(file) && lstatSync(file).isSymbolicLink()) throw new StudioError('STUDIO_PATH_UNSAFE', 'studio 文件是链接，已拒绝写入。')
}

function writeAtomic(target: string, bytes: Buffer): void {
  const temporary = `${target}.tmp-${process.pid}-${Date.now()}`
  try {
    writeFileSync(temporary, bytes, { flag: 'wx' })
    renameSync(temporary, target)
  } finally {
    try { if (existsSync(temporary)) unlinkSync(temporary) } catch { /* best-effort cleanup */ }
  }
}
