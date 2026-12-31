import { builtinParent } from './native-builtins.ts'
import { createHash } from 'node:crypto'
/**
 * Read saved build specs/structures for the process reel without importing the
 * PNG preview renderer (`build-preview.ts` pulls `texture-png`/`fast-png`, which
 * offline bench bundles intentionally exclude).
 */
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { readStructureNbt } from './structure-nbt.ts'
import type { BlockState } from './build-spec.ts'

export interface FilmReplayBuild {
  buildId: string
  size: [number, number, number]
  blockCount: number
  palette: BlockState[]
  blocks: Array<{ x: number; y: number; z: number; state: number }>
  ops?: Array<Record<string, unknown>>
  symbols?: Record<string, string>
  steps: Array<{ index: number; op: string; count: number; first: number }>
  note?: string
}

const SAFE_BUILD_ID = /^[a-z0-9_]{1,64}$/
const MAX_REPLAY_BLOCKS = 60_000

function buildDir(root: string, buildId: string): string {
  if (!SAFE_BUILD_ID.test(buildId)) throw new Error(`invalid buildId: ${buildId}`)
  const dir = path.resolve(root, '.modcrafting', 'builds', buildId)
  if (!dir.startsWith(path.resolve(root) + path.sep)) throw new Error('build path escapes project')
  return dir
}

export function readFilmBuildReplay(projectRoot: string, buildId: string): FilmReplayBuild {
  const dir = buildDir(projectRoot, buildId)
  const structurePath = path.join(dir, 'structure.nbt')
  if (!existsSync(structurePath) || !lstatSync(structurePath).isFile()) throw new Error(`missing structure.nbt for ${buildId}`)
  const structure = readStructureNbt(readFileSync(structurePath))
  if (structure.blocks.length > MAX_REPLAY_BLOCKS) throw new Error('build too large for replay')
  let order: Array<[number, number, number]> = []
  let steps: Array<{ index: number; op: string; count: number; first: number }> = []
  const revealPath = path.join(dir, 'reveal.json')
  if (existsSync(revealPath)) {
    try {
      const parsed = JSON.parse(readFileSync(revealPath, 'utf8')) as { order?: Array<[number, number, number]> }
      if (Array.isArray(parsed.order)) order = parsed.order
      const rev = JSON.parse(readFileSync(revealPath, 'utf8')) as { steps?: Array<{ index: number; op: string; count: number; first: number }> }
      if (Array.isArray(rev.steps)) steps = rev.steps.filter((s) => s.count > 0)
    } catch { /* ignore malformed sidecar */ }
  }
  const blocks = [...structure.blocks]
  if (order.length) {
    const rank = new Map<string, number>()
    order.forEach((pos, index) => rank.set(`${pos[0]},${pos[1]},${pos[2]}`, index))
    blocks.sort((a, b) => (rank.get(`${a.pos[0]},${a.pos[1]},${a.pos[2]}`) ?? Number.MAX_SAFE_INTEGER) - (rank.get(`${b.pos[0]},${b.pos[1]},${b.pos[2]}`) ?? Number.MAX_SAFE_INTEGER))
  } else {
    blocks.sort((a, b) => a.pos[1] - b.pos[1] || a.pos[2] - b.pos[2] || a.pos[0] - b.pos[0])
  }
  let ops: Array<Record<string, unknown>> | undefined
  let symbols: Record<string, string> | undefined
  const specPath = path.join(dir, 'spec.json')
  if (existsSync(specPath)) {
    try {
      const spec = JSON.parse(readFileSync(specPath, 'utf8')) as { ops?: Array<Record<string, unknown>>; palette?: Record<string, string> }
      if (Array.isArray(spec.ops)) ops = spec.ops
      if (spec.palette && typeof spec.palette === 'object') symbols = spec.palette
    } catch { /* spec optional */ }
  }
  return {
    buildId,
    size: structure.size,
    blockCount: blocks.length,
    palette: structure.palette,
    steps,
    blocks: blocks.map((b) => ({ x: b.pos[0], y: b.pos[1], z: b.pos[2], state: b.state })),
    ...(ops ? { ops } : {}),
    ...(symbols ? { symbols } : {}),
    note: `${structure.blocks.length} 块 · 回放入片`
  }
}

export function listFilmBuildIds(projectRoot: string): string[] {
  const root = path.resolve(projectRoot, '.modcrafting', 'builds')
  if (!existsSync(root)) return []
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && SAFE_BUILD_ID.test(entry.name))
    .map((entry) => entry.name)
    .sort()
}

function safeRelPath(value: string): string {
  const norm = value.replace(/\\/g, '/').replace(/^\/+/, '')
  if (!norm || norm.split('/').some((seg) => !seg || seg === '..')) throw new Error(`unsafe model path: ${value}`)
  return norm
}

function resolveTextureVar(value: string, textures: Record<string, string>, depth = 0): string {
  if (!value || !value.startsWith('#') || depth > 10) return value
  const next = textures[value.slice(1)]
  if (typeof next !== 'string' || next === value) return value
  return resolveTextureVar(next, textures, depth + 1)
}

/** Zero-dependency native model resolver for process-film snapshots (project resources only, no PNG decode). */
export function resolveFilmNativeModel(projectRoot: string, modelId: string): {
  ok: true
  id: string
  kind: 'block' | 'item'
  relativePath: string
  parent?: string
  elements: Array<{ from: number[]; to: number[]; faces: Record<string, { texture: string } & Record<string, unknown>> }>
  textures: Record<string, string>
  textureImages: Record<string, string>
  display?: Record<string, unknown>
  revision: string
} {
  const root = path.resolve(projectRoot)
  const [rawNs, rawRel] = modelId.includes(':') ? modelId.split(':', 2) : ['', modelId]
  let modId = rawNs
  if (!modId) {
    try {
      const candidates = readdirSync(path.join(root, 'src', 'main', 'resources', 'assets'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
      modId = candidates[0] || 'minecraft'
    } catch { modId = 'minecraft' }
  }
  const rel = safeRelPath(rawRel.replace(/\.json$/i, ''))
  const kind: 'block' | 'item' = rel.startsWith('item/') ? 'item' : 'block'
  const file = path.join(root, 'src', 'main', 'resources', 'assets', modId, 'models', `${rel}.json`)
  if (!existsSync(file)) throw new Error(`missing model: ${rel}`)
  const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  const textures: Record<string, string> = {}
  let elements: Array<{ from: number[]; to: number[]; faces: Record<string, { texture: string }> }> | undefined
  let display: Record<string, unknown> | undefined
  const chain: Array<Record<string, unknown>> = []
  let current: Record<string, unknown> | undefined = raw
  const visited = new Set<string>()
  while (current && chain.length < 10) {
    chain.push(current)
    const parentRef = typeof current.parent === 'string' ? current.parent : undefined
    if (!parentRef || visited.has(parentRef)) break
    visited.add(parentRef)
    const builtin = builtinParent(parentRef)
    if (builtin) { current = builtin as Record<string, unknown>; continue }
    const [pNs, pRel] = parentRef.includes(':') ? parentRef.split(':', 2) : ['minecraft', parentRef]
    const pFile = path.join(root, 'src', 'main', 'resources', 'assets', safeRelPath(pNs), 'models', `${safeRelPath(pRel)}.json`)
    if (!existsSync(pFile)) break
    try { current = JSON.parse(readFileSync(pFile, 'utf8')) as Record<string, unknown> } catch { break }
  }
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const node = chain[i]
    if (node.textures && typeof node.textures === 'object') Object.assign(textures, node.textures as Record<string, string>)
    if (Array.isArray(node.elements)) elements = node.elements as typeof elements
    if (node.display && typeof node.display === 'object') display = { ...(display || {}), ...(node.display as Record<string, unknown>) }
  }
  const resolvedTextures: Record<string, string> = {}
  for (const [k, v] of Object.entries(textures)) resolvedTextures[k] = resolveTextureVar(String(v), textures)
  const resolvedElements = (elements || []).map((el) => {
    const faces: Record<string, { texture: string } & Record<string, unknown>> = {}
    for (const [fk, face] of Object.entries(el.faces || {})) faces[fk] = { ...face, texture: resolveTextureVar(String(face.texture || ''), resolvedTextures) }
    return { ...el, faces }
  })
  const textureImages: Record<string, string> = {}
  const needed = new Set<string>(Object.values(resolvedTextures))
  for (const el of resolvedElements) for (const face of Object.values(el.faces)) needed.add(face.texture)
  for (const texId of needed) {
    if (!texId || texId.startsWith('#')) continue
    const [tNs, tRel] = texId.includes(':') ? texId.split(':', 2) : [modId, texId]
    const cleanRel = tRel.replace(/^textures\//, '').replace(/\.png$/i, '')
    const texFile = path.join(root, 'src', 'main', 'resources', 'assets', safeRelPath(tNs), 'textures', `${safeRelPath(cleanRel)}.png`)
    if (existsSync(texFile)) textureImages[texId] = `data:image/png;base64,${readFileSync(texFile).toString('base64')}`
  }
  return {
    ok: true,
    id: `${modId}:${rel}`,
    kind,
    relativePath: `assets/${modId}/models/${rel}.json`,
    ...(typeof raw.parent === 'string' ? { parent: raw.parent } : {}),
    elements: resolvedElements,
    textures: resolvedTextures,
    textureImages,
    ...(display ? { display } : {}),
    revision: sha256Simple(readFileSync(file))
  }
}

function sha256Simple(buf: Buffer): string {
  // Local crypto import kept at top level via dynamic-free module import below.
  return createHash('sha256').update(buf).digest('hex').slice(0, 16)
}
