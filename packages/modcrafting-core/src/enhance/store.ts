/**
 * Persistence for enhancement records.
 *
 * The document is human/agent-edited, so saves are revision checked and atomic.
 * Hashes for the anchor and local sources are rewritten from the bytes on disk
 * at save time: the saved document always names the build it was written
 * against, and a later rebuild is visible as drift instead of silently changing
 * what a variant means. Feedback is append-only and separate from the document
 * so a save never erases what the player reported.
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { hashArtifact } from './artifact.ts'
import {
  describeIssues,
  enhancementDocumentSchema,
  enhancementIdSchema,
  feedbackRecordSchema,
  type EnhancementDocument,
  type FeedbackRecord
} from './model.ts'

export const ENHANCEMENTS_DIR = path.join('.modcrafting', 'enhancements')

function fail(code: string, message: string): never {
  throw Object.assign(new Error(message), { code })
}

function writeAtomic(file: string, contents: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, contents, 'utf8')
  renameSync(temporary, file)
}

function revisionOf(file: string): string {
  if (!existsSync(file)) return 'none'
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

export function enhancementRoot(projectRoot: string, id: string): string {
  enhancementIdSchema.parse(id)
  return path.join(path.resolve(projectRoot), ENHANCEMENTS_DIR, id)
}

export function enhancementFile(projectRoot: string, id: string): string {
  return path.join(enhancementRoot(projectRoot, id), 'enhancement.json')
}

export function feedbackFile(projectRoot: string, id: string): string {
  return path.join(enhancementRoot(projectRoot, id), 'feedback.json')
}

export function reportsDir(projectRoot: string, id: string): string {
  return path.join(enhancementRoot(projectRoot, id), 'checks')
}

export function stageRoot(projectRoot: string, id: string, variantId: string): string {
  return path.join(enhancementRoot(projectRoot, id), 'stage', variantId)
}

export function resolveProjectArtifact(projectRoot: string, artifact: string): string {
  return path.isAbsolute(artifact) ? path.resolve(artifact) : path.resolve(projectRoot, artifact)
}

export interface LoadedEnhancement {
  id: string
  path: string
  revision: string
  document: EnhancementDocument
}

export function loadEnhancement(projectRoot: string, id: string): LoadedEnhancement {
  const file = enhancementFile(projectRoot, id)
  if (!existsSync(file)) {
    fail('ENHANCE_NOT_FOUND', `这个工程还没有增强记录 "${id}"。先用 mod_enhance 的 save 保存第一份文档（expectedRevision 写 "none"）。`)
  }
  const contents = readFileSync(file, 'utf8')
  let raw: unknown
  try {
    raw = JSON.parse(contents)
  } catch (cause) {
    fail('ENHANCE_INVALID', `enhancement.json 不是合法 JSON：${(cause as Error).message}`)
  }
  const parsed = enhancementDocumentSchema.safeParse(raw)
  if (!parsed.success) fail('ENHANCE_INVALID', `enhancement.json 不合法：${describeIssues(parsed.error)}`)
  return {
    id,
    path: file,
    revision: createHash('sha256').update(contents).digest('hex'),
    document: parsed.data
  }
}

export interface SaveEnhancementInput {
  projectRoot: string
  id: string
  document: unknown
  expectedRevision: string
  /** Injectable so a test does not depend on a real clock. */
  touch?: (document: EnhancementDocument) => EnhancementDocument
}

function withResolvedHashes(projectRoot: string, document: EnhancementDocument): EnhancementDocument {
  const anchorSha = hashArtifact(resolveProjectArtifact(projectRoot, document.anchor.artifact))
  const components = document.components.map((component) => {
    if (component.source.type !== 'local') return component
    const resolved = resolveProjectArtifact(projectRoot, component.source.path)
    const sha256 = hashArtifact(resolved)
    return { ...component, source: { ...component.source, sha256 } }
  })
  return { ...document, anchor: { ...document.anchor, sha256: anchorSha }, components }
}

/** Pin hashes to current bytes. Files must exist before the first save. */
export function pinDocumentHashes(projectRoot: string, input: unknown): EnhancementDocument {
  const first = enhancementDocumentSchema.safeParse(input)
  if (!first.success) fail('ENHANCE_INVALID', `增强文档不合法：${describeIssues(first.error)}`)
  const pinned = withResolvedHashes(projectRoot, first.data)
  const second = enhancementDocumentSchema.safeParse(pinned)
  if (!second.success) fail('ENHANCE_INVALID', `增强文档不合法：${describeIssues(second.error)}`)
  return second.data
}

export function saveEnhancement(input: SaveEnhancementInput): { id: string; revision: string; path: string; document: EnhancementDocument } {
  const file = enhancementFile(input.projectRoot, input.id)
  const current = revisionOf(file)
  if (input.expectedRevision === undefined || input.expectedRevision === '') {
    fail('ENHANCE_REVISION_REQUIRED', '保存前必须带上读取时的 revision；第一次保存写 "none"，避免覆盖别人刚做的修改。')
  }
  if (input.expectedRevision !== current) {
    fail('ENHANCE_REVISION_CONFLICT', current === 'none'
      ? `增强记录 "${input.id}" 尚未创建（当前 revision 为 "none"）。请传 expectedRevision="none" 创建。`
      : input.expectedRevision === 'none'
        ? `增强记录 "${input.id}" 已经存在（当前 revision ${current.slice(0, 12)}…）。请先读取，再带着它当前的 revision 保存。`
        : `enhancement.json 在读取后已被修改（当前 revision ${current.slice(0, 12)}…）。请重新读取，确认改动后再保存。`)
  }
  let document = pinDocumentHashes(input.projectRoot, input.document)
  if (input.touch) document = input.touch(document)
  const contents = `${JSON.stringify(document, null, 2)}\n`
  writeAtomic(file, contents)
  return { id: input.id, revision: createHash('sha256').update(contents).digest('hex'), path: file, document }
}

export function loadFeedback(projectRoot: string, id: string): FeedbackRecord[] {
  const file = feedbackFile(projectRoot, id)
  if (!existsSync(file)) return []
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch (cause) {
    fail('ENHANCE_FEEDBACK_INVALID', `feedback.json 不是合法 JSON：${(cause as Error).message}`)
  }
  const parsed = feedbackRecordSchema.array().safeParse(raw)
  if (!parsed.success) fail('ENHANCE_FEEDBACK_INVALID', `feedback.json 不合法：${describeIssues(parsed.error)}`)
  return parsed.data
}

export function appendFeedback(projectRoot: string, id: string, record: FeedbackRecord): FeedbackRecord[] {
  const existing = loadFeedback(projectRoot, id)
  const parsed = feedbackRecordSchema.safeParse(record)
  if (!parsed.success) fail('ENHANCE_FEEDBACK_INVALID', `试玩反馈不合法：${describeIssues(parsed.error)}`)
  const next = [...existing, parsed.data]
  writeAtomic(feedbackFile(projectRoot, id), `${JSON.stringify(next, null, 2)}\n`)
  return next
}
