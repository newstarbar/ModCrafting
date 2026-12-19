import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { discoverProjectJars, type DiscoveredJar } from '../api-intel/classpath-index.ts'
import { readZipDirectory, readZipEntryText, type ZipEntryMeta } from '../api-intel/jar-reader.ts'
import { inspectFabricProject } from '../node.ts'
import type { DetectedMapping } from '../project-index.ts'
import { findSourceStation, findSourceJourney, searchSourceAtlas, SOURCE_JOURNEYS, type SourceAnchor, type SourceJourney, type SourceStation, type SymbolSelector } from './atlas.ts'
import { locateJavaTarget, type JavaMethodOutline } from './java-outline.ts'

const MAX_SOURCE_BYTES = 2 * 1024 * 1024
const MAX_MOD_BYTES = 512 * 1024
const MAX_READ_LINES = 220
const MAX_CLASS_PREVIEW_LINES = 160
const MAX_LINE_CHARS = 700

export interface SourceMemberSummary {
  kind: 'method' | 'constructor'
  name: string
  occurrence: number
  startLine: number
  endLine: number
  signature: string
}

export interface SourceReadResult {
  kind: 'vanilla' | 'mod'
  sourceLabel: string
  mapping: DetectedMapping
  className?: string
  member?: string
  memberKind?: 'method' | 'constructor'
  occurrence?: number
  /** 1-based lines of the resolved symbol (or requested mod-file range). */
  span: { startLine: number; endLine: number }
  /** The lines actually returned, after size limits. */
  visible: { startLine: number; endLine: number }
  code: string
  fileLineCount: number
  truncated: boolean
  members?: SourceMemberSummary[]
  notes: string[]
}

/**
 * Optional-field result instead of a discriminated union: tsconfig does not
 * enable strictNullChecks, so `ok` alone does not narrow for callers.
 */
export interface SourceReadOutcome {
  ok: boolean
  value?: SourceReadResult
  code?: string
  message?: string
  selector?: SymbolSelector
}

export interface SourceGuideReadResult {
  journey: Omit<SourceJourney, 'stations'> & { stationCount: number }
  station: SourceStation
  stationIndex: number
  source?: SourceReadResult
  sourceUnavailable?: string
}

export interface SourceStatus {
  projectPath?: string
  projectReady: boolean
  mapping: DetectedMapping
  minecraftVersion: string
  loader: string
  ready: boolean
  sourceJars: Array<{ category: DiscoveredJar['category']; label: string }>
  canPrepare: boolean
  prepareTask?: 'genSources'
  atlasVersion: string
  atlasTargeted: boolean
  message: string
}

export interface SourceClassHit {
  className: string
  simpleName: string
  packageName: string
  category: 'minecraft' | 'fabric-api' | 'neoforge' | 'forge'
  score: number
}

function sourceJarsFor(projectPath: string, cacheRoot?: string): ReturnType<typeof discoverProjectJars> {
  const discovered = discoverProjectJars(projectPath, { cacheRoot })
  // "other" jars are third-party libraries; they are not Minecraft sources and
  // must not become readable just because they happen to sit in a cache.
  const sources = discovered.jars.filter((jar) => jar.isSources && jar.category !== 'other')
  return { ...discovered, jars: sources }
}

function jarLabel(jar: DiscoveredJar): string {
  if (jar.category === 'minecraft') return 'Minecraft'
  if (jar.category === 'fabric-api') return 'Fabric API'
  if (jar.category === 'neoforge') return 'NeoForge'
  return 'Forge'
}

export function sourceStatus(projectPath: string | undefined, options: { cacheRoot?: string } = {}): SourceStatus {
  const atlasVersion = '1.21.4'
  if (!projectPath) {
    return {
      projectReady: false, mapping: 'unknown', minecraftVersion: '', loader: 'unknown',
      ready: false, sourceJars: [], canPrepare: false, atlasVersion, atlasTargeted: false,
      message: '先绑定一个工程，才能在本机准备并阅读它的 Minecraft 源码。'
    }
  }
  const project = inspectFabricProject(projectPath)
  if (!project.valid) {
    return {
      projectPath: project.path, projectReady: false, mapping: project.mapping, minecraftVersion: project.minecraftVersion || '', loader: project.loader ?? 'unknown',
      ready: false, sourceJars: [], canPrepare: false, atlasVersion, atlasTargeted: false,
      message: '当前目录还不是可识别的模组工程，导览故事仍可阅读。'
    }
  }
  const discovered = sourceJarsFor(project.path, options.cacheRoot)
  const sources = [...new Map(discovered.jars.map((jar) => [`${jar.category}:${jarLabel(jar)}`, jar])).values()]
  const ready = sources.some((jar) => jar.category === 'minecraft')
  const canPrepare = project.loader === 'fabric' && Boolean(project.wrapperPath)
  return {
    projectPath: project.path,
    projectReady: true,
    mapping: discovered.mapping,
    minecraftVersion: discovered.minecraftVersion,
    loader: discovered.loader,
    ready,
    sourceJars: sources.map((jar) => ({ category: jar.category, label: jarLabel(jar) })),
    canPrepare,
    ...(canPrepare ? { prepareTask: 'genSources' as const } : {}),
    atlasVersion,
    atlasTargeted: Boolean(discovered.minecraftVersion) && discovered.minecraftVersion === atlasVersion,
    message: ready
      ? `本机源码已就绪：Minecraft ${discovered.minecraftVersion || '未知版本'} · ${discovered.mapping === 'unknown' ? '映射未知' : discovered.mapping}。`
      : canPrepare
        ? '本机还没有这个工程的 Minecraft 源码。准备一次后会留在本机缓存，不会写进工程或插件。'
        : '本机没有找到与当前工程匹配的源码包；可以用导览了解概念，或先让工程完成一次编译。'
  }
}

function atlasAnchorSelector(anchor: SourceAnchor, mapping: DetectedMapping, version: string): { selector?: SymbolSelector; reason?: string } {
  if (!version || !anchor.targetVersions.includes(version)) {
    return { reason: `这条导览的源码位置针对 ${anchor.targetVersions.join('、')}；当前工程是 ${version || '未知版本'}，先不跳转。` }
  }
  if (mapping !== 'mojmap' && mapping !== 'yarn') return { reason: '还没有识别出工程的映射（Mojmap 或 Yarn），暂时无法定位这段源码。' }
  const selector = anchor[mapping]
  if (!selector) return { reason: `这条导览还没有 ${mapping} 映射下的源码位置。` }
  return { selector }
}

function clipLines(raw: string, spanStart: number, spanEnd: number, maxLines: number, context = 0): {
  code: string
  visible: { startLine: number; endLine: number }
  fileLineCount: number
  truncated: boolean
} {
  const lines = raw.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n')
  const fileLineCount = lines.length
  const targetStart = Math.max(1, Math.min(spanStart, fileLineCount))
  const targetEnd = Math.max(targetStart, Math.min(spanEnd, fileLineCount))
  // A small dimmed context above and below lets the illuminated method sit
  // inside real source instead of appearing as an isolated code fragment.
  const start = Math.max(1, targetStart - Math.max(0, context))
  const end = Math.min(fileLineCount, targetEnd + Math.max(0, context))
  const visibleEnd = Math.min(end, start + Math.max(1, maxLines) - 1)
  const text = lines.slice(start - 1, visibleEnd).map((line) => line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)} …` : line).join('\n')
  return {
    code: text,
    visible: { startLine: start, endLine: visibleEnd },
    fileLineCount,
    truncated: visibleEnd < targetEnd
  }
}

function memberList(methods: JavaMethodOutline[]): SourceMemberSummary[] {
  const seen = new Map<string, number>()
  return methods.slice(0, 80).map((method) => {
    const occurrence = method.occurrence || ((seen.get(method.name) ?? 0) + 1)
    seen.set(method.name, occurrence)
    return { kind: method.kind, name: method.name, occurrence, startLine: method.startLine, endLine: method.endLine, signature: method.signature }
  })
}

function readVanillaFromJars(jars: DiscoveredJar[], mapping: DetectedMapping, selector: SymbolSelector): SourceReadOutcome {
  const topLevel = selector.className.split('$')[0]
  const entryName = `${topLevel.replaceAll('.', '/')}.java`
  for (const jar of jars) {
    let entries: ZipEntryMeta[]
    try { entries = readZipDirectory(jar.path) } catch { continue }
    const entry = entries.find((candidate) => candidate.name === entryName)
    if (!entry) continue
    const text = readZipEntryText(jar.path, entry, MAX_SOURCE_BYTES)
    if (text === undefined) return { ok: false, code: 'SOURCE_TOO_LARGE', message: '这份源码文件超过了阅读上限，无法在页面里安全展开。' }
    const located = locateJavaTarget(text, selector)
    if (!('target' in located)) {
      return { ok: false, code: located.code, message: located.message }
    }
    const target = located.target
    const span = { startLine: target.startLine, endLine: target.endLine }
    const maxLines = target.method ? MAX_READ_LINES : MAX_CLASS_PREVIEW_LINES
    const clipped = clipLines(text, span.startLine, span.endLine, maxLines, target.method ? 4 : 0)
    return {
      ok: true,
      value: {
        kind: 'vanilla',
        sourceLabel: `${jarLabel(jar)} ${sourceSelectorVersion(jar)}· ${mapping === 'mojmap' ? 'Mojmap' : mapping === 'yarn' ? 'Yarn' : '原始'} 源码`.trim(),
        mapping,
        className: selector.className,
        ...(selector.member ? { member: selector.member } : {}),
        ...(selector.memberKind ? { memberKind: selector.memberKind } : {}),
        ...(selector.occurrence ? { occurrence: selector.occurrence } : {}),
        span,
        visible: clipped.visible,
        code: clipped.code,
        fileLineCount: clipped.fileLineCount,
        truncated: clipped.truncated,
        members: memberList(target.type.methods),
        notes: []
      }
    }
  }
  return { ok: false, code: 'SOURCE_NOT_FOUND', message: `本机源码包里没有 ${selector.className}；可能当前源码不完整，或这类不属于已准备好的 Minecraft 源码。` }
}

function sourceSelectorVersion(jar: DiscoveredJar): string {
  const match = path.basename(jar.path).match(/1\.\d+(?:\.\d+)?/)
  return match ? `${match[0]} ` : ''
}

export function readVanillaSource(projectPath: string, selector: SymbolSelector, options: { cacheRoot?: string } = {}): SourceReadOutcome {
  const discovered = sourceJarsFor(projectPath, options.cacheRoot)
  if (discovered.jars.length === 0) return { ok: false, code: 'SOURCE_NOT_READY', message: '本机还没有可用的源码包。' }
  return readVanillaFromJars(discovered.jars, discovered.mapping, selector)
}

/** Resolve a curated station's selector for this exact project/version. */
export function readStationSource(projectPath: string, journeyId: string, stationId: string, options: { cacheRoot?: string } = {}): SourceReadOutcome {
  const found = findSourceStation(journeyId, stationId)
  if (!found) return { ok: false, code: 'STATION_NOT_FOUND', message: '没有找到这一站导览。' }
  if (!found.station.source) return { ok: false, code: 'NO_SOURCE', message: found.station.noSourceReason || '这一站没有对应的原版源码。' }
  const discovered = sourceJarsFor(projectPath, options.cacheRoot)
  const selected = atlasAnchorSelector(found.station.source, discovered.mapping, discovered.minecraftVersion)
  if (!selected.selector) return { ok: false, code: 'SOURCE_UNAVAILABLE', message: selected.reason || '这一站暂时无法定位源码。' }
  if (discovered.jars.length === 0) return { ok: false, code: 'SOURCE_NOT_READY', message: '本机还没有可用的 Minecraft 源码包。', selector: selected.selector }
  const read = readVanillaFromJars(discovered.jars, discovered.mapping, selected.selector)
  if (!read.ok) return { ...read, selector: selected.selector }
  return { ok: true, value: { ...read.value, notes: [] } }
}

export function readGuideStation(journeyId: string, stationId: string): SourceGuideReadResult | undefined {
  const found = findSourceStation(journeyId, stationId)
  if (!found) return undefined
  const { stations, ...journey } = found.journey
  return {
    journey: { ...journey, stationCount: stations.length },
    station: found.station,
    stationIndex: found.index
  }
}

function normaliseModRelative(relativePath: string): string {
  const normal = relativePath.replaceAll('\\', '/').replace(/^\.\//, '')
  if (!normal || normal.includes('\0') || path.posix.isAbsolute(normal) || /^[A-Za-z]:/.test(normal)) throw Object.assign(new Error('只能读取当前工程里的相对路径。'), { code: 'SOURCE_PATH_INVALID' })
  if (normal.split('/').some((part) => part === '..')) throw Object.assign(new Error('源码路径不能跳出当前工程。'), { code: 'SOURCE_PATH_INVALID' })
  if (!normal.toLowerCase().endsWith('.java')) throw Object.assign(new Error('源码页只读取工程里的 Java 文件。'), { code: 'SOURCE_PATH_INVALID' })
  return normal
}

/**
 * Read a Java file that belongs to the current project. Symlinks are resolved
 * before the containment check so a link cannot expose a file outside it.
 */
export function readModSource(projectPath: string, relativePath: string, options: { lineStart?: number; lineEnd?: number; mapping?: DetectedMapping } = {}): SourceReadOutcome {
  try {
    let relative: string
    try { relative = normaliseModRelative(relativePath) } catch (cause) {
      return { ok: false, code: 'SOURCE_PATH_INVALID', message: String((cause as Error).message) }
    }
    const rootReal = realpathSync(path.resolve(projectPath))
    const file = path.resolve(rootReal, relative)
    if (!existsSync(file)) return { ok: false, code: 'SOURCE_NOT_FOUND', message: '工程里还没有这个文件：' + relative }
    const fileReal = realpathSync(file)
    const containment = path.relative(rootReal, fileReal)
    if (!containment || containment.startsWith('..') || path.isAbsolute(containment)) return { ok: false, code: 'SOURCE_PATH_INVALID', message: '源码路径不能跳出当前工程。' }
    const stat = statSync(fileReal)
    if (!stat.isFile() || stat.size > MAX_MOD_BYTES) return { ok: false, code: 'SOURCE_TOO_LARGE', message: '这个文件太大，无法在源码页里展开。' }
    const text = readFileSync(fileReal, 'utf8')
    const lineCount = text.split(/\r?\n/).length
    const requestedStart = Number.isInteger(options.lineStart) ? Math.max(1, Math.min(options.lineStart as number, lineCount)) : 1
    const requestedEnd = Number.isInteger(options.lineEnd) ? Math.max(requestedStart, Math.min(options.lineEnd as number, lineCount)) : Math.min(lineCount, MAX_CLASS_PREVIEW_LINES)
    const clipped = clipLines(text, requestedStart, requestedEnd, MAX_READ_LINES, options.lineStart ? 3 : 0)
    return {
      ok: true,
      value: {
        kind: 'mod',
        sourceLabel: containment.replaceAll('\\', '/'),
        mapping: options.mapping ?? 'unknown',
        span: { startLine: requestedStart, endLine: requestedEnd },
        visible: clipped.visible,
        code: clipped.code,
        fileLineCount: clipped.fileLineCount,
        truncated: clipped.truncated,
        notes: []
      }
    }
  } catch (cause) {
    return { ok: false, code: 'SOURCE_READ_FAILED', message: cause instanceof Error ? cause.message : String(cause) }
  }
}

export type SourceTarget =
  | ({ kind: 'vanilla' } & SymbolSelector)
  | { kind: 'mod'; path: string; lineStart?: number; lineEnd?: number }

export function readSourceTarget(projectPath: string, target: SourceTarget, options: { cacheRoot?: string } = {}): SourceReadOutcome {
  if (target.kind === 'mod') return readModSource(projectPath, target.path, { lineStart: target.lineStart, lineEnd: target.lineEnd })
  return readVanillaSource(projectPath, target, options)
}

/** Search classes that actually have source available for this project. */
export function searchSourceClasses(projectPath: string, query: string, options: { cacheRoot?: string; limit?: number } = {}): { ready: boolean; mapping: DetectedMapping; hits: SourceClassHit[] } {
  const discovered = sourceJarsFor(projectPath, options.cacheRoot)
  const normal = query.trim().toLowerCase()
  if (!normal) return { ready: discovered.jars.length > 0, mapping: discovered.mapping, hits: [] }
  const terms = normal.split(/[\s.$]+/).filter(Boolean)
  const hits: SourceClassHit[] = []
  const seen = new Set<string>()
  for (const jar of discovered.jars) {
    if (jar.category === 'other') continue
    let entries: ZipEntryMeta[]
    try { entries = readZipDirectory(jar.path) } catch { continue }
    for (const entry of entries) {
      if (!entry.name.endsWith('.java') || entry.name.includes('$') || /(?:^|\/)(?:package-info|module-info)\.java$/.test(entry.name)) continue
      const className = entry.name.slice(0, -5).replaceAll('/', '.')
      if (seen.has(className)) continue
      const simpleName = className.split('.').at(-1) || className
      const packageName = className.slice(0, Math.max(0, className.length - simpleName.length - 1))
      const classLower = className.toLowerCase()
      const simpleLower = simpleName.toLowerCase()
      let score = 0
      if (classLower === normal) score = 200
      else if (simpleLower === normal) score = 165
      else if (simpleLower.startsWith(normal)) score = 120
      else if (simpleLower.includes(normal)) score = 90
      else if (terms.length > 1 && terms.every((term) => classLower.includes(term))) score = 55 + terms.filter((term) => simpleLower.includes(term)).length * 15
      if (score === 0) continue
      if (jar.category === 'minecraft') score += 16
      if (/\.(?:impl|mixin|internal)\./i.test(className)) score -= 30
      seen.add(className)
      hits.push({ className, simpleName, packageName, category: jar.category as SourceClassHit['category'], score })
    }
  }
  hits.sort((a, b) => b.score - a.score || a.className.length - b.className.length || a.className.localeCompare(b.className))
  return { ready: discovered.jars.length > 0, mapping: discovered.mapping, hits: hits.slice(0, Math.max(1, Math.min(30, options.limit ?? 12))) }
}

export interface SourceSearchResult {
  query: string
  guides: ReturnType<typeof searchSourceAtlas>
  classes: SourceClassHit[]
  sourceReady: boolean
  atlasTargeted: boolean
}

export function searchSource(projectPath: string | undefined, query: string, options: { cacheRoot?: string } = {}): SourceSearchResult {
  const classes = projectPath
    ? searchSourceClasses(projectPath, query, options)
    : { ready: false, hits: [] as SourceClassHit[] }
  const status = sourceStatus(projectPath, options)
  return {
    query,
    guides: searchSourceAtlas(query),
    classes: classes.hits,
    sourceReady: classes.ready,
    atlasTargeted: status.atlasTargeted
  }
}

export function listSourceJourneys(): readonly SourceJourney[] {
  return SOURCE_JOURNEYS
}

export function sourceJourneySummary(journey: SourceJourney): Omit<SourceJourney, 'stations'> & { stationCount: number } {
  const { stations, ...summary } = journey
  return { ...summary, stationCount: stations.length }
}

export { findSourceJourney, findSourceStation, searchSourceAtlas }
