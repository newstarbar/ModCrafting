/**
 * The durable shape of an enhancement.
 *
 * An enhancement is anchored on a built mod and lists optional components and
 * named variants around it. Only facts that install, checks and licensing rely
 * on are closed: where bytes come from, what they hash to, where they are put.
 * Intent, roles and notes stay open text so a visual stack and a content stack
 * do not have to pretend to be the same thing.
 */

import { z } from 'zod'

export const ENHANCEMENT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/
export const COMPONENT_KINDS = ['mod', 'resourcepack', 'shaderpack', 'file', 'glue'] as const
export type ComponentKind = (typeof COMPONENT_KINDS)[number]

export const FEEDBACK_OUTCOMES = ['improved', 'no_effect', 'worse', 'broken', 'note'] as const
export type FeedbackOutcome = (typeof FEEDBACK_OUTCOMES)[number]

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/, 'sha256 必须是 64 位小写十六进制')

export const enhancementIdSchema = z.string().regex(ENHANCEMENT_ID_RE, 'id 只能由小写字母、数字、下划线和连字符组成，最长 64 位')

/** A relative path that cannot escape the directory it is joined to. */
export function isSafeRelativePath(value: string): boolean {
  if (!value || value.startsWith('/') || value.startsWith('\\') || /^[a-zA-Z]:/.test(value)) return false
  return value.split(/[\\/]/).every((part) => part !== '' && part !== '.' && part !== '..')
}

/** Placement is stored with forward slashes so a document is portable across machines. */
export function normalizePlacement(value: string): string {
  return value.replace(/\\/g, '/')
}

const localSourceSchema = z.strictObject({
  type: z.literal('local'),
  path: z.string().min(1).max(1000),
  sha256: sha256Schema.optional(),
  license: z.string().trim().max(120).optional()
})

const modrinthSourceSchema = z.strictObject({
  type: z.literal('modrinth'),
  projectId: z.string().min(1).max(128),
  versionId: z.string().min(1).max(128).optional()
})

export const componentSourceSchema = z.discriminatedUnion('type', [localSourceSchema, modrinthSourceSchema])
export type ComponentSource = z.infer<typeof componentSourceSchema>

export const componentSchema = z.looseObject({
  id: z.string().min(1).max(64).regex(/^[a-z0-9][a-z0-9_-]*$/, 'component id 只能由小写字母、数字、下划线和连字符组成'),
  kind: z.enum(COMPONENT_KINDS),
  source: componentSourceSchema,
  /** Free-form words such as 底座、呈现、联动. Never read by checks or staging. */
  roles: z.array(z.string().trim().min(1).max(40)).max(24).optional(),
  note: z.string().max(4000).optional(),
  placement: z.string().min(1).max(500).optional()
}).superRefine((value, context) => {
  if ((value.kind === 'file' || value.kind === 'glue') && !value.placement) {
    context.addIssue({ code: 'custom', path: ['placement'], message: 'file 和 glue 组件需要 placement，写明它在实例里的位置' })
  }
  if (value.kind !== 'file' && value.kind !== 'glue' && value.placement) {
    context.addIssue({ code: 'custom', path: ['placement'], message: 'mod、resourcepack、shaderpack 的位置由类型决定，不需要 placement' })
  }
  if (value.placement && !isSafeRelativePath(value.placement)) {
    context.addIssue({ code: 'custom', path: ['placement'], message: 'placement 必须是实例目录内的相对路径，不能包含 .. 或盘符' })
  }
  if (value.source.type === 'modrinth') {
    if (value.kind === 'file' || value.kind === 'glue') {
      context.addIssue({ code: 'custom', path: ['source'], message: 'file 和 glue 只接受本地来源；注册表内容按 mod、resourcepack、shaderpack 声明' })
    }
  }
})
export type EnhancementComponent = z.infer<typeof componentSchema>

export const anchorSchema = z.strictObject({
  /** Path as written by the author; relative paths resolve from the project root. */
  artifact: z.string().min(1).max(1000),
  version: z.string().max(120).optional(),
  sha256: sha256Schema.optional()
})
export type EnhancementAnchor = z.infer<typeof anchorSchema>

export const variantSchema = z.looseObject({
  id: z.string().min(1).max(64).regex(/^[a-z0-9][a-z0-9_-]*$/, 'variant id 只能由小写字母、数字、下划线和连字符组成'),
  title: z.string().max(120).optional(),
  components: z.array(z.string().min(1).max(64)).max(256),
  notes: z.string().max(4000).optional(),
  /** Extra observation steps the author wants on the playtest sheet. */
  playtest: z.array(z.string().trim().min(1).max(500)).max(64).optional()
})
export type EnhancementVariant = z.infer<typeof variantSchema>

export const enhancementDocumentSchema = z.looseObject({
  schemaVersion: z.literal(1),
  title: z.string().max(200).optional(),
  /** Why this stack exists and what should become more noticeable. Free text. */
  intent: z.string().max(8000).optional(),
  anchor: anchorSchema,
  components: z.array(componentSchema).max(256),
  variants: z.array(variantSchema).min(1).max(64)
}).superRefine((value, context) => {
  const componentIds = new Set<string>()
  value.components.forEach((component, index) => {
    if (componentIds.has(component.id)) {
      context.addIssue({ code: 'custom', path: ['components', index, 'id'], message: `组件 id 重复：${component.id}` })
    }
    componentIds.add(component.id)
  })
  const variantIds = new Set<string>()
  value.variants.forEach((variant, index) => {
    if (variantIds.has(variant.id)) {
      context.addIssue({ code: 'custom', path: ['variants', index, 'id'], message: `变体 id 重复：${variant.id}` })
    }
    variantIds.add(variant.id)
    const seen = new Set<string>()
    variant.components.forEach((id, position) => {
      if (!componentIds.has(id)) {
        context.addIssue({ code: 'custom', path: ['variants', index, 'components', position], message: `变体引用了不存在的组件：${id}` })
      }
      if (seen.has(id)) {
        context.addIssue({ code: 'custom', path: ['variants', index, 'components', position], message: `变体重复包含组件：${id}` })
      }
      seen.add(id)
    })
  })
})
export type EnhancementDocument = z.infer<typeof enhancementDocumentSchema>

export const feedbackRecordSchema = z.strictObject({
  variantId: z.string().min(1).max(64),
  outcome: z.enum(FEEDBACK_OUTCOMES),
  note: z.string().trim().min(1).max(4000),
  anchorSha256: sha256Schema,
  /** Always "user": recorded from the player, never a result computed by the plugin. */
  source: z.literal('user'),
  recordedAt: z.string().min(1)
})
export type FeedbackRecord = z.infer<typeof feedbackRecordSchema>

export function describeIssues(error: { issues: ReadonlyArray<{ path: PropertyKey[]; message: string }> }): string {
  return error.issues.slice(0, 8).map((issue) => `${issue.path.join('.') || 'document'}: ${issue.message}`).join('; ')
}

/** Normalize a placement string before storing or comparing it. */
export function canonicalPlacement(value: string): string {
  return normalizePlacement(value).replace(/\/+/g, '/')
}
