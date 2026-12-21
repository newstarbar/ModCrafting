import { readLatestCheck, checkVariant, type CheckReport } from './checks.ts'
import { loadEnhancement, loadFeedback, saveEnhancement, type LoadedEnhancement } from './store.ts'
import { stageVariant, recordUserFeedback, type StageResult } from './stage.ts'
import type { EnhancementDocument, EnhancementVariant, FeedbackOutcome, FeedbackRecord } from './model.ts'
import type { EnhanceEnvironment } from './resolve.ts'

export * from './model.ts'
export * from './artifact.ts'
export * from './metadata.ts'
export * from './mixin.ts'
export * from './modrinth.ts'
export * from './store.ts'
export * from './resolve.ts'
export * from './checks.ts'
export * from './stage.ts'

export interface EnhancementView extends LoadedEnhancement {
  feedback: FeedbackRecord[]
  checks: Record<string, CheckReport>
}

function findVariant(document: EnhancementDocument, variantId: string): EnhancementVariant {
  const variant = document.variants.find((item) => item.id === variantId)
  if (!variant) {
    throw Object.assign(new Error(`没有这个变体：${variantId}。现有变体：${document.variants.map((item) => item.id).join(', ')}`), { code: 'ENHANCE_VARIANT_NOT_FOUND' })
  }
  return variant
}

export function readEnhancement(projectRoot: string, id: string): EnhancementView {
  const loaded = loadEnhancement(projectRoot, id)
  const checks: Record<string, CheckReport> = {}
  for (const variant of loaded.document.variants) {
    const report = readLatestCheck(projectRoot, id, variant.id)
    if (report) checks[variant.id] = report
  }
  return { ...loaded, feedback: loadFeedback(projectRoot, id), checks }
}

export function saveEnhancementRecord(input: {
  projectRoot: string
  id: string
  document: unknown
  expectedRevision: string
}): { id: string; revision: string; path: string; document: EnhancementDocument } {
  return saveEnhancement(input)
}

export async function checkEnhancement(input: {
  projectRoot: string
  id: string
  variantId: string
  env?: EnhanceEnvironment
}): Promise<CheckReport> {
  const loaded = loadEnhancement(input.projectRoot, input.id)
  const variant = findVariant(loaded.document, input.variantId)
  return checkVariant({
    projectRoot: input.projectRoot,
    enhancementId: input.id,
    document: loaded.document,
    variant,
    ...(input.env ? { env: input.env } : {})
  })
}

export async function stageEnhancement(input: {
  projectRoot: string
  id: string
  variantId: string
  env?: EnhanceEnvironment
}): Promise<StageResult> {
  const loaded = loadEnhancement(input.projectRoot, input.id)
  const variant = findVariant(loaded.document, input.variantId)
  return stageVariant({
    projectRoot: input.projectRoot,
    enhancementId: input.id,
    document: loaded.document,
    variant,
    ...(input.env ? { env: input.env } : {})
  })
}

export function feedbackEnhancement(input: {
  projectRoot: string
  id: string
  variantId: string
  outcome: FeedbackOutcome
  note: string
  now?: string
}): FeedbackRecord[] {
  const loaded = loadEnhancement(input.projectRoot, input.id)
  return recordUserFeedback({
    projectRoot: input.projectRoot,
    enhancementId: input.id,
    document: loaded.document,
    variantId: input.variantId,
    outcome: input.outcome,
    note: input.note,
    ...(input.now ? { now: input.now } : {})
  })
}
