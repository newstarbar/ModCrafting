import { z } from 'zod'
import {
  CoreError, listNativeTextures, readNativeTexture, resolveProjectPath, saveNativeTexture,
  textureRequestSchema, textureWorkspace, type RuntimePaths
} from '../../../packages/modcrafting-core/src/index.ts'

export const textureToolDescription = 'Unified native texture studio for item, block, entity, gui, and particle PNGs (`list`, `read`, `save`, or `prompt`/`import`/`preview` for AI-generated sources). For item icons, `synthesize` deterministically draws a crisp 16/32/64 px icon from archetype + material (sword/pickaxe/axe/staff/bow/…), returns a candidateId ready for `save`, plus a suggested `held` 3D model spec; use it instead of prompting for hand-held tool icons when no image model is available.'

export const textureToolInputSchema = z.object({
  action: z.enum(['list', 'read', 'save', 'prompt', 'import', 'synthesize', 'preview']),
  projectPath: z.string().min(1),
  texturePath: z.string().optional(),
  textureId: z.string().optional(),
  width: z.number().int().min(1).max(512).optional(),
  height: z.number().int().min(1).max(512).optional(),
  pixelsBase64: z.string().optional(),
  pngBase64: z.string().optional(),
  expectedRevision: z.string().nullable().optional(),
  description: z.string().optional(),
  itemId: z.string().optional(),
  archetype: z.string().optional(),
  material: z.string().optional(),
  size: z.union([z.literal(16), z.literal(32), z.literal(64)]).optional(),
  sourcePath: z.string().optional(),
  sourceBase64: z.string().optional(),
  options: z.record(z.string(), z.unknown()).optional()
})

export type TextureToolRequest = z.input<typeof textureToolInputSchema>

/** Shared implementation for the full plugin and the dedicated texture entry. */
export function executeTextureTool(paths: RuntimePaths, request: TextureToolRequest): { value: Record<string, unknown>; image?: string } {
  const input = textureToolInputSchema.parse(request)
  const root = resolveProjectPath(input.projectPath)
  if (input.action === 'list') return { value: listNativeTextures(root) as unknown as Record<string, unknown> }
  if (input.action === 'read') {
    const key = input.texturePath || input.textureId
    if (!key) throw new CoreError('INVALID_ARGUMENT', 'read 需要 texturePath（例如 item/ruby_sword 或 block/runestone）。')
    const value = readNativeTexture(root, key)
    return { value: value as unknown as Record<string, unknown>, ...('image' in value && typeof value.image === 'string' ? { image: value.image } : {}) }
  }
  if (input.action === 'save') {
    const key = input.texturePath || input.textureId
    if (!key) throw new CoreError('INVALID_ARGUMENT', 'save 需要 texturePath。')
    const value = saveNativeTexture({
      projectPath: root, texturePath: key, width: input.width ?? 16, height: input.height ?? 16,
      pixelsBase64: input.pixelsBase64, pngBase64: input.pngBase64, expectedRevision: input.expectedRevision
    })
    return { value: value as unknown as Record<string, unknown>, ...(typeof value.image === 'string' ? { image: value.image } : {}) }
  }
  const parsed = textureRequestSchema.parse({
    action: input.action,
    projectPath: root,
    ...(input.textureId ? { textureId: input.textureId } : {}),
    ...(input.description ? { description: input.description } : {}),
    ...(input.itemId ? { itemId: input.itemId } : {}),
    ...(input.archetype ? { archetype: input.archetype } : {}),
    ...(input.material ? { material: input.material } : {}),
    ...(input.size ? { size: input.size } : {}),
    ...(input.sourcePath ? { sourcePath: input.sourcePath } : {}),
    ...(input.sourceBase64 ? { sourceBase64: input.sourceBase64 } : {}),
    ...(input.pixelsBase64 ? { pixelsBase64: input.pixelsBase64 } : {}),
    ...(input.width ? { width: input.width } : {}),
    ...(input.height ? { height: input.height } : {}),
    ...(input.options ? { options: input.options } : {})
  })
  const value = textureWorkspace(paths, parsed)
  return { value: value as Record<string, unknown>, ...(typeof value.image === 'string' ? { image: value.image } : {}) }
}
