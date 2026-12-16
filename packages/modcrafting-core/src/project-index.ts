import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import path from 'node:path'
import { inspectFabricProject } from './node.ts'

export type DetectedMapping = 'mojmap' | 'yarn' | 'unknown'
export type RegistrationKind = 'item' | 'block' | 'block_entity' | 'entity' | 'screen' | 'creative_tab' | 'effect' | 'enchantment'
export type TextureCategory = 'item' | 'block' | 'entity' | 'gui' | 'particle' | 'other'
export type ModArchetype = 'content' | 'client_visual' | 'mixin_system' | 'hybrid' | 'empty'

export interface ScannedMixin {
  config: string
  side: 'common' | 'client' | 'server'
  className: string
  fqcn: string
  sourceFile?: string
  targets: string[]
  hooks: string[]
}

export interface ScannedSound {
  id: string
  relativePath: string
  sizeBytes: number
  eventName?: string
  subtitleKey?: string
}

export interface ScannedClientHooks {
  commands: string[]
  keybindings: string[]
  hudRenderers: string[]
  screenHooks: string[]
  configClasses: string[]
}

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
  archetype: ModArchetype
  environment?: string
  entrypoints: { main: string[]; client: string[]; mixins: string[] }
  mixins: ScannedMixin[]
  clientHooks: ScannedClientHooks
  javaFiles: string[]
  registrations: ScannedRegistration[]
  assets: {
    textures: ScannedTexture[]
    models: ScannedModel[]
    blockstates: string[]
    itemDefs: string[]
    langFiles: string[]
    sounds: ScannedSound[]
    shaders: string[]
    fonts: string[]
    icon?: string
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
  docsScreenshots: string[]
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

function readEntrypoints(projectRoot: string, loader?: string): { main: string[]; client: string[]; mixins: string[]; environment?: string; icon?: string } {
  const out: { main: string[]; client: string[]; mixins: string[]; environment?: string; icon?: string } = { main: [], client: [], mixins: [] }
  if (loader !== 'fabric') return out
  const file = path.join(projectRoot, 'src', 'main', 'resources', 'fabric.mod.json')
  if (!existsSync(file)) return out
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    if (typeof parsed.environment === 'string') out.environment = parsed.environment
    if (typeof parsed.icon === 'string' && parsed.icon.trim()) out.icon = `src/main/resources/${parsed.icon.trim().replace(/^\/+/, '')}`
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

function scanMixins(root: string, resourcesRoot: string, mixinConfigs: string[]): ScannedMixin[] {
  const out: ScannedMixin[] = []
  for (const cfg of mixinConfigs) {
    const cfgPath = path.join(resourcesRoot, cfg)
    if (!existsSync(cfgPath)) continue
    try {
      const parsed = JSON.parse(readFileSync(cfgPath, 'utf8')) as Record<string, unknown>
      const pkg = typeof parsed.package === 'string' ? parsed.package.trim() : ''
      if (!pkg) continue
      const buckets: Array<['mixins' | 'client' | 'server', 'common' | 'client' | 'server']> = [
        ['mixins', 'common'],
        ['client', 'client'],
        ['server', 'server']
      ]
      for (const [key, side] of buckets) {
        const list = parsed[key]
        if (!Array.isArray(list)) continue
        for (const item of list) {
          if (typeof item !== 'string' || !item.trim()) continue
          const className = item.trim()
          const fqcn = `${pkg}.${className}`
          const relPath = `${fqcn.replaceAll('.', '/')}.java`
          const candidates = [`src/main/java/${relPath}`, `src/client/java/${relPath}`]
          const sourceFile = candidates.find((c) => existsSync(path.join(root, c)))
          const targets: string[] = []
          const hooks: string[] = []
          if (sourceFile) {
            try {
              const code = readFileSync(path.join(root, sourceFile), 'utf8')
              const mixinMatch = /@Mixin\s*\(([\s\S]*?)\)/.exec(code)
              if (mixinMatch) {
                for (const m of mixinMatch[1].matchAll(/([A-Za-z0-9_$.]+)\.class/g)) {
                  if (!targets.includes(m[1])) targets.push(m[1])
                }
              }
              for (const m of code.matchAll(/@(Inject|Redirect|ModifyArg|ModifyArgs|ModifyVariable|ModifyConstant|ModifyReturnValue|WrapOperation|WrapWithCondition|Overwrite)\s*\(([\s\S]{0,220}?)\)/g)) {
                const methodMatch = /method\s*=\s*"([^"]+)"/.exec(m[2])
                const label = methodMatch ? `@${m[1]}(${methodMatch[1]})` : `@${m[1]}`
                if (!hooks.includes(label)) hooks.push(label)
              }
            } catch { /* ignore unreadable java */ }
          }
          out.push({ config: cfg, side, className, fqcn, ...(sourceFile ? { sourceFile } : {}), targets, hooks })
        }
      }
    } catch { /* ignore malformed mixin json */ }
  }
  return out
}

function scanJavaClientHooks(javaRel: string, content: string, out: ScannedClientHooks): void {
  const pushUnique = (arr: string[], value: string) => { if (value && !arr.includes(value)) arr.push(value) }
  for (const m of content.matchAll(/\bliteral\s*\(\s*"([a-z0-9_-]{2,40})"\s*\)/g)) {
    if (/Command|ClientCommandRegistrationCallback|CommandRegistrationCallback/.test(content)) pushUnique(out.commands, `/${m[1]}`)
  }
  for (const m of content.matchAll(/new\s+KeyBinding\s*\(\s*"([^"]+)"/g)) pushUnique(out.keybindings, m[1])
  for (const m of content.matchAll(/new\s+KeyMapping\s*\(\s*"([^"]+)"/g)) pushUnique(out.keybindings, m[1])
  if (/HudRenderCallback|InGameHud|GuiGraphics|DrawContext|renderHud|CinematicOverlay/.test(content)) pushUnique(out.hudRenderers, javaRel)
  if (/ScreenEvents|extends\s+Screen\b|TitleScreen|GameMenuScreen/.test(content)) pushUnique(out.screenHooks, javaRel)
  if (/Config\.java$/i.test(javaRel) || /getConfigDir\s*\(/.test(content)) pushUnique(out.configClasses, javaRel)
}

function scanSounds(resourcesRoot: string, modId: string, resourceFiles: string[]): ScannedSound[] {
  const soundsJsonPath = path.join(resourcesRoot, 'assets', modId, 'sounds.json')
  const soundEventMeta = new Map<string, { eventName: string; subtitleKey?: string }>()
  if (existsSync(soundsJsonPath)) {
    try {
      const parsed = JSON.parse(readFileSync(soundsJsonPath, 'utf8')) as Record<string, { subtitle?: string; sounds?: Array<string | { name?: string }> }>
      for (const [eventName, def] of Object.entries(parsed)) {
        const list = Array.isArray(def?.sounds) ? def.sounds : []
        for (const item of list) {
          const ref = typeof item === 'string' ? item : typeof item?.name === 'string' ? item.name : ''
          if (!ref) continue
          const normalized = ref.includes(':') ? ref.split(':', 2)[1] : ref
          soundEventMeta.set(normalized, { eventName, ...(typeof def?.subtitle === 'string' ? { subtitleKey: def.subtitle } : {}) })
        }
      }
    } catch { /* ignore invalid sounds.json */ }
  }
  const soundPrefix = `assets/${modId}/sounds/`
  const out: ScannedSound[] = []
  for (const rel of resourceFiles) {
    if (!rel.startsWith(soundPrefix) || !rel.endsWith('.ogg')) continue
    const under = rel.slice(soundPrefix.length, -4)
    let sizeBytes = 0
    try { sizeBytes = statSync(path.join(resourcesRoot, rel)).size } catch { /* ignore */ }
    const meta = soundEventMeta.get(under)
    out.push({
      id: `${modId}:${under}`,
      relativePath: `src/main/resources/${rel}`,
      sizeBytes,
      ...(meta?.eventName ? { eventName: meta.eventName } : {}),
      ...(meta?.subtitleKey ? { subtitleKey: meta.subtitleKey } : {})
    })
  }
  out.sort((a, b) => a.id.localeCompare(b.id))
  return out
}

function scanDocsScreenshots(root: string): string[] {
  const out: string[] = []
  for (const dir of ['docs/screenshots', 'screenshots']) {
    const abs = path.join(root, dir)
    if (!existsSync(abs)) continue
    try {
      for (const entry of readdirSync(abs, { withFileTypes: true })) {
        if (entry.isFile() && /\.(png|jpg|jpeg|webp)$/i.test(entry.name)) {
          out.push(`${dir}/${entry.name}`)
        }
      }
    } catch { /* ignore */ }
  }
  return out.sort()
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
  const shaders: string[] = []
  const fonts: string[] = []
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
    } else if (rel === `${assetPrefix}icon.png`) {
      const dims = readPngDimensions(path.join(resourcesRoot, rel))
      textures.push({ id: `${modId}:icon`, path: `src/main/resources/${rel}`, category: 'other', ...dims })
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
    } else if ((rel.startsWith(`${assetPrefix}shaders/`) || rel.startsWith(`${assetPrefix}post_effect/`)) && /\.(json|fsh|vsh|glsl)$/i.test(rel)) {
      shaders.push(`src/main/resources/${rel}`)
    } else if (rel.startsWith(`${assetPrefix}font/`) && /\.(json|ttf|otf|png)$/i.test(rel)) {
      fonts.push(`src/main/resources/${rel}`)
    } else if ((rel.startsWith(`${dataPrefix}recipe/`) || rel.startsWith(`${dataPrefix}recipes/`)) && rel.endsWith('.json')) {
      recipes.push(`src/main/resources/${rel}`)
    } else if ((rel.startsWith(`${dataPrefix}loot_table/`) || rel.startsWith(`${dataPrefix}loot_tables/`)) && rel.endsWith('.json')) {
      lootTables.push(`src/main/resources/${rel}`)
    } else if (rel.startsWith(`${dataPrefix}tags/`) && rel.endsWith('.json')) {
      tags.push(`src/main/resources/${rel}`)
    }
  }

  const sounds = scanSounds(resourcesRoot, modId, resourceFiles)
  const mixins = scanMixins(root, resourcesRoot, entrypoints.mixins)
  const clientHooks: ScannedClientHooks = { commands: [], keybindings: [], hudRenderers: [], screenHooks: [], configClasses: [] }

  const zhCn = parseLangJson(path.join(resourcesRoot, `assets/${modId}/lang/zh_cn.json`))
  const enUs = parseLangJson(path.join(resourcesRoot, `assets/${modId}/lang/en_us.json`))

  const rawRegs: RawReg[] = []
  for (const javaRel of filteredJava) {
    try {
      const content = readFileSync(path.join(root, javaRel), 'utf8')
      rawRegs.push(...scanJavaRegistrations(javaRel, content))
      scanJavaClientHooks(javaRel, content, clientHooks)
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
  const docsScreenshots = scanDocsScreenshots(root)
  const hasContent = registrations.length > 0 || models.length > 0 || recipes.length > 0
  const hasClientVisual = entrypoints.environment === 'client' || clientHooks.hudRenderers.length > 0 || sounds.length > 0 || shaders.length > 0
  const archetype: ModArchetype = !inspected.valid && filteredJava.length === 0
    ? 'empty'
    : hasContent && (mixins.length > 0 || hasClientVisual)
      ? 'hybrid'
      : hasContent
        ? 'content'
        : hasClientVisual
          ? 'client_visual'
          : mixins.length > 0 || filteredJava.length > 0
            ? 'mixin_system'
            : 'empty'

  const iconFile = entrypoints.icon && existsSync(path.join(root, entrypoints.icon))
    ? entrypoints.icon
    : existsSync(path.join(resourcesRoot, `${assetPrefix}icon.png`))
      ? `src/main/resources/${assetPrefix}icon.png`
      : undefined

  return {
    projectPath: root,
    valid: inspected.valid,
    modId,
    loader: inspected.loader ?? 'unknown',
    minecraftVersion: inspected.minecraftVersion || '',
    mapping,
    archetype,
    ...(entrypoints.environment ? { environment: entrypoints.environment } : {}),
    entrypoints: { main: entrypoints.main, client: entrypoints.client, mixins: entrypoints.mixins },
    mixins,
    clientHooks,
    javaFiles: filteredJava,
    registrations,
    assets: { textures, models, blockstates, itemDefs, langFiles, sounds, shaders, fonts, ...(iconFile ? { icon: iconFile } : {}) },
    data: { recipes, lootTables, tags },
    langCoverage: {
      zhCnCount: Object.keys(zhCn).length,
      enUsCount: Object.keys(enUs).length,
      missingZhCnKeys,
      missingEnUsKeys
    },
    docsScreenshots,
    planFiles: {
      ...(existsSync(userPlanPath) ? { userPlan: '.modcrafting/plan.md' } : {}),
      ...(existsSync(agentPlanPath) ? { agentPlan: '.modcrafting/plan.agent.md' } : {})
    }
  }
}
