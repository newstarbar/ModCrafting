/**
 * Turn a variant into concrete artifacts.
 *
 * Local components are pinned by the hash saved in the document. Modrinth mods
 * go through the existing pack solver, so required dependencies come from the
 * same code the pack workspace uses; resource packs and shader packs use the
 * lighter asset reader because they have no loader dependency graph. A failure
 * is returned as an issue instead of being thrown away, because checks must be
 * able to show what could not be resolved.
 */

import { licenseFor } from '../pack/license-policy.ts'
import { entryFromVersion, sideForEnvironment } from '../pack/pack-entry.ts'
import { pickVersion, solvePackWithRegistry } from '../pack/pack-solver.ts'
import { packManifestSchema, type EnvironmentKind } from '../pack-model.ts'
import type { RegistryReader } from '../pack/registry-client.ts'
import type { PackEntry } from '../workspace-model.ts'
import { readArtifact, type Artifact } from './artifact.ts'
import { readModMetadata } from './metadata.ts'
import {
  modrinthTypeForKind,
  modrinthVersionMatches,
  primaryFile,
  selectModrinthVersion,
  type EnhanceDownloader,
  type EnhanceModrinth
} from './modrinth.ts'
import type { EnhancementComponent, EnhancementDocument, EnhancementVariant } from './model.ts'
import { resolveProjectArtifact } from './store.ts'

export interface ResolveTarget {
  loader: string
  minecraft: string
}

export interface EnhanceEnvironment {
  target?: ResolveTarget
  modrinth?: EnhanceModrinth
  downloader?: EnhanceDownloader
  registry?: RegistryReader
  now?: () => string
}

export interface ResolveIssue {
  code: string
  message: string
  componentId?: string
}

export interface ResolvedArtifact {
  /** component id, anchor, or `dep:<projectId>` for a solver-added dependency. */
  id: string
  origin: 'anchor' | 'component' | 'dependency'
  componentId?: string
  kind: EnhancementComponent['kind'] | 'mod'
  label?: string
  artifact: Artifact
  fileName: string
  license: { id: string; redistributable: boolean }
  projectId?: string
  versionId?: string
}

export interface ResolveResult {
  artifacts: ResolvedArtifact[]
  issues: ResolveIssue[]
  target?: ResolveTarget
}

export function targetFromModMetadata(artifact: Artifact): ResolveTarget | undefined {
  const meta = readModMetadata(artifact)
  if (!meta || meta.ecosystem !== 'fabric') return undefined
  const declared = meta.depends.minecraft
  if (!declared) return undefined
  const text = Array.isArray(declared) ? declared[0] : declared
  if (!text) return undefined
  const version = /\d+\.\d+(?:\.\d+)?/.exec(text)?.[0]
  if (!version) return undefined
  return { loader: 'fabric', minecraft: version }
}

export function fileNameFor(pathValue: string): string {
  return pathValue.replace(/\\/g, '/').split('/').pop() ?? pathValue
}

export async function resolveVariant(input: {
  projectRoot: string
  document: EnhancementDocument
  variant: EnhancementVariant
  env?: EnhanceEnvironment
}): Promise<ResolveResult> {
  const env = input.env ?? {}
  const issues: ResolveIssue[] = []
  const artifacts: ResolvedArtifact[] = []

  const anchorPath = resolveProjectArtifact(input.projectRoot, input.document.anchor.artifact)
  let anchor: Artifact
  try {
    anchor = readArtifact(anchorPath)
  } catch (cause) {
    issues.push({ code: 'anchor-missing', message: (cause as Error).message })
    return { artifacts, issues, ...(env.target ? { target: env.target } : {}) }
  }
  const anchorDrifted = Boolean(input.document.anchor.sha256 && input.document.anchor.sha256 !== anchor.sha256)
  if (anchorDrifted) {
    issues.push({
      code: 'anchor-drift',
      message: `锚点产物已变化（文档记录 ${input.document.anchor.sha256!.slice(0, 12)}…，当前 ${anchor.sha256.slice(0, 12)}…）。重新构建后请重新保存文档，让变体对应新的构建。`
    })
  } else {
    const meta = readModMetadata(anchor)
    artifacts.push({
      id: 'anchor',
      origin: 'anchor',
      kind: 'mod',
      artifact: anchor,
      fileName: anchor.name,
      license: meta?.license ? licenseFor(meta.license) : { id: 'Unknown', redistributable: false },
      ...(meta ? { label: `${meta.id}${meta.version ? ` ${meta.version}` : ''}` } : {})
    })
  }

  const target = env.target ?? targetFromModMetadata(anchor)
  const components = new Map(input.document.components.map((component) => [component.id, component]))
  const selected = input.variant.components.map((id) => components.get(id)!).filter(Boolean)

  for (const component of selected) {
    if (component.source.type === 'local') {
      const resolvedPath = resolveProjectArtifact(input.projectRoot, component.source.path)
      let artifact: Artifact
      try {
        artifact = readArtifact(resolvedPath)
      } catch (cause) {
        issues.push({ code: 'component-missing', componentId: component.id, message: (cause as Error).message })
        continue
      }
      if (component.source.sha256 && component.source.sha256 !== artifact.sha256) {
        issues.push({
          code: 'component-drift',
          componentId: component.id,
          message: `组件 ${component.id} 的文件已变化（文档记录 ${component.source.sha256.slice(0, 12)}…，当前 ${artifact.sha256.slice(0, 12)}…）。确认后重新保存文档。`
        })
        continue
      }
      if (component.kind === 'mod' && (!artifact.name.toLowerCase().endsWith('.jar') || artifact.type !== 'file')) {
        issues.push({ code: 'component-shape', componentId: component.id, message: `组件 ${component.id} 声明为 mod，但来源不是 jar 文件。` })
        continue
      }
      artifacts.push({
        id: component.id,
        origin: 'component',
        componentId: component.id,
        kind: component.kind,
        artifact,
        fileName: artifact.name,
        license: licenseFor(component.source.license ?? ''),
        ...(component.note ? { label: component.note.slice(0, 120) } : {})
      })
    }
  }

  const registryComponents = selected.filter((item) => item.source.type === 'modrinth' && item.kind === 'mod')
  if (registryComponents.length > 0) {
    await resolveRegistryMods({ components: registryComponents, target, env, artifacts, issues })
  }
  for (const item of selected) {
    if (item.source.type !== 'modrinth' || item.kind === 'mod') continue
    await resolveRegistryAsset({ component: item, target, env, artifacts, issues })
  }

  return { artifacts, issues, ...(target ? { target } : {}) }
}

async function resolveRegistryAsset(input: {
  component: EnhancementComponent
  target?: ResolveTarget
  env: EnhanceEnvironment
  artifacts: ResolvedArtifact[]
  issues: ResolveIssue[]
}): Promise<void> {
  const { component } = input
  if (component.source.type !== 'modrinth') return
  if (!input.env.modrinth || !input.env.downloader) {
    input.issues.push({ code: 'resolver-unavailable', componentId: component.id, message: `没有可用的 Modrinth 读取或下载能力，无法解析 ${component.id}。` })
    return
  }
  if (!input.target) {
    input.issues.push({ code: 'target-unknown', componentId: component.id, message: `读不出锚点的游戏版本和加载器，无法为 ${component.id} 选择兼容版本。` })
    return
  }
  try {
    const project = await input.env.modrinth.project(component.source.projectId)
    const expectedType = modrinthTypeForKind(component.kind)
    if (expectedType !== project.projectType) {
      input.issues.push({
        code: 'project-type',
        componentId: component.id,
        message: `${component.id} 声明为 ${component.kind}，但 Modrinth 项目 ${project.slug} 的类型是 ${project.projectType}。`
      })
      return
    }
    const versions = await input.env.modrinth.versions(component.source.projectId)
    const selection = selectModrinthVersion({
      kind: component.kind,
      versions,
      target: input.target,
      ...(component.source.versionId ? { pinned: component.source.versionId } : {})
    })
    if (!selection.version) {
      input.issues.push({
        code: 'version-unavailable',
        componentId: component.id,
        message: selection.problem === 'pin-not-found'
          ? `${component.id} 指定的版本 ${component.source.versionId} 不在 Modrinth 的版本列表中。`
          : `${component.id} 在 Modrinth 上没有匹配 ${input.target.loader} ${input.target.minecraft} 的 ${component.kind} 版本。`
      })
      return
    }
    const version = selection.version
    const file = primaryFile(version)
    const downloaded = await input.env.downloader.download({ url: file.url, fileName: file.filename, hashes: file.hashes })
    const artifact = readArtifact(downloaded.path)
    if (artifact.sha256 !== downloaded.sha256) {
      input.issues.push({ code: 'download-drift', componentId: component.id, message: `${component.id} 下载后的字节与校验值不一致。` })
      return
    }
    const licenseId = project.license.id ?? ''
    input.artifacts.push({
      id: component.id,
      origin: 'component',
      componentId: component.id,
      kind: component.kind,
      artifact,
      fileName: file.filename,
      license: licenseFor(licenseId),
      projectId: component.source.projectId,
      versionId: version.id
    })
  } catch (cause) {
    input.issues.push({ code: 'component-unresolved', componentId: component.id, message: (cause as Error).message })
  }
}

async function resolveRegistryMods(input: {
  components: EnhancementComponent[]
  target?: ResolveTarget
  env: EnhanceEnvironment
  artifacts: ResolvedArtifact[]
  issues: ResolveIssue[]
}): Promise<void> {
  if (!input.env.registry || !input.env.downloader) {
    for (const component of input.components) {
      input.issues.push({ code: 'resolver-unavailable', componentId: component.id, message: `没有可用的模组注册表或下载能力，无法解析 ${component.id}。` })
    }
    return
  }
  if (!input.target) {
    for (const component of input.components) {
      input.issues.push({ code: 'target-unknown', componentId: component.id, message: `读不出锚点的游戏版本和加载器，无法解析 ${component.id}。` })
    }
    return
  }
  const { registry, downloader } = input.env
  const target = input.target
  const entries: PackEntry[] = []
  for (const component of input.components) {
    if (component.source.type !== 'modrinth') continue
    try {
      const project = await registry.project({ registry: 'modrinth', projectId: component.source.projectId })
      const versions = await registry.versions({ registry: 'modrinth', projectId: component.source.projectId, loader: target.loader as never, gameVersion: target.minecraft })
      const version = pickVersion(versions, { loader: target.loader as never, minecraft: target.minecraft }, component.source.versionId)
      if (!version) {
        input.issues.push({ code: 'version-unavailable', componentId: component.id, message: `${component.id} 在注册表里没有适用于 ${target.loader} ${target.minecraft} 的版本${component.source.versionId ? '（指定版本不可用）' : ''}。` })
        continue
      }
      const file = version.files.find((item) => item.primary) ?? version.files[0]
      if (!file) {
        input.issues.push({ code: 'file-unavailable', componentId: component.id, message: `${component.id} 选中的版本没有可下载文件。` })
        continue
      }
      entries.push(entryFromVersion({
        entryId: component.id,
        projectId: component.source.projectId,
        source: 'modrinth',
        version,
        file,
        license: licenseFor(project.license.id),
        environment: project.environment as EnvironmentKind
      }))
    } catch (cause) {
      input.issues.push({ code: 'component-unresolved', componentId: component.id, message: (cause as Error).message })
    }
  }
  if (entries.length === 0) return

  const manifest = packManifestSchema.parse({
    schemaVersion: 1,
    name: 'enhancement',
    version: '1.0.0',
    targetId: `${target.loader}@${target.minecraft}`,
    baselineGroups: [],
    entries
  })
  const solved = await solvePackWithRegistry(registry, {
    manifest,
    target: { loader: target.loader as never, minecraft: target.minecraft },
    generatedAt: input.env.now?.() ?? new Date().toISOString()
  })
  for (const finding of solved.findings) {
    if (finding.verdict === 'satisfied') continue
    input.issues.push({
      code: 'solve-' + finding.code.toLowerCase(),
      ...(finding.entryId ? { componentId: finding.entryId } : {}),
      message: `${finding.verdict === 'conflict' ? '冲突' : finding.verdict === 'unsatisfiable' ? '无法满足' : '缺东西'}：${finding.message}`
    })
  }
  const direct = new Set(entries.map((entry) => entry.entryId))
  for (const locked of solved.lock.entries) {
    const directId = direct.has(locked.entryId) ? locked.entryId : undefined
    const id = directId ?? `dep:${locked.projectId ?? locked.fileName}`
    if (!locked.downloadUrl) {
      input.issues.push({
        code: 'download-unavailable',
        ...(directId ? { componentId: directId } : {}),
        message: `${locked.fileName} 没有公开下载地址，无法自动装配；请手动提供该文件。`
      })
      continue
    }
    try {
      const downloaded = await downloader.download({ url: locked.downloadUrl, fileName: locked.fileName, hashes: locked.hashes })
      const artifact = readArtifact(downloaded.path)
      if (artifact.sha256 !== downloaded.sha256) {
        input.issues.push({ code: 'download-drift', ...(directId ? { componentId: directId } : {}), message: `${locked.fileName} 下载后的字节与校验值不一致。` })
        continue
      }
      input.artifacts.push({
        id,
        origin: directId ? 'component' : 'dependency',
        ...(directId ? { componentId: directId } : {}),
        kind: 'mod',
        artifact,
        fileName: locked.fileName,
        license: locked.license,
        ...(locked.projectId ? { projectId: locked.projectId } : {}),
        ...(locked.versionId ? { versionId: locked.versionId } : {})
      })
    } catch (cause) {
      input.issues.push({ code: 'component-unresolved', ...(directId ? { componentId: directId } : {}), message: (cause as Error).message })
    }
  }
}

export { modrinthVersionMatches }
