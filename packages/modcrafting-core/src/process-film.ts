import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { FilmSummary, RuntimePaths, SourceSpotRef } from './contracts.ts'
import type { ResolvedMcModel } from './native-assets.ts'
import { inspectFabricProject } from './node.ts'
import { evaluateVoxel, type VoxelDsl } from './voxel-dsl.ts'
import { inflateSync } from 'node:zlib'
import { proceduralBlockTexture } from './block-materials.ts'
import { readModSource, readVanillaSource, sourceStatus } from './source/read.ts'
import { buildRevealDurationMs, normalizeTextureItems, voxelRevealOrder, type FilmTextureItem } from './creation-reveal.ts'
export { buildRevealDurationMs, normalizeTextureItems, voxelRevealOrder } from './creation-reveal.ts'
export type { FilmTextureItem } from './creation-reveal.ts'

/**
 * Process film (开发过程回放): a per-session, chronological reel assembled from
 * real development artifacts. Scenes are recorded as the Agent/browser works and
 * replayed in the workbench as a single-stage video (module canvas only, no
 * sidebar/wrapper). Static frames are dropped at assembly time and no-op scenes
 * are deduplicated so the reel never wastes memory on unchanged pictures.
 */

export type FilmSceneKind = 'prompt' | 'code' | 'source' | 'texture' | 'model' | 'build' | 'game' | 'test' | 'report' | 'note'

export type FilmScene = {
  id: string
  at: string
  /** Real user prompt round: 1 for the first user prompt, +1 for each subsequent user prompt. */
  iteration: number
  kind: FilmSceneKind
  title: string
  subtitle?: string
  /** Workbench module that produced this scene (atlas/textures/model/replay/source/reports/tests/game). */
  module: string
  /** The real Agent session phase at the moment this scene was recorded. */
  phase?: string
  durationMs: number
  dedupeKey?: string
  signature?: string
  data: Record<string, unknown>
}

export type FilmDocument = {
  version: 1
  sessionId: string
  createdAt: string
  updatedAt: string
  finalizedAt?: string
  /** Iteration assigned to the next scene. */
  iteration: number
  /** Legacy marker kept for old film documents; rounds now increment only on real user prompts. */
  verificationRound?: boolean
  scenes: FilmScene[]
  skipped: { staticScenes: number; staticFrames: number; startupFrames: number; idleMs: number }
}

export type FilmSceneInput = {
  kind: FilmSceneKind
  title: string
  subtitle?: string
  module?: string
  phase?: string
  durationMs?: number
  data?: Record<string, unknown>
  dedupeKey?: string
  signature?: string
  at?: string
  /** Merge consecutive code scenes within this window. */
  mergeWindowMs?: number
  /** Mark a non-test scene as part of the verification phase (e.g. a change card marked verifying/done). */
  verification?: boolean
  /** Heavy payload written beside film.json instead of inside it. */
  artifact?: { name: string; value: unknown }
}

const SESSION_ID_RE = /^[0-9a-f-]{36}$/i
const MAX_SCENES = 400
const MAX_ARTIFACT_BYTES = 24 * 1024 * 1024
const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

function filmFail(code: string, message: string): never {
  throw Object.assign(new Error(message), { code })
}

function assertSessionId(sessionId: string): string {
  if (typeof sessionId !== 'string' || !SESSION_ID_RE.test(sessionId)) filmFail('SESSION_NOT_FOUND', '任务会话 ID 无效。')
  return sessionId
}

export function filmDirectory(paths: RuntimePaths, sessionId: string): string {
  return path.join(paths.dataRoot, 'films', assertSessionId(sessionId))
}

export function filmFilePath(paths: RuntimePaths, sessionId: string): string {
  return path.join(filmDirectory(paths, sessionId), 'film.json')
}

const VERIFICATION_KINDS = new Set<FilmSceneKind>(['game', 'test', 'report'])

function emptyFilm(sessionId: string, now = new Date().toISOString()): FilmDocument {
  return {
    version: 1, sessionId, createdAt: now, updatedAt: now, iteration: 1, verificationRound: false, scenes: [],
    skipped: { staticScenes: 0, staticFrames: 0, startupFrames: 0, idleMs: 0 }
  }
}

export function readFilmDocument(paths: RuntimePaths, sessionId: string): FilmDocument {
  const id = assertSessionId(sessionId)
  const file = filmFilePath(paths, id)
  if (!existsSync(file)) return emptyFilm(id)
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<FilmDocument>
    if (parsed.version !== 1 || parsed.sessionId !== id || !Array.isArray(parsed.scenes)) return emptyFilm(id)
    const scenes = parsed.scenes as FilmScene[]
    const last = scenes.at(-1)
    return {
      version: 1,
      sessionId: id,
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      ...(typeof parsed.finalizedAt === 'string' ? { finalizedAt: parsed.finalizedAt } : {}),
      iteration: Number.isInteger(parsed.iteration) && (parsed.iteration as number) > 0 ? parsed.iteration as number : 1,
      verificationRound: typeof parsed.verificationRound === 'boolean' ? parsed.verificationRound : Boolean(last && VERIFICATION_KINDS.has(last.kind)),
      scenes,
      skipped: {
        staticScenes: Number(parsed.skipped?.staticScenes) || 0,
        staticFrames: Number(parsed.skipped?.staticFrames) || 0,
        startupFrames: Number(parsed.skipped?.startupFrames) || 0,
        idleMs: Number(parsed.skipped?.idleMs) || 0
      }
    }
  } catch {
    return emptyFilm(id)
  }
}

function writeFilmDocument(paths: RuntimePaths, document: FilmDocument): void {
  const directory = filmDirectory(paths, document.sessionId)
  mkdirSync(directory, { recursive: true })
  const target = path.join(directory, 'film.json')
  const temporary = `${target}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
  try {
    writeFileSync(temporary, JSON.stringify(document, null, 2) + '\n', 'utf8')
    renameSync(temporary, target)
  } catch (cause) {
    try { if (existsSync(temporary)) unlinkSync(temporary) } catch { /* ignore */ }
    throw cause
  }
}

export function filmSummaryOf(document: FilmDocument): FilmSummary {
  const kinds: Record<string, number> = {}
  let durationMs = 0
  let sceneCount = 0
  let promptCount = 0
  for (const scene of document.scenes) {
    // Legacy code-editor scenes and intermediate Agent-state interlude cards are not part of the reel.
    if (scene.kind === 'code' || scene.kind === 'note') continue
    sceneCount += 1
    if (scene.kind === 'prompt') promptCount += 1
    kinds[scene.kind] = (kinds[scene.kind] ?? 0) + 1
    durationMs += Math.max(0, Number(scene.durationMs) || 0)
  }
  // Real rounds are exactly the real user prompts; with no prompt recorded the reel is one round.
  const iterations = Math.max(1, promptCount)
  return {
    sceneCount,
    durationMs: Math.round(durationMs),
    iterations,
    updatedAt: document.updatedAt,
    ...(document.finalizedAt ? { finalizedAt: document.finalizedAt } : {}),
    skippedStaticFrames: document.skipped.staticFrames,
    skippedStartupFrames: document.skipped.startupFrames,
    skippedStaticScenes: document.skipped.staticScenes,
    kinds
  }
}

export function filmSummary(paths: RuntimePaths, sessionId: string): FilmSummary | undefined {
  if (!SESSION_ID_RE.test(sessionId)) return undefined
  if (!existsSync(filmFilePath(paths, sessionId))) return undefined
  const document = readFilmDocument(paths, sessionId)
  return document.scenes.length > 0 || document.finalizedAt ? filmSummaryOf(document) : undefined
}

const DEFAULT_DURATION: Record<FilmSceneKind, number> = {
  prompt: 2400, code: 2800, source: 4600, texture: 3200, model: 3600, build: 4000, game: 5200, test: 2600, report: 1500, note: 2200
}

function writeArtifact(paths: RuntimePaths, sessionId: string, sceneId: string, artifact: { name: string; value: unknown }): string {
  const directory = path.join(filmDirectory(paths, sessionId), 'artifacts')
  mkdirSync(directory, { recursive: true })
  const safeName = artifact.name.replace(/[^a-z0-9_.-]/gi, '_').slice(0, 60)
  const fileName = `${sceneId}-${safeName}.json`
  const serialized = JSON.stringify(artifact.value)
  if (Buffer.byteLength(serialized) > MAX_ARTIFACT_BYTES) filmFail('FILM_ARTIFACT_TOO_LARGE', '过程回放片段数据过大，已跳过该片段。')
  writeFileSync(path.join(directory, fileName), serialized, 'utf8')
  return `artifacts/${fileName}`
}

/**
 * Append one scene. No-op scenes (same dedupe key + signature) are dropped and
 * counted; consecutive code edits merge into one scene so typing bursts stay
 * compact. Returns whether the document changed.
 */
export function appendFilmScene(paths: RuntimePaths, sessionId: string, input: FilmSceneInput): { added: boolean; scene?: FilmScene; document: FilmDocument } {
  const id = assertSessionId(sessionId)
  const document = readFilmDocument(paths, id)
  const now = new Date().toISOString()
  const at = input.at ?? now
  if (document.finalizedAt) return { added: false, document }

  if (input.dedupeKey && input.signature) {
    for (let index = document.scenes.length - 1; index >= 0; index -= 1) {
      const scene = document.scenes[index]
      if (scene.kind === input.kind && scene.dedupeKey === input.dedupeKey && scene.signature === input.signature) {
        document.skipped.staticScenes += 1
        document.updatedAt = now
        writeFilmDocument(paths, document)
        return { added: false, document }
      }
      if (input.kind === 'game' || document.scenes.length - index > 60) break
    }
  }

  const last = document.scenes.at(-1)
  if (input.kind === 'code' && last && last.kind === 'code' && last.iteration === document.iteration) {
    const windowMs = input.mergeWindowMs ?? 30_000
    const elapsed = Date.parse(at) - Date.parse(last.at)
    if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed <= windowMs) {
      const lastFiles = Array.isArray(last.data.files) ? last.data.files as Array<Record<string, unknown>> : []
      const nextFiles = Array.isArray(input.data?.files) ? input.data!.files as Array<Record<string, unknown>> : []
      const merged = [...lastFiles]
      for (const file of nextFiles) {
        const existing = merged.findIndex((row) => row.path === file.path)
        if (existing >= 0) merged[existing] = file
        else merged.push(file)
      }
      last.data = { ...last.data, ...input.data, files: merged.slice(-4) }
      last.subtitle = merged.slice(-4).map((file) => String(file.path).split('/').pop()).join(' · ')
      last.durationMs = Math.min(4200, 1800 + merged.length * 420)
      last.signature = sha256(JSON.stringify(last.data))
      document.updatedAt = now
      writeFilmDocument(paths, document)
      return { added: true, scene: structuredClone(last), document }
    }
  }

  const sceneId = `sc_${randomUUID().slice(0, 8)}`
  const isVerification = VERIFICATION_KINDS.has(input.kind) || input.verification === true
  // Rounds follow real user prompts, never an inferred loop: each prompt scene starts the next round.
  let sceneIteration = document.iteration
  if (input.kind === 'prompt') {
    const promptCount = document.scenes.filter((scene) => scene.kind === 'prompt').length
    sceneIteration = promptCount + 1
    document.iteration = sceneIteration
    document.verificationRound = false
  }
  const data: Record<string, unknown> = { ...(input.data ?? {}) }
  if (input.artifact) data.artifact = writeArtifact(paths, id, sceneId, input.artifact)
  const scene: FilmScene = {
    id: sceneId,
    at,
    iteration: sceneIteration,
    kind: input.kind,
    title: input.title,
    ...(input.subtitle ? { subtitle: input.subtitle } : {}),
    module: input.module ?? defaultModuleFor(input.kind),
    ...(input.phase ? { phase: input.phase } : {}),
    durationMs: Math.max(400, Math.round(input.durationMs ?? DEFAULT_DURATION[input.kind])),
    ...(input.dedupeKey ? { dedupeKey: input.dedupeKey } : {}),
    ...(input.signature ? { signature: input.signature } : {}),
    data
  }
  document.scenes.push(scene)
  if (document.scenes.length > MAX_SCENES) document.scenes = document.scenes.slice(-MAX_SCENES)
  if (isVerification && input.kind !== 'prompt') document.verificationRound = true
  document.updatedAt = now
  writeFilmDocument(paths, document)
  return { added: true, scene: structuredClone(scene), document }
}

function defaultModuleFor(kind: FilmSceneKind): string {
  switch (kind) {
    case 'prompt': return 'prompt'
    case 'code': return 'overview'
    case 'source': return 'source'
    case 'texture': return 'textures'
    case 'model': return 'model'
    case 'build': return 'replay'
    case 'game': return 'game'
    case 'test': return 'tests'
    case 'report': return 'reports'
    default: return 'overview'
  }
}

/** Fold skipped-frame counters into the document without creating a scene. */
export function addFilmSkipped(paths: RuntimePaths, sessionId: string, skipped: { staticFrames?: number; startupFrames?: number; idleMs?: number }): FilmDocument | undefined {
  const id = assertSessionId(sessionId)
  if (!existsSync(filmFilePath(paths, id))) return undefined
  const document = readFilmDocument(paths, id)
  if (document.finalizedAt) return document
  document.skipped.staticFrames += Math.max(0, Math.round(skipped.staticFrames ?? 0))
  document.skipped.startupFrames += Math.max(0, Math.round(skipped.startupFrames ?? 0))
  document.skipped.idleMs += Math.max(0, Math.round(skipped.idleMs ?? 0))
  document.updatedAt = new Date().toISOString()
  writeFilmDocument(paths, document)
  return document
}

export function finalizeFilmDocument(paths: RuntimePaths, sessionId: string): FilmSummary {
  const id = assertSessionId(sessionId)
  const document = readFilmDocument(paths, id)
  if (!document.finalizedAt) {
    document.finalizedAt = new Date().toISOString()
    document.updatedAt = document.finalizedAt
    writeFilmDocument(paths, document)
  }
  return filmSummaryOf(document)
}

export function loadFilmArtifact(paths: RuntimePaths, sessionId: string, name: string): unknown {
  if (!/^artifacts\/[a-z0-9_.-]+\.json$/i.test(name)) return undefined
  const file = path.join(filmDirectory(paths, sessionId), name)
  if (!existsSync(file) || !lstatSync(file).isFile()) return undefined
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return undefined }
}

/** Copy scenes for the browser, embedding referenced artifacts as `artifactData`. */
export function resolveFilmScenes(paths: RuntimePaths, sessionId: string, document: FilmDocument): FilmScene[] {
  return document.scenes.map((scene) => {
    const artifact = typeof scene.data?.artifact === 'string' ? loadFilmArtifact(paths, sessionId, scene.data.artifact) : undefined
    if (artifact === undefined) return scene
    return { ...scene, data: { ...scene.data, artifactData: artifact } }
  })
}

// ---------------------------------------------------------------------------
// Reveal timing + creation-order helpers (re-exported from creation-reveal.ts)
// ---------------------------------------------------------------------------

function paletteColor(raw: unknown): string {
  if (typeof raw === 'string') return raw
  if (raw && typeof raw === 'object' && typeof (raw as { color?: unknown }).color === 'string') return (raw as { color: string }).color
  return '#8a94a6'
}

export function buildVoxelSceneData(dsl: VoxelDsl, id?: string): Record<string, unknown> {
  const { grid, symbols } = evaluateVoxel(dsl)
  const size: [number, number, number] = [dsl.size[0], dsl.size[1], dsl.size[2]]
  const [sx, sy, sz] = size
  const order = voxelRevealOrder(grid, size)
  const limit = 12_000
  const voxels = order.slice(0, limit).map((index, revealIndex) => {
    const x = index % sx
    const z = Math.floor(index / sx) % sz
    const y = Math.floor(index / (sx * sz))
    return { x, y, z, c: Math.max(0, grid[index] - 1), o: revealIndex }
  })
  return {
    modelType: 'voxel',
    ...(id ? { id } : {}),
    size,
    // The real voxel canvas (VoxelCanvas) replays the actual workbench model in the film stage.
    voxel: dsl,
    colors: symbols.map((symbol) => paletteColor(dsl.palette[symbol])),
    voxels,
    totalVoxels: order.length,
    truncated: order.length > limit,
    durationMs: Math.round(1100 + Math.min(500, Math.log2(Math.max(2, order.length)) * 60))
  }
}

function pngDataUrl(bytes: Uint8Array): string {
  return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`
}

/** Lightweight PNG header reader (IHDR width/height) — no codec dependency. */
function readPngSize(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length < 24 || Buffer.from(bytes.subarray(0, 8)).toString('hex') !== '89504e470d0a1a0a') throw Error('not a png')
  return { width: Buffer.from(bytes.subarray(16, 20)).readUInt32BE(0), height: Buffer.from(bytes.subarray(20, 24)).readUInt32BE(0) }
}

/**
 * Compute average visible colour of an 8-bit non-interlaced PNG (RGBA / RGB)
 * using Node's built-in `zlib` inflate, so process-film has no external codec dependency.
 */
function averageDataUrlColor(dataUrl: string): string | undefined {
  try {
    const bytes = Buffer.from(dataUrl.replace(/^data:image\/png;base64,/i, ''), 'base64')
    const { width, height } = readPngSize(bytes)
    if (width < 1 || height < 1 || width > 1024 || height > 1024) return undefined
    let pos = 8
    let colorType = 6
    let bitDepth = 8
    const idat: Buffer[] = []
    while (pos + 12 <= bytes.length) {
      const len = bytes.subarray(pos, pos + 4).readUInt32BE(0)
      const type = bytes.subarray(pos + 4, pos + 8).toString('ascii')
      const data = bytes.subarray(pos + 8, pos + 8 + len)
      if (type === 'IHDR') { bitDepth = data[8]; colorType = data[9] }
      else if (type === 'IDAT') idat.push(Buffer.from(data))
      else if (type === 'IEND') break
      pos += 12 + len
    }
    if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2) || !idat.length) return undefined
    const bpp = colorType === 6 ? 4 : 3
    const raw = inflateSync(Buffer.concat(idat))
    const stride = width * bpp
    let prev = new Uint8Array(stride)
    let r = 0, g = 0, b = 0, count = 0
    for (let y = 0; y < height; y += 1) {
      const rowStart = y * (stride + 1)
      const filter = raw[rowStart]
      const row = new Uint8Array(stride)
      for (let x = 0; x < stride; x += 1) {
        const val = raw[rowStart + 1 + x]
        const a = x >= bpp ? row[x - bpp] : 0
        const bUp = prev[x] || 0
        const c = x >= bpp ? prev[x - bpp] || 0 : 0
        let recon = val
        if (filter === 1) recon = val + a
        else if (filter === 2) recon = val + bUp
        else if (filter === 3) recon = val + ((a + bUp) >> 1)
        else if (filter === 4) {
          const p = a + bUp - c
          const pa = Math.abs(p - a), pb = Math.abs(p - bUp), pc = Math.abs(p - c)
          recon = val + (pa <= pb && pa <= pc ? a : pb <= pc ? bUp : c)
        }
        row[x] = recon & 0xff
      }
      for (let x = 0; x < width; x += 1) {
        const off = x * bpp
        const alpha = bpp === 4 ? row[off + 3] : 255
        if (alpha < 32) continue
        r += row[off]; g += row[off + 1]; b += row[off + 2]; count += 1
      }
      prev = row
    }
    if (!count) return undefined
    const hex = (value: number) => Math.round(value / count).toString(16).padStart(2, '0')
    return `#${hex(r)}${hex(g)}${hex(b)}`
  } catch { return undefined }
}

export function buildNativeModelSceneData(model: Pick<ResolvedMcModel, 'id' | 'elements' | 'textures' | 'textureImages'> & Partial<ResolvedMcModel>): Record<string, unknown> {
  const elements = model.elements.map((element) => {
    let color = '#8a94a6'
    for (const face of Object.values(element.faces ?? {})) {
      const resolved = model.textures?.[face.texture] ?? face.texture
      const image = model.textureImages?.[resolved] ?? model.textureImages?.[face.texture]
      if (image) {
        const sampled = averageDataUrlColor(image)
        if (sampled) { color = sampled; break }
      }
    }
    return { from: element.from, to: element.to, color }
  }).sort((left, right) => left.from[1] - right.from[1] || left.from[0] - right.from[0] || left.from[2] - right.from[2])
  return {
    modelType: 'native',
    id: model.id,
    elements,
    elementCount: elements.length,
    // Snapshot of the real resolved model so the stage can mount the real Three.js workbench viewport.
    model: {
      ok: true,
      id: model.id,
      kind: model.kind ?? 'block',
      relativePath: model.relativePath ?? '',
      ...(model.parent ? { parent: model.parent } : {}),
      elements: model.elements,
      textures: model.textures ?? {},
      textureImages: model.textureImages ?? {},
      ...(model.display ? { display: model.display } : {}),
      revision: model.revision ?? '',
      raw: {}
    },
    durationMs: Math.round(1000 + Math.min(500, elements.length * 90))
  }
}

export function buildTextureSceneData(input: { textureId: string; image: string; revision?: string | null; history?: string[] }): Record<string, unknown> {
  let width = 16, height = 16
  try {
    const size = readPngSize(Buffer.from(input.image.replace(/^data:image\/png;base64,/i, ''), 'base64'))
    width = size.width; height = size.height
  } catch { /* keep defaults for non-PNG previews */ }
  return {
    textureId: input.textureId,
    image: input.image,
    ...(input.revision ? { revision: input.revision } : {}),
    width, height,
    history: Array.isArray(input.history) ? input.history.slice(-8) : []
  }
}

/**
 * Add one saved texture to the reel. Textures saved in the same short batch
 * share one scene and animate simultaneously instead of playing one by one;
 * identical re-saves are dropped as no-change scenes.
 */
export function appendFilmTextureItem(paths: RuntimePaths, sessionId: string, item: FilmTextureItem, options: { batchWindowMs?: number; maxBatch?: number; phase?: string } = {}): { added: boolean; skipped?: boolean; scene?: FilmScene; document: FilmDocument } {
  const id = assertSessionId(sessionId)
  const document = readFilmDocument(paths, id)
  const now = new Date().toISOString()
  if (document.finalizedAt) return { added: false, document }
  const signatureOf = (row: FilmTextureItem) => sha256(String(row.revision ?? row.image))
  const signature = signatureOf(item)
  const windowMs = options.batchWindowMs ?? 8000
  const last = document.scenes.at(-1)
  const lastAt = last ? Date.parse(last.at) : NaN
  if (last && last.kind === 'texture' && last.iteration === document.iteration && Number.isFinite(lastAt) && Date.parse(now) - lastAt <= windowMs) {
    const items = normalizeTextureItems(last.data)
    const existing = items.findIndex((row) => row.textureId === item.textureId)
    if (existing >= 0) {
      if (signatureOf(items[existing]) === signature) {
        document.skipped.staticScenes += 1
        document.updatedAt = now
        writeFilmDocument(paths, document)
        return { added: false, skipped: true, document }
      }
      const previous = items[existing]
      items[existing] = { ...item, history: [...(previous.history ?? []), previous.image].slice(-6) }
    } else {
      items.push(item)
    }
    const capped = items.slice(0, options.maxBatch ?? 12)
    last.data = { items: capped, count: capped.length }
    last.title = capped.length > 1 ? `制作贴图 · ${capped.length} 张` : `制作贴图 · ${item.textureId}`
    const names = capped.map((row) => row.textureId.split(':').pop() ?? row.textureId)
    last.subtitle = `${names.slice(0, 4).join(' · ')}${names.length > 4 ? ` 等 ${names.length} 张` : ''} · 同步制作`
    last.signature = sha256(capped.map((row) => String(row.revision ?? row.textureId)).join('|'))
    last.durationMs = 1800
    if (options.phase) last.phase = options.phase
    document.updatedAt = now
    writeFilmDocument(paths, document)
    return { added: true, scene: structuredClone(last), document }
  }
  const result = appendFilmScene(paths, id, {
    kind: 'texture',
    title: `制作贴图 · ${item.textureId}`,
    subtitle: `${item.width}×${item.height} · ${item.history.length ? `${item.history.length + 1} 个版本` : '像素绘制'}`,
    module: 'textures',
    ...(options.phase ? { phase: options.phase } : {}),
    data: { items: [item], count: 1 },
    dedupeKey: `texture:${item.textureId}`,
    signature,
    durationMs: 1800
  })
  return { added: result.added, scene: result.scene, document: result.document }
}

/** Snapshot a saved build for the film (blocks/steps/colors/textures live in an artifact file). */
export function buildBuildSceneArtifact(input: {
  buildId: string
  name?: string
  size: [number, number, number]
  blocks: Array<{ x: number; y: number; z: number; state: number }>
  steps: Array<{ index: number; op: string; count: number; first: number }>
  palette: Array<{ id: string; properties?: Record<string, string> }>
  colors: Array<[number, number, number]>
  textures?: Record<number, string>
  note?: string
}): { artifact: Record<string, unknown>; durationMs: number; blockCount: number } {
  const blockCount = input.blocks.length
  const durationMs = buildRevealDurationMs(blockCount, input.size)
  const limit = 60_000
  const step = blockCount > limit ? Math.ceil(blockCount / limit) : 1
  const blocks = step === 1 ? input.blocks : input.blocks.filter((_, index) => index % step === 0)
  return {
    durationMs,
    blockCount,
    artifact: {
      buildId: input.buildId,
      ...(input.name ? { name: input.name } : {}),
      size: input.size,
      blockCount,
      sampled: step > 1 ? step : undefined,
      blocks,
      steps: input.steps,
      palette: input.palette.map((state) => state.id),
      colors: input.colors,
      textures: input.textures ?? {},
      note: input.note ?? ''
    }
  }
}

// ---------------------------------------------------------------------------
// Code / source / test / report scene data
// ---------------------------------------------------------------------------

function languageOf(file: string): string {
  const ext = path.extname(file).toLowerCase()
  return ext === '.java' ? 'java' : ext === '.json' ? 'json' : ext === '.ts' || ext === '.mts' ? 'ts' : ext === '.js' || ext === '.mjs' ? 'js' : ext === '.md' ? 'md' : ext === '.gradle' ? 'gradle' : 'text'
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(target))
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

export function buildCodeSceneData(projectRoot: string, relativePath: string): Record<string, unknown> | undefined {
  const normalized = relativePath.replaceAll('\\', '/').replace(/^\.\//, '')
  if (!normalized || normalized.includes('..')) return undefined
  const full = path.resolve(projectRoot, normalized)
  if (!isInside(projectRoot, full) || !existsSync(full)) return undefined
  try {
    const stats = lstatSync(full)
    if (!stats.isFile() || stats.size > 512 * 1024) return undefined
    const bytes = readFileSync(full)
    const text = bytes.toString('utf8')
    const lines = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n')
    const maxLines = 64
    return {
      files: [{
        path: normalized,
        language: languageOf(normalized),
        lines: lines.slice(0, maxLines),
        lineCount: lines.length,
        truncated: lines.length > maxLines,
        revision: sha256(bytes)
      }]
    }
  } catch { return undefined }
}

export function buildSourceSceneData(input: { target: SourceSpotRef; reason?: string; change?: { id: string; title: string; current: string; desired: string; status?: string; modFiles?: string[] } }): Record<string, unknown> {
  return {
    target: input.target,
    ...(input.reason ? { reason: input.reason } : {}),
    ...(input.change ? { change: input.change } : {})
  }
}

/** Read the source excerpt for a source scene; used by the workbench film payload. */
export function resolveSourceSceneCode(projectPath: string | undefined, target: SourceSpotRef, options: { cacheRoot?: string } = {}): { code?: string; span?: { startLine: number; endLine: number }; sourceLabel?: string; unavailable?: string } {
  if (!projectPath || !existsSync(projectPath)) return { unavailable: '当前会话没有绑定工程，无法读取源码片段。' }
  try {
    if (target.kind === 'mod' && target.path) {
      const read = readModSource(projectPath, target.path, {
        mapping: sourceStatus(projectPath, { cacheRoot: options.cacheRoot }).mapping,
        ...(target.lineStart ? { lineStart: target.lineStart } : {}),
        ...(target.lineEnd ? { lineEnd: target.lineEnd } : {})
      })
      if (read.ok && read.value) return { code: read.value.code, span: read.value.span, sourceLabel: read.value.sourceLabel }
      return { unavailable: read.message || '找不到这段模组源码。' }
    }
    if (target.kind === 'vanilla' && target.className) {
      const read = readVanillaSource(projectPath, {
        className: target.className,
        ...(target.member ? { member: target.member } : {}),
        ...(target.memberKind ? { memberKind: target.memberKind } : {}),
        ...(target.occurrence ? { occurrence: target.occurrence } : {})
      }, { cacheRoot: options.cacheRoot })
      if (read.ok && read.value) return { code: read.value.code, span: read.value.span, sourceLabel: read.value.sourceLabel }
      return { unavailable: read.message || '本机源码包不可用。' }
    }
    return { unavailable: '导览站点没有可直接展开的源码片段。' }
  } catch (cause) {
    return { unavailable: cause instanceof Error ? cause.message : String(cause) }
  }
}

type ReportAssertion = { type: string; passed: boolean | null; detail?: string; code?: string }

export function summarizeTestReport(report: Record<string, unknown>): { verdict: string; scenarioId?: string; assertions: ReportAssertion[]; code?: string; reason?: string; mode?: string } {
  const verdict = report.verdict === 'PASS' || report.verdict === 'FAIL' ? report.verdict : 'INCONCLUSIVE'
  const evidence = Array.isArray(report.evidence) ? report.evidence as Array<Record<string, unknown>> : []
  const assertions: ReportAssertion[] = evidence.slice(0, 12).map((item) => {
    const assertion = item.assertion && typeof item.assertion === 'object' ? item.assertion as Record<string, unknown> : undefined
    const code = typeof item.code === 'string' ? item.code : undefined
    const passed = item.passed === true ? true : item.passed === false && code !== 'CAPABILITY_UNAVAILABLE' && code !== 'EVIDENCE_MISSING' ? false : null
    return {
      type: String(assertion?.type ?? item.type ?? 'assertion'),
      passed,
      ...(typeof item.detail === 'string' ? { detail: item.detail.slice(0, 160) } : {}),
      ...(code ? { code } : {})
    }
  })
  return {
    verdict,
    ...(typeof report.scenarioId === 'string' ? { scenarioId: report.scenarioId } : {}),
    assertions,
    ...(typeof report.code === 'string' ? { code: report.code } : {}),
    ...(typeof report.reason === 'string' ? { reason: report.reason.slice(0, 200) } : {}),
    ...(typeof report.mode === 'string' ? { mode: report.mode } : {})
  }
}

export function buildTestSceneData(report: Record<string, unknown>, reportPath?: string): Record<string, unknown> {
  const summary = summarizeTestReport(report)
  const results = Array.isArray(report.results) ? report.results as Array<Record<string, unknown>> : undefined
  if (results) {
    const rows = results.slice(0, 8).map((row) => summarizeTestReport(row))
    return {
      verdict: summary.verdict,
      batch: true,
      results: rows,
      ...(reportPath ? { reportPath } : {}),
      ...(summary.mode ? { mode: summary.mode } : {})
    }
  }
  return { ...summary, ...(reportPath ? { reportPath } : {}) }
}

export function buildReportSceneData(report: Record<string, unknown>, reportPath?: string): Record<string, unknown> {
  const summary = summarizeTestReport(report)
  const results = Array.isArray(report.results) ? report.results as Array<Record<string, unknown>> : undefined
  const rows = results ? results.slice(0, 6).map((row) => summarizeTestReport(row)) : [summary]
  return {
    verdict: summary.verdict,
    ...(summary.scenarioId ? { scenarioId: summary.scenarioId } : {}),
    ...(reportPath ? { reportPath } : {}),
    rows: rows.map((row) => ({
      verdict: row.verdict,
      scenarioId: row.scenarioId,
      assertions: row.assertions.length,
      passed: row.assertions.filter((item) => item.passed === true).length,
      failed: row.assertions.filter((item) => item.passed === false).length
    })),
    ...(summary.reason ? { reason: summary.reason } : {})
  }
}

// ---------------------------------------------------------------------------
// Game frame filtering (startup screens, static frames, idle gaps)
// ---------------------------------------------------------------------------

export const FILM_STARTUP_SCREENS = new Set([
  'TitleScreen', 'LevelLoadingScreen', 'SplashOverlay', 'ConnectScreen', 'DownloadingTerrainScreen',
  'ReceivingLevelScreen', 'WorldLoadingScreen', 'ProgressScreen', 'ReconfiguringScreen', 'ReconnectScreen'
])

export type FilmGameFrame = {
  index: number
  file?: string
  path: string
  tMs: number
  worldTick?: number
  screen?: string | null
  diff?: number
}

export type FilmGameClipFrame = {
  file: string
  path: string
  sourceIndex: number
  tMs: number
  atMs: number
  worldTick?: number
}

export type GameClipSelection = {
  frames: FilmGameClipFrame[]
  durationMs: number
  skippedStatic: number
  skippedStartup: number
  skippedIdleMs: number
  truncated: boolean
  note: string
}

/**
 * Pick the frames worth keeping for the film:
 * - startup/loading screens and frames without a world are dropped;
 * - frames whose inter-frame diff is below the static threshold are dropped;
 * - long idle gaps are compressed to a short beat instead of dead air;
 * - the result is capped to a short clip (default 6 s).
 */
export function selectGameClipFrames(input: {
  frames: FilmGameFrame[]
  mode?: string
  maxDurationMs?: number
  maxFrames?: number
  staticDiffThreshold?: number
  idleGapMs?: number
}): GameClipSelection {
  const maxDurationMs = Math.max(500, input.maxDurationMs ?? 6000)
  const maxFrames = Math.max(4, input.maxFrames ?? 90)
  const threshold = input.staticDiffThreshold ?? 0.05
  const idleGapMs = input.idleGapMs ?? 1500
  const ordered = [...input.frames].sort((left, right) => left.tMs - right.tMs || left.index - right.index)
  const kept: FilmGameClipFrame[] = []
  let skippedStatic = 0, skippedStartup = 0, skippedIdleMs = 0, truncated = false
  let previousKept: FilmGameFrame | undefined
  let lastAtMs = 0
  for (const frame of ordered) {
    if (frame.screen && FILM_STARTUP_SCREENS.has(frame.screen)) { skippedStartup += 1; continue }
    if (typeof frame.worldTick === 'number' && frame.worldTick < 0) { skippedStartup += 1; continue }
    if (previousKept && typeof frame.diff === 'number' && frame.diff <= threshold) { skippedStatic += 1; continue }
    if (kept.length >= maxFrames) { truncated = true; break }
    let atMs = 0
    if (previousKept) {
      const gap = Math.max(0, frame.tMs - previousKept.tMs)
      const capped = Math.min(gap, 220)
      if (gap > idleGapMs) skippedIdleMs += gap - capped
      atMs = lastAtMs + capped
    }
    if (kept.length > 0 && atMs >= maxDurationMs) { truncated = true; break }
    kept.push({
      file: frame.file ?? path.basename(frame.path),
      path: frame.path,
      sourceIndex: frame.index,
      tMs: frame.tMs,
      atMs,
      ...(typeof frame.worldTick === 'number' ? { worldTick: frame.worldTick } : {})
    })
    previousKept = frame
    lastAtMs = atMs
  }
  const durationMs = kept.length ? Math.min(maxDurationMs, Math.round(lastAtMs + 360)) : 0
  const parts: string[] = []
  if (skippedStartup) parts.push(`启动/加载画面 ${skippedStartup} 帧`)
  if (skippedStatic) parts.push(`静止画面 ${skippedStatic} 帧`)
  if (skippedIdleMs > 400) parts.push(`挂机空档 ${(skippedIdleMs / 1000).toFixed(1)} 秒`)
  const note = parts.length ? `已过滤：${parts.join('、')}` : '全部画面均有变化，未过滤'
  return { frames: kept, durationMs, skippedStatic, skippedStartup, skippedIdleMs, truncated, note }
}

function readJsonFile(file: string): Record<string, unknown> | undefined {
  try { return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown> } catch { return undefined }
}

/**
 * Read a `seq-*` capture directory into a film-ready game scene. Works for
 * `frames` (frames.json + metrics.json diffSeries), `ticks` and `live` captures.
 */
export function readGameCaptureSceneData(directory: string, options: { maxDurationMs?: number; maxFrames?: number } = {}): Record<string, unknown> | undefined {
  if (!directory || !existsSync(directory) || !lstatSync(directory).isDirectory()) return undefined
  const framesJson = readJsonFile(path.join(directory, 'frames.json'))
  const metricsJson = readJsonFile(path.join(directory, 'metrics.json'))
  const captureJson = readJsonFile(path.join(directory, 'capture.json'))
  const metrics = metricsJson?.metrics && typeof metricsJson.metrics === 'object' ? metricsJson.metrics as Record<string, unknown> : undefined
  const diffSeries = Array.isArray(metrics?.diffSeries) ? metrics!.diffSeries as unknown[] : undefined
  const rawFrames = Array.isArray(framesJson?.frames) ? framesJson!.frames as Array<Record<string, unknown>>
    : Array.isArray(captureJson?.frames) ? captureJson!.frames as Array<Record<string, unknown>>
      : []
  const rows: FilmGameFrame[] = []
  if (rawFrames.length > 0) {
    rawFrames.forEach((row, position) => {
      const index = typeof row.index === 'number' ? row.index : position
      const file = typeof row.file === 'string' ? row.file : typeof row.relativePath === 'string' ? path.basename(row.relativePath) : `frame-${String(index).padStart(5, '0')}.png`
      const absolute = typeof row.path === 'string' && existsSync(row.path) ? row.path : path.join(directory, file)
      const diffValue = typeof row.diff === 'number' ? row.diff : Array.isArray(diffSeries) && typeof diffSeries[index] === 'number' ? diffSeries[index] as number : undefined
      rows.push({
        index,
        file,
        path: absolute,
        tMs: typeof row.tMs === 'number' ? row.tMs : position * 100,
        ...(typeof row.worldTick === 'number' ? { worldTick: row.worldTick } : {}),
        ...(typeof row.screen === 'string' || row.screen === null ? { screen: row.screen as string | null } : {}),
        ...(diffValue !== undefined ? { diff: diffValue } : {})
      })
    })
  } else {
    // Fallback: no metadata files, list frame files in order.
    const files = readdirSync(directory).filter((name) => /^frame-\d+\.(png|jpe?g)$/i.test(name)).sort()
    files.forEach((file, position) => {
      rows.push({ index: position, file, path: path.join(directory, file), tMs: position * 100 })
    })
  }
  if (rows.length === 0) return undefined
  const mode = typeof framesJson?.mode === 'string' ? framesJson.mode : typeof captureJson?.mode === 'string' ? captureJson.mode : typeof metricsJson?.mode === 'string' ? metricsJson.mode : 'frames'
  const viewRaw = typeof captureJson?.view === 'string' ? captureJson.view : (captureJson?.capture as Record<string, unknown> | undefined)?.view
  const clip = selectGameClipFrames({ frames: rows, mode, maxDurationMs: options.maxDurationMs, maxFrames: options.maxFrames })
  return {
    directory,
    captureMode: mode,
    ...(typeof viewRaw === 'string' ? { view: viewRaw } : {}),
    totalFrames: rows.length,
    frames: clip.frames,
    durationMs: clip.durationMs,
    skipped: { static: clip.skippedStatic, startup: clip.skippedStartup, idleMs: clip.skippedIdleMs },
    truncated: clip.truncated,
    note: clip.note
  }
}

// ---------------------------------------------------------------------------
// Texture history (saved revisions + backups)
// ---------------------------------------------------------------------------

export function textureBackupRoot(paths: RuntimePaths, projectPath: string): string {
  return path.join(paths.dataRoot, 'texture-backups', sha256(path.resolve(projectPath)))
}

/** Store the previous PNG before a native texture overwrite so creation playback can show the change. */
export function recordTextureBackup(paths: RuntimePaths, projectPath: string, input: { textureId: string; relativePath?: string; previous: Buffer; createdAt?: string }): void {
  try {
    const directory = textureBackupRoot(paths, projectPath)
    mkdirSync(directory, { recursive: true })
    const id = randomUUID()
    writeFileSync(path.join(directory, `${id}.png`), input.previous, { flag: 'wx' })
    writeFileSync(path.join(directory, `${id}.json`), JSON.stringify({ textureId: input.textureId, relativePath: input.relativePath, createdAt: input.createdAt ?? new Date().toISOString() }), { flag: 'wx' })
  } catch { /* backup is best-effort and must never block a save */ }
}

export type TextureHistoryFrame = { image: string; at: string; source: 'backup' | 'current'; revision: string }

/**
 * Saved revision history for one project texture: older backups (oldest first)
 * followed by the current file. Used by the texture studio's creation playback
 * and by film texture scenes.
 */
export function nativeTextureHistory(paths: RuntimePaths, projectPath: string, texturePath: string, currentImage?: string): { ok: true; textureId: string; frames: TextureHistoryFrame[] } {
  const root = path.resolve(projectPath)
  const cleaned = texturePath.replaceAll('\\', '/').replace(/^.*textures\//, '').replace(/\.png$/i, '')
  const modId = (() => {
    try { return inspectFabricProject(root).modId || '' } catch { return '' }
  })()
  const textureId = `${modId}:${cleaned}`
  const directory = textureBackupRoot(paths, root)
  const backups: Array<{ at: string; image: string; revision: string; order: number }> = []
  if (existsSync(directory)) {
    try {
      for (const name of readdirSync(directory).filter((entry) => entry.endsWith('.json'))) {
        const meta = readJsonFile(path.join(directory, name))
        if (!meta) continue
        if (meta.textureId !== textureId && meta.relativePath !== texturePath) continue
        const pngPath = path.join(directory, name.replace(/\.json$/, '.png'))
        if (!existsSync(pngPath)) continue
        try {
          const bytes = readFileSync(pngPath)
          backups.push({ at: typeof meta.createdAt === 'string' ? meta.createdAt : '', image: pngDataUrl(bytes), revision: sha256(bytes), order: statSync(pngPath).mtimeMs })
        } catch { /* skip unreadable backup */ }
      }
    } catch { /* ignore unreadable backup dir */ }
  }
  backups.sort((left, right) => left.at.localeCompare(right.at) || left.order - right.order)
  const frames: TextureHistoryFrame[] = backups.map((item) => ({ image: item.image, at: item.at, source: 'backup' as const, revision: item.revision }))
  if (currentImage) {
    const revision = sha256(Buffer.from(currentImage.replace(/^data:image\/png;base64,/i, ''), 'base64'))
    if (frames.at(-1)?.revision !== revision) frames.push({ image: currentImage, at: new Date().toISOString(), source: 'current', revision })
  }
  // Keep at most 12 frames: evenly sample older backups while always keeping the current one.
  const capped = frames.length > 12
    ? [...frames.slice(0, 4), ...frames.slice(-8)]
    : frames
  return { ok: true, textureId, frames: capped }
}
