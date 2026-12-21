/**
 * Assemble one variant into a local test kit and a playtest sheet.
 *
 * Nothing here launches the game or edits a launcher's options. Files are placed
 * where a launcher's instance expects them, inputs are never changed, and a
 * component whose licence is not confirmed redistributable stays marked as
 * local-test-only in the manifest.
 */

import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { canonicalPlacement, isSafeRelativePath, type EnhancementDocument, type EnhancementVariant, type FeedbackOutcome } from './model.ts'
import { buildCheckReport, type CheckReport } from './checks.ts'
import { resolveVariant, type EnhanceEnvironment, type ResolvedArtifact } from './resolve.ts'
import { appendFeedback, resolveProjectArtifact, stageRoot } from './store.ts'
import { copyArtifact } from './artifact.ts'
import type { FeedbackRecord } from './model.ts'

function fail(code: string, message: string): never {
  throw Object.assign(new Error(message), { code })
}

function singleSegment(value: string): boolean {
  return Boolean(value) && !/[<>:"/\\|?*\u0000-\u001F]/.test(value) && value !== '.' && value !== '..' && !value.startsWith('.')
}

function stagePathFor(artifact: ResolvedArtifact, document: EnhancementDocument): string {
  if (artifact.origin === 'anchor') {
    if (!singleSegment(artifact.fileName) || !/\.jar$/i.test(artifact.fileName)) fail('ENHANCE_BAD_FILE_NAME', `锚点文件名不能作为 mods/ 下的文件名：${artifact.fileName}`)
    return `mods/${artifact.fileName}`
  }
  if (artifact.kind === 'mod') {
    if (!singleSegment(artifact.fileName) || !/\.jar$/i.test(artifact.fileName)) fail('ENHANCE_BAD_FILE_NAME', `模组文件名不能作为 mods/ 下的文件名：${artifact.fileName}`)
    return `mods/${artifact.fileName}`
  }
  if (artifact.kind === 'resourcepack' || artifact.kind === 'shaderpack') {
    if (!singleSegment(artifact.fileName)) fail('ENHANCE_BAD_FILE_NAME', `资源文件名不能直接放进实例目录：${artifact.fileName}`)
    return `${artifact.kind === 'resourcepack' ? 'resourcepacks' : 'shaderpacks'}/${artifact.fileName}`
  }
  const component = document.components.find((item) => item.id === artifact.componentId)
  if (!component?.placement) fail('ENHANCE_PLACEMENT_MISSING', `${artifact.id} 没有 placement，无法装配。`)
  const placement = canonicalPlacement(component.placement)
  if (!isSafeRelativePath(placement)) fail('ENHANCE_UNSAFE_PLACEMENT', `${artifact.id} 的 placement 不安全：${component.placement}`)
  return placement
}

function relPosix(value: string): string {
  return value.replace(/\\/g, '/')
}

function playtestSheet(input: {
  document: EnhancementDocument
  variant: EnhancementVariant
  report: CheckReport
  items: Array<{ id: string; kind: string; stagePath: string; license: string; redistributable: boolean }>
}): string {
  const lines: string[] = []
  lines.push(`# 试玩单：${input.variant.title ?? input.variant.id}`)
  lines.push('')
  lines.push(`增强记录：${input.document.title ?? '(未命名)'}`)
  if (input.document.intent) {
    lines.push('')
    lines.push('## 这次想改变什么')
    lines.push(input.document.intent)
  }
  lines.push('')
  lines.push('## 这份测试包里有什么')
  lines.push('')
  lines.push(`- 锚点构建：\`${input.document.anchor.artifact}\`（SHA-256 \`${input.document.anchor.sha256 ?? '未知'}\`）`)
  for (const item of input.items) lines.push(`- ${item.id} → \`${item.stagePath}\`（${item.kind}，许可证 ${item.license}${item.redistributable ? '' : '，仅本机试玩'}）`)
  lines.push('')
  lines.push('## 怎么试')
  lines.push('')
  lines.push('1. 把这份目录里的内容按原相对路径放进你自己的启动器实例，或在启动器里装上这些文件；这里不修改你的启动器设置，也不会替你启用资源包或光影。')
  lines.push('2. 先在游戏里手动启用需要的资源包和光影。每个变体至少留一次对照：只用锚点或只关掉其中一个新增层，再看全开时同一场景。')
  lines.push('3. 按下面的观察点看，记下「看到了什么、没看到什么、哪里变差或坏掉」，不要只写「更好」或「不好」。')
  lines.push('')
  lines.push('## 离线检查指出、需要实机确认的地方')
  lines.push('')
  const points: string[] = []
  const involvesAnchor = (evidence: string[]): boolean => evidence.some((item) => item.startsWith('anchor:'))
  const anchorObservations = input.report.observations.filter((observation) => involvesAnchor(observation.evidence))
  const componentObservations = input.report.observations.filter((observation) => !involvesAnchor(observation.evidence))
  for (const observation of anchorObservations) {
    points.push(`- **${observation.title}**：${observation.detail}（${observation.evidence.join('；')}）`)
  }
  for (const observation of componentObservations.slice(0, 6)) {
    points.push(`- **${observation.title}**：${observation.detail}（${observation.evidence.join('；')}）`)
  }
  if (componentObservations.length > 6) {
    points.push(`- 另有 ${componentObservations.length - 6} 处是组件彼此之间的共享挂钩，不直接涉及锚点，详见检查报告；等对应组合出问题时再看。`)
  }
  for (const step of input.variant.playtest ?? []) points.push(`- ${step}`)
  const hasPresentation = input.items.some((item) => item.kind === 'shaderpack' || item.kind === 'resourcepack')
  if (hasPresentation) {
    points.push('- 光影和资源包最容易改掉的是同屏幕上锚点自己的东西：先关掉它们看一遍原始构图、文字、颜色和粒子，再逐个打开，确认哪些被盖住、变色、消失或字体被替换。')
  }
  if (points.length === 0) points.push('- 这份变体没有记录额外观察点。至少把锚点最有辨识度的一幕在开启前后各看一次，并留意有没有哪一层让它变得更难被看见。')
  lines.push(...points)
  lines.push('')
  const problems = input.report.findings.filter((finding) => finding.status === 'problem')
  if (problems.length > 0) {
    lines.push('## 离线检查发现的具体问题')
    lines.push('')
    for (const problem of problems) lines.push(`- **${problem.title}**：${problem.detail}`)
    lines.push('')
  }
  lines.push('## 离线检查没有覆盖的范围')
  lines.push('')
  for (const item of input.report.unverified) lines.push(`- ${item}`)
  lines.push('')
  lines.push('## 问题与反馈')
  lines.push('')
  lines.push('检查清单只说明哪些事实被核对过，不代表画面、性能或玩法合适。看到的问题请连同对应的变体 id 和锚点构建哈希记回来；插件会把它标为你的试玩反馈，而不是自动检查结果。')
  lines.push('')
  return lines.join('\n')
}

export interface StageResult {
  variantId: string
  stageDir: string
  manifestFile: string
  playtestFile: string
  files: string[]
  warnings: string[]
  redistributable: boolean
}

export async function stageVariant(input: {
  projectRoot: string
  enhancementId: string
  document: EnhancementDocument
  variant: EnhancementVariant
  env?: EnhanceEnvironment
}): Promise<StageResult> {
  const resolved = await resolveVariant({ projectRoot: input.projectRoot, document: input.document, variant: input.variant, ...(input.env ? { env: input.env } : {}) })
  if (resolved.issues.length > 0) {
    fail('ENHANCE_RESOLVE_FAILED', `这个变体还有 ${resolved.issues.length} 个产物问题，先检查或修好再装配：${resolved.issues.slice(0, 4).map((item) => item.message).join('；')}`)
  }

  const report = await buildCheckReport({ projectRoot: input.projectRoot, document: input.document, variant: input.variant, ...(input.env ? { env: input.env } : {}) })
  const finalDir = stageRoot(input.projectRoot, input.enhancementId, input.variant.id)
  mkdirSync(path.dirname(finalDir), { recursive: true })
  const tempDir = `${finalDir}.${process.pid}.tmp`
  rmSync(tempDir, { recursive: true, force: true })
  mkdirSync(tempDir, { recursive: true })

  const items: Array<{ id: string; origin: string; kind: string; stagePath: string; sha256: string; license: string; redistributable: boolean }> = []
  const usedPaths = new Map<string, string>()
  const warnings: string[] = []
  try {
    for (const artifact of resolved.artifacts) {
      const target = stagePathFor(artifact, input.document)
      const key = target.toLowerCase()
      const existing = usedPaths.get(key)
      if (existing) fail('ENHANCE_PATH_COLLISION', `${artifact.id} 和 ${existing} 都要写到 ${target}；请改用不同的文件名或去掉重复层。`)
      usedPaths.set(key, artifact.id)
      copyArtifact(artifact.artifact.path, path.join(tempDir, ...target.split('/')))
      items.push({
        id: artifact.id,
        origin: artifact.origin,
        kind: artifact.kind,
        stagePath: target,
        sha256: artifact.artifact.sha256,
        license: artifact.license.id,
        redistributable: artifact.license.redistributable
      })
      if (!artifact.license.redistributable) {
        warnings.push(`${artifact.id} 的许可证 ${artifact.license.id === 'Unknown' ? '无法确认' : artifact.license.id} 不允许或未确认可再分发；只写入本机测试包，不要作为可分享的整合包转发。`)
      }
    }

    const manifest = {
      schemaVersion: 1,
      enhancementId: input.enhancementId,
      variantId: input.variant.id,
      anchor: { artifact: input.document.anchor.artifact, sha256: input.document.anchor.sha256 },
      ...(resolved.target ? { target: resolved.target } : {}),
      items
    }
    const manifestFile = path.join(tempDir, 'enhance-manifest.json')
    writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
    const sheet = playtestSheet({
      document: input.document,
      variant: input.variant,
      report,
      items: items.map((item) => ({ id: item.id, kind: item.kind, stagePath: item.stagePath, license: item.license, redistributable: item.redistributable }))
    })
    writeFileSync(path.join(tempDir, 'playtest.md'), sheet, 'utf8')

    rmSync(finalDir, { recursive: true, force: true })
    renameSync(tempDir, finalDir)
  } catch (cause) {
    rmSync(tempDir, { recursive: true, force: true })
    throw cause
  }

  const redistributable = items.every((item) => item.redistributable)
  return {
    variantId: input.variant.id,
    stageDir: finalDir,
    manifestFile: path.join(finalDir, 'enhance-manifest.json'),
    playtestFile: path.join(finalDir, 'playtest.md'),
    files: [...items.map((item) => item.stagePath).sort(), 'enhance-manifest.json', 'playtest.md'],
    warnings,
    redistributable
  }
}

export function recordUserFeedback(input: {
  projectRoot: string
  enhancementId: string
  document: EnhancementDocument
  variantId: string
  outcome: FeedbackOutcome
  note: string
  now?: string
}): FeedbackRecord[] {
  if (!input.document.variants.some((variant) => variant.id === input.variantId)) {
    fail('ENHANCE_VARIANT_NOT_FOUND', `没有这个变体：${input.variantId}`)
  }
  if (!input.document.anchor.sha256) fail('ENHANCE_NOT_SAVED', '请先保存增强记录，试玩反馈需要对应到保存时的锚点构建。')
  const record: FeedbackRecord = {
    variantId: input.variantId,
    outcome: input.outcome,
    note: input.note,
    anchorSha256: input.document.anchor.sha256,
    source: 'user',
    recordedAt: input.now ?? new Date().toISOString()
  }
  return appendFeedback(input.projectRoot, input.enhancementId, record)
}

export function resolveAnchorPath(projectRoot: string, document: EnhancementDocument): string {
  return resolveProjectArtifact(projectRoot, document.anchor.artifact)
}

