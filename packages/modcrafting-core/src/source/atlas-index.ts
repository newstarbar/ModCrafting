/**
 * Source atlas index: the whole of Minecraft as nested cards, without code.
 *
 * The index reads the project's own Minecraft jar (the one Loom already put on
 * disk for this exact version and mapping) and turns it into a tree:
 *
 *   domain -> package -> class -> method / field / inner class
 *
 * Weights are bytecode size, which is the closest thing to "how much of the
 * game lives here" a name-only index can measure. Relationships come from the
 * call targets recorded in each method's bytecode, so "A calls B" on a card is
 * a fact read from the jar rather than a guess from the names.
 *
 * The game half is built once per jar and cached; the project's own files are
 * layered on top on every request, so editing a mod never re-reads the game.
 *
 * Nothing here stores or returns source text. It reads class files, which hold
 * names, signatures and call targets, and it keeps only those.
 */

import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { discoverProjectJars, type DiscoveredJar } from '../api-intel/classpath-index.ts'
import { readZipArchiveEntries, readZipDirectory, type ZipEntryMeta } from '../api-intel/jar-reader.ts'
import type { SourceChangeStatus, SourceJourneyState } from '../contracts.ts'
import { inspectFabricProject } from '../node.ts'
import {
  ACC_ABSTRACT,
  ACC_ANNOTATION,
  ACC_ENUM,
  ACC_FINAL,
  ACC_INTERFACE,
  ACC_PROTECTED,
  ACC_PUBLIC,
  ACC_STATIC,
  ACC_SYNTHETIC,
  parseClassFile,
  splitMethodDescriptor,
  type ClassFileInfo,
  type ClassRef
} from './classfile.ts'
import {
  ATLAS_ALIASES,
  ATLAS_CLASS_GLOSS,
  ATLAS_DOMAINS,
  ATLAS_DOMAIN_RULES,
  ATLAS_MECHANISMS,
  ATLAS_METHOD_GLOSS,
  ATLAS_PACKAGE_GLOSS,
  ATLAS_TYPE_GLOSS,
  type AtlasMechanism
} from './atlas-gloss.ts'
import { describeSourceSpot } from './spots.ts'
import { outlineJava, type JavaOutline, type JavaTypeOutline } from './java-outline.ts'

export type AtlasNodeKind = 'domain' | 'package' | 'class' | 'method' | 'field' | 'modfile' | 'modclass' | 'modmember'

/** What a card *is* in everyday terms; the UI shows this instead of a raw kind. */
export type AtlasNature = '领域' | '包' | '类' | '接口' | '枚举' | '注解' | '方法' | '构造' | '字段' | '文件'

export interface AtlasNode {
  id: string
  kind: AtlasNodeKind
  nature: AtlasNature
  name: string
  /** One plain-language line; curated where it exists, otherwise generated. */
  gloss: string
  /** True when `gloss` came from the curated wording rather than a template. */
  curated: boolean
  /** Fully qualified name for classes and members; package name for packages. */
  path?: string
  /** Descriptor of a method or field, shown as the technical signature. */
  signature?: string
  /** Parameter type names in order, for the input side of a method card. */
  parameters?: string[]
  /** Return type name, for the output side of a method card. */
  returns?: string
  /** Rough size on disk / in bytecode; drives every card's area. */
  weight: number
  /** Member count for classes, class count for packages, call sites for methods. */
  count: number
  domain: string
  /** Owner card for members and inner classes, file for mod classes. */
  owner?: string
  /** Superclass simple name for classes, defining class for members. */
  parentName?: string
  /** Outer class name for an inner class and its members. */
  outer?: string
  /** Package that holds a class card, for the hover readout. */
  packageName?: string
  /** True for methods a mod is expected to be able to override. */
  open?: boolean
  /** Enum constants a class declares. */
  constants?: number
  /** Members that exist but are not shown as cards (private or package-private). */
  hidden?: number
  flags: string[]
  /** Ids of the cards directly inside this one, largest first. */
  children?: string[]
  /** Curated stage-by-stage explanation for a few core methods. */
  mechanism?: AtlasMechanism
  /** Mod files that mention this name (classes and members only). */
  modFiles?: string[]
  /** Mod project file this node belongs to. */
  modPath?: string
}

export type AtlasRelationKind = 'call' | 'read' | 'write' | 'create' | 'use' | 'inherit' | 'implement' | 'member' | 'file' | 'override' | 'mixin'

export interface AtlasRelation {
  id: string
  from: string
  to: string
  kind: AtlasRelationKind
  /** Direction relative to the card the relations are shown for. */
  dir: 'in' | 'out'
  /** How many call sites back this edge. */
  count: number
}

export interface AtlasStatus {
  ready: boolean
  /** Why the atlas is empty, in plain language. */
  message: string
  minecraftVersion: string
  mapping: string
  jarLabel?: string
  classCount: number
  packageCount: number
  methodCount: number
  modFileCount: number
  /** Class count per domain, for the coverage strip. */
  domainCounts: Record<string, number>
}

export interface AtlasIndex {
  /** Tree root id; always `root`. */
  root: string
  nodes: Record<string, AtlasNode>
  /** Ids of the top-level domain cards, in reading order. */
  domains: string[]
  status: AtlasStatus
  /** Changes whenever the jar or a mod file changes, so the browser can refetch. */
  revision: string
}

/** A node as sent to the browser: no child list, no mechanism text. */
export interface AtlasNodeView extends Omit<AtlasNode, 'children' | 'mechanism'> {
  childCount: number
  /** The largest cards inside this one, for the nested blocks drawn on a tile. */
  preview: Array<{ id: string; name: string; weight: number; gloss: string; nature: AtlasNature }>
}

export interface AtlasRelationView extends AtlasRelation {
  target: AtlasNodeView
}

export interface AtlasNodeDetail {
  node: AtlasNodeView & { mechanism?: AtlasMechanism }
  relations: AtlasRelationView[]
  /** One page of child cards, largest first. */
  children: AtlasNodeView[]
  childTotal: number
  /** Upward path, root first. */
  trail: AtlasNodeView[]
  /** Plain meanings for parameter and return types. */
  typeGlosses: Record<string, string>
  /** Names this class extends or implements. */
  supertypes: string[]
  /** For a method: the game names it touches, in the order the bytecode first reaches them. */
  trace: Array<{ id: string; kind: AtlasRelationKind; label: string }>
}

export interface AtlasHit {
  id: string
  name: string
  kind: AtlasNodeKind
  nature: AtlasNature
  path?: string
  gloss: string
  score: number
}

/** What the Agent reported, mapped onto atlas cards. */
export interface AtlasLive {
  looks: Array<{ id: string; at: string; via: 'tool' | 'api'; reason?: string; label: string; nodeId?: string; trail: Array<{ id: string; name: string }> }>
  changes: Array<{
    id: string
    title: string
    current: string
    desired: string
    status: SourceChangeStatus
    updatedAt: string
    nodeId?: string
    trail: Array<{ id: string; name: string }>
    modNodeIds: string[]
    /** Mod files the Agent said it would touch. */
    modFiles: string[]
    /** The subset the workbench actually saw change on disk. */
    observedFiles: string[]
    verificationJobId?: string
  }>
}

/* ------------------------------------------------------------------ limits */

const MAX_MOD_FILES = 400
const MAX_MOD_FILE_BYTES = 400 * 1024
const MAX_RELATIONS = 8
const MAX_SEARCH_HITS = 24
/** Nested blocks kept for the focused card / for the cards that are large enough to show them. */
const MAX_PREVIEW = 40
/** How many children a card lists inside itself, so a big card shows what it holds. */
const CHILD_PREVIEW = 36
const CHILDREN_WITH_PREVIEW = 48
/** Every class opens onto its own members, so no card ever leads to an empty stage. */
const MAX_CHILDREN_PAGE = 600
/** How long a resolved project state is trusted before it is re-checked. */
const RESOLVE_WINDOW_MS = 2000
const MAX_CLASS_BYTES = 4 * 1024 * 1024
const READ_CHUNK = 400

/* ----------------------------------------------------------------- helpers */

function simpleName(qualified: string): string {
  const cut = qualified.lastIndexOf('.')
  return cut < 0 ? qualified : qualified.slice(cut + 1)
}

/** `net/minecraft/block/AbstractBlock$Settings` -> `net.minecraft.block.AbstractBlock.Settings`. */
function qualifiedOf(internal: string): string {
  return internal.replaceAll('/', '.').replaceAll('$', '.')
}

function camelWords(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_.$]+/g, ' ')
    .trim() || name
}

/** The same words, but as a phrase: `Submersion Type` reads better than `SubmersionType`. */
function splitCamel(name: string): string[] {
  return camelWords(name).split(' ').filter(Boolean)
}

function camelPhrase(name: string): string {
  const words = splitCamel(name)
  if (words.length === 0) return ''
  // `moveBy` reads as one word, not "move by".
  const glued = new Set(['by', 'to', 'in', 'on', 'at', 'for', 'from', 'with', 'into', 'over', 'up', 'down', 'out', 'off'])
  const merged: string[] = []
  for (const word of words) {
    if (glued.has(word) && merged.length > 0) merged[merged.length - 1] += word.charAt(0).toUpperCase() + word.slice(1)
    else merged.push(word)
  }
  const phrase = merged.join(' ')
  return phrase.charAt(0).toLowerCase() + phrase.slice(1)
}

function fnv1a(value: string, seed: number): number {
  let hash = seed >>> 0
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

/** Stable, collision-resistant card id. Two independent 32-bit hashes give 64 bits. */
export function atlasId(prefix: string, value: string): string {
  return `${prefix}:${fnv1a(value, 0x811c9dc5).toString(36)}${fnv1a(value, 0x9747b28c).toString(36)}`
}

const METHOD_NAME_HINTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^tick$/, '每游戏刻推进一次'],
  [/^(do)?Tick$/, '每游戏刻更新一次'],
  [/^get(?=[A-Z])/, '读取'],
  [/^set(?=[A-Z])/, '设置'],
  [/^is(?=[A-Z])/, '判断'],
  [/^has(?=[A-Z])/, '判断是否含有'],
  [/^can(?=[A-Z])/, '判断能不能'],
  [/^should(?=[A-Z])/, '判断是否应该'],
  [/^on(?=[A-Z])/, '收到事件时响应'],
  [/^handle(?=[A-Z])/, '处理收到的'],
  [/^read(?=[A-Z])/, '读取并解析'],
  [/^write(?=[A-Z])/, '写出'],
  [/^save/, '写入存档'],
  [/^load/, '从存档或文件载入'],
  [/^create(?=[A-Z])/, '创建'],
  [/^make(?=[A-Z])/, '生成'],
  [/^build(?=[A-Z])/, '构建'],
  [/^add(?=[A-Z])/, '加入'],
  [/^remove(?=[A-Z])/, '移除'],
  [/^try(?=[A-Z])/, '尝试'],
  [/^use(?=[A-Z])/, '使用'],
  [/^interact/, '交互'],
  [/^damage$|^hurt$/, '受到伤害'],
  [/^attack/, '发起攻击'],
  [/^render/, '绘制'],
  [/^draw/, '绘制'],
  [/^update/, '更新'],
  [/^init/, '初始化'],
  [/^register/, '登记'],
  [/^copy/, '复制'],
  [/^writeNbt$|^toNbt$|^saveAdditional$/, '写进 NBT'],
  [/^fromNbt$|^readNbt$|^loadAdditional$/, '从 NBT 读出'],
  [/^send[A-Z]/, '发送'],
  [/^receive[A-Z]/, '接收'],
  [/^encode/, '编码'],
  [/^decode/, '解码'],
  [/^apply[A-Z]/, '应用'],
  [/^calculate|^compute/, '计算'],
  [/^find[A-Z]/, '查找'],
  [/^contains/, '判断是否包含'],
  [/^of$/, '由参数构造'],
  [/^parse/, '解析'],
  [/^validate|^check/, '校验'],
  [/^reset/, '重置'],
  [/^move(?=[A-Z])/, '移动'],
  [/^process/, '处理'],
  [/^refresh/, '刷新'],
  [/^spawn/, '生成'],
  [/^drop/, '掉落'],
  [/^push/, '推入'],
  [/^pop/, '取出'],
  [/^clear/, '清空'],
  [/^close/, '关闭'],
  [/^open/, '打开'],
  [/^start/, '开始'],
  [/^stop/, '停止'],
  [/^pause/, '暂停'],
  [/^resume/, '继续'],
  [/^release/, '释放'],
  [/^acquire/, '获取'],
  [/^resolve/, '解析出'],
  [/^convert/, '转换'],
  [/^insert/, '插入'],
  [/^replace/, '替换'],
  [/^mark/, '标记']
]

function methodGloss(className: string, method: { name: string }): { gloss: string; curated: boolean } {
  const curated = ATLAS_METHOD_GLOSS[`${className}#${method.name}`]
  if (curated) return { gloss: curated, curated: true }
  if (method.name === '<init>') return { gloss: '构造一个实例', curated: false }
  if (method.name === '<clinit>') return { gloss: '类加载时准备静态数据', curated: false }
  if (/^method_\d+$/.test(method.name)) return { gloss: '没有公开名字的内部方法（映射里仍是编号）', curated: false }
  if (/^lambda\$/.test(method.name)) return { gloss: '为某处传入的函数体', curated: false }
  for (const [pattern, meaning] of METHOD_NAME_HINTS) {
    if (pattern.test(method.name)) {
      // Split the whole name first, then drop the leading word the hint covers:
      // `moveBy` becomes "move By", so removing "move" leaves "By", not "by".
      const words = splitCamel(method.name)
      const prefix = method.name.match(pattern)?.[0] || ''
      const kept = prefix ? words.slice(1) : words
      // `moveBy` loses "move" but keeps "By": the tail is part of the verb.
      const rest = kept.join(' ').toLowerCase()
      return { gloss: rest ? `${meaning} ${rest}` : meaning, curated: false }
    }
  }
  return { gloss: camelPhrase(method.name), curated: false }
}

function classNature(info: ClassFileInfo): AtlasNature {
  if (info.flags & ACC_ANNOTATION) return '注解'
  if (info.flags & ACC_INTERFACE) return '接口'
  if (info.flags & ACC_ENUM) return '枚举'
  return '类'
}

function classFlags(info: ClassFileInfo): string[] {
  const flags: string[] = []
  if (info.flags & ACC_ABSTRACT) flags.push('抽象')
  if (info.flags & ACC_FINAL) flags.push('最终')
  return flags
}

function memberFlags(flags: number): string[] {
  const result: string[] = []
  if (flags & ACC_STATIC) result.push('静态')
  if (flags & ACC_ABSTRACT) result.push('抽象')
  if (flags & ACC_FINAL) result.push('最终')
  return result
}

function typeSimple(descriptor: string): string {
  const depth = (descriptor.match(/^\[+/) || [''])[0].length
  const base = descriptor.slice(depth)
  let name = base
  if (base.startsWith('L') && base.endsWith(';')) name = simpleName(qualifiedOf(base.slice(1, -1)))
  else if (base === 'Z') name = 'boolean'
  else if (base === 'B') name = 'byte'
  else if (base === 'C') name = 'char'
  else if (base === 'S') name = 'short'
  else if (base === 'I') name = 'int'
  else if (base === 'J') name = 'long'
  else if (base === 'F') name = 'float'
  else if (base === 'D') name = 'double'
  else if (base === 'V') name = 'void'
  return `${'[]'.repeat(depth)}${name}`
}

function domainFor(packageName: string): string {
  let best = ''
  let domain = 'core'
  for (const [prefix, id] of ATLAS_DOMAIN_RULES) {
    if ((packageName === prefix || packageName.startsWith(`${prefix}.`)) && prefix.length > best.length) {
      best = prefix
      domain = id
    }
  }
  return domain
}

function relationKindOf(ref: ClassRef): AtlasRelationKind {
  return ref.kind === 'invoke' ? 'call' : ref.kind === 'get' ? 'read' : ref.kind === 'put' ? 'write' : 'create'
}

function byWeight(nodes: Record<string, AtlasNode>, a: string, b: string): number {
  return (nodes[b].weight - nodes[a].weight) || nodes[a].name.localeCompare(nodes[b].name)
}

/* --------------------------------------------------------------- the index */

interface IndexedClass {
  info: ClassFileInfo
  id: string
  /** `net/minecraft/block/AbstractBlock$AbstractBlockState`. */
  internal: string
  /** `net.minecraft.block.AbstractBlock.AbstractBlockState`. */
  qualified: string
  packageName: string
  /** Display name: `AbstractBlockState`. */
  name: string
  outerInternal?: string
  outerName?: string
  weight: number
}

interface ModFile {
  path: string
  text: string
  mtimeMs: number
}

interface Edge {
  id: string
  kind: AtlasRelationKind
  count: number
}

/** Lookup tables and edges. The game half is immutable once built. */
interface AtlasSide {
  classByInternal: Map<string, IndexedClass>
  /** Class card -> `name + descriptor` -> member card. */
  methodsOf: Map<string, Map<string, string>>
  fieldsOf: Map<string, Map<string, string>>
  /** `Outer.Inner`, `Outer$Inner` and internal spellings -> class card. */
  byQualified: Map<string, string>
  /** Simple name of a top-level class -> class cards with that name. */
  bySimple: Map<string, string[]>
  info: Map<string, ClassFileInfo>
  /** Member card -> the methods that touch it, keyed by `from|kind`. */
  reverse: Map<string, Map<string, Edge>>
  classIn: Map<string, Map<string, number>>
  classOut: Map<string, Map<string, number>>
  packageIn: Map<string, Map<string, number>>
  packageOut: Map<string, Map<string, number>>
  domainIn: Map<string, Map<string, number>>
  domainOut: Map<string, Map<string, number>>
  parent: Map<string, string>
}

interface GameAtlas {
  revision: string
  nodes: Record<string, AtlasNode>
  /** Game domain ids (the mod domain is layered on per request). */
  domains: string[]
  side: AtlasSide
  status: AtlasStatus
}

interface GameInput {
  minecraftVersion: string
  mapping: string
  jarLabel?: string
  /** Read lazily so a missing jar never touches class files. */
  jarPath?: string
  classes?: IndexedClass[]
}

function indexedClass(info: ClassFileInfo, weight: number): IndexedClass {
  const internal = info.name
  const qualified = qualifiedOf(internal)
  const slash = internal.lastIndexOf('/')
  const packageName = slash < 0 ? '' : internal.slice(0, slash).replaceAll('/', '.')
  const simple = slash < 0 ? internal : internal.slice(slash + 1)
  const dollar = simple.lastIndexOf('$')
  return {
    info,
    id: atlasId('c', internal),
    internal,
    qualified,
    packageName,
    name: dollar < 0 ? simple : simple.slice(dollar + 1),
    ...(dollar < 0 ? {} : { outerInternal: `${slash < 0 ? '' : internal.slice(0, slash + 1)}${simple.slice(0, dollar)}`, outerName: simple.slice(0, dollar) }),
    weight: Math.max(1, weight)
  }
}

/**
 * Stubs that carry no behaviour: package-info markers, Yarn's `unused.packageinfo`
 * copies of them, and anonymous inner classes (`Outer$1`) that have no readable name.
 */
function isStubClass(internal: string): boolean {
  return /(?:^|\/)package-info$/.test(internal) || /\.unused\./.test(internal) || /\/packageinfo\//.test(internal) || /\$\d+$/.test(internal)
}

function parseEntry(entry: ZipEntryMeta, bytes: Buffer): IndexedClass | undefined {
  let info: ClassFileInfo | undefined
  try { info = parseClassFile(bytes) } catch { info = undefined }
  if (!info || isStubClass(info.name)) return undefined
  return indexedClass(info, entry.uncompressedSize)
}

function* readSteps(jarPath: string): Generator<void, IndexedClass[]> {
  const classes: IndexedClass[] = []
  const entries = readZipDirectory(jarPath).filter((entry) => entry.name.endsWith('.class'))
  const archive = readFileSync(jarPath)
  for (let start = 0; start < entries.length; start += READ_CHUNK) {
    const chunk = entries.slice(start, start + READ_CHUNK)
    const blobs = readZipArchiveEntries(archive, chunk, MAX_CLASS_BYTES)
    for (let i = 0; i < chunk.length; i += 1) {
      const bytes = blobs[i]
      const item = bytes ? parseEntry(chunk[i], bytes) : undefined
      if (item) classes.push(item)
    }
    yield
  }
  return classes
}

/** The card a bytecode reference names: the exact member, or the class that declares it. */
function resolveCard(side: AtlasSide, ref: ClassRef): string | undefined {
  const owner = side.classByInternal.get(ref.owner)
  if (!owner || !side.byQualified.has(owner.internal)) return undefined
  if (ref.kind === 'new') return owner.id
  const direct = memberCard(side, owner.id, ref)
  if (direct) return direct
  const visited = new Set<string>([owner.internal])
  const queue: IndexedClass[] = []
  const enqueue = (internal: string): void => {
    const next = side.classByInternal.get(internal)
    if (next && !visited.has(next.internal)) queue.push(next)
  }
  if (owner.info.superName) enqueue(owner.info.superName)
  for (const face of owner.info.interfaces) enqueue(face)
  for (let i = 0; i < queue.length && visited.size < 24; i += 1) {
    const current = queue[i]
    if (visited.has(current.internal)) continue
    visited.add(current.internal)
    const found = memberCard(side, current.id, ref)
    if (found) return found
    if (current.info.superName) enqueue(current.info.superName)
    for (const face of current.info.interfaces) enqueue(face)
  }
  return owner.id
}

function memberCard(side: AtlasSide, classId: string, ref: ClassRef): string | undefined {
  if (ref.kind === 'invoke') return side.methodsOf.get(classId)?.get(`${ref.name}${ref.descriptor}`)
  return side.fieldsOf.get(classId)?.get(ref.name)
}

function* buildGameSteps(input: GameInput): Generator<void, GameAtlas> {
  const nodes: Record<string, AtlasNode> = {}
  const classes = input.jarPath ? yield* readSteps(input.jarPath) : (input.classes || [])
  const classByInternal = new Map<string, IndexedClass>()
  for (const item of classes) classByInternal.set(item.internal, item)

  const domainIds = new Map<string, string>()
  const domainChildren = new Map<string, string[]>()
  const domainOfPackage = new Map<string, string>()
  const counts: Record<string, number> = {}
  const methodsOf = new Map<string, Map<string, string>>()
  const fieldsOf = new Map<string, Map<string, string>>()
  let methodCount = 0

  for (const domain of ATLAS_DOMAINS) {
    const id = `d:${domain.id}`
    domainIds.set(domain.id, id)
    domainChildren.set(id, [])
    counts[domain.id] = 0
  }

  const byPackage = new Map<string, IndexedClass[]>()
  const innerByOuter = new Map<string, IndexedClass[]>()
  for (const item of classes) {
    const list = byPackage.get(item.packageName)
    if (list) list.push(item)
    else byPackage.set(item.packageName, [item])
    if (item.outerInternal && classByInternal.has(item.outerInternal)) {
      const inner = innerByOuter.get(item.outerInternal)
      if (inner) inner.push(item)
      else innerByOuter.set(item.outerInternal, [item])
    }
  }
  for (const packageName of byPackage.keys()) domainOfPackage.set(packageName, domainFor(packageName))

  const classNode = (item: IndexedClass): AtlasNode => {
    const curated = ATLAS_CLASS_GLOSS[item.qualified]
    const nature = classNature(item.info)
    const superSimple = item.info.superName ? simpleName(qualifiedOf(item.info.superName)) : ''
    const plainSuper = superSimple && superSimple !== 'Object' && superSimple !== 'Record' && superSimple !== 'Enum' && superSimple !== 'Throwable'
    return {
      id: item.id,
      kind: 'class',
      nature,
      name: item.name,
      gloss: curated || (plainSuper ? `继承自 ${superSimple} 的${nature}` : camelWords(item.name)),
      curated: Boolean(curated),
      path: item.qualified,
      weight: item.weight,
      count: 0,
      domain: domainOfPackage.get(item.packageName) || 'core',
      ...(superSimple ? { parentName: superSimple } : {}),
      ...(item.outerName ? { outer: item.outerName } : {}),
      packageName: item.packageName,
      constants: item.info.fields.filter((field) => field.flags & ACC_ENUM).length,
      hidden: item.info.methods.filter((method) => !(method.flags & ACC_SYNTHETIC) && !(method.flags & (ACC_PUBLIC | ACC_PROTECTED))).length
        + item.info.fields.filter((field) => !(field.flags & ACC_SYNTHETIC) && !(field.flags & (ACC_PUBLIC | ACC_PROTECTED))).length,
      flags: classFlags(item.info)
    }
  }

  const memberNodes = (item: IndexedClass): string[] => {
    const ids: string[] = []
    const visible = (flags: number): boolean => !(flags & ACC_SYNTHETIC) && Boolean(flags & (ACC_PUBLIC | ACC_PROTECTED))
    const methods = item.info.methods.filter((method) => visible(method.flags)).sort((a, b) => b.codeSize - a.codeSize || a.name.localeCompare(b.name))
    const fields = item.info.fields.filter((field) => visible(field.flags)).sort((a, b) => a.name.localeCompare(b.name))
    const methodMap = new Map<string, string>()
    const fieldMap = new Map<string, string>()
    methodsOf.set(item.id, methodMap)
    fieldsOf.set(item.id, fieldMap)
    for (const method of methods) {
      const signature = `${method.name}${method.descriptor}`
      const id = atlasId('m', `${item.internal}#${signature}`)
      methodMap.set(signature, id)
      const { parameters, returns } = splitMethodDescriptor(method.descriptor)
      const gloss = methodGloss(item.qualified, method)
      const mechanism = ATLAS_MECHANISMS[`${item.qualified}#${method.name}`]
      nodes[id] = {
        id,
        kind: 'method',
        nature: method.name === '<init>' ? '构造' : '方法',
        name: method.name === '<init>' ? `${item.name}()` : method.name,
        gloss: gloss.gloss,
        curated: gloss.curated,
        path: `${item.qualified}#${method.name}`,
        signature: `(${parameters.map(typeSimple).join(', ')}) → ${typeSimple(returns)}`,
        parameters: parameters.map(typeSimple),
        returns: typeSimple(returns),
        weight: Math.max(8, method.codeSize),
        count: method.refs.length,
        domain: domainOfPackage.get(item.packageName) || 'core',
        owner: item.id,
        parentName: item.name,
        ...(item.outerName ? { outer: item.outerName } : {}),
        open: !(method.flags & (ACC_FINAL | ACC_STATIC)),
        flags: memberFlags(method.flags),
        ...(mechanism ? { mechanism } : {})
      }
      ids.push(id)
      methodCount += 1
    }
    for (const field of fields) {
      const id = atlasId('f', `${item.internal}.${field.name}`)
      fieldMap.set(field.name, id)
      nodes[id] = {
        id,
        kind: 'field',
        nature: '字段',
        name: field.name,
        gloss: `保存一份 ${typeSimple(field.descriptor)}`,
        curated: false,
        path: `${item.qualified}.${field.name}`,
        signature: typeSimple(field.descriptor),
        weight: 10,
        count: 0,
        domain: domainOfPackage.get(item.packageName) || 'core',
        owner: item.id,
        parentName: item.name,
        ...(item.outerName ? { outer: item.outerName } : {}),
        flags: memberFlags(field.flags)
      }
      ids.push(id)
    }
    return ids
  }

  /* ---------------------------------------------------------- packages */

  const packages = [...byPackage].sort((a, b) => a[0].localeCompare(b[0]))
  for (let p = 0; p < packages.length; p += 1) {
    const [packageName, items] = packages[p]
    const domain = domainOfPackage.get(packageName) || 'core'
    const packageId = atlasId('p', packageName)
    const curated = ATLAS_PACKAGE_GLOSS[packageName]
    nodes[packageId] = {
      id: packageId,
      kind: 'package',
      nature: '包',
      name: (packageName || '(默认包)').replace(/^net\.minecraft\./, '').replace(/^com\.mojang\./, 'mojang.'),
      gloss: curated || `${items.length} 个类型`,
      curated: Boolean(curated),
      path: packageName,
      weight: items.reduce((sum, item) => sum + item.weight, 0),
      count: items.length,
      domain,
      flags: []
    }
    domainChildren.get(domainIds.get(domain) as string)?.push(packageId)
    counts[domain] = (counts[domain] || 0) + items.length

    // A class whose outer class is in the jar lives inside that class, like the source file does.
    const top = items.filter((item) => !(item.outerInternal && classByInternal.has(item.outerInternal)))
      .sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name))
    nodes[packageId].children = top.map((item) => {
      nodes[item.id] = classNode(item)
      return item.id
    })

    for (const item of items) {
      const node = nodes[item.id]
      if (!node) continue
      const ids = memberNodes(item)
      for (const inner of innerByOuter.get(item.internal) || []) {
        nodes[inner.id] = classNode(inner)
        nodes[inner.id].owner = item.id
        ids.push(inner.id)
      }
      if (ids.length > 0) {
        node.children = ids.sort((a, b) => byWeight(nodes, a, b))
        node.count = ids.length
      } else {
        node.count = item.info.methods.length
      }
    }
    if (p % 60 === 59) yield
  }
  yield

  /* --------------------------------------------------------------- root */

  const domains: string[] = []
  for (const domain of ATLAS_DOMAINS) {
    if (domain.id === 'mod') continue
    const id = domainIds.get(domain.id) as string
    const children = (domainChildren.get(id) || []).sort((a, b) => byWeight(nodes, a, b))
    // A domain with nothing in it is not a card: it would hang off no one.
    if (children.length === 0) continue
    nodes[id] = { id, kind: 'domain', nature: '领域', name: domain.name, gloss: domain.gloss, curated: true, weight: 0, count: 0, domain: domain.id, flags: [] }
    nodes[id].children = children
    nodes[id].weight = children.reduce((sum, child) => sum + nodes[child].weight, 0)
    nodes[id].count = children.length
    domains.push(id)
  }
  nodes.root = {
    id: 'root',
    kind: 'domain',
    nature: '领域',
    name: 'Minecraft',
    gloss: input.minecraftVersion ? `Minecraft ${input.minecraftVersion} 的全部源码要素` : 'Minecraft 的全部源码要素',
    curated: true,
    weight: domains.reduce((sum, child) => sum + nodes[child].weight, 0),
    count: domains.length,
    domain: 'root',
    flags: [],
    children: domains
  }
  yield

  /* ----------------------------------------------------------- relations */

  const side: AtlasSide = {
    classByInternal,
    methodsOf,
    fieldsOf,
    byQualified: new Map(),
    bySimple: new Map(),
    info: new Map(),
    reverse: new Map(),
    classIn: new Map(),
    classOut: new Map(),
    packageIn: new Map(),
    packageOut: new Map(),
    domainIn: new Map(),
    domainOut: new Map(),
    parent: new Map()
  }
  for (const item of classes) {
    const slash = item.internal.lastIndexOf('/')
    side.byQualified.set(item.qualified, item.id)
    side.byQualified.set(item.internal, item.id)
    side.byQualified.set(`${item.packageName}${item.packageName ? '.' : ''}${slash < 0 ? item.internal : item.internal.slice(slash + 1)}`, item.id)
    if (!item.internal.includes('$')) {
      const list = side.bySimple.get(item.name)
      if (list) list.push(item.id)
      else side.bySimple.set(item.name, [item.id])
    }
  }
  const bump = (map: Map<string, Map<string, number>>, from: string, to: string): void => {
    const row = map.get(from)
    if (row) row.set(to, (row.get(to) || 0) + 1)
    else map.set(from, new Map([[to, 1]]))
  }
  const pushEdge = (to: string, from: string, kind: AtlasRelationKind): void => {
    const row = side.reverse.get(to)
    const key = `${from}|${kind}`
    const existing = row?.get(key)
    if (existing) existing.count += 1
    else if (row) row.set(key, { id: from, kind, count: 1 })
    else side.reverse.set(to, new Map([[key, { id: from, kind, count: 1 }]]))
  }

  for (let i = 0; i < classes.length; i += 1) {
    const item = classes[i]
    side.info.set(item.id, item.info)
    if (!nodes[item.id]) continue
    const fromPackage = atlasId('p', item.packageName)
    const fromDomain = domainIds.get(domainOfPackage.get(item.packageName) || 'core') as string
    const own = side.methodsOf.get(item.id)
    for (const method of item.info.methods) {
      if (method.flags & ACC_SYNTHETIC || method.refs.length === 0) continue
      const fromCard = own?.get(`${method.name}${method.descriptor}`)
      for (const ref of method.refs) {
        const named = classByInternal.get(ref.owner)
        if (!named || !nodes[named.id]) continue
        if (named.id !== item.id) {
          bump(side.classOut, item.id, named.id)
          bump(side.classIn, named.id, item.id)
          const toPackage = atlasId('p', named.packageName)
          if (toPackage !== fromPackage) {
            bump(side.packageOut, fromPackage, toPackage)
            bump(side.packageIn, toPackage, fromPackage)
            const toDomain = domainIds.get(domainOfPackage.get(named.packageName) || 'core') as string
            if (toDomain !== fromDomain) {
              bump(side.domainOut, fromDomain, toDomain)
              bump(side.domainIn, toDomain, fromDomain)
            }
          }
        }
        if (!fromCard) continue
        const target = resolveCard(side, ref)
        if (target) pushEdge(target, fromCard, relationKindOf(ref))
      }
    }
    if (i % 500 === 499) yield
  }

  const parent = new Map<string, string>()
  for (const node of Object.values(nodes)) for (const child of node.children || []) parent.set(child, node.id)
  side.parent = parent

  return {
    revision: createHash('sha1')
      .update(input.minecraftVersion)
      .update(input.mapping)
      .update(input.jarLabel || '')
      .update(String(classes.length))
      .digest('hex')
      .slice(0, 12),
    nodes,
    domains,
    side,
    status: {
      ready: classes.length > 0,
      message: classes.length > 0
        ? `已读取本机的 Minecraft ${input.minecraftVersion || ''} ${input.mapping === 'yarn' ? 'Yarn' : input.mapping === 'mojmap' ? 'Mojmap' : ''} 游戏包。`
        : '本机还没有找到与当前工程匹配的 Minecraft 游戏包。先让工程完成一次编译，图谱就会自动出现。',
      minecraftVersion: input.minecraftVersion,
      mapping: input.mapping,
      ...(input.jarLabel ? { jarLabel: input.jarLabel } : {}),
      classCount: classes.length,
      packageCount: byPackage.size,
      methodCount,
      modFileCount: 0,
      domainCounts: counts
    }
  }
}

function drain<T>(steps: Generator<void, T>): T {
  for (;;) {
    const result = steps.next()
    if (result.done === true) return result.value as T
  }
}

/* ------------------------------------------------------------- mod overlay */

interface ModEdge { id: string; kind: AtlasRelationKind }

interface ModOverlay {
  nodes: Record<string, AtlasNode>
  files: string[]
  /** Mod card -> the game cards it links to. */
  links: Map<string, ModEdge[]>
  /** Game card -> the mod cards that link to it. */
  back: Map<string, ModEdge[]>
  /** Game card -> mod files that mention it. */
  mentioned: Map<string, string[]>
  revision: string
}

/** The game class a name in a mod file refers to: an import is exact, a bare name must be unique. */
function resolveGameType(game: GameAtlas, imports: ReadonlyMap<string, string>, name: string): string | undefined {
  const parts = name.split('.')
  const head = parts[0]
  let base = imports.get(head)
  if (!base) {
    const candidates = game.side.bySimple.get(head)
    if (!candidates || candidates.length !== 1) return undefined
    base = game.nodes[candidates[0]].path
  }
  if (!base) return undefined
  const dot = base.lastIndexOf('.')
  const packageName = dot < 0 ? '' : base.slice(0, dot)
  const simple = dot < 0 ? base : base.slice(dot + 1)
  const nested = [simple, ...parts.slice(1)].join('$')
  return game.side.byQualified.get([base, ...parts.slice(1)].join('.')) || game.side.byQualified.get(packageName ? `${packageName}.${nested}` : nested)
}

/** The card of a game method with this name, looking up the class hierarchy the way the bytecode does. */
function findGameMethod(game: GameAtlas, classId: string, name: string): string | undefined {
  const visited = new Set<string>()
  const queue = [classId]
  for (let i = 0; i < queue.length && visited.size < 24; i += 1) {
    const current = queue[i]
    if (visited.has(current) || !game.nodes[current]) continue
    visited.add(current)
    const match = (game.nodes[current].children || []).find((child) => game.nodes[child].kind === 'method' && game.nodes[child].name === name)
    if (match) return match
    const info = game.side.info.get(current)
    if (info?.superName) queue.push(atlasId('c', info.superName))
    for (const face of info?.interfaces || []) queue.push(atlasId('c', face))
  }
  return undefined
}

/**
 * The annotations written directly above a member, as one string.
 *
 * The outline's member start is the declaration itself, so the annotations sit
 * just before it. Reading forward from there would pick up the *next* member's
 * annotations (a declaration can follow a brace-less one), so this walks
 * backwards over the preceding lines and stops at the first thing that is not
 * an annotation. String literals are skipped.
 */
function memberAnnotations(source: string, start: number): string {
  const found: string[] = []
  let cursor = start
  for (let guard = 0; guard < 12 && cursor > 0; guard += 1) {
    let i = cursor - 1
    while (i >= 0 && /\s/.test(source[i])) i -= 1
    if (i < 0) break
    const annotationEnd = i + 1
    if (source[i] === ')') {
      let depth = 0
      for (; i >= 0; i -= 1) {
        const char = source[i]
        if (char === '"') {
          let slashes = 0
          for (let j = i - 1; j >= 0 && source[j] === '\\'; j -= 1) slashes += 1
          if (slashes % 2 === 1) continue
          i -= 1
          while (i >= 0 && source[i] !== '"') {
            if (source[i] === '\\') i -= 1
            i -= 1
          }
          if (i < 0) break
          continue
        }
        if (char === ')') depth += 1
        else if (char === '(') { depth -= 1; if (depth === 0) break }
      }
      if (i < 0) break
      i -= 1
    }
    while (i >= 0 && /[\w.]/.test(source[i])) i -= 1
    if (i < 0 || source[i] !== '@') break
    found.unshift(source.slice(i, annotationEnd))
    cursor = i
  }
  return found.join(' ')
}

/**
 * The project's own Java files, read as structure and placed beside the game
 * cards they touch: which class extends what, which mixin rewrites which
 * method, and which game names a file mentions.
 */
function buildModOverlay(game: GameAtlas, modFiles: ModFile[]): ModOverlay {
  const nodes: Record<string, AtlasNode> = {}
  const files: string[] = []
  const links = new Map<string, ModEdge[]>()
  const back = new Map<string, ModEdge[]>()
  const mentioned = new Map<string, string[]>()
  const link = (from: string, to: string | undefined, kind: AtlasRelationKind): void => {
    if (!to || !game.nodes[to] || from === to) return
    const out = links.get(from) || []
    if (!out.some((edge) => edge.id === to && edge.kind === kind)) out.push({ id: to, kind })
    links.set(from, out)
    const inbound = back.get(to) || []
    if (!inbound.some((edge) => edge.id === from && edge.kind === kind)) inbound.push({ id: from, kind })
    back.set(to, inbound)
  }
  const mention = (classId: string | undefined, filePath: string): void => {
    if (!classId || !game.nodes[classId]) return
    const list = mentioned.get(classId)
    if (list) { if (!list.includes(filePath)) list.push(filePath) }
    else mentioned.set(classId, [filePath])
  }

  for (const file of modFiles) {
    const fileId = atlasId('mf', file.path)
    let outline: JavaOutline = { packageName: '', types: [], lineCount: 0 }
    try { outline = outlineJava(file.text) } catch { /* an unreadable file keeps its file card only */ }
    const packageName = outline.packageName || /^package\s+([\w.]+)\s*;/m.exec(file.text)?.[1] || ''
    const topTypes = outline.types.filter((type) => !type.nested).slice(0, 24)
    const isMixin = /@Mixin\s*\(/.test(file.text)
    const mixinTargets = [...new Set([...file.text.matchAll(/@Mixin\s*\(([^)]*)\)/g)].flatMap((match) => [...match[1].matchAll(/\b([A-Z][\w$]*)\.class/g)].map((inner) => inner[1])))]
    nodes[fileId] = {
      id: fileId,
      kind: 'modfile',
      nature: '文件',
      name: path.basename(file.path),
      gloss: isMixin
        ? `Mixin：改写 ${mixinTargets.length > 0 ? mixinTargets.join('、') : '原版类'} 的行为`
        : topTypes.length > 0 ? topTypes.map((type) => type.name).join('、') : '模组源文件',
      curated: false,
      path: file.path,
      weight: Math.max(400, file.text.length),
      count: topTypes.length,
      domain: 'mod',
      modPath: file.path,
      flags: isMixin ? ['Mixin'] : []
    }

    // Which game names does this file talk about? Imports are exact; bare names only count when unique.
    const imports = new Map<string, string>()
    for (const match of file.text.matchAll(/^import\s+(?:static\s+)?([\w.]+);/gm)) imports.set(simpleName(match[1]), match[1])
    const tokens = new Set(file.text.match(/[A-Za-z_$][\w$]*/g) || [])
    const touched: string[] = []
    for (const token of tokens) {
      const imported = imports.get(token)
      const candidates = game.side.bySimple.get(token)
      const classId = imported ? game.side.byQualified.get(imported) : (candidates && candidates.length === 1 ? candidates[0] : undefined)
      if (classId && game.nodes[classId] && !touched.includes(classId)) touched.push(classId)
    }
    const mixinClassIds: string[] = []
    for (const target of mixinTargets) {
      const classId = resolveGameType(game, imports, target)
      if (!classId) continue
      if (!mixinClassIds.includes(classId)) mixinClassIds.push(classId)
      if (!touched.includes(classId)) touched.push(classId)
    }
    for (const classId of touched) mention(classId, file.path)

    const fileLabels = new Set<string>()
    for (const classId of touched) {
      const push = (id: string): void => {
        const target = game.nodes[id]
        const label = target.kind === 'method' || target.kind === 'field' ? `${target.parentName || ''}.${target.name}` : target.name
        if (fileLabels.has(label)) return
        fileLabels.add(label)
        link(fileId, id, 'file')
      }
      push(classId)
      for (const child of game.nodes[classId].children || []) {
        const member = game.nodes[child]
        if (!member || member.kind === 'class' || !tokens.has(member.name)) continue
        mention(child, file.path)
        push(child)
      }
    }

    const nestedOf = new Map<string, JavaTypeOutline[]>()
    for (const type of outline.types) {
      if (!type.nested) continue
      const cut = type.qualifiedName.lastIndexOf('.')
      if (cut < 0) continue
      const parent = type.qualifiedName.slice(0, cut)
      const list = nestedOf.get(parent) || []
      list.push(type)
      nestedOf.set(parent, list)
    }

    const typeCard = (type: JavaTypeOutline, owner: string | undefined): string => {
      const qualified = packageName ? `${packageName}.${type.qualifiedName}` : type.qualifiedName
      const id = atlasId('mc', qualified)
      const header = file.text.slice(type.startOffset, Math.min(file.text.length, type.startOffset + 600))
      const brace = header.indexOf('{')
      const declaration = brace > 0 ? header.slice(0, brace) : header
      const ids: string[] = []

      // Supertypes named in the file, and what they are in the game.
      const supers: Array<{ name: string; kind: AtlasRelationKind }> = []
      const extendsMatch = /\bextends\s+([\w.]+)/.exec(declaration)
      if (extendsMatch) supers.push({ name: extendsMatch[1], kind: type.kind === 'interface' ? 'implement' : 'inherit' })
      const implementsMatch = /\bimplements\s+([\w.\s,<>]+)/.exec(declaration)
      if (implementsMatch) {
        for (const name of implementsMatch[1].split(',').map((value) => value.trim().replace(/<.*$/, '')).filter(Boolean)) supers.push({ name, kind: 'implement' })
      }
      const gameSupers: string[] = []
      for (const supertype of supers) {
        const classId = resolveGameType(game, imports, supertype.name)
        if (!classId) continue
        gameSupers.push(classId)
        link(id, classId, supertype.kind)
      }
      if (isMixin) for (const target of mixinClassIds) link(id, target, 'mixin')

      for (const nested of nestedOf.get(type.qualifiedName) || []) ids.push(typeCard(nested, id))

      const seenNames = new Map<string, number>()
      const owners = isMixin ? mixinClassIds : gameSupers
      for (const method of [...type.methods].sort((a, b) => a.startLine - b.startLine).slice(0, 80)) {
        const times = (seenNames.get(method.name) || 0) + 1
        seenNames.set(method.name, times)
        const memberId = atlasId('mm', `${qualified}#${method.name}${times > 1 ? `@${times}` : ''}`)
        // What does this member do to the game method it names?
        //  - A mixin injection names its target in `method = "…"`: it patches that method.
        //  - `@Shadow` only borrows a member of the target class; it changes nothing.
        //  - A non-mixin class that keeps the name of an inherited method overrides it.
        const annotation = memberAnnotations(file.text, method.startOffset)
        const explicit = /\bmethod\s*=\s*\{?\s*"([\w$]+)/.exec(annotation)
        const isShadow = /@Shadow\b/.test(annotation)
        let patch: string | undefined
        let borrowed: string | undefined
        if (explicit) {
          for (const ownerClass of owners) { patch = findGameMethod(game, ownerClass, explicit[1]); if (patch) break }
        } else if (isShadow) {
          for (const ownerClass of owners) { borrowed = findGameMethod(game, ownerClass, method.name); if (borrowed) break }
        } else if (!isMixin && method.kind !== 'constructor') {
          for (const ownerClass of owners) { patch = findGameMethod(game, ownerClass, method.name); if (patch) break }
        }
        const patched = patch ? game.nodes[patch] : undefined
        nodes[memberId] = {
          id: memberId,
          kind: 'modmember',
          nature: method.kind === 'constructor' ? '构造' : '方法',
          name: method.kind === 'constructor' ? `${type.name}()` : method.name,
          gloss: patched
            ? `${isMixin ? '混入后改写' : '覆写'} ${patched.parentName}.${patched.name}`
            : isShadow ? '借用原版同名成员，本身不改行为'
              : isMixin ? '混入后新增的方法' : '模组里的方法',
          curated: false,
          path: `${qualified}#${method.name}`,
          signature: method.signature,
          weight: Math.max(40, (method.endLine - method.startLine + 1) * 14),
          count: 0,
          domain: 'mod',
          owner: id,
          parentName: type.name,
          modPath: file.path,
          flags: isShadow ? ['Shadow'] : []
        }
        if (patch) link(memberId, patch, 'override')
        else if (borrowed) link(memberId, borrowed, 'use')
        ids.push(memberId)
      }

      nodes[id] = {
        id,
        kind: 'modclass',
        nature: type.kind === 'interface' ? '接口' : type.kind === 'enum' ? '枚举' : type.kind === 'annotation' ? '注解' : '类',
        name: type.name,
        gloss: isMixin ? '混入原版类，改变它的行为' : gameSupers.length > 0 ? `继承自 ${game.nodes[gameSupers[0]].name} 的类` : '模组里的类',
        curated: false,
        path: qualified,
        weight: Math.max(200, (type.endLine - type.startLine + 1) * 14),
        count: ids.length,
        domain: 'mod',
        ...(owner ? { owner } : {}),
        modPath: file.path,
        flags: isMixin ? ['Mixin'] : [],
        children: ids
      }
      return id
    }

    nodes[fileId].children = topTypes.map((type) => typeCard(type, fileId))
    files.push(fileId)
  }

  return {
    nodes,
    files,
    links,
    back,
    mentioned,
    revision: createHash('sha1').update(modFiles.map((file) => `${file.path}:${file.text.length}:${Math.floor(file.mtimeMs)}`).join('|')).digest('hex').slice(0, 12)
  }
}

type AtlasSideWithMod = AtlasSide & { modLinks: Map<string, ModEdge[]>; modBack: Map<string, ModEdge[]> }

const sides = new WeakMap<AtlasIndex, AtlasSideWithMod>()

/** Game atlas + the project's own files, without mutating the cached game half. */
function compose(game: GameAtlas, modFiles: ModFile[]): AtlasIndex {
  const mod = buildModOverlay(game, modFiles)
  const nodes: Record<string, AtlasNode> = { ...game.nodes, ...mod.nodes }
  for (const [id, files] of mod.mentioned) nodes[id] = { ...game.nodes[id], modFiles: [...files].sort() }
  const modDomainId = 'd:mod'
  const hasMod = mod.files.length > 0
  if (hasMod) {
    const domain = ATLAS_DOMAINS.find((entry) => entry.id === 'mod')
    nodes[modDomainId] = {
      id: modDomainId,
      kind: 'domain',
      nature: '领域',
      name: domain?.name || '你的模组',
      gloss: domain?.gloss || '本工程自己的 Java 源码',
      curated: true,
      weight: 0,
      count: 0,
      domain: 'mod',
      flags: [],
      children: mod.files
    }
    nodes[modDomainId].weight = mod.files.reduce((sum, file) => sum + mod.nodes[file].weight, 0)
    nodes[modDomainId].count = mod.files.length
  }
  const children = hasMod ? [...game.domains, modDomainId] : game.domains
  nodes.root = {
    ...game.nodes.root,
    children,
    count: children.length,
    weight: children.reduce((sum, child) => sum + nodes[child].weight, 0)
  }
  const index: AtlasIndex = {
    root: 'root',
    nodes,
    domains: children,
    revision: `${game.revision}:${mod.revision}`,
    status: { ...game.status, modFileCount: mod.files.length }
  }
  sides.set(index, { ...game.side, modLinks: mod.links, modBack: mod.back })
  return index
}

/* ------------------------------------------------------------------ cache */

interface ResolvedSource {
  projectPath: string
  minecraftVersion: string
  mapping: string
  jar?: DiscoveredJar
  modFiles: ModFile[]
  /** Set when there is nothing to index, with the reason in plain language. */
  empty?: string
  jarKey: string
  modKey: string
}

interface CachedProject {
  source: ResolvedSource
  index: AtlasIndex
  checkedAt: number
}

const projectCache = new Map<string, CachedProject>()
const gameCache = new Map<string, GameAtlas>()
const pendingGames = new Map<string, Promise<GameAtlas>>()
let emptyGame: GameAtlas | undefined

function modSourceFiles(root: string): ModFile[] {
  const files: ModFile[] = []
  const walk = (dir: string, depth: number): void => {
    if (depth > 10 || files.length >= MAX_MOD_FILES || !existsSync(dir)) return
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (files.length >= MAX_MOD_FILES) return
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) { walk(full, depth + 1); continue }
      if (!entry.isFile() || !entry.name.endsWith('.java')) continue
      try {
        const stat = statSync(full)
        if (stat.size > MAX_MOD_FILE_BYTES) continue
        files.push({ path: path.relative(root, full).replaceAll('\\', '/'), text: readFileSync(full, 'utf8'), mtimeMs: stat.mtimeMs })
      } catch { /* an unreadable file is skipped, not fatal */ }
    }
  }
  walk(path.join(root, 'src'), 0)
  return files.sort((a, b) => a.path.localeCompare(b.path))
}

function resolveSource(projectPath: string | undefined, cacheRoot?: string): ResolvedSource {
  const modKeyOf = (modFiles: ModFile[]): string => createHash('sha1')
    .update(modFiles.map((file) => `${file.path}:${file.text.length}:${Math.floor(file.mtimeMs)}`).join('|'))
    .digest('hex')
    .slice(0, 12)
  if (!projectPath) return { projectPath: '', minecraftVersion: '', mapping: 'unknown', modFiles: [], empty: '先绑定一个工程，图谱才知道该读哪一个版本的 Minecraft。', jarKey: 'none', modKey: 'none' }
  const project = inspectFabricProject(projectPath)
  const modFiles = modSourceFiles(project.path)
  if (!project.valid) {
    return { projectPath: project.path, minecraftVersion: project.minecraftVersion || '', mapping: project.mapping || 'unknown', modFiles, empty: '当前目录还不是可识别的模组工程。', jarKey: 'none', modKey: modKeyOf(modFiles) }
  }
  const discovered = discoverProjectJars(project.path, { ...(cacheRoot ? { cacheRoot } : {}) })
  const jar = discovered.jars.find((candidate) => candidate.category === 'minecraft' && !candidate.isSources)
  const minecraftVersion = discovered.minecraftVersion || project.minecraftVersion || ''
  return {
    projectPath: project.path,
    minecraftVersion,
    mapping: discovered.mapping,
    ...(jar ? { jar } : {}),
    modFiles,
    ...(jar ? {} : { empty: '本机还没有找到与当前工程匹配的 Minecraft 游戏包。先让工程完成一次编译，图谱就会自动出现。' }),
    jarKey: jar ? `${jar.path}:${jar.size}:${Math.floor(jar.mtimeMs)}` : 'none',
    modKey: modKeyOf(modFiles)
  }
}

function gameInput(source: ResolvedSource): GameInput {
  return {
    minecraftVersion: source.minecraftVersion,
    mapping: source.mapping,
    ...(source.jar ? { jarPath: source.jar.path, jarLabel: path.basename(source.jar.path) } : {})
  }
}

function finish(source: ResolvedSource, index: AtlasIndex): AtlasIndex {
  if (source.empty) {
    index.status.ready = false
    index.status.message = source.empty
  }
  return index
}

function emptyAtlas(): GameAtlas {
  if (!emptyGame) emptyGame = drain(buildGameSteps({ minecraftVersion: '', mapping: 'unknown' }))
  return emptyGame
}

/**
 * The atlas for a project, re-checking the jar and mod files at most every two
 * seconds so that clicking around never re-reads the project.
 */
function currentSource(projectPath: string | undefined, cacheRoot: string | undefined, refresh: boolean): { source: ResolvedSource; cached?: CachedProject } {
  const key = projectPath ? path.resolve(projectPath) : ''
  const now = Date.now()
  const cached = key ? projectCache.get(key) : undefined
  if (!refresh && cached && now - cached.checkedAt < RESOLVE_WINDOW_MS) return { source: cached.source, cached }
  const source = resolveSource(projectPath, cacheRoot)
  if (cached && cached.source.jarKey === source.jarKey && cached.source.modKey === source.modKey) {
    cached.checkedAt = now
    return { source, cached }
  }
  return { source }
}

const sameSource = (cached: CachedProject | undefined, source: ResolvedSource): boolean =>
  Boolean(cached && cached.source.jarKey === source.jarKey && cached.source.modKey === source.modKey)

/** Build (or reuse) the atlas for a project, synchronously. */
export function buildSourceAtlas(projectPath: string | undefined, options: { cacheRoot?: string; refresh?: boolean } = {}): AtlasIndex {
  const { source, cached } = currentSource(projectPath, options.cacheRoot, Boolean(options.refresh))
  if (!source.projectPath) return finish(source, compose(emptyAtlas(), source.modFiles))
  if (sameSource(cached, source) && cached) return cached.index
  let game = source.jar ? gameCache.get(source.jarKey) : undefined
  if (!game) {
    game = source.jar ? drain(buildGameSteps(gameInput(source))) : emptyAtlas()
    if (source.jar) gameCache.set(source.jarKey, game)
  }
  const index = finish(source, compose(game, source.modFiles))
  projectCache.set(path.resolve(source.projectPath), { source, index, checkedAt: Date.now() })
  return index
}

const pause = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve) })

/**
 * Same result as `buildSourceAtlas`, but the event loop keeps serving other
 * requests while the jar is read and the tree is built.
 */
export async function loadSourceAtlas(projectPath: string | undefined, options: { cacheRoot?: string; refresh?: boolean } = {}): Promise<AtlasIndex> {
  const { source, cached } = currentSource(projectPath, options.cacheRoot, Boolean(options.refresh))
  if (!source.projectPath) return finish(source, compose(emptyAtlas(), source.modFiles))
  if (sameSource(cached, source) && cached) return cached.index
  let game = source.jar ? gameCache.get(source.jarKey) : emptyAtlas()
  if (source.jar && !game) {
    let running = pendingGames.get(source.jarKey)
    if (!running) {
      const steps = buildGameSteps(gameInput(source))
      running = (async () => {
        for (;;) {
          await pause()
          const result = steps.next()
          if (result.done === true) {
            const built = result.value as GameAtlas
            gameCache.set(source.jarKey as string, built)
            return built
          }
        }
      })().finally(() => { pendingGames.delete(source.jarKey as string) })
      pendingGames.set(source.jarKey, running)
    }
    game = await running
  }
  const index = finish(source, compose(game, source.modFiles))
  projectCache.set(path.resolve(source.projectPath), { source, index, checkedAt: Date.now() })
  return index
}

/* ---------------------------------------------------------------- queries */

export function atlasNodeView(index: AtlasIndex, id: string, previewLimit = MAX_PREVIEW): AtlasNodeView | undefined {
  const node = index.nodes[id]
  if (!node) return undefined
  const { children, mechanism, ...rest } = node
  void mechanism
  return {
    ...rest,
    childCount: children?.length || 0,
    preview: (children || []).slice(0, previewLimit).map((child) => ({ id: child, name: index.nodes[child].name, weight: index.nodes[child].weight, gloss: index.nodes[child].gloss, nature: index.nodes[child].nature }))
  }
}

function trailOf(side: AtlasSide, id: string, index?: AtlasIndex): string[] {
  const trail: string[] = []
  const seen = new Set<string>()
  let cursor: string | undefined = id
  while (cursor && trail.length < 40 && !seen.has(cursor)) {
    seen.add(cursor)
    trail.unshift(cursor)
    const parent = side.parent.get(cursor)
    if (parent && index?.nodes[parent]) { cursor = parent; continue }
    const owner = index?.nodes[cursor]?.owner
    if (typeof owner === 'string' && index?.nodes[owner]) { cursor = owner; continue }
    if (cursor === 'root' || !index) break
    const node = index.nodes[cursor]
    // Mod cards carry `owner` links; attach them under 你的模组 → 全部, and orphans under the root.
    if (node?.domain === 'mod' && cursor !== 'd:mod' && index.nodes['d:mod']) { cursor = 'd:mod'; continue }
    if (index.nodes['root']) { cursor = 'root'; continue }
    break
  }
  return trail
}

/** The first steps of a method, in bytecode order: what it reads, calls, writes and creates. */
function traceOf(index: AtlasIndex, side: AtlasSide, node: AtlasNode): Array<{ id: string; kind: AtlasRelationKind; label: string }> {
  if (node.kind !== 'method' || !node.owner) return []
  const info = side.info.get(node.owner)
  const methods = side.methodsOf.get(node.owner)
  const raw = info?.methods.find((method) => methods?.get(`${method.name}${method.descriptor}`) === node.id)
  const steps: Array<{ id: string; kind: AtlasRelationKind; label: string }> = []
  const seen = new Set<string>()
  for (const ref of raw?.refs || []) {
    const target = resolveCard(side, ref)
    if (!target || seen.has(target)) continue
    seen.add(target)
    const card = index.nodes[target]
    if (!card) continue
    // Reading a field of the class itself says nothing about what the method touches.
    if (card.id === node.owner || card.owner === node.id) continue
    const label = card.kind === 'method' || card.kind === 'field' ? `${card.parentName || ''}.${card.name}` : card.name
    steps.push({ id: target, kind: relationKindOf(ref), label })
    if (steps.length >= 14) break
  }
  return steps
}

function topEdges(map: Map<string, number> | undefined, limit: number): Array<[string, number]> {
  return [...(map || [])].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit)
}

function relationsFor(index: AtlasIndex, side: AtlasSideWithMod, node: AtlasNode): AtlasRelation[] {
  const relations: AtlasRelation[] = []
  const add = (from: string, to: string, kind: AtlasRelationKind, dir: 'in' | 'out', count: number): void => {
    if (from === to || !index.nodes[to] || !index.nodes[from]) return
    relations.push({ id: `${dir}|${kind}|${from}|${to}`, from, to, kind, dir, count })
  }
  const grouped = (incoming: Map<string, number> | undefined, outgoing: Map<string, number> | undefined): void => {
    for (const [other, count] of topEdges(incoming, 4)) add(other, node.id, 'use', 'in', count)
    for (const [other, count] of topEdges(outgoing, 4)) add(node.id, other, 'use', 'out', count)
  }

  // Mod cards that override, mix into or mention this card come first: they are why the user is here.
  for (const edge of (side.modBack.get(node.id) || []).slice(0, 3)) add(edge.id, node.id, edge.kind, 'in', 1)

  if (node.kind === 'method' || node.kind === 'field') {
    const callers = [...(side.reverse.get(node.id)?.values() || [])].sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)).slice(0, 4)
    for (const edge of callers) add(edge.id, node.id, edge.kind, 'in', edge.count)
    const info = node.owner ? side.info.get(node.owner) : undefined
    const methods = node.owner ? side.methodsOf.get(node.owner) : undefined
    const raw = info?.methods.find((method) => methods?.get(`${method.name}${method.descriptor}`) === node.id)
    const outgoing = new Map<string, { kind: AtlasRelationKind; count: number }>()
    for (const ref of raw?.refs || []) {
      const target = resolveCard(side, ref)
      if (!target) continue
      const kind = relationKindOf(ref)
      const key = `${kind}|${target}`
      const existing = outgoing.get(key)
      if (existing) existing.count += 1
      else outgoing.set(key, { kind, count: 1 })
    }
    for (const [key, edge] of [...outgoing].sort((a, b) => b[1].count - a[1].count).slice(0, 5)) add(node.id, key.split('|')[1], edge.kind, 'out', edge.count)
  } else if (node.kind === 'class') {
    for (const [caller, count] of topEdges(side.classIn.get(node.id), 4)) add(caller, node.id, 'use', 'in', count)
    for (const [callee, count] of topEdges(side.classOut.get(node.id), 4)) add(node.id, callee, 'use', 'out', count)
    const info = side.info.get(node.id)
    if (info?.superName && index.nodes[atlasId('c', info.superName)]) add(node.id, atlasId('c', info.superName), 'inherit', 'out', 1)
    for (const face of info?.interfaces || []) {
      if (relations.length >= MAX_RELATIONS) break
      if (index.nodes[atlasId('c', face)]) add(node.id, atlasId('c', face), 'implement', 'out', 1)
    }
    for (const child of node.children || []) {
      if (relations.length >= MAX_RELATIONS) break
      if (index.nodes[child].kind === 'class') add(node.id, child, 'member', 'out', 1)
    }
  } else if (node.kind === 'package') {
    grouped(side.packageIn.get(node.id), side.packageOut.get(node.id))
  } else if (node.kind === 'domain' && node.id !== 'root') {
    grouped(side.domainIn.get(node.id), side.domainOut.get(node.id))
  } else if (node.kind === 'modfile' || node.kind === 'modclass' || node.kind === 'modmember') {
    for (const edge of (side.modLinks.get(node.id) || []).slice(0, MAX_RELATIONS)) add(node.id, edge.id, edge.kind, 'out', 1)
    if (node.kind === 'modclass') for (const child of (node.children || []).slice(0, 3)) add(node.id, child, 'member', 'out', 1)
  }

  const seen = new Set<string>()
  return relations.filter((relation) => {
    if (seen.has(relation.id)) return false
    seen.add(relation.id)
    return true
  }).slice(0, MAX_RELATIONS)
}

export function atlasNodeDetail(index: AtlasIndex, id: string, options: { offset?: number; limit?: number } = {}): AtlasNodeDetail | undefined {
  const node = index.nodes[id]
  const side = sides.get(index)
  if (!node || !side) return undefined
  const offset = Math.max(0, Math.floor(options.offset || 0))
  const limit = Math.max(1, Math.min(MAX_CHILDREN_PAGE, Math.floor(options.limit || MAX_CHILDREN_PAGE)))
  const typeGlosses: Record<string, string> = {}
  for (const name of [...(node.parameters || []), node.returns || '']) {
    const simple = name.replace(/\[\]$/, '')
    const gloss = Object.entries(ATLAS_TYPE_GLOSS).find(([qualified]) => simpleName(qualified) === simple)?.[1]
    if (gloss) typeGlosses[simple] = gloss
  }
  const supertypes: string[] = []
  const info = side.info.get(node.id)
  if (info) {
    if (info.superName) supertypes.push(qualifiedOf(info.superName))
    supertypes.push(...info.interfaces.map(qualifiedOf))
  }
  const relations = relationsFor(index, side, node)
    .map((relation) => {
      const target = atlasNodeView(index, relation.to === id ? relation.from : relation.to)
      return target ? { ...relation, target } : undefined
    })
    .filter((relation): relation is AtlasRelationView => Boolean(relation))
  const view = atlasNodeView(index, id) as AtlasNodeView
  return {
    node: node.mechanism ? { ...view, mechanism: node.mechanism } : view,
    relations,
    // Only the largest cards get nested blocks: the rest render as small tiles anyway.
    children: (node.children || []).slice(offset, offset + limit).map((child, position) => atlasNodeView(index, child, position < CHILDREN_WITH_PREVIEW ? CHILD_PREVIEW : 0)).filter((child): child is AtlasNodeView => Boolean(child)),
    childTotal: node.children?.length || 0,
    trail: trailOf(side, id, index).map((step) => atlasNodeView(index, step)).filter((step): step is AtlasNodeView => Boolean(step)),
    typeGlosses,
    supertypes,
    trace: traceOf(index, side, node)
  }
}

/** Name and everyday-word search over the whole atlas. */
export function searchAtlas(index: AtlasIndex, query: string): AtlasHit[] {
  const raw = query.trim()
  if (!raw) return []
  const lower = raw.toLowerCase()
  const terms = lower.split(/[\s.#/]+/).filter(Boolean)
  const aliasTargets = new Set<string>()
  for (const [word, targets] of Object.entries(ATLAS_ALIASES)) {
    if (!word.includes(lower) && !lower.includes(word)) continue
    for (const target of targets) {
      const id = atlasId('c', target.replaceAll('.', '/'))
      if (index.nodes[id]) aliasTargets.add(id)
    }
  }
  const hits: AtlasHit[] = []
  for (const node of Object.values(index.nodes)) {
    if (node.id === 'root') continue
    const name = node.name.toLowerCase()
    const full = (node.path || '').toLowerCase()
    let score = 0
    if (aliasTargets.has(node.id)) score = 150
    else if (name === lower) score = 200
    else if (full === lower) score = 190
    else if (name.startsWith(lower)) score = 130
    else if (name.includes(lower)) score = 95
    else if (terms.length > 1 && terms.every((term) => full.includes(term))) score = 70
    else if (node.curated && node.gloss.toLowerCase().includes(lower)) score = 45
    if (score === 0) continue
    if (node.kind === 'method' || node.kind === 'field' || node.kind === 'modmember') score -= 8
    if (node.kind === 'domain') score -= 4
    hits.push({ id: node.id, name: node.name, kind: node.kind, nature: node.nature, ...(node.path ? { path: node.path } : {}), gloss: node.gloss, score })
  }
  return hits.sort((a, b) => b.score - a.score || a.name.length - b.name.length).slice(0, MAX_SEARCH_HITS)
}

/** Map a reported Agent position onto the card it names. */
export function resolveAtlasSpot(index: AtlasIndex, spot: { kind: string; className?: string; member?: string; path?: string }): string | undefined {
  const side = sides.get(index)
  if (!side) return undefined
  if (spot.kind === 'mod') return spot.path && index.nodes[atlasId('mf', spot.path)] ? atlasId('mf', spot.path) : undefined
  if (spot.kind !== 'vanilla' || !spot.className) return undefined
  const unique = side.bySimple.get(simpleName(spot.className))
  const classId = side.byQualified.get(spot.className) || (unique && unique.length === 1 ? unique[0] : undefined)
  const card = classId ? index.nodes[classId] : undefined
  if (!card || !spot.member) return classId
  const findMember = (id: string): string | undefined => (index.nodes[id].children || []).find((child) => index.nodes[child]?.kind === 'method' && index.nodes[child].name === spot.member)
  const direct = findMember(card.id)
  if (direct) return direct
  // The member may be inherited: walk supers and interfaces for the card that declares it.
  const visited = new Set<string>([card.id])
  const queue = [card.id]
  for (let i = 0; i < queue.length && visited.size < 24; i += 1) {
    const info = side.info.get(queue[i])
    const supers = [...(info?.superName ? [info.superName] : []), ...(info?.interfaces || [])]
    for (const superName of supers) {
      const id = atlasId('c', superName)
      if (!index.nodes[id] || visited.has(id)) continue
      visited.add(id)
      const inherited = findMember(id)
      if (inherited) return inherited
      queue.push(id)
    }
  }
  return card.id
}

/** Everything the Agent reported, mapped onto cards the map can light up. */
export function atlasLive(index: AtlasIndex, journey: SourceJourneyState | undefined): AtlasLive {
  const side = sides.get(index)
  const trail = (id: string | undefined): Array<{ id: string; name: string }> =>
    side && id ? trailOf(side, id, index).map((step) => ({ id: step, name: index.nodes[step]?.name || step })) : []
  const looks = (journey?.looks || []).slice(-40).map((look) => {
    const nodeId = resolveAtlasSpot(index, look.target)
    return {
      id: look.id,
      at: look.at,
      via: look.via,
      ...(look.reason ? { reason: look.reason } : {}),
      label: describeSourceSpot(look.target),
      ...(nodeId ? { nodeId } : {}),
      trail: trail(nodeId)
    }
  })
  const changes = (journey?.changes || []).slice(-20).map((change) => {
    const nodeId = change.target ? resolveAtlasSpot(index, change.target) : undefined
    return {
      id: change.id,
      title: change.title,
      current: change.current,
      desired: change.desired,
      status: change.status,
      updatedAt: change.updatedAt,
      ...(nodeId ? { nodeId } : {}),
      trail: trail(nodeId),
      modNodeIds: change.modFiles.filter((file) => index.nodes[atlasId('mf', file)]).map((file) => atlasId('mf', file)),
      modFiles: [...change.modFiles],
      observedFiles: change.observedFiles.map((row) => row.path),
      ...(change.verificationJobId ? { verificationJobId: change.verificationJobId } : {})
    }
  })
  return { looks, changes }
}

/** Test seam: build an index from class files that are already in memory. */
export function buildAtlasFromClasses(classes: Array<Uint8Array | { bytes: Uint8Array }>, options: { minecraftVersion?: string; mapping?: string; modFiles?: Array<{ path: string; text: string }> } = {}): AtlasIndex {
  const parsed: IndexedClass[] = []
  for (const entry of classes) {
    const bytes = entry instanceof Uint8Array ? entry : entry.bytes
    let info: ClassFileInfo | undefined
    try { info = parseClassFile(bytes) } catch { info = undefined }
    if (!info || isStubClass(info.name)) continue
    parsed.push(indexedClass(info, bytes.length))
  }
  const game = drain(buildGameSteps({ minecraftVersion: options.minecraftVersion || 'test', mapping: options.mapping || 'mojmap', classes: parsed }))
  return compose(game, (options.modFiles || []).map((file) => ({ ...file, mtimeMs: 0 })))
}

export { ATLAS_DOMAINS, ATLAS_DOMAIN_RULES, ATLAS_CLASS_GLOSS, ATLAS_METHOD_GLOSS, ATLAS_PACKAGE_GLOSS, ATLAS_TYPE_GLOSS, ATLAS_ALIASES, ATLAS_MECHANISMS }
export type { AtlasMechanism }
