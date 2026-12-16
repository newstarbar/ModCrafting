import { spawnSync } from 'node:child_process'
import { existsSync, openSync, readSync, closeSync, readdirSync, statSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import path from 'node:path'
import { inspectFabricProject } from '../node.ts'
import { detectProjectMapping, type DetectedMapping } from '../project-index.ts'

export interface DiscoveredJar {
  path: string
  category: 'minecraft' | 'fabric-api' | 'neoforge' | 'forge' | 'other'
  isSources: boolean
  size: number
  mtimeMs: number
}

export interface ClassSymbolHit {
  className: string
  simpleName: string
  packageName: string
  category: DiscoveredJar['category']
  jarPath: string
  score: number
}

export interface InspectedClass {
  ok: true
  className: string
  jarPath: string
  category: DiscoveredJar['category']
  mapping: DetectedMapping
  declaration: string
  constructors: string[]
  methods: string[]
  fields: string[]
  rawSignature: string
  sourceJarPath?: string
  sourceExcerpt?: string
}

interface ZipEntryMeta {
  name: string
  compressionMethod: number
  compressedSize: number
  uncompressedSize: number
  localHeaderOffset: number
}

const zipEntryCache = new Map<string, { sig: string; entries: ZipEntryMeta[] }>()

/**
 * Fast, zero-extraction ZIP Central Directory reader.
 * Reads only the End of Central Directory + Central Directory headers, indexing
 * a 20 MB Minecraft JAR (~8,000 classes) in ~15–25 ms.
 */
function readZipDirectory(jarPath: string): ZipEntryMeta[] {
  const st = statSync(jarPath)
  const sig = `${st.size}:${Math.floor(st.mtimeMs)}`
  const cached = zipEntryCache.get(jarPath)
  if (cached && cached.sig === sig) return cached.entries

  const fd = openSync(jarPath, 'r')
  try {
    const tailLen = Math.min(st.size, 65557)
    const tail = Buffer.allocUnsafe(tailLen)
    readSync(fd, tail, 0, tailLen, st.size - tailLen)

    // Locate EOCD signature 0x06054b50 from the end
    let eocdOffset = -1
    for (let i = tailLen - 22; i >= 0; i -= 1) {
      if (tail.readUInt32LE(i) === 0x06054b50) {
        eocdOffset = i
        break
      }
    }
    if (eocdOffset < 0) return []
    const cdSize = tail.readUInt32LE(eocdOffset + 12)
    const cdOffset = tail.readUInt32LE(eocdOffset + 16)
    if (cdOffset + cdSize > st.size || cdSize > 64 * 1024 * 1024) return []

    const cd = Buffer.allocUnsafe(cdSize)
    readSync(fd, cd, 0, cdSize, cdOffset)

    const entries: ZipEntryMeta[] = []
    let pos = 0
    while (pos + 46 <= cd.length) {
      if (cd.readUInt32LE(pos) !== 0x02014b50) break
      const compressionMethod = cd.readUInt16LE(pos + 10)
      const compressedSize = cd.readUInt32LE(pos + 20)
      const uncompressedSize = cd.readUInt32LE(pos + 24)
      const nameLen = cd.readUInt16LE(pos + 28)
      const extraLen = cd.readUInt16LE(pos + 30)
      const commentLen = cd.readUInt16LE(pos + 32)
      const localHeaderOffset = cd.readUInt32LE(pos + 42)
      const name = cd.toString('utf8', pos + 46, pos + 46 + nameLen)
      entries.push({ name, compressionMethod, compressedSize, uncompressedSize, localHeaderOffset })
      pos += 46 + nameLen + extraLen + commentLen
    }
    zipEntryCache.set(jarPath, { sig, entries })
    return entries
  } finally {
    closeSync(fd)
  }
}

function readZipEntryText(jarPath: string, entry: ZipEntryMeta): string | undefined {
  if (entry.uncompressedSize > 2 * 1024 * 1024) return undefined
  const fd = openSync(jarPath, 'r')
  try {
    const header = Buffer.allocUnsafe(30)
    readSync(fd, header, 0, 30, entry.localHeaderOffset)
    if (header.readUInt32LE(0) !== 0x04034b50) return undefined
    const nameLen = header.readUInt16LE(26)
    const extraLen = header.readUInt16LE(28)
    const dataOffset = entry.localHeaderOffset + 30 + nameLen + extraLen
    const raw = Buffer.allocUnsafe(entry.compressedSize)
    readSync(fd, raw, 0, entry.compressedSize, dataOffset)
    if (entry.compressionMethod === 0) return raw.toString('utf8')
    if (entry.compressionMethod === 8) return inflateRawSync(raw).toString('utf8')
    return undefined
  } catch {
    return undefined
  } finally {
    closeSync(fd)
  }
}

function classifyJar(jarPath: string): { category: DiscoveredJar['category']; isSources: boolean } {
  const lower = jarPath.replaceAll('\\', '/').toLowerCase()
  const base = path.basename(lower)
  const isSources = base.endsWith('-sources.jar')
  if (lower.includes('minecraft-merged') || lower.includes('minecraft-project') || lower.includes('minecraft-named') || lower.includes('neoforge-joined') || base.startsWith('minecraft-')) {
    return { category: 'minecraft', isSources }
  }
  if (lower.includes('fabric-api') || lower.includes('net.fabricmc.fabric-api') || base.startsWith('fabric-')) {
    return { category: 'fabric-api', isSources }
  }
  if (lower.includes('neoforge') || lower.includes('net.neoforged')) {
    return { category: 'neoforge', isSources }
  }
  if (lower.includes('minecraftforge')) {
    return { category: 'forge', isSources }
  }
  return { category: 'other', isSources }
}

function walkJars(dir: string, out: DiscoveredJar[], maxDepth: number, depth = 0, limit = 160): void {
  if (depth > maxDepth || out.length >= limit || !existsSync(dir)) return
  let entries
  try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const item of entries) {
    if (out.length >= limit) return
    const full = path.join(dir, item.name)
    if (item.isDirectory()) {
      walkJars(full, out, maxDepth, depth + 1, limit)
    } else if (item.isFile() && item.name.endsWith('.jar')) {
      const lower = item.name.toLowerCase()
      if (lower.endsWith('-javadoc.jar') || lower.includes('gradle-wrapper')) continue
      try {
        const st = statSync(full)
        if (st.size < 64) continue
        const info = classifyJar(full)
        out.push({ path: full, ...info, size: st.size, mtimeMs: st.mtimeMs })
      } catch { /* ignore */ }
    }
  }
}

/**
 * Discover remapped Minecraft / Fabric API / NeoForge JARs belonging to the given project
 * (matching the project's exact Minecraft version and mapping set).
 */
export function discoverProjectJars(projectPath: string, options: { cacheRoot?: string; localOnly?: boolean } = {}): {
  jars: DiscoveredJar[]
  mapping: DetectedMapping
  minecraftVersion: string
  loader: string
} {
  const root = path.resolve(projectPath)
  const inspected = inspectFabricProject(root)
  const mapping = detectProjectMapping(root, inspected.loader)
  const mc = inspected.minecraftVersion || ''

  const raw: DiscoveredJar[] = []
  // 1. Project-local caches have highest accuracy (exact remapped jars for this project)
  walkJars(path.join(root, '.gradle', 'loom-cache'), raw, 6, 0, 120)
  walkJars(path.join(root, 'build', 'moddev'), raw, 5, 0, 80)
  walkJars(path.join(root, 'build', 'fg_cache'), raw, 5, 0, 80)

  const hasLocalMinecraft = raw.some((jar) => jar.category === 'minecraft' && !jar.isSources)

  // 2. Shared Gradle cache root (skipped when caller asks localOnly or project-local Minecraft JAR already suffices for fast lookup)
  if (!options.localOnly) {
    const cacheRoots = [
      options.cacheRoot,
      process.env.MODCRAFTING_CACHE,
      process.env.GRADLE_USER_HOME
    ].filter((v): v is string => Boolean(v && v.trim()))

    const seenDirs = new Set<string>()
    for (const cache of cacheRoots) {
      const resolved = path.resolve(cache)
      const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved
      if (seenDirs.has(key)) continue
      seenDirs.add(key)
      if (!hasLocalMinecraft) {
        walkJars(path.join(resolved, 'caches', 'fabric-loom', 'minecraftMaven'), raw, 5, 0, 60)
        if (mc) walkJars(path.join(resolved, 'caches', 'fabric-loom', mc), raw, 3, 0, 40)
      }
      if (!hasLocalMinecraft && inspected.loader === 'fabric') {
        walkJars(path.join(resolved, 'caches', 'modules-2', 'files-2.1', 'net.fabricmc.fabric-api'), raw, 3, 0, 80)
      }
      if (!hasLocalMinecraft && inspected.loader === 'neoforge') {
        walkJars(path.join(resolved, 'caches', 'modules-2', 'files-2.1', 'net.neoforged'), raw, 3, 0, 80)
      }
    }
  }

  // Filter & rank jars matching project MC version and mapping
  const filtered = raw.filter((jar) => {
    const norm = jar.path.replaceAll('\\', '/').toLowerCase()
    if (jar.category === 'minecraft') {
      if (mc && !norm.includes(mc.toLowerCase())) return false
      if (mapping === 'mojmap' && norm.includes('yarn') && !norm.includes('mojmap') && !norm.includes('official')) return false
      if (mapping === 'yarn' && (norm.includes('mojmap') || norm.includes('official'))) return false
    }
    if (jar.category === 'fabric-api' && mc && norm.includes('+1.') && !norm.includes(`+${mc.toLowerCase()}`)) {
      return false
    }
    return true
  })

  // Deduplicate by filename preferring project-local jars and newest mtime
  const byKey = new Map<string, DiscoveredJar>()
  for (const jar of filtered) {
    const key = `${jar.category}:${path.basename(jar.path).toLowerCase()}`
    const prev = byKey.get(key)
    const isLocal = jar.path.toLowerCase().startsWith(root.toLowerCase())
    const prevLocal = prev ? prev.path.toLowerCase().startsWith(root.toLowerCase()) : false
    if (!prev || (isLocal && !prevLocal) || (isLocal === prevLocal && jar.mtimeMs > prev.mtimeMs)) {
      byKey.set(key, jar)
    }
  }

  const jars = [...byKey.values()].sort((a, b) => {
    const order = { minecraft: 0, 'fabric-api': 1, neoforge: 2, forge: 3, other: 4 }
    return order[a.category] - order[b.category] || b.mtimeMs - a.mtimeMs
  })

  return { jars, mapping, minecraftVersion: mc, loader: inspected.loader ?? 'unknown' }
}

export function searchClasspathSymbols(options: {
  projectPath: string
  query: string
  cacheRoot?: string
  scope?: 'all' | 'minecraft' | 'fabric-api' | 'neoforge' | 'forge'
  limit?: number
}): {
  ok: boolean
  code?: string
  error?: string
  mapping: DetectedMapping
  minecraftVersion: string
  searchedJars: number
  hits: ClassSymbolHit[]
  hint?: string
} {
  const { jars, mapping, minecraftVersion } = discoverProjectJars(options.projectPath, { cacheRoot: options.cacheRoot })
  const binaryJars = jars.filter((jar) => !jar.isSources && (options.scope === 'all' || !options.scope || jar.category === options.scope))
  if (binaryJars.length === 0) {
    return {
      ok: false,
      code: 'CLASSPATH_NOT_READY',
      error: '工程的本地 Gradle/Loom 缓存里还没有解析好的 Minecraft/Loader JAR。先运行一次轻量编译或配置（如 mod_build task="compileJava"）生成 remapped JAR，之后即可毫秒级查询全部精确 API 签名。',
      mapping,
      minecraftVersion,
      searchedJars: 0,
      hits: []
    }
  }

  const rawQuery = options.query.trim()
  const lower = rawQuery.toLowerCase()
  const terms = lower.split(/[.\s/$]+/).filter(Boolean)
  const hits: ClassSymbolHit[] = []
  const seen = new Set<string>()

  for (const jar of binaryJars) {
    let entries: ZipEntryMeta[]
    try { entries = readZipDirectory(jar.path) } catch { continue }
    for (const entry of entries) {
      if (!entry.name.endsWith('.class') || entry.name.includes('$')) continue
      const fqcn = entry.name.slice(0, -6).replaceAll('/', '.')
      if (seen.has(fqcn)) continue
      const fqcnLower = fqcn.toLowerCase()
      const lastDot = fqcn.lastIndexOf('.')
      const simpleName = lastDot >= 0 ? fqcn.slice(lastDot + 1) : fqcn
      const simpleLower = simpleName.toLowerCase()
      const packageName = lastDot >= 0 ? fqcn.slice(0, lastDot) : ''

      let score = 0
      if (fqcnLower === lower) score = 200
      else if (simpleLower === lower) score = 150
      else if (simpleLower.startsWith(lower)) score = 110
      else if (simpleLower.includes(lower)) score = 80
      else if (terms.length > 0 && terms.every((t) => fqcnLower.includes(t))) score = 50 + terms.filter((t) => simpleLower.includes(t)).length * 15
      else continue

      if (jar.category === 'minecraft') score += 12
      if (/\.mixin\.|\.impl\./i.test(fqcn)) score -= 45
      seen.add(fqcn)
      hits.push({ className: fqcn, simpleName, packageName, category: jar.category, jarPath: jar.path, score })
    }
  }

  hits.sort((a, b) => b.score - a.score || a.className.length - b.className.length || a.className.localeCompare(b.className))
  const limit = Math.max(1, Math.min(40, options.limit ?? 15))
  const hint = hits.length === 0 && mapping === 'mojmap' && /(Identifier|Registries|ServerWorld|FoodComponent|Block\.Settings|Item\.Settings)/i.test(rawQuery)
    ? '当前工程使用 Mojmap：请改搜 ResourceLocation、BuiltInRegistries、ServerLevel、FoodProperties、BlockBehaviour、Item 等官方类名。'
    : hits.length === 0 && mapping === 'yarn' && /(ResourceLocation|BuiltInRegistries|ServerLevel|FoodProperties|BlockBehaviour)/i.test(rawQuery)
      ? '当前工程使用 Yarn 映射：请改搜 Identifier、Registries、ServerWorld、FoodComponent、AbstractBlock、Item 等 Yarn 类名。'
      : undefined

  return { ok: true, mapping, minecraftVersion, searchedJars: binaryJars.length, hits: hits.slice(0, limit), ...(hint ? { hint } : {}) }
}

function findJavapExecutable(javaHome?: string): string {
  const exe = process.platform === 'win32' ? 'javap.exe' : 'javap'
  for (const home of [javaHome, process.env.MODCRAFTING_JAVA_HOME, process.env.JAVA_HOME]) {
    if (!home) continue
    const candidate = path.join(home, 'bin', exe)
    if (existsSync(candidate)) return candidate
  }
  return exe
}

function parseJavapOutput(raw: string): { declaration: string; constructors: string[]; methods: string[]; fields: string[] } {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  let declaration = ''
  const constructors: string[] = []
  const methods: string[] = []
  const fields: string[] = []

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (line.startsWith('Compiled from') || line === '{' || line === '}') continue
    if (!declaration && /\b(class|interface|enum|record)\b/.test(line)) {
      declaration = line.replace(/\s*\{$/, '')
      continue
    }
    if (line.startsWith('descriptor:')) {
      // Attach descriptor to previous member for Mixin clarity
      const target = methods.length > 0 && (!fields.length || i > 0) ? methods : constructors
      if (target.length > 0) target[target.length - 1] += `  // ${line}`
      continue
    }
    if (!line.endsWith(';')) continue
    if (line.includes('(')) {
      // Constructor has no return type before Name(
      const beforeParen = line.slice(0, line.indexOf('(')).trim().split(/\s+/)
      const simpleDeclName = declaration.match(/\b(?:class|interface|enum|record)\s+([\w.$]+)/)?.[1]?.split('.').pop()
      const memberToken = beforeParen.at(-1)?.split('.').pop()
      if (simpleDeclName && memberToken === simpleDeclName) constructors.push(line)
      else methods.push(line)
    } else {
      fields.push(line)
    }
  }
  return { declaration, constructors, methods, fields }
}

/**
 * Inspect exact Java class signatures, constructors, methods, fields, Mixin descriptors (`-s`),
 * and optional `-sources.jar` source excerpt from the project's actual Minecraft/ModLoader JARs.
 */
export function inspectClasspathClass(options: {
  projectPath: string
  className: string
  cacheRoot?: string
  javaHome?: string
  includeDescriptors?: boolean
  includeSource?: boolean
  memberFilter?: string
}): InspectedClass | { ok: false; code: string; error: string; suggestions?: ClassSymbolHit[] } {
  const { jars, mapping } = discoverProjectJars(options.projectPath, { cacheRoot: options.cacheRoot })
  const binaryJars = jars.filter((jar) => !jar.isSources)
  if (binaryJars.length === 0) {
    return {
      ok: false,
      code: 'CLASSPATH_NOT_READY',
      error: '本地还没有解析好的工程 JAR；请先运行一次编译（例如 compileJava）后再查询精确类签名。'
    }
  }

  let targetFqcn = options.className.trim()
  let targetJar: DiscoveredJar | undefined

  const entryPath = `${targetFqcn.replaceAll('.', '/')}.class`
  for (const jar of binaryJars) {
    try {
      const entries = readZipDirectory(jar.path)
      if (entries.some((e) => e.name === entryPath)) {
        targetJar = jar
        break
      }
    } catch { /* ignore */ }
  }

  // If caller gave a simple name like "BlockEntity", auto-resolve if unambiguous or return top suggestions
  if (!targetJar && !targetFqcn.includes('.')) {
    const search = searchClasspathSymbols({ projectPath: options.projectPath, query: targetFqcn, cacheRoot: options.cacheRoot, limit: 8 })
    const exact = search.hits.filter((h) => h.simpleName.toLowerCase() === targetFqcn.toLowerCase())
    if (exact.length === 1) {
      targetFqcn = exact[0].className
      targetJar = binaryJars.find((j) => j.path === exact[0].jarPath)
    } else if (search.hits.length > 0) {
      return {
        ok: false,
        code: 'AMBIGUOUS_OR_NOT_FOUND',
        error: `未找到唯一匹配的类 "${options.className}"，请从以下候选全限定名中选择一个再查：`,
        suggestions: search.hits
      }
    }
  }

  if (!targetJar) {
    const search = searchClasspathSymbols({ projectPath: options.projectPath, query: targetFqcn.split('.').pop() || targetFqcn, cacheRoot: options.cacheRoot, limit: 6 })
    return {
      ok: false,
      code: 'CLASS_NOT_FOUND',
      error: `在工程当前映射（${mapping}）的 classpath 中未找到类 ${targetFqcn}。`,
      suggestions: search.hits
    }
  }

  const javap = findJavapExecutable(options.javaHome)
  const javapArgs = ['-p', ...(options.includeDescriptors ? ['-s'] : []), '-cp', targetJar.path, targetFqcn]
  const exec = spawnSync(javap, javapArgs, { encoding: 'utf8', windowsHide: true, timeout: 10_000, maxBuffer: 4 * 1024 * 1024 })
  if (exec.error || exec.status !== 0) {
    return {
      ok: false,
      code: 'JAVAP_FAILED',
      error: `执行 javap 失败：${exec.error ? String(exec.error) : (exec.stderr || exec.stdout || `exit ${exec.status}`).trim()}`
    }
  }

  const parsed = parseJavapOutput(exec.stdout)
  const filter = options.memberFilter?.trim().toLowerCase()
  const filterList = (list: string[]) => filter ? list.filter((item) => item.toLowerCase().includes(filter)) : list

  // Optional source lookup from matching -sources.jar
  let sourceJarPath: string | undefined
  let sourceExcerpt: string | undefined
  if (options.includeSource !== false) {
    const topLevelClass = targetFqcn.split('$')[0]
    const sourceEntryName = `${topLevelClass.replaceAll('.', '/')}.java`
    const sourceJars = jars.filter((j) => j.isSources)
    for (const sJar of sourceJars) {
      try {
        const entries = readZipDirectory(sJar.path)
        const match = entries.find((e) => e.name === sourceEntryName)
        if (match) {
          const text = readZipEntryText(sJar.path, match)
          if (text) {
            sourceJarPath = sJar.path
            sourceExcerpt = text.length > 6000 ? `${text.slice(0, 6000)}\n// ... (${text.length - 6000} more chars truncated)` : text
          }
          break
        }
      } catch { /* ignore */ }
    }
  }

  return {
    ok: true,
    className: targetFqcn,
    jarPath: targetJar.path,
    category: targetJar.category,
    mapping,
    declaration: parsed.declaration,
    constructors: filterList(parsed.constructors).slice(0, 40),
    methods: filterList(parsed.methods).slice(0, 120),
    fields: filterList(parsed.fields).slice(0, 80),
    rawSignature: exec.stdout.slice(0, 8000),
    ...(sourceJarPath ? { sourceJarPath } : {}),
    ...(sourceExcerpt ? { sourceExcerpt } : {})
  }
}
