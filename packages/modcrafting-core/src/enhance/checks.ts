/**
 * Offline checks for one enhancement variant.
 *
 * Every statement is reproducible from the included bytes. The engine reports
 * three things only: a fact that was checked, a concrete problem, and an area
 * it could not check. It never produces an overall "compatible" verdict —
 * rendering order, visual layering, performance and feel are explicitly outside
 * these checks and belong to the external playtest.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { readBundledModIds, readIconReference, readModMetadata, readPackMeta, findShaderRoots, type ModMetadata } from './metadata.ts'
import { readMixinTargets } from './mixin.ts'
import {
  type EnhancementDocument,
  type EnhancementVariant
} from './model.ts'
import { resolveVariant, type EnhanceEnvironment, type ResolvedArtifact, type ResolveIssue, type ResolveTarget } from './resolve.ts'
import { reportsDir } from './store.ts'
import type { Artifact } from './artifact.ts'

export interface CheckFinding {
  id: string
  area: string
  status: 'checked' | 'problem' | 'unchecked'
  title: string
  detail: string
  evidence?: string[]
}

export interface CheckObservation {
  id: string
  title: string
  detail: string
  evidence: string[]
}

export interface CheckReport {
  schemaVersion: 1
  variantId: string
  target?: ResolveTarget
  anchor: { path: string; sha256?: string }
  artifacts: Array<{
    id: string
    origin: ResolvedArtifact['origin']
    kind: ResolvedArtifact['kind']
    file: string
    sha256: string
    license: string
    redistributable: boolean
  }>
  findings: CheckFinding[]
  observations: CheckObservation[]
  unverified: string[]
}

function finding(id: string, area: string, status: CheckFinding['status'], title: string, detail: string, evidence?: string[]): CheckFinding {
  return { id, area, status, title, detail, ...(evidence && evidence.length > 0 ? { evidence } : {}) }
}

function issueFindings(issues: readonly ResolveIssue[]): CheckFinding[] {
  return issues.map((issue, index) => finding(
    `resolve.${issue.code}.${issue.componentId ?? index}`,
    '产物',
    'problem',
    '产物无法按记录解析',
    issue.componentId ? `${issue.componentId}：${issue.message}` : issue.message
  ))
}

function owner(artifact: ResolvedArtifact, member: string): string {
  return `${artifact.id}:${member}`
}

// ---------------------------------------------------------------------------
// Game version predicates (only the simple forms Fabric metadata actually uses)
// ---------------------------------------------------------------------------

function versionParts(value: string): number[] | undefined {
  if (!/^\d+(?:\.\d+)*$/.test(value)) return undefined
  return value.split('.').map((part) => Number(part))
}

function compareVersions(a: number[], b: number[]): number {
  const length = Math.max(a.length, b.length)
  for (let i = 0; i < length; i += 1) {
    const left = a[i] ?? 0
    const right = b[i] ?? 0
    if (left !== right) return left < right ? -1 : 1
  }
  return 0
}

/** undefined means the predicate uses syntax this reader does not interpret. */
export function satisfiesVersionPredicate(predicate: string, version: string): boolean | undefined {
  const target = versionParts(version.trim())
  if (!target) return undefined
  const groups = predicate.split('||').map((group) => group.trim()).filter(Boolean)
  if (groups.length === 0) return undefined
  let sawUnknown = false
  for (const group of groups) {
    const tokens = group.split(/\s+/)
    let groupOk = true
    let groupKnown = true
    for (const rawToken of tokens) {
      const token = rawToken.replace(/-+$/, '')
      if (token === '*') continue
      const wildcard = /^(>=|<=|>|<|=|~|\^)?(\d+(?:\.\d+)*)\.(?:x|X|\*)$/.exec(token)
      if (wildcard) {
        const op = wildcard[1] ?? '='
        if (op !== '=' && op !== '~') { groupKnown = false; break }
        const prefix = versionParts(wildcard[2])!
        const targetPrefix = target.slice(0, prefix.length)
        const ok = compareVersions(targetPrefix, prefix) === 0 && target.length >= prefix.length
        if (!ok) { groupOk = false; break }
        continue
      }
      const match = /^(>=|<=|>|<|=|~|\^)?(\d+(?:\.\d+)*)$/.exec(token)
      if (!match) { groupKnown = false; break }
      const op = match[1] ?? '='
      const bound = versionParts(match[2])!
      const cmp = compareVersions(target, bound)
      let ok = true
      if (op === '=') ok = cmp === 0
      else if (op === '>=') ok = cmp >= 0
      else if (op === '<=') ok = cmp <= 0
      else if (op === '>') ok = cmp > 0
      else if (op === '<') ok = cmp < 0
      else if (op === '~') {
        // ~1.21.4 and ~1.21 both mean "stay on the 1.21 line".
        const upper = bound.length >= 2 ? [bound[0], bound[1] + 1] : [bound[0] + 1]
        ok = cmp >= 0 && compareVersions(target, upper) < 0
      } else if (op === '^') {
        const upper = [bound[0] + 1]
        ok = cmp >= 0 && compareVersions(target, upper) < 0
      }
      if (!ok) { groupOk = false; break }
    }
    if (!groupKnown) { sawUnknown = true; continue }
    if (groupOk) return true
  }
  return sawUnknown ? undefined : false
}

// ---------------------------------------------------------------------------
// Path catalogs
// ---------------------------------------------------------------------------

const PLATFORM_DEPENDENCIES = new Set(['minecraft', 'java', 'fabricloader', 'fabric-loader', 'forge', 'neoforge', 'fml', 'fabric-language-kotlin'])

function normalizeResourceLocation(value: string, fallbackNamespace: string): { namespace: string; path: string } | undefined {
  const trimmed = value.trim()
  if (!trimmed) return undefined
  const colon = trimmed.indexOf(':')
  if (colon < 0) return { namespace: fallbackNamespace, path: trimmed }
  const namespace = trimmed.slice(0, colon)
  const rest = trimmed.slice(colon + 1)
  if (!namespace || !rest) return undefined
  return { namespace, path: rest }
}

interface DataCatalogs {
  knownItems: Set<string>
  knownTags: Set<string>
  namespaces: Set<string>
  assetPaths: Set<string>
}

function buildCatalogs(artifacts: readonly ResolvedArtifact[]): DataCatalogs {
  const knownItems = new Set<string>()
  const knownTags = new Set<string>()
  const namespaces = new Set<string>()
  const assetPaths = new Set<string>()

  for (const resolved of artifacts) {
    const { artifact } = resolved
    if (resolved.kind === 'mod') {
      const meta = readModMetadata(artifact)
      if (meta) namespaces.add(meta.id)
    }
    for (const entry of artifact.entries) {
      if (entry.name.startsWith('assets/')) {
        assetPaths.add(entry.name)
        if (resolved.kind === 'resourcepack') continue
        const itemModel = /^assets\/([^/]+)\/models\/(item|block)\/(.+)\.json$/.exec(entry.name)
        if (itemModel) knownItems.add(`${itemModel[1]}:${itemModel[3]}`)
        continue
      }
      if (!entry.name.startsWith('data/') || resolved.kind === 'resourcepack' || resolved.kind === 'shaderpack') continue
      const parts = entry.name.split('/')
      const ns = parts[1]
      if (!ns) continue
      namespaces.add(ns)
      const tagMatch = /^data\/([^/]+)\/tags\/(.+)\.json$/.exec(entry.name)
      if (tagMatch) knownTags.add(`${tagMatch[1]}:${tagMatch[2]}`)
    }
  }

  // Lang keys are a second, independent signal that an item/block exists.
  for (const resolved of artifacts) {
    if (resolved.kind === 'resourcepack') continue
    for (const entry of resolved.artifact.entries) {
      const langMatch = /^assets\/([^/]+)\/lang\/[^/]+\.json$/.exec(entry.name)
      if (!langMatch) continue
      const text = resolved.artifact.readText(entry.name)
      if (!text) continue
      try {
        const raw = JSON.parse(text) as Record<string, unknown>
        for (const key of Object.keys(raw)) {
          const parts = key.split('.')
          if (parts.length >= 3 && (parts[0] === 'item' || parts[0] === 'block')) {
            knownItems.add(`${parts[1]}:${parts.slice(2).join('.')}`)
          }
        }
      } catch { /* a malformed lang file is not a reference catalog */ }
    }
  }

  return { knownItems, knownTags, namespaces, assetPaths }
}

function evidenceFor(artifacts: readonly ResolvedArtifact[], predicate: (entryName: string) => boolean): string[] {
  const evidence: string[] = []
  for (const resolved of artifacts) {
    for (const entry of resolved.artifact.entries) {
      if (predicate(entry.name)) evidence.push(owner(resolved, entry.name))
    }
  }
  return evidence.slice(0, 12)
}

// ---------------------------------------------------------------------------
// Individual check families
// ---------------------------------------------------------------------------

function checkMetadata(
  document: EnhancementDocument,
  variant: EnhancementVariant,
  resolved: readonly ResolvedArtifact[],
  target: ResolveTarget | undefined,
  findings: CheckFinding[]
): void {
  const mods = resolved.filter((item) => item.kind === 'mod' || item.origin === 'anchor')
  const metas = new Map<string, ModMetadata>()
  const installed = new Set<string>()
  for (const item of mods) {
    const meta = readModMetadata(item.artifact)
    if (meta) {
      metas.set(item.id, meta)
      installed.add(meta.id)
      for (const provided of meta.provides) installed.add(provided)
      const bundled = readBundledModIds(item.artifact)
      for (const id of bundled.ids) installed.add(id)
      if (bundled.unreadable > 0) {
        findings.push(finding(`metadata.bundled.${item.id}`, '产物', 'unchecked', `${item.id} 有内置模组没有读出`, `${bundled.unreadable} 个 META-INF/jars 下的内置 jar 无法解析，里面的 mod id 没有加入前置核对。`, [owner(item, 'META-INF/jars/')]))
      }
    } else {
      findings.push(finding(`metadata.read.${item.id}`, '产物', 'unchecked', `${item.id} 的模组清单元数据未读出`, '没有找到可解析的 fabric.mod.json 或 Forge 系清单；版本与前置依赖未核对。', [owner(item, item.artifact.name)]))
    }
    if (meta && !meta.dependenciesRead) {
      findings.push(finding(`metadata.deps.${item.id}`, '产物', 'unchecked', `${item.id} 的依赖声明未解析`, meta.reason ?? '当前加载器只读了基本元数据。', [owner(item, item.artifact.name)]))
    }
  }
  for (const item of mods) {
    const meta = metas.get(item.id)
    if (!meta || !meta.dependenciesRead) continue
    for (const [dependency, predicate] of Object.entries(meta.depends)) {
      if (PLATFORM_DEPENDENCIES.has(dependency)) continue
      if (!installed.has(dependency)) {
        findings.push(finding(
          `metadata.dep.${item.id}.${dependency}`,
          '前置',
          'problem',
          `${item.id} 需要的前置 ${dependency} 不在变体里`,
          `元数据声明依赖 ${dependency}（${predicate}）。如果由启动器或未列出的模组提供，请把它作为组件加入；否则外部试玩会缺前置。`,
          [owner(item, item.artifact.name), 'fabric.mod.json#depends']
        ))
      }
    }
    if (item.origin !== 'anchor' && target && meta.depends.minecraft !== undefined) {
      const declared = meta.depends.minecraft
      const predicate = Array.isArray(declared) ? (declared.length === 1 ? declared[0] : undefined) : declared
      if (predicate === undefined) {
        findings.push(finding(`metadata.mc.${item.id}`, '产物', 'unchecked', `${item.id} 的游戏版本条件未解析`, `声明的 minecraft 条件为 ${JSON.stringify(declared)}，多条件数组的语义尚未离线解释。`, [owner(item, item.artifact.name)]))
      } else {
        const ok = satisfiesVersionPredicate(predicate, target.minecraft)
        if (ok === undefined) {
          findings.push(finding(`metadata.mc.${item.id}`, '产物', 'unchecked', `${item.id} 的游戏版本条件未解析`, `声明的 minecraft 条件为 "${predicate}"，离线解析器不认识这种写法。`, [owner(item, item.artifact.name)]))
        } else if (!ok) {
          findings.push(finding(`metadata.mc.${item.id}`, '产物', 'problem', `${item.id} 不支持锚点的游戏版本`, `它声明 minecraft ${predicate}，锚点目标是 ${target.minecraft}。`, [owner(item, item.artifact.name)]))
        }
      }
    }
  }

  for (const item of resolved) {
    if (item.kind === 'resourcepack') {
      const meta = readPackMeta(item.artifact)
      if (!meta) {
        findings.push(finding(`asset.packmeta.${item.id}`, '产物', 'problem', `${item.id} 没有可读的 pack.mcmeta`, '资源包的 pack.mcmeta 缺失或无法解析；不能确认它的格式声明。', [owner(item, item.artifact.name)]))
      } else {
        findings.push(finding(`asset.packmeta.${item.id}`, '产物', 'checked', `${item.id} 声明了资源包格式`, `pack_format=${JSON.stringify(meta.format ?? null)}${meta.supportedFormats !== undefined ? `，supported_formats=${JSON.stringify(meta.supportedFormats)}` : ''}。这里只记录声明值，是否与目标客户端完全匹配仍以实际加载为准。`, [owner(item, 'pack.mcmeta')]))
      }
    }
    if (item.kind === 'shaderpack') {
      const roots = findShaderRoots(item.artifact)
      if (roots.length === 0) {
        findings.push(finding(`asset.shader.${item.id}`, '产物', 'problem', `${item.id} 没看到 shaders/ 目录`, '归档或目录里没有 shaders/ 结构；它可能不是光影包，或目录结构未被支持。', [owner(item, item.artifact.name)]))
      } else {
        findings.push(finding(`asset.shader.${item.id}`, '产物', 'checked', `${item.id} 具有光影包目录结构`, `找到 shaders/ 位于：${roots.map((root) => root || '(根)').join('、')}。实际支持哪些光影加载器无法从文件确认。`, roots.map((root) => owner(item, `${root}shaders/`))))
      }
    }
  }

  const anchor = resolved.find((item) => item.origin === 'anchor')
  findings.push(finding(
    'anchor.identity',
    '锚点',
    anchor ? 'checked' : 'problem',
    anchor ? '锚点构建与记录一致' : '锚点构建与记录不一致',
    anchor
      ? `${document.anchor.artifact} 的 SHA-256 与保存时相同（${anchor.artifact.sha256.slice(0, 12)}…）；本变体对应这个构建。`
      : '当前磁盘上的锚点不是保存文档时的构建。重新构建后请重新保存，再检查或装配。',
    anchor ? [anchor.artifact.path] : undefined
  ))
  if (variant.components.length === 0) {
    findings.push(finding('variant.empty', '变体', 'checked', '这个变体只有锚点', '没有选择额外组件；这不影响记录，只说明此处没有可核对的联动。'))
  }
}

function collectRecipeRefs(value: unknown, refs: Array<{ kind: 'item' | 'tag'; id: string; optional?: boolean }>, keyHint = ''): void {
  if (typeof value === 'string') {
    if (keyHint === 'item') refs.push({ kind: 'item', id: value })
    if (keyHint === 'tag') refs.push({ kind: 'tag', id: value })
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectRecipeRefs(item, refs, keyHint)
    return
  }
  if (!value || typeof value !== 'object') return
  const record = value as Record<string, unknown>
  for (const [key, item] of Object.entries(record)) {
    if (key === 'item' && typeof item === 'string') refs.push({ kind: 'item', id: item })
    else if (key === 'tag' && typeof item === 'string') refs.push({ kind: 'tag', id: item })
    else if (key === 'result') {
      if (typeof item === 'string') refs.push({ kind: 'item', id: item })
      else if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string') refs.push({ kind: 'item', id: (item as Record<string, unknown>).id as string })
      else collectRecipeRefs(item, refs, key)
    } else collectRecipeRefs(item, refs, key)
  }
}

function checkDataReferences(resolved: readonly ResolvedArtifact[], findings: CheckFinding[]): void {
  const catalogs = buildCatalogs(resolved)
  const dataArtifacts = resolved.filter((item) => item.kind !== 'resourcepack' && item.kind !== 'shaderpack')
  const resourceProblems = new Map<string, { title: string; evidence: string[]; sample: string }>()
  const noteProblem = (key: string, title: string, evidence: string, sample: string): void => {
    const existing = resourceProblems.get(key)
    if (existing) {
      if (existing.evidence.length < 8) existing.evidence.push(evidence)
      return
    }
    resourceProblems.set(key, { title, evidence: [evidence], sample })
  }

  for (const source of dataArtifacts) {
    for (const entry of source.artifact.entries) {
      if (!entry.name.startsWith('data/')) continue
      const recipeMatch = /^data\/([^/]+)\/(?:recipe|recipes)\/(.+)\.json$/.exec(entry.name)
      if (recipeMatch) {
        const text = source.artifact.readText(entry.name)
        if (text === undefined) {
          findings.push(finding(`data.unreadable.${source.id}.${entry.name}`, '数据', 'unchecked', '配方文件无法读取', `文件超过读取上限或归档无法解压：${entry.name}。`, [owner(source, entry.name)]))
          continue
        }
        let raw: unknown
        try { raw = JSON.parse(text) } catch {
          findings.push(finding(`data.json.${source.id}.${entry.name}`, '数据', 'problem', '配方不是合法 JSON', `无法解析 ${entry.name}，所以其中的引用没有被核对。`, [owner(source, entry.name)]))
          continue
        }
        const refs: Array<{ kind: 'item' | 'tag'; id: string; optional?: boolean }> = []
        collectRecipeRefs(raw, refs)
        for (const ref of refs) {
          const isTag = ref.kind === 'tag' || ref.id.startsWith('#')
          const rawId = ref.id.startsWith('#') ? ref.id.slice(1) : ref.id
          const parsed = normalizeResourceLocation(rawId, recipeMatch[1])
          if (!parsed) continue
          if (parsed.namespace === 'minecraft') continue
          const full = `${parsed.namespace}:${parsed.path}`
          if (isTag) {
            if (!catalogs.knownTags.has(full)) {
              noteProblem(`tag:${full}`, '配方引用的标签在已包含的产物里没有定义', owner(source, entry.name), full)
            }
          } else if (!catalogs.knownItems.has(full)) {
            noteProblem(`item:${full}`, '配方引用的物品在已包含的产物里没有定义', owner(source, entry.name), full)
          }
        }
        continue
      }

      const tagMatch = /^data\/([^/]+)\/tags\/(.+)\.json$/.exec(entry.name)
      if (!tagMatch) continue
      const text = source.artifact.readText(entry.name)
      if (text === undefined) continue
      let raw: unknown
      try { raw = JSON.parse(text) } catch {
        findings.push(finding(`data.json.${source.id}.${entry.name}`, '数据', 'problem', '标签文件不是合法 JSON', `无法解析 ${entry.name}。`, [owner(source, entry.name)]))
        continue
      }
      const values = raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).values) ? (raw as Record<string, unknown>).values as unknown[] : []
      for (const value of values) {
        let id: string | undefined
        let required = true
        if (typeof value === 'string') id = value
        else if (value && typeof value === 'object') {
          const record = value as Record<string, unknown>
          if (typeof record.id === 'string') id = record.id
          if (record.required === false) required = false
        }
        if (!id) continue
        const isTag = id.startsWith('#')
        const parsed = normalizeResourceLocation(isTag ? id.slice(1) : id, tagMatch[1])
        if (!parsed || parsed.namespace === 'minecraft') continue
        if (!required) continue
        const full = `${parsed.namespace}:${parsed.path}`
        if (isTag) {
          if (!catalogs.knownTags.has(full)) noteProblem(`tag:${full}`, '标签引用的标签在已包含的产物里没有定义', owner(source, entry.name), full)
        } else if (!catalogs.knownItems.has(full)) {
          noteProblem(`item:${full}`, '标签引用的物品在已包含的产物里没有定义', owner(source, entry.name), full)
        }
      }
    }
  }

  for (const [key, problem] of [...resourceProblems.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    findings.push(finding(`data.ref.${key}`, '数据', 'problem', problem.title, `在变体包含的产物中找不到 ${problem.sample} 的定义。它可能由未加入的模组、代码或原版数据提供，本报告只说明在这个变体里没有着落。`, problem.evidence))
  }

  // Same path, two non-mergeable data definitions. Tags and language files merge, so they are skipped.
  const definitions = new Map<string, string[]>()
  for (const source of dataArtifacts) {
    for (const entry of source.artifact.entries) {
      if (!entry.name.startsWith('data/')) continue
      if (/^data\/[^/]+\/tags\//.test(entry.name)) continue
      if (/\/lang\//.test(entry.name)) continue
      const owners = definitions.get(entry.name) ?? []
      owners.push(owner(source, entry.name))
      definitions.set(entry.name, owners)
    }
  }
  for (const [name, owners] of definitions) {
    if (owners.length < 2) continue
    findings.push(finding(`data.duplicate.${name}`, '数据', 'problem', '同一份数据定义出现在多个产物里', `路径 ${name} 被多个产物定义。标签和语言会合并，这类文件则通常由加载顺序覆盖；请确认是不是有意覆盖。`, owners.slice(0, 8)))
  }
}

function checkAssets(resolved: readonly ResolvedArtifact[], findings: CheckFinding[]): void {
  const catalogs = buildCatalogs(resolved)
  const problems = new Map<string, { title: string; sample: string; evidence: string[] }>()
  const note = (key: string, title: string, sample: string, evidence: string): void => {
    const existing = problems.get(key)
    if (existing) { if (existing.evidence.length < 8) existing.evidence.push(evidence); return }
    problems.set(key, { title, sample, evidence: [evidence] })
  }

  for (const source of resolved) {
    const icon = readIconReference(source.artifact)
    if (icon && !source.artifact.entry(icon) && !catalogs.assetPaths.has(icon)) {
      note(`icon:${icon}`, '模组清单引用的图标不存在', icon, owner(source, 'fabric.mod.json#icon'))
    }
    for (const entry of source.artifact.entries) {
      const soundsMatch = /^assets\/([^/]+)\/sounds\.json$/.exec(entry.name)
      if (soundsMatch) {
        const text = source.artifact.readText(entry.name)
        if (!text) continue
        let raw: unknown
        try { raw = JSON.parse(text) } catch { continue }
        if (!raw || typeof raw !== 'object') continue
        for (const [event, definition] of Object.entries(raw as Record<string, unknown>)) {
          if (!definition || typeof definition !== 'object') continue
          const sounds = (definition as Record<string, unknown>).sounds
          if (!Array.isArray(sounds)) continue
          for (const sound of sounds) {
            if (!sound || typeof sound !== 'object') continue
            const record = sound as Record<string, unknown>
            if (record.type === 'event' || typeof record.name !== 'string') continue
            const parsed = normalizeResourceLocation(record.name, soundsMatch[1])
            if (!parsed) continue
            const pathName = `assets/${parsed.namespace}/sounds/${parsed.path}.ogg`
            if (!catalogs.assetPaths.has(pathName)) {
              note(`sound:${pathName}`, `音效事件 ${event} 引用的声音文件不存在`, pathName, owner(source, entry.name))
            }
          }
        }
        continue
      }
      const modelMatch = /^assets\/([^/]+)\/models\/(.+)\.json$/.exec(entry.name)
      if (!modelMatch) continue
      const text = source.artifact.readText(entry.name)
      if (!text) continue
      let raw: unknown
      try { raw = JSON.parse(text) } catch { continue }
      if (!raw || typeof raw !== 'object') continue
      const parent = (raw as Record<string, unknown>).parent
      if (typeof parent === 'string' && !parent.startsWith('builtin/')) {
        const parsed = normalizeResourceLocation(parent, 'minecraft')
        if (parsed && parsed.namespace !== 'minecraft') {
          const pathName = `assets/${parsed.namespace}/models/${parsed.path}.json`
          if (!catalogs.assetPaths.has(pathName)) note(`model:${pathName}`, '模型引用的父模型不存在', pathName, owner(source, entry.name))
        }
      }
      const textures = (raw as Record<string, unknown>).textures
      if (textures && typeof textures === 'object') {
        for (const value of Object.values(textures as Record<string, unknown>)) {
          if (typeof value !== 'string' || value.startsWith('#')) continue
          const parsed = normalizeResourceLocation(value, modelMatch[1] === 'minecraft' ? 'minecraft' : modelMatch[1])
          if (!parsed || parsed.namespace === 'minecraft') continue
          const pathName = `assets/${parsed.namespace}/textures/${parsed.path}.png`
          if (!catalogs.assetPaths.has(pathName)) note(`texture:${pathName}`, '模型引用的材质不存在', pathName, owner(source, entry.name))
        }
      }
    }
  }

  for (const [key, problem] of [...problems.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    findings.push(finding(`asset.ref.${key}`, '资源', 'problem', problem.title, `在变体包含的产物中找不到 ${problem.sample}。若由未加入的资源包或启动器提供，请把它加入变体；本报告只说明当前没有着落。`, problem.evidence))
  }
}

interface MixinTouch {
  target: string
  artifactId: string
  mixinClass: string
}

function mixinConfigClasses(raw: unknown): string[] {
  if (!raw || typeof raw !== 'object') return []
  const record = raw as Record<string, unknown>
  const names: string[] = []
  for (const key of ['mixins', 'client', 'server']) {
    const list = record[key]
    if (!Array.isArray(list)) continue
    for (const item of list) {
      if (typeof item === 'string') names.push(item)
      else if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).name === 'string') names.push((item as Record<string, unknown>).name as string)
    }
  }
  return names
}

function checkMixins(resolved: readonly ResolvedArtifact[], findings: CheckFinding[], observations: CheckObservation[]): void {
  const touches: MixinTouch[] = []
  let anyConfig = false
  for (const source of resolved) {
    if (source.kind !== 'mod' && source.origin !== 'anchor') continue
    const meta = readModMetadata(source.artifact)
    if (!meta) continue
    if (meta.ecosystem !== 'fabric' && source.origin !== 'anchor') {
      findings.push(finding(`mixins.unsupported.${source.id}`, '挂钩', 'unchecked', `${source.id} 的 Mixin 声明未解析`, '当前只读取 Fabric 的 mixin 配置；该加载器的 Mixin 需要另行核对。'))
      continue
    }
    for (const ref of meta.mixinConfigs) {
      anyConfig = true
      const text = source.artifact.readText(ref.config)
      if (!text) {
        findings.push(finding(`mixins.config.${source.id}.${ref.config}`, '挂钩', 'unchecked', 'Mixin 配置读不到', `${source.id} 声明了 ${ref.config}，但产物里没有这个文件。`, [owner(source, ref.config)]))
        continue
      }
      let raw: unknown
      try { raw = JSON.parse(text) } catch {
        findings.push(finding(`mixins.config.${source.id}.${ref.config}`, '挂钩', 'unchecked', 'Mixin 配置不是合法 JSON', `${source.id} 的 ${ref.config} 无法解析。`, [owner(source, ref.config)]))
        continue
      }
      const packageName = raw && typeof raw === 'object' && typeof (raw as Record<string, unknown>).package === 'string' ? String((raw as Record<string, unknown>).package) : ''
      const names = mixinConfigClasses(raw)
      for (const name of names) {
        const internal = `${packageName ? packageName.replace(/\./g, '/') + '/' : ''}${name.replace(/\./g, '/')}`
        const classEntry = source.artifact.entry(`${internal}.class`)
        if (!classEntry) {
          findings.push(finding(`mixins.class.${source.id}.${internal}`, '挂钩', 'unchecked', 'Mixin 类读不到', `${ref.config} 列出的 ${name} 在产物里没有对应 class。`, [owner(source, ref.config)]))
          continue
        }
        const bytes = classEntry.read()
        const read = bytes ? readMixinTargets(bytes) : undefined
        if (!read) {
          findings.push(finding(`mixins.class.${source.id}.${internal}`, '挂钩', 'unchecked', 'Mixin 目标未解析', `无法从 ${name} 的 class 文件读出 @Mixin 目标；这是未检查，不代表没有挂钩。`, [owner(source, `${internal}.class`)]))
          continue
        }
        if (!read.mixin) {
          findings.push(finding(`mixins.class.${source.id}.${internal}`, '挂钩', 'unchecked', 'Mixin 目标未解析', `${name} 没有可读的 @Mixin 注解读出目标。`, [owner(source, `${internal}.class`)]))
          continue
        }
        for (const target of read.targets) touches.push({ target, artifactId: source.id, mixinClass: internal })
        if (read.targets.length === 0) {
          findings.push(finding(`mixins.targets.${source.id}.${internal}`, '挂钩', 'unchecked', 'Mixin 没有声明目标类', `${name} 的 @Mixin 没有给出目标类。`, [owner(source, `${internal}.class`)]))
        }
      }
    }
  }
  if (!anyConfig) return

  const byTarget = new Map<string, MixinTouch[]>()
  for (const touch of touches) {
    const list = byTarget.get(touch.target) ?? []
    list.push(touch)
    byTarget.set(touch.target, list)
  }
  let index = 0
  for (const [target, list] of [...byTarget.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const artifacts = new Set(list.map((item) => item.artifactId))
    if (artifacts.size < 2) continue
    index += 1
    observations.push({
      id: `hook.overlap.${index}`,
      title: `${list.length} 个 Mixin 触及同一个类 ${target}`,
      detail: '它们都可能改变这个类的行为。共用目标不等于冲突，只是最值得在实机里看的地方：谁先谁后、一方取消调用后另一方是否还按预期工作。',
      evidence: list.map((item) => `${item.artifactId}:${item.mixinClass}`)
    })
  }
  findings.push(finding('hooks.mixins', '挂钩', 'checked', '已读取 Mixin 目标', `从 ${touches.length} 处 Mixin 声明中读出目标类；只用于列出共享位置，不判定是否冲突。`))
}

function defaultConfigs(resolved: readonly ResolvedArtifact[]): Map<string, { keys?: unknown; evidence: string }> {
  const result = new Map<string, { keys?: unknown; evidence: string }>()
  for (const source of resolved) {
    for (const entry of source.artifact.entries) {
      const match = /^(?:default)?configs?\/(.+)\.json$/.exec(entry.name)
      if (!match) continue
      if (result.has(`${match[1]}.json`)) continue
      const text = source.artifact.readText(entry.name)
      if (!text) { result.set(`${match[1]}.json`, { evidence: owner(source, entry.name) }); continue }
      try { result.set(`${match[1]}.json`, { keys: JSON.parse(text), evidence: owner(source, entry.name) }) }
      catch { result.set(`${match[1]}.json`, { evidence: owner(source, entry.name) }) }
    }
  }
  return result
}

function sameKind(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b)
  if (a === null || b === null) return a === b
  return typeof a === typeof b
}

function unknownConfigKeys(proposed: unknown, defaults: unknown, at = ''): string[] | 'type' {
  if (Array.isArray(proposed) || typeof proposed !== 'object' || proposed === null) {
    return sameKind(proposed, defaults) ? [] : 'type'
  }
  if (!defaults || typeof defaults !== 'object' || Array.isArray(defaults)) return 'type'
  const unknowns: string[] = []
  for (const [key, value] of Object.entries(proposed as Record<string, unknown>)) {
    const pathName = at ? `${at}.${key}` : key
    if (!(key in (defaults as Record<string, unknown>))) { unknowns.push(pathName); continue }
    const nested = unknownConfigKeys(value, (defaults as Record<string, unknown>)[key], pathName)
    if (nested === 'type') unknowns.push(`${pathName}（类型不同）`)
    else unknowns.push(...nested)
  }
  return unknowns
}

function checkConfigs(
  document: EnhancementDocument,
  variant: EnhancementVariant,
  resolved: readonly ResolvedArtifact[],
  findings: CheckFinding[]
): void {
  const defaults = defaultConfigs(resolved)
  const components = new Map(document.components.map((component) => [component.id, component]))
  for (const id of variant.components) {
    const component = components.get(id)
    if (!component || (component.kind !== 'file' && component.kind !== 'glue')) continue
    const placement = (component.placement ?? '').replace(/\\/g, '/')
    if (!placement.startsWith('config/') || !placement.endsWith('.json')) continue
    const artifact = resolved.find((item) => item.componentId === id)
    if (!artifact) continue
    const text = artifact.artifact.type === 'file' ? artifact.artifact.readText(artifact.artifact.name) : undefined
    if (text === undefined) {
      findings.push(finding(`config.${id}`, '配置', 'unchecked', `${id} 的配置键未核对`, '只有单文件 JSON 配置能在这里做键核对；目录或二进制来源没有比对。', [owner(artifact, artifact.artifact.name)]))
      continue
    }
    let proposed: unknown
    try { proposed = JSON.parse(text) } catch {
      findings.push(finding(`config.${id}`, '配置', 'problem', `${id} 的配置不是合法 JSON`, `${placement} 无法解析。`, [owner(artifact, artifact.artifact.name)]))
      continue
    }
    const key = placement.slice('config/'.length)
    const known = defaults.get(key)
    if (!known || known.keys === undefined) {
      findings.push(finding(`config.${id}`, '配置', 'unchecked', `${id} 的配置键未核对`, `已包含的产物里没有 ${key} 的默认配置或结构，无法判断这些键是否被识别。`, [owner(artifact, artifact.artifact.name)]))
      continue
    }
    const unknown = unknownConfigKeys(proposed, known.keys)
    if (unknown === 'type') {
      findings.push(finding(`config.${id}`, '配置', 'problem', `${id} 的配置结构与默认值不同`, `例如顶层类型不一致；请在实机前对照默认配置修改。`, [owner(artifact, artifact.artifact.name), known.evidence]))
    } else if (unknown.length > 0) {
      findings.push(finding(`config.${id}`, '配置', 'problem', `${id} 使用了未知的配置键`, `默认配置里没有这些键：${unknown.slice(0, 12).join('、')}。未知键通常会被忽略。`, [owner(artifact, artifact.artifact.name), known.evidence]))
    } else {
      findings.push(finding(`config.${id}`, '配置', 'checked', `${id} 的配置键存在于默认配置中`, `已按 ${key} 的默认配置核对键名和类型；数值是否合适仍属于试玩范围。`, [owner(artifact, artifact.artifact.name), known.evidence]))
    }
  }
}

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

export async function buildCheckReport(input: {
  projectRoot: string
  document: EnhancementDocument
  variant: EnhancementVariant
  env?: EnhanceEnvironment
}): Promise<CheckReport> {
  const resolved = await resolveVariant({ projectRoot: input.projectRoot, document: input.document, variant: input.variant, ...(input.env ? { env: input.env } : {}) })
  const findings: CheckFinding[] = []
  const observations: CheckObservation[] = []
  const unverified: string[] = []

  findings.push(...issueFindings(resolved.issues))
  checkMetadata(input.document, input.variant, resolved.artifacts, resolved.target, findings)
  checkDataReferences(resolved.artifacts, findings)
  checkAssets(resolved.artifacts, findings)
  checkMixins(resolved.artifacts, findings, observations)
  checkConfigs(input.document, input.variant, resolved.artifacts, findings)
  // Shared hooks that include the anchor come first: they are what this variant is about.
  observations.sort((a, b) =>
    Number(b.evidence.some((item) => item.startsWith('anchor:'))) - Number(a.evidence.some((item) => item.startsWith('anchor:'))))

  for (const item of resolved.artifacts) {
    if (item.origin === 'component' || item.origin === 'dependency') {
      findings.push(finding(
        `license.${item.id}`,
        '产物',
        'checked',
        `${item.id} 的再分发条件`,
        item.license.redistributable
          ? `许可证 ${item.license.id} 允许随包再分发；本次装配仍只写入本机测试包。`
          : `许可证 ${item.license.id === 'Unknown' ? '未知' : item.license.id} 不允许或无法确认再分发；只写入本机测试包，不能作为可分享的整合包内容。`
      ))
    }
  }

  unverified.push('画面叠加、光影前后处理顺序、字幕和字体渲染、性能与手感不在离线检查里，只有外部试玩能回答。')
  unverified.push('没有列入这个变体的模组、服务端插件、启动器设置和显卡驱动差异没有核对。')
  unverified.push('由代码注册、未在产物数据里留下定义的条目无法由文件证明；引用检查只说明在变体包含的文件中有没有着落。')

  return {
    schemaVersion: 1,
    variantId: input.variant.id,
    ...(resolved.target ? { target: resolved.target } : {}),
    anchor: {
      path: input.document.anchor.artifact,
      ...(input.document.anchor.sha256 ? { sha256: input.document.anchor.sha256 } : {})
    },
    artifacts: resolved.artifacts.map((item) => ({
      id: item.id,
      origin: item.origin,
      kind: item.kind,
      file: item.fileName,
      sha256: item.artifact.sha256,
      license: item.license.id,
      redistributable: item.license.redistributable
    })),
    findings,
    observations,
    unverified
  }
}

function writeAtomic(file: string, contents: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, contents, 'utf8')
  renameSync(temporary, file)
}

export async function checkVariant(input: {
  projectRoot: string
  enhancementId: string
  document: EnhancementDocument
  variant: EnhancementVariant
  env?: EnhanceEnvironment
}): Promise<CheckReport> {
  const report = await buildCheckReport({ projectRoot: input.projectRoot, document: input.document, variant: input.variant, ...(input.env ? { env: input.env } : {}) })
  const file = path.join(reportsDir(input.projectRoot, input.enhancementId), `${input.variant.id}.json`)
  writeAtomic(file, `${JSON.stringify(report, null, 2)}\n`)
  return report
}

export function readLatestCheck(projectRoot: string, enhancementId: string, variantId: string): CheckReport | undefined {
  const file = path.join(reportsDir(projectRoot, enhancementId), `${variantId}.json`)
  if (!existsSync(file)) return undefined
  const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
  const parsed = raw as CheckReport
  if (!parsed || parsed.variantId !== variantId) return undefined
  return parsed
}
