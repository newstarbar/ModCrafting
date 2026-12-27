import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { inspectFabricProject, resolveKnowledgeIndex } from './node.ts'
import { decodePng, encodePng, pngDataUrl } from './texture-png.ts'
import { scanModProject, type TextureCategory } from './project-index.ts'
import type { RuntimePaths } from './contracts.ts'

function sha256(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function atomicWriteBuffer(file: string, content: Buffer | string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, content)
  renameSync(tmp, file)
}

function assertSafeRelPath(rel: string): string {
  const normalized = rel.replaceAll('\\', '/').replace(/^\/+/, '')
  if (!normalized || normalized.includes('..') || !/^[a-z0-9_./-]+$/i.test(normalized)) {
    throw Object.assign(new Error(`非法的资源相对路径：${rel}`), { code: 'INVALID_ARGUMENT' })
  }
  return normalized
}

function projectModInfo(projectPath: string) {
  const project = inspectFabricProject(path.resolve(projectPath))
  if (!project.modId) throw Object.assign(new Error('无法识别模组 modId，请先确认工程元数据有效。'), { code: 'PROJECT_UNAVAILABLE' })
  const resourcesRoot = path.join(project.path, 'src', 'main', 'resources')
  return { project, modId: project.modId, resourcesRoot }
}

// ---------------------------------------------------------------------------
// 1. Unified Native Texture Manager (item / block / entity / gui / particle)
// ---------------------------------------------------------------------------

export interface NativeTextureEntry {
  category: TextureCategory
  name: string
  textureId: string
  relativePath: string
  width: number
  height: number
  sizeBytes: number
  revision: string
  thumbnail?: string
}

export function listNativeTextures(projectPath: string): { ok: true; modId: string; textures: NativeTextureEntry[] } {
  const { project, modId, resourcesRoot } = projectModInfo(projectPath)
  const assetRoot = path.join(resourcesRoot, 'assets', modId)
  const texRoot = path.join(assetRoot, 'textures')
  const entries: NativeTextureEntry[] = []
  const pushFile = (full: string, category: TextureCategory, name: string) => {
    const bytes = readFileSync(full)
    let width = 16, height = 16
    try { const decoded = decodePng(bytes); width = decoded.width; height = decoded.height } catch { /* fallback */ }
    entries.push({
      category,
      name,
      textureId: `${modId}:${name}`,
      relativePath: path.relative(project.path, full).replaceAll('\\', '/'),
      width,
      height,
      sizeBytes: bytes.length,
      revision: sha256(bytes),
      ...(bytes.length <= 160 * 1024 ? { thumbnail: pngDataUrl(bytes) } : {})
    })
  }
  const walk = (dir: string) => {
    if (!existsSync(dir)) return
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, item.name)
      if (item.isDirectory()) { walk(full); continue }
      if (!item.isFile() || !item.name.endsWith('.png')) continue
      const under = path.relative(texRoot, full).replaceAll('\\', '/')
      const first = under.split('/')[0]?.toLowerCase()
      const category: TextureCategory =
        first === 'item' ? 'item'
          : first === 'block' ? 'block'
          : first === 'entity' ? 'entity'
          : first === 'gui' ? 'gui'
          : first === 'particle' ? 'particle'
          : 'other'
      pushFile(full, category, under.slice(0, -4))
    }
  }
  walk(texRoot)
  const iconFull = path.join(assetRoot, 'icon.png')
  if (existsSync(iconFull)) pushFile(iconFull, 'other', 'icon')
  entries.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
  return { ok: true, modId, textures: entries }
}

function resolveTextureDiskPath(resourcesRoot: string, modId: string, texturePath: string): { cleaned: string; full: string } {
  const cleaned = assertSafeRelPath(texturePath.replace(/^.*textures\//, '').replace(/\.png$/i, ''))
  if (cleaned === 'icon') {
    return { cleaned, full: path.join(resourcesRoot, 'assets', modId, 'icon.png') }
  }
  return { cleaned, full: path.join(resourcesRoot, 'assets', modId, 'textures', `${cleaned}.png`) }
}

export function readNativeTexture(projectPath: string, texturePath: string) {
  const { project, modId, resourcesRoot } = projectModInfo(projectPath)
  const { cleaned, full } = resolveTextureDiskPath(resourcesRoot, modId, texturePath)
  if (!existsSync(full)) {
    return { ok: true, exists: false, textureId: `${modId}:${cleaned}`, relativePath: path.relative(project.path, full).replaceAll('\\', '/'), revision: null }
  }
  const bytes = readFileSync(full)
  const decoded = decodePng(bytes)
  return {
    ok: true,
    exists: true,
    textureId: `${modId}:${cleaned}`,
    relativePath: path.relative(project.path, full).replaceAll('\\', '/'),
    width: decoded.width,
    height: decoded.height,
    pixelsBase64: Buffer.from(decoded.data).toString('base64'),
    image: pngDataUrl(bytes),
    revision: sha256(bytes)
  }
}

export function saveNativeTexture(input: {
  projectPath: string
  texturePath: string
  width: number
  height: number
  pixelsBase64?: string
  pngBase64?: string
  expectedRevision?: string | null
}) {
  const { project, modId, resourcesRoot } = projectModInfo(input.projectPath)
  const { cleaned, full } = resolveTextureDiskPath(resourcesRoot, modId, input.texturePath)
  const currentRev = existsSync(full) ? sha256(readFileSync(full)) : null
  if (input.expectedRevision !== undefined && input.expectedRevision !== currentRev) {
    throw Object.assign(new Error('贴图已被外部修改，请先重新读取最新 revision 后保存。'), { code: 'TEXTURE_CONFLICT', currentRevision: currentRev })
  }
  let pngBytes: Buffer
  let width = input.width
  let height = input.height
  if (input.pngBase64) {
    const raw = input.pngBase64.replace(/^data:image\/png;base64,/, '')
    pngBytes = Buffer.from(raw, 'base64')
    const decoded = decodePng(pngBytes)
    width = decoded.width
    height = decoded.height
  } else if (input.pixelsBase64) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 512 || height > 512) {
      throw Object.assign(new Error('贴图宽高必须在 1–512 像素之间。'), { code: 'INVALID_ARGUMENT' })
    }
    const rgba = Uint8ClampedArray.from(Buffer.from(input.pixelsBase64, 'base64'))
    if (rgba.length !== width * height * 4) {
      throw Object.assign(new Error(`RGBA 像素长度不匹配：期望 ${width * height * 4}，实得 ${rgba.length}`), { code: 'INVALID_ARGUMENT' })
    }
    pngBytes = Buffer.from(encodePng({ width, height, data: rgba }))
  } else {
    throw Object.assign(new Error('保存贴图需要提供 pixelsBase64 或 pngBase64。'), { code: 'INVALID_ARGUMENT' })
  }
  atomicWriteBuffer(full, pngBytes)
  const revision = sha256(pngBytes)
  return {
    ok: true,
    saved: true,
    textureId: `${modId}:${cleaned}`,
    relativePath: path.relative(project.path, full).replaceAll('\\', '/'),
    width,
    height,
    image: pngDataUrl(pngBytes),
    revision
  }
}

// ---------------------------------------------------------------------------
// 2. Native Minecraft 3D Model & Blockstate Resolver (for live Three.js viewer)
// ---------------------------------------------------------------------------

export interface McModelElement {
  from: [number, number, number]
  to: [number, number, number]
  rotation?: { origin: [number, number, number]; axis: 'x' | 'y' | 'z'; angle: number; rescale?: boolean }
  faces: Record<string, { uv?: [number, number, number, number]; texture: string; rotation?: number; tintindex?: number }>
}

export interface ResolvedMcModel {
  ok: true
  id: string
  kind: 'block' | 'item'
  relativePath: string
  parent?: string
  elements: McModelElement[]
  textures: Record<string, string>
  textureImages: Record<string, string>
  display?: Record<string, { rotation?: [number, number, number]; translation?: [number, number, number]; scale?: [number, number, number] }>
  revision: string
  raw: Record<string, unknown>
}

const BUILTIN_CUBE_ELEMENTS: McModelElement[] = [{
  from: [0, 0, 0],
  to: [16, 16, 16],
  faces: {
    down: { uv: [0, 0, 16, 16], texture: '#down' },
    up: { uv: [0, 0, 16, 16], texture: '#up' },
    north: { uv: [0, 0, 16, 16], texture: '#north' },
    south: { uv: [0, 0, 16, 16], texture: '#south' },
    west: { uv: [0, 0, 16, 16], texture: '#west' },
    east: { uv: [0, 0, 16, 16], texture: '#east' }
  }
}]

function builtinParent(parentId: string): { parent?: string; textures?: Record<string, string>; elements?: McModelElement[] } | undefined {
  const clean = parentId.replace(/^minecraft:/, '')
  if (clean === 'block/cube') return { elements: BUILTIN_CUBE_ELEMENTS }
  if (clean === 'block/cube_all') {
    return { parent: 'minecraft:block/cube', textures: { down: '#all', up: '#all', north: '#all', south: '#all', west: '#all', east: '#all' } }
  }
  if (clean === 'block/cube_column' || clean === 'block/cube_column_horizontal') {
    return { parent: 'minecraft:block/cube', textures: { down: '#end', up: '#end', north: '#side', south: '#side', west: '#side', east: '#side' } }
  }
  if (clean === 'block/cube_bottom_top') {
    return { parent: 'minecraft:block/cube', textures: { down: '#bottom', up: '#top', north: '#side', south: '#side', west: '#side', east: '#side' } }
  }
  if (clean === 'block/cube_top') {
    return { parent: 'minecraft:block/cube', textures: { down: '#side', up: '#top', north: '#side', south: '#side', west: '#side', east: '#side' } }
  }
  if (clean === 'block/orientable') {
    return { parent: 'minecraft:block/cube', textures: { down: '#top', up: '#top', north: '#front', south: '#side', west: '#side', east: '#side' } }
  }
  if (clean === 'block/slab') {
    return {
      textures: { down: '#bottom', up: '#top', north: '#side', south: '#side', west: '#side', east: '#side' },
      elements: [{ ...BUILTIN_CUBE_ELEMENTS[0], from: [0, 0, 0], to: [16, 8, 16] }]
    }
  }
  if (clean === 'block/slab_top') {
    return {
      textures: { down: '#bottom', up: '#top', north: '#side', south: '#side', west: '#side', east: '#side' },
      elements: [{ ...BUILTIN_CUBE_ELEMENTS[0], from: [0, 8, 0], to: [16, 16, 16] }]
    }
  }
  if (clean === 'block/carpet') {
    return {
      textures: { down: '#wool', up: '#wool', north: '#wool', south: '#wool', west: '#wool', east: '#wool' },
      elements: [{ ...BUILTIN_CUBE_ELEMENTS[0], from: [0, 0, 0], to: [16, 1, 16] }]
    }
  }
  if (clean === 'block/stairs') {
    return {
      textures: { down: '#bottom', up: '#top', north: '#side', south: '#side', west: '#side', east: '#side' },
      elements: [
        { ...BUILTIN_CUBE_ELEMENTS[0], from: [0, 0, 0], to: [16, 8, 16] },
        { ...BUILTIN_CUBE_ELEMENTS[0], from: [8, 8, 0], to: [16, 16, 16] }
      ]
    }
  }
  if (clean === 'block/fence_post') {
    return {
      textures: { down: '#texture', up: '#texture', north: '#texture', south: '#texture', west: '#texture', east: '#texture' },
      elements: [{ ...BUILTIN_CUBE_ELEMENTS[0], from: [6, 0, 6], to: [10, 16, 10] }]
    }
  }
  if (clean === 'block/wall_post') {
    return {
      textures: { down: '#wall', up: '#wall', north: '#wall', south: '#wall', west: '#wall', east: '#wall' },
      elements: [{ ...BUILTIN_CUBE_ELEMENTS[0], from: [4, 0, 4], to: [12, 16, 12] }]
    }
  }
  if (clean === 'block/button') {
    return {
      textures: { down: '#texture', up: '#texture', north: '#texture', south: '#texture', west: '#texture', east: '#texture' },
      elements: [{ ...BUILTIN_CUBE_ELEMENTS[0], from: [5, 0, 6], to: [11, 2, 10] }]
    }
  }
  if (clean === 'block/pressure_plate_up') {
    return {
      textures: { down: '#texture', up: '#texture', north: '#texture', south: '#texture', west: '#texture', east: '#texture' },
      elements: [{ ...BUILTIN_CUBE_ELEMENTS[0], from: [1, 0, 1], to: [15, 1, 15] }]
    }
  }
  if (clean === 'block/cross' || clean === 'block/tinted_cross') {
    return {
      elements: [
        { from: [0.8, 0, 8], to: [15.2, 16, 8], rotation: { origin: [8, 8, 8], axis: 'y', angle: 45, rescale: true }, faces: { north: { uv: [0, 0, 16, 16], texture: '#cross' }, south: { uv: [0, 0, 16, 16], texture: '#cross' } } },
        { from: [8, 0, 0.8], to: [8, 16, 15.2], rotation: { origin: [8, 8, 8], axis: 'y', angle: 45, rescale: true }, faces: { west: { uv: [0, 0, 16, 16], texture: '#cross' }, east: { uv: [0, 0, 16, 16], texture: '#cross' } } }
      ]
    }
  }
  if (clean === 'item/generated' || clean === 'item/handheld') {
    return {
      elements: [{
        from: [0, 0, 7.5],
        to: [16, 16, 8.5],
        faces: {
          north: { uv: [0, 0, 16, 16], texture: '#layer0' },
          south: { uv: [0, 0, 16, 16], texture: '#layer0' }
        }
      }]
    }
  }
  return undefined
}

function resolveTextureVar(ref: string, map: Record<string, string>, depth = 0): string {
  if (!ref.startsWith('#') || depth > 8) return ref
  const next = map[ref.slice(1)]
  return next ? resolveTextureVar(next, map, depth + 1) : ref
}

function assertSafeNamespace(ns: string): string {
  if (!/^[a-z0-9_.-]{1,64}$/.test(ns)) {
    throw Object.assign(new Error(`非法资源命名空间：${ns}`), { code: 'INVALID_ASSET_PATH' })
  }
  return ns
}

function loadTexturePngForModel(resourcesRoot: string, paths: RuntimePaths | undefined, mcVersion: string | undefined, texId: string): string | undefined {
  const [rawNs, rawRel] = texId.includes(':') ? texId.split(':', 2) : ['minecraft', texId]
  let ns: string
  let rel: string
  try {
    ns = assertSafeNamespace(rawNs)
    rel = assertSafeRelPath(rawRel)
  } catch {
    return undefined
  }
  const localFile = path.join(resourcesRoot, 'assets', ns, 'textures', `${rel}.png`)
  if (existsSync(localFile)) {
    try { return pngDataUrl(readFileSync(localFile)) } catch { /* fall through */ }
  }
  if (paths && ns === 'minecraft') {
    const cacheDirs = [
      mcVersion ? path.join(paths.assetsRoot, 'minecraft-textures', mcVersion, 'assets', 'minecraft', 'textures', `${rel}.png`) : '',
      path.join(paths.assetsRoot, 'minecraft-textures', '1.21.4', 'assets', 'minecraft', 'textures', `${rel}.png`),
      mcVersion ? path.join(paths.assetsRoot, 'client-textures', mcVersion, 'assets', 'minecraft', 'textures', `${rel}.png`) : '',
      path.join(paths.assetsRoot, 'client-textures', '1.21.4', 'assets', 'minecraft', 'textures', `${rel}.png`)
    ].filter(Boolean)
    for (const candidate of cacheDirs) {
      if (existsSync(candidate)) {
        try { return pngDataUrl(readFileSync(candidate)) } catch { /* ignore */ }
      }
    }
  }
  return undefined
}

export function listNativeModels(projectPath: string) {
  const { project, modId, resourcesRoot } = projectModInfo(projectPath)
  const models: Array<{ id: string; kind: 'block' | 'item'; name: string; relativePath: string; parent?: string }> = []
  const blockstates: Array<{ id: string; name: string; relativePath: string; variants: string[] }> = []

  for (const kind of ['block', 'item'] as const) {
    const dir = path.join(resourcesRoot, 'assets', modId, 'models', kind)
    if (!existsSync(dir)) continue
    const walk = (cur: string) => {
      for (const item of readdirSync(cur, { withFileTypes: true })) {
        const full = path.join(cur, item.name)
        if (item.isDirectory()) { walk(full); continue }
        if (!item.name.endsWith('.json')) continue
        const name = path.relative(dir, full).replaceAll('\\', '/').slice(0, -5)
        let parent: string | undefined
        try { parent = (JSON.parse(readFileSync(full, 'utf8')) as { parent?: string }).parent } catch { /* ignore */ }
        models.push({ id: `${modId}:${kind}/${name}`, kind, name, relativePath: path.relative(project.path, full).replaceAll('\\', '/'), ...(parent ? { parent } : {}) })
      }
    }
    walk(dir)
  }

  const bsDir = path.join(resourcesRoot, 'assets', modId, 'blockstates')
  if (existsSync(bsDir)) {
    for (const item of readdirSync(bsDir, { withFileTypes: true })) {
      if (!item.isFile() || !item.name.endsWith('.json')) continue
      const full = path.join(bsDir, item.name)
      const name = item.name.slice(0, -5)
      let variants: string[] = []
      try {
        const parsed = JSON.parse(readFileSync(full, 'utf8')) as { variants?: Record<string, unknown> }
        if (parsed.variants) variants = Object.keys(parsed.variants)
      } catch { /* ignore */ }
      blockstates.push({ id: `${modId}:${name}`, name, relativePath: path.relative(project.path, full).replaceAll('\\', '/'), variants })
    }
  }
  return { ok: true, modId, models, blockstates }
}

export function resolveNativeModel(projectPath: string, modelId: string, paths?: RuntimePaths): ResolvedMcModel {
  const { project, modId, resourcesRoot } = projectModInfo(projectPath)
  const stripped = modelId.includes(':') ? modelId.split(':', 2)[1] : modelId
  const normalized = assertSafeRelPath(stripped.replace(/\.json$/i, ''))
  const kind: 'block' | 'item' = normalized.startsWith('item/') ? 'item' : 'block'
  const file = path.join(resourcesRoot, 'assets', modId, 'models', `${normalized}.json`)
  if (!existsSync(file)) {
    throw Object.assign(new Error(`找不到模型文件：assets/${modId}/models/${normalized}.json`), { code: 'MODEL_NOT_FOUND' })
  }
  const rawText = readFileSync(file, 'utf8')
  const raw = JSON.parse(rawText) as Record<string, unknown>

  // Walk parent inheritance chain (child overrides parent textures; first defined elements win)
  const textures: Record<string, string> = {}
  let elements: McModelElement[] | undefined
  let display: ResolvedMcModel['display']

  const chain: Array<Record<string, unknown>> = []
  let current: Record<string, unknown> | undefined = raw
  const visited = new Set<string>()
  while (current && chain.length < 10) {
    chain.push(current)
    const parentRef = typeof current.parent === 'string' ? current.parent : undefined
    if (!parentRef || visited.has(parentRef)) break
    visited.add(parentRef)
    const builtin = builtinParent(parentRef)
    if (builtin) {
      current = builtin as Record<string, unknown>
      continue
    }
    const [rawPNs, rawPRel] = parentRef.includes(':') ? parentRef.split(':', 2) : ['minecraft', parentRef]
    let pNs: string
    let pRel: string
    try {
      pNs = assertSafeNamespace(rawPNs)
      pRel = assertSafeRelPath(rawPRel)
    } catch { break }
    const pFile = path.join(resourcesRoot, 'assets', pNs, 'models', `${pRel}.json`)
    if (existsSync(pFile)) {
      try { current = JSON.parse(readFileSync(pFile, 'utf8')) as Record<string, unknown>; continue } catch { break }
    }
    break
  }

  for (let idx = chain.length - 1; idx >= 0; idx -= 1) {
    const node = chain[idx]
    if (node.textures && typeof node.textures === 'object') {
      Object.assign(textures, node.textures as Record<string, string>)
    }
    if (Array.isArray(node.elements)) {
      elements = node.elements as McModelElement[]
    }
    if (node.display && typeof node.display === 'object') {
      display = { ...(display ?? {}), ...(node.display as ResolvedMcModel['display']) }
    }
  }

  const resolvedTextures: Record<string, string> = {}
  for (const [key, val] of Object.entries(textures)) {
    resolvedTextures[key] = resolveTextureVar(val, textures)
  }

  const resolvedElements: McModelElement[] = (elements ?? []).map((el) => {
    const faces: McModelElement['faces'] = {}
    for (const [faceKey, face] of Object.entries(el.faces ?? {})) {
      faces[faceKey] = { ...face, texture: resolveTextureVar(face.texture, resolvedTextures) }
    }
    return { ...el, faces }
  })

  const textureImages: Record<string, string> = {}
  const needed = new Set<string>(Object.values(resolvedTextures))
  for (const el of resolvedElements) {
    for (const face of Object.values(el.faces)) needed.add(face.texture)
  }
  for (const texId of needed) {
    if (!texId || texId.startsWith('#')) continue
    const dataUrl = loadTexturePngForModel(resourcesRoot, paths, project.minecraftVersion, texId)
    if (dataUrl) textureImages[texId] = dataUrl
  }

  return {
    ok: true,
    id: `${modId}:${normalized}`,
    kind,
    relativePath: path.relative(project.path, file).replaceAll('\\', '/'),
    ...(typeof raw.parent === 'string' ? { parent: raw.parent } : {}),
    elements: resolvedElements,
    textures: resolvedTextures,
    textureImages,
    ...(display ? { display } : {}),
    revision: sha256(rawText),
    raw
  }
}

export function saveNativeModelJson(input: {
  projectPath: string
  modelId: string
  json: Record<string, unknown>
  expectedRevision?: string | null
}) {
  const { project, modId, resourcesRoot } = projectModInfo(input.projectPath)
  const stripped = input.modelId.includes(':') ? input.modelId.split(':', 2)[1] : input.modelId
  const normalized = assertSafeRelPath(stripped.replace(/\.json$/i, ''))
  const file = path.join(resourcesRoot, 'assets', modId, 'models', `${normalized}.json`)
  const currentRev = existsSync(file) ? sha256(readFileSync(file, 'utf8')) : null
  if (input.expectedRevision !== undefined && input.expectedRevision !== currentRev) {
    throw Object.assign(new Error('模型 JSON 已被外部修改，请刷新后重试。'), { code: 'MODEL_CONFLICT', currentRevision: currentRev })
  }
  const text = JSON.stringify(input.json, null, 2) + '\n'
  atomicWriteBuffer(file, text)
  return { ok: true, saved: true, id: `${modId}:${normalized}`, relativePath: path.relative(project.path, file).replaceAll('\\', '/'), revision: sha256(text) }
}

export function readBlockstateJson(projectPath: string, name: string) {
  const { project, modId, resourcesRoot } = projectModInfo(projectPath)
  const clean = assertSafeRelPath(name.replace(/\.json$/i, ''))
  const file = path.join(resourcesRoot, 'assets', modId, 'blockstates', `${clean}.json`)
  if (!existsSync(file)) throw Object.assign(new Error(`找不到 blockstate：${clean}`), { code: 'BLOCKSTATE_NOT_FOUND' })
  const text = readFileSync(file, 'utf8')
  return { ok: true, id: `${modId}:${clean}`, relativePath: path.relative(project.path, file).replaceAll('\\', '/'), data: JSON.parse(text), revision: sha256(text) }
}

// ---------------------------------------------------------------------------
// 3. Native Lang Table Manager (zh_cn / en_us + automatic missing key hints)
// ---------------------------------------------------------------------------

export function readNativeLang(projectPath: string) {
  const { modId, resourcesRoot } = projectModInfo(projectPath)
  const zhFile = path.join(resourcesRoot, 'assets', modId, 'lang', 'zh_cn.json')
  const enFile = path.join(resourcesRoot, 'assets', modId, 'lang', 'en_us.json')
  const readObj = (file: string): { entries: Record<string, string>; revision: string | null } => {
    if (!existsSync(file)) return { entries: {}, revision: null }
    const text = readFileSync(file, 'utf8')
    const parsed = JSON.parse(text) as Record<string, unknown>
    const entries = Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === 'string')) as Record<string, string>
    return { entries, revision: sha256(text) }
  }
  const zh = readObj(zhFile)
  const en = readObj(enFile)
  const scanned = scanModProject(projectPath)
  const allKeys = [...new Set([
    ...Object.keys(zh.entries),
    ...Object.keys(en.entries),
    ...scanned.langCoverage.missingZhCnKeys,
    ...scanned.langCoverage.missingEnUsKeys
  ])].sort()

  return {
    ok: true,
    modId,
    keys: allKeys.map((key) => ({
      key,
      zh_cn: zh.entries[key] ?? '',
      en_us: en.entries[key] ?? '',
      missingZhCn: !(key in zh.entries),
      missingEnUs: !(key in en.entries)
    })),
    revisions: { zh_cn: zh.revision, en_us: en.revision }
  }
}

export function saveNativeLang(input: {
  projectPath: string
  zh_cn?: Record<string, string>
  en_us?: Record<string, string>
  expectedRevisions?: { zh_cn?: string | null; en_us?: string | null }
}) {
  const { modId, resourcesRoot } = projectModInfo(input.projectPath)
  const planLocale = (locale: 'zh_cn' | 'en_us', entries?: Record<string, string>, expected?: string | null) => {
    const file = path.join(resourcesRoot, 'assets', modId, 'lang', `${locale}.json`)
    const current = existsSync(file) ? sha256(readFileSync(file, 'utf8')) : null
    if (!entries) return { file, current, text: undefined as string | undefined }
    if (expected !== undefined && expected !== current) {
      throw Object.assign(new Error(`${locale}.json 已被外部修改，请先刷新。`), { code: 'LANG_CONFLICT', locale, currentRevision: current })
    }
    const sorted = Object.fromEntries(Object.entries(entries).filter(([, v]) => typeof v === 'string').sort(([a], [b]) => a.localeCompare(b)))
    return { file, current, text: JSON.stringify(sorted, null, 2) + '\n' }
  }
  // Validate both revisions before writing either file so a conflict on en_us never leaves zh_cn half-committed.
  const zhPlan = planLocale('zh_cn', input.zh_cn, input.expectedRevisions?.zh_cn)
  const enPlan = planLocale('en_us', input.en_us, input.expectedRevisions?.en_us)
  const commit = (plan: { file: string; current: string | null; text?: string }) => {
    if (plan.text === undefined) return plan.current
    atomicWriteBuffer(plan.file, plan.text)
    return sha256(plan.text)
  }
  const zhRev = commit(zhPlan)
  const enRev = commit(enPlan)
  return { ok: true, saved: true, modId, revisions: { zh_cn: zhRev, en_us: enRev } }
}

/** Built-in fallback vanilla items so the recipe editor remains functional even before minecraft-data is downloaded. */
export const FALLBACK_VANILLA_ITEMS: ReadonlyArray<{ id: string; name: string; zhName: string }> = [
  { id: 'minecraft:stick', name: 'Stick', zhName: '木棍' },
  { id: 'minecraft:oak_planks', name: 'Oak Planks', zhName: '橡木木板' },
  { id: 'minecraft:cobblestone', name: 'Cobblestone', zhName: '圆石' },
  { id: 'minecraft:stone', name: 'Stone', zhName: '石头' },
  { id: 'minecraft:iron_ingot', name: 'Iron Ingot', zhName: '铁锭' },
  { id: 'minecraft:gold_ingot', name: 'Gold Ingot', zhName: '金锭' },
  { id: 'minecraft:copper_ingot', name: 'Copper Ingot', zhName: '铜锭' },
  { id: 'minecraft:diamond', name: 'Diamond', zhName: '钻石' },
  { id: 'minecraft:emerald', name: 'Emerald', zhName: '绿宝石' },
  { id: 'minecraft:netherite_ingot', name: 'Netherite Ingot', zhName: '下界合金锭' },
  { id: 'minecraft:coal', name: 'Coal', zhName: '煤炭' },
  { id: 'minecraft:redstone', name: 'Redstone Dust', zhName: '红石粉' },
  { id: 'minecraft:glowstone_dust', name: 'Glowstone Dust', zhName: '荧石粉' },
  { id: 'minecraft:lapis_lazuli', name: 'Lapis Lazuli', zhName: '青金石' },
  { id: 'minecraft:amethyst_shard', name: 'Amethyst Shard', zhName: '紫水晶碎片' },
  { id: 'minecraft:blaze_rod', name: 'Blaze Rod', zhName: '烈焰棒' },
  { id: 'minecraft:ender_pearl', name: 'Ender Pearl', zhName: '末影珍珠' },
  { id: 'minecraft:leather', name: 'Leather', zhName: '皮革' },
  { id: 'minecraft:string', name: 'String', zhName: '线' },
  { id: 'minecraft:feather', name: 'Feather', zhName: '羽毛' },
  { id: 'minecraft:glass', name: 'Glass', zhName: '玻璃' },
  { id: 'minecraft:obsidian', name: 'Obsidian', zhName: '黑曜石' },
  { id: 'minecraft:apple', name: 'Apple', zhName: '苹果' },
  { id: 'minecraft:wheat', name: 'Wheat', zhName: '小麦' },
  { id: 'minecraft:sugar', name: 'Sugar', zhName: '糖' },
  { id: 'minecraft:paper', name: 'Paper', zhName: '纸' },
  { id: 'minecraft:book', name: 'Book', zhName: '书' },
  { id: 'minecraft:iron_nugget', name: 'Iron Nugget', zhName: '铁粒' },
  { id: 'minecraft:gold_nugget', name: 'Gold Nugget', zhName: '金粒' },
  { id: 'minecraft:nether_star', name: 'Nether Star', zhName: '下界之星' }
]

export function hasMinecraftDataAsset(paths: RuntimePaths, minecraft?: string): boolean {
  return Boolean(resolveKnowledgeIndex(paths.knowledgeRoot, minecraft))
}

export interface NativeSoundEntry {
  id: string
  name: string
  relativePath: string
  sizeBytes: number
  eventName?: string
  subtitleKey?: string
  subtitleZh?: string
  subtitleEn?: string
}

export function listNativeSounds(projectPath: string): { ok: true; modId: string; sounds: NativeSoundEntry[] } {
  const { modId, resourcesRoot } = projectModInfo(projectPath)
  const scanned = scanModProject(projectPath)
  const lang = readNativeLang(projectPath)
  const zhMap = new Map(lang.keys.map((k) => [k.key, k.zh_cn]))
  const enMap = new Map(lang.keys.map((k) => [k.key, k.en_us]))
  const sounds: NativeSoundEntry[] = scanned.assets.sounds.map((s) => ({
    id: s.id,
    name: s.id.includes(':') ? s.id.split(':', 2)[1] : s.id,
    relativePath: s.relativePath,
    sizeBytes: s.sizeBytes,
    ...(s.eventName ? { eventName: s.eventName } : {}),
    ...(s.subtitleKey ? { subtitleKey: s.subtitleKey, subtitleZh: zhMap.get(s.subtitleKey) || undefined, subtitleEn: enMap.get(s.subtitleKey) || undefined } : {})
  }))
  void resourcesRoot
  return { ok: true, modId, sounds }
}
