import path from 'node:path'
import { z } from 'zod'
import {
  resolveProjectPath,
  readEnhancement,
  saveEnhancementRecord,
  checkEnhancement,
  stageEnhancement,
  feedbackEnhancement,
  createEnhanceModrinthClient,
  createEnhanceDownloader,
  FEEDBACK_OUTCOMES,
  enhancementDocumentSchema,
  enhancementIdSchema,
  type EnhanceEnvironment
} from '../../../../packages/modcrafting-core/src/index.ts'
import { discoveryReaderFor } from '../registry-reader.ts'
import { metaFor, result } from '../output.ts'
import { failure, type ToolContext } from './core-tools.ts'

const enhanceRequestSchema = z.object({
  action: z.enum(['read', 'save', 'check', 'stage', 'feedback']).describe('Enhancement workflow action'),
  projectPath: z.string().min(1).describe('Absolute path to the mod project root directory'),
  id: enhancementIdSchema.describe('Enhancement stack ID (lowercase letters, digits, `_`, `-`; max 64 chars)'),
  expectedRevision: z.string().min(1).optional().describe('[save] Last read revision hash, or `"none"` when creating a new enhancement record'),
  document: enhancementDocumentSchema.optional().describe('[save] Complete schemaVersion=1 enhancement document (anchor, components, variants)'),
  variantId: z.string().min(1).max(64).optional().describe('[check/stage/feedback] Target variant ID defined in the enhancement document'),
  outcome: z.enum(FEEDBACK_OUTCOMES).optional().describe('[feedback] User playtest outcome (`improved`, `no_effect`, `worse`, `broken`, `note`)'),
  note: z.string().min(1).max(4000).optional().describe('[feedback] Concrete observations from the user playtest')
}).strict()

export function registerEnhanceTools(ctx: ToolContext): void {
  ctx.registerTool('mod_enhance', {
    ...metaFor('mod_enhance'),
    description:
      '围绕你做出来的模组记录增强变体（光影/资源包/其他模组/粘合与配置），做离线可证检查，并装配成本机测试包与试玩单。' +
      '动作：`read`、`save`（整份 `enhancementDocumentSchema` 文档，带 `expectedRevision`；首次写 `"none"`）、`check`、`stage`、`feedback`（记录用户试玩结果，不是自动验证）。' +
      '它不启动游戏，不判断画面好坏，也不修改第三方文件；遇到 `ENHANCE_REVISION_CONFLICT` 先 `read` 获取最新 revision 再保存。',
    inputSchema: enhanceRequestSchema
  }, async (request) => {
    try {
      const projectRoot = resolveProjectPath(request.projectPath)
      const cacheRoot = path.join(ctx.paths.dataRoot, 'enhance-cache')
      const env: EnhanceEnvironment = {
        modrinth: createEnhanceModrinthClient({ cacheRoot }),
        downloader: createEnhanceDownloader({ cacheRoot }),
        registry: discoveryReaderFor(ctx.paths.dataRoot)
      }
      switch (request.action) {
        case 'read':
          return result({ action: 'read', ...readEnhancement(projectRoot, request.id) })
        case 'save': {
          if (request.document === undefined) {
            return failure(Object.assign(new Error('save 需要完整的 document。'), { code: 'ENHANCE_DOCUMENT_REQUIRED' }))
          }
          if (!request.expectedRevision) {
            return failure(Object.assign(new Error('save 需要 expectedRevision；第一次保存写 "none"。'), { code: 'ENHANCE_REVISION_REQUIRED' }))
          }
          return result({
            action: 'save',
            ...saveEnhancementRecord({
              projectRoot,
              id: request.id,
              document: request.document,
              expectedRevision: request.expectedRevision
            })
          })
        }
        case 'check': {
          if (!request.variantId) return failure(Object.assign(new Error('check 需要 variantId。'), { code: 'ENHANCE_VARIANT_REQUIRED' }))
          return result({ action: 'check', report: await checkEnhancement({ projectRoot, id: request.id, variantId: request.variantId, env }) })
        }
        case 'stage': {
          if (!request.variantId) return failure(Object.assign(new Error('stage 需要 variantId。'), { code: 'ENHANCE_VARIANT_REQUIRED' }))
          return result({ action: 'stage', ...await stageEnhancement({ projectRoot, id: request.id, variantId: request.variantId, env }) })
        }
        case 'feedback': {
          if (!request.variantId) return failure(Object.assign(new Error('feedback 需要 variantId。'), { code: 'ENHANCE_VARIANT_REQUIRED' }))
          if (!request.outcome) return failure(Object.assign(new Error('feedback 需要 outcome（improved / no_effect / worse / broken / note）。'), { code: 'ENHANCE_OUTCOME_REQUIRED' }))
          if (!request.note) return failure(Object.assign(new Error('feedback 需要 note，写清楚实际看到的现象。'), { code: 'ENHANCE_NOTE_REQUIRED' }))
          return result({
            action: 'feedback',
            source: 'user',
            feedback: feedbackEnhancement({
              projectRoot,
              id: request.id,
              variantId: request.variantId,
              outcome: request.outcome,
              note: request.note
            })
          })
        }
      }
    } catch (cause) { return failure(cause) }
  })
}
