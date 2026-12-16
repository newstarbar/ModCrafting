import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import path from 'node:path'
import { inspectFabricProject } from './node.ts'

export type DetectedMapping = 'mojmap' | 'yarn' | 'unknown'
export type RegistrationKind = 'item' | 'block' | 'block_entity' | 'entity' | 'screen' | 'creative_tab' | 'effect' | 'enchantment'
export type TextureCategory = 'item' | 'block' | 'entity' | 'gui' | 'particle' | 'other'

export interface ScannedRegistration {
  kind: RegistrationKind
  id: string
  name: string
  className?: string
  sourceFile: string
  line: number
  linkedAssets: {
    textures: string[]
    models: string[]
    blockstate?: string
    itemDef?: string
    langKeys: string[]
    missingZhCn: boolean
    missingEnUs: boolean
  }
}

export interface ScannedTexture {
  id: string
  path: string
  category: TextureCategory
  width?: number
  height?: number
}

export interface ScannedModel {
  id: string
  kind: 'block' | 'item'
  path: string
  parent?: string
}

export interface ModProjectIndex {
  projectPath: string
  valid: boolean
  modId: string
  loader: 'fabric' | 'neoforge' | 'forge' | 'unknown'
  minecraftVersion: string
  mapping: DetectedMapping
  entrypoints: { main: string[]; client: string[]; mixins: string[] }
  javaFiles: string[]
  registrations: ScannedRegistration[]
  assets: {
    textures: ScannedTexture[]
    models: ScannedModel[]
    blockstates: string[]
    itemDefs: string[]
    langFiles: string[]
  }
  data: {
    recipes: string[]
    lootTables: string[]
    tags: string[]
  }
  langCoverage: {
    zhCnCount: number
    enUsCount: number
    missingZhCnKeys: string[]
    missingEnUsKeys: string[]
  }
  planFiles: { userPlan?: string; agentPlan?: string }
}

function walkFiles(dir: string, root: string, out: string[], limit = 2000): void {
  if (!existsSync(dir) || out.length >= limit) return
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (out.length >= limit) return
    if (entry.name === '.git' || entry.name === '.gradle' || entry.name === 'build' || entry.name === 'run' || entry.name === 'node_modules') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkFiles(full, root, out, limit)
    else if (entry.isFile()) out.push(path.relative(root, full).replaceAll('\\', '/'))
  }
}

export function detectProjectMapping(projectRoot: string, loader?: string): DetectedMapping {
  if (loader === 'neoforge' || loader === 'forge') return 'mojmap'
  for (const file of ['build.gradle', 'build.gradle.kts', 'gradle.properties']) {
    const full = path.join(projectRoot, file)
    if (!existsSync(full)) continue
    try {
      const content = readFileSync(full, 'utf8')
      if (/officialMojangMappings\s*\(|mappings_kind\s*=\s*mojmap/i.test(content)) return 'mojmap'
      if (/net\.fabricmc:yarn:|yarn_mappings\s*=/i.test(content)) return 'yarn'
    } catch { /* ignore */ }
  }
  return 'unknown'
}

function parseLangJson(file: string): Record<string, string> {
  if (!existsSync(file)) return {}
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return Object.fromEntries(Object.entries(parsed).filter(([, value]) => typeof value === 'string')) as Record<string, string>
    }
  } catch { /* invalid JSON handled by validator */ }
  return {}
}

function textureCategoryOf(relativeUnderTextures: string): TextureCategory {
  const first = relativeUnderTextures.split('/')[0]?.toLowerCase()
  if (first === 'item' || first === 'items') return 'item'
  if (first === 'block' || first === 'blocks') return 'block'
  if (first === 'entity') return 'entity'
  if (first === 'gui') return 'gui'
  if (first === 'particle') return 'particle'
  return 'other'
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function readPngDimensions(file: string): { width?: number; height?: number } {
  let fd: number | undefined
  try {
    const stat = statSync(file)
    if (stat.size < 24 || stat.size > 16 * 1024 * 1024) return {}
    const header = Buffer.allocUnsafe(24)
    fd = openSync(file, 'r')
    const bytesRead = readSync(fd, header, 0, 24, 0)
    if (bytesRead < 24 || !header.subarray(0, 8).equals(PNG_SIG)) return {}
    if (header.toString('ascii', 12, 16) !== 'IHDR') return {}
    const width = header.readUInt32BE(16)
    const height = header.readUInt32BE(20)
    return width > 0 && height > 0 ? { width, height } : {}
  } catch {
    return {}
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd) } catch { /* ignore */ }
    }
  }
}

interface RawReg { kind: RegistrationKind; name: string; className?: string; sourceFile: string; line: number }

function scanJavaRegistrations(sourceFile: string, content: string): RawReg[] {
  const results: RawReg[] = []
  const classMatch = /\bclass\s+([A-Za-z0-9_]+)/.exec(content)
  const className = classMatch?.[1]
  const lines = content.split(/\r?\n/)
  const seen = new Set<string>()
  const add = (kind: RegistrationKind, name: string, line: number) => {
    if (!/^[a-z0-9_./-]+$/.test(name)) return
    const key = `${kind}:${name}`
    if (seen.has(key)) return
    seen.add(key)
    results.push({ kind, name, className, sourceFile, line })
  }

  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i]
    const lineNo = i + 1
    // Helper patterns (Code-First scaffold + common Fabric/NeoForge patterns)
    for (const m of lineText.matchAll(/\bregisterItem\s*\(\s*"([a-z0-9_/-]+)"/g)) add('item', m[1], lineNo)
    for (const m of lineText.matchAll(/\bregisterBlock\s*\(\s*"([a-z0-9_/-]+)"/g)) add('block', m[1], lineNo)
    for (const m of lineText.matchAll(/\bregisterEntity\s*\(\s*"([a-z0-9_/-]+)"/g)) add('entity', m[1], lineNo)
    for (const m of lineText.matchAll(/\bregisterBlockEntity\s*\(\s*"([a-z0-9_/-]+)"/g)) add('block_entity', m[1], lineNo)
    // DeferredRegister patterns (NeoForge / Forge)
    for (const m of lineText.matchAll(/\bITEMS\.register(?:SimpleItem|Item)?\s*\(\s*"([a-z0-9_/-]+)"/g)) add('item', m[1], lineNo)
    for (const m of lineText.matchAll(/\bBLOCKS\.register(?:SimpleBlock|Block)?\s*\(\s*"([a-z0-9_/-]+)"/g)) add('block', m[1], lineNo)
    for (const m of lineText.matchAll(/\b(?:BLOCK_ENTITIES|BLOCK_ENTITY_TYPES)\.register\s*\(\s*"([a-z0-9_/-]+)"/g)) add('block_entity', m[1], lineNo)
    for (const m of lineText.matchAll(/\b(?:ENTITIES|ENTITY_TYPES)\.register\s*\(\s*"([a-z0-9_/-]+)"/g)) add('entity', m[1], lineNo)
    for (const m of lineText.matchAll(/\bTABS\.register\s*\(\s*"([a-z0-9_/-]+)"/g)) add('creative_tab', m[1], lineNo)
  }

  // Multi-line Registry.register(...) patterns (both Mojmap BuiltInRegistries & Yarn Registries)
  const regPatterns: Array<[RegExp, RegistrationKind]> = [
    [/Registry\.register\s*\(\s*(?:BuiltInRegistries|Registries)\.ITEM\b[\s\S]{0,220}?"([a-z0-9_/-]+)"/g, 'item'],
    [/Registry\.register\s*\(\s*(?:BuiltInRegistries|Registries)\.BLOCK\b[\s\S]{0,220}?"([a-z0-9_/-]+)"/g, 'block'],
    [/Registry\.register\s*\(\s*(?:BuiltInRegistries|Registries)\.BLOCK_ENTITY_TYPE\b[\s\S]{0,220}?"([a-z0-9_/-]+)"/g, 'block_entity'],
    [/Registry\.register\s*\(\s*(?:BuiltInRegistries|Registries)\.ENTITY_TYPE\b[\s\S]{0,220}?"([a-z0-9_/-]+)"/g, 'entity'],
    [/Registry\.register\s*\(\s*(?:BuiltInRegistries|Registries)\.(?:CREATIVE_MODE_TAB|ITEM_GROUP)\b[\s\S]{0,220}?"([a-z0-9_/-]+)"/g, 'creative_tab'],
    [/Registry\.register\s*\(\s*(?:BuiltInRegistries|Registries)\.(?:MOB_EFFECT|STATUS_EFFECT)\b[\s\S]{0,220}?"([a-z0-9_/-]+)"/g, 'effect'],
    [/RegistryKey\.of\s*\(\s*RegistryKeys\.ITEM\b[\s\S]{0,120}?"([a-z0-9_/-]+)"/g, 'item'],
    [/RegistryKey\.of\s*\(\s*RegistryKeys\.BLOCK\b[\s\S]{0,120}?"([a-z0-9_/-]+)"/g, 'block'],
    [/ResourceKey\.create\s*\(\s*Registries\.ITEM\b[\s\S]{0,120}?"([a-z0-9_/-]+)"/g, 'item'],
    [/ResourceKey\.create\s*\(\s*Registries\.BLOCK\b[\s\S]{0,120}?"([a-z0-9_/-]+)"/g, 'block']
  ]
  for (const [pattern, kind] of regPatterns) {
    for (const match of content.matchAll(pattern)) {
      const idx = match.index ?? 0
      const lineNo = content.slice(0, idx).split(/\r?\n/).length
      add(kind, match[1], lineNo)
    }
  }
  return results
}

function readEntrypoints(projectRoot: string, loader?: string): { main: string[]; client: string[]; mixins: string[] } {
  const out = { main: [] as string[], client: [] as string[], mixins: [] as string[] }
  if (loader !== 'fabric') return out
  const file = path.join(projectRoot, 'src', 'main', 'resources', 'fabric.mod.json')
  if (!existsSync(file)) return out
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    const ep = parsed.entrypoints as Record<string, unknown> | undefined
    const extractList = (raw: unknown): string[] => {
      if (!Array.isArray(raw)) return []
      return raw.map((item) => typeof item === 'string' ? item : item && typeof item === 'object' && typeof (item as { value?: unknown }).value === 'string' ? (item as { value: string }).value : '').filter(Boolean)
    }
    if (ep) {
      out.main = extractList(ep.main)
      out.client = extractList(ep.client)
    }
    if (Array.isArray(parsed.mixins)) {
      out.mixins = parsed.mixins.map((item) => typeof item === 'string' ? item : item && typeof item === 'object' && typeof (item as { config?: unknown }).config === 'string' ? (item as { config: string }).config : '').filter(Boolean)
    }
  } catch { /* ignore */ }
  return out
}

/**
 * Scan any real Fabric/NeoForge/Forge mod project without mutating files or imposing read-only locks.
 * Surfaces all handwritten and generated Java registrations alongside real Minecraft assets and data.
 */
export function scanModProject(projectPath: string): ModProjectIndex {
  const root = path.resolve(projectPath)
  const inspected = inspectFabricProject(root)
  const modId = inspected.modId || 'modid'
  const mapping = detectProjectMapping(root, inspected.loader)
  const entrypoints = readEntrypoints(root, inspected.loader)

  const javaFiles: string[] = []
  for (const srcDir of ['src/main/java', 'src/client/java']) {
    walkFiles(path.join(root, srcDir), root, javaFiles)
  }
  const filteredJava = javaFiles.filter((f) => f.endsWith('.java'))

  const resourcesRoot = path.join(root, 'src', 'main', 'resources')
  const resourceFiles: string[] = []
  walkFiles(resourcesRoot, resourcesRoot, resourceFiles)

  const textures: ScannedTexture[] = []
  const models: ScannedModel[] = []
  const blockstates: string[] = []
  const itemDefs: string[] = []
  const langFiles: string[] = []
  const recipes: string[] = []
  const lootTables: string[] = []
  const tags: string[] = []

  const assetPrefix = `assets/${modId}/`
  const dataPrefix = `data/${modId}/`

  for (const rel of resourceFiles) {
    if (rel.startsWith(`${assetPrefix}textures/`) && rel.endsWith('.png')) {
      const under = rel.slice(`${assetPrefix}textures/`.length)
      const id = `${modId}:${under.slice(0, -4)}`
      const dims = readPngDimensions(path.join(resourcesRoot, rel))
      textures.push({ id, path: `src/main/resources/${rel}`, category: textureCategoryOf(under), ...dims })
    } else if (rel.startsWith(`${assetPrefix}models/block/`) && rel.endsWith('.json')) {
      const name = rel.slice(`${assetPrefix}models/block/`.length, -5)
      let parent: string | undefined
      try { parent = (JSON.parse(readFileSync(path.join(resourcesRoot, rel), 'utf8')) as { parent?: string }).parent } catch { /* ignore */ }
      models.push({ id: `${modId}:block/${name}`, kind: 'block', path: `src/main/resources/${rel}`, ...(parent ? { parent } : {}) })
    } else if (rel.startsWith(`${assetPrefix}models/item/`) && rel.endsWith('.json')) {
      const name = rel.slice(`${assetPrefix}models/item/`.length, -5)
      let parent: string | undefined
      try { parent = (JSON.parse(readFileSync(path.join(resourcesRoot, rel), 'utf8')) as { parent?: string }).parent } catch { /* ignore */ }
      models.push({ id: `${modId}:item/${name}`, kind: 'item', path: `src/main/resources/${rel}`, ...(parent ? { parent } : {}) })
    } else if (rel.startsWith(`${assetPrefix}blockstates/`) && rel.endsWith('.json')) {
      blockstates.push(`src/main/resources/${rel}`)
    } else if (rel.startsWith(`${assetPrefix}items/`) && rel.endsWith('.json')) {
      itemDefs.push(`src/main/resources/${rel}`)
    } else if (rel.startsWith(`${assetPrefix}lang/`) && rel.endsWith('.json')) {
      langFiles.push(`src/main/resources/${rel}`)
    } else if ((rel.startsWith(`${dataPrefix}recipe/`) || rel.startsWith(`${dataPrefix}recipes/`)) && rel.endsWith('.json')) {
      recipes.push(`src/main/resources/${rel}`)
    } else if ((rel.startsWith(`${dataPrefix}loot_table/`) || rel.startsWith(`${dataPrefix}loot_tables/`)) && rel.endsWith('.json')) {
      lootTables.push(`src/main/resources/${rel}`)
    } else if (rel.startsWith(`${dataPrefix}tags/`) && rel.endsWith('.json')) {
      tags.push(`src/main/resources/${rel}`)
    }
  }

  const zhCn = parseLangJson(path.join(resourcesRoot, `assets/${modId}/lang/zh_cn.json`))
  const enUs = parseLangJson(path.join(resourcesRoot, `assets/${modId}/lang/en_us.json`))

  const rawRegs: RawReg[] = []
  for (const javaRel of filteredJava) {
    try {
      const content = readFileSync(path.join(root, javaRel), 'utf8')
      rawRegs.push(...scanJavaRegistrations(javaRel, content))
    } catch { /* ignore unreadable */ }
  }

  // Deduplicate registrations across files while preferring block over item when BlockItem shares the same name.
  const dedup = new Map<string, RawReg>()
  for (const reg of rawRegs) {
    const key = `${reg.kind}:${reg.name}`
    if (!dedup.has(key)) dedup.set(key, reg)
  }

  const missingZhCnKeys: string[] = []
  const missingEnUsKeys: string[] = []

  const registrations: ScannedRegistration[] = [...dedup.values()].map((reg) => {
    const id = `${modId}:${reg.name}`
    const linkedTextures = textures.filter((t) => t.id === `${modId}:item/${reg.name}` || t.id === `${modId}:block/${reg.name}` || t.id.endsWith(`/${reg.name}`)).map((t) => t.path)
    const linkedModels = models.filter((m) => m.id === `${modId}:item/${reg.name}` || m.id === `${modId}:block/${reg.name}`).map((m) => m.path)
    const blockstate = blockstates.find((p) => p.endsWith(`/blockstates/${reg.name}.json`))
    const itemDef = itemDefs.find((p) => p.endsWith(`/items/${reg.name}.json`))
    const langKeys: string[] = []
    if (reg.kind === 'item') langKeys.push(`item.${modId}.${reg.name}`)
    else if (reg.kind === 'block') langKeys.push(`block.${modId}.${reg.name}`)
    else if (reg.kind === 'entity') langKeys.push(`entity.${modId}.${reg.name}`)
    else if (reg.kind === 'creative_tab') langKeys.push(`itemGroup.${modId}.${reg.name}`)
    else if (reg.kind === 'effect') langKeys.push(`effect.${modId}.${reg.name}`)

    const missingZhCn = langKeys.some((k) => !(k in zhCn))
    const missingEnUs = langKeys.some((k) => !(k in enUs))
    for (const k of langKeys) {
      if (!(k in zhCn) && !missingZhCnKeys.includes(k)) missingZhCnKeys.push(k)
      if (!(k in enUs) && !missingEnUsKeys.includes(k)) missingEnUsKeys.push(k)
    }

    return {
      kind: reg.kind,
      id,
      name: reg.name,
      ...(reg.className ? { className: reg.className } : {}),
      sourceFile: reg.sourceFile,
      line: reg.line,
      linkedAssets: {
        textures: linkedTextures,
        models: linkedModels,
        ...(blockstate ? { blockstate } : {}),
        ...(itemDef ? { itemDef } : {}),
        langKeys,
        missingZhCn,
        missingEnUs
      }
    }
  })

  const userPlanPath = path.join(root, '.modcrafting', 'plan.md')
  const agentPlanPath = path.join(root, '.modcrafting', 'plan.agent.md')

  return {
    projectPath: root,
    valid: inspected.valid,
    modId,
    loader: inspected.loader ?? 'unknown',
    minecraftVersion: inspected.minecraftVersion || '',
    mapping,
    entrypoints,
    javaFiles: filteredJava,
    registrations,
    assets: { textures, models, blockstates, itemDefs, langFiles },
    data: { recipes, lootTables, tags },
    langCoverage: {
      zhCnCount: Object.keys(zhCn).length,
      enUsCount: Object.keys(enUs).length,
      missingZhCnKeys,
      missingEnUsKeys
    },
    planFiles: {
      ...(existsSync(userPlanPath) ? { userPlan: '.modcrafting/plan.md' } : {}),
      ...(existsSync(agentPlanPath) ? { agentPlan: '.modcrafting/plan.agent.md' } : {})
    }
  }
}
