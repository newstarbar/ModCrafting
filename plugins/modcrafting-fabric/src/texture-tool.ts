import { z } from 'zod'
import {
  CoreError, inspectFabricProject, listNativeTextures, readNativeTexture, resolveProjectPath,
  saveNativeTexture, textureRequestSchema, textureWorkspace, type RuntimePaths
} from '../../../packages/modcrafting-core/src/index.ts'

export const textureToolDescription =
  'Unified native texture studio for item, block, entity, gui, and particle PNGs. ' +
  'Actions: `list` (inventory PNGs), `read` (PNG + revision), `save` (direct PNG/RGBA pixels OR committing a `candidateId` + `previewRevision` from `synthesize`/`import`/`preview`), ' +
  '`synthesize` (deterministic 16/32/64 px item icon from archetype + material; returns `candidateId` + `previewRevision` ready for `save`), ' +
  '`prompt` (art-direction brief for external image models), `import` (ingest AI PNG into candidate), `preview` (tune options & run pixel-art quality analysis). ' +
  'Recovery: on `TEXTURE_CONFLICT`, call `read` to refresh `expectedRevision` before saving again.'

export const textureToolInputSchema = z.object({
  action: z.enum(['list', 'read', 'save', 'prompt', 'import', 'synthesize', 'preview']).describe('Texture workflow action to run'),
  projectPath: z.string().min(1).describe('Absolute path to the mod project root directory'),
  texturePath: z.string().optional().describe('[read/save] Project-relative texture path under textures/ (e.g. "item/ruby_sword" or "block/runestone")'),
  textureId: z.string().optional().describe('[import/synthesize/preview/save] Namespaced item texture ID (e.g. "<modid>:item/ruby_sword")'),
  candidateId: z.string().uuid().optional().describe('[preview/save] Candidate UUID returned by `synthesize` or `import`'),
  previewRevision: z.string().optional().describe('[save candidate] SHA-256 previewRevision returned by `synthesize`, `import`, or `preview`'),
  analyzeOnly: z.boolean().optional().describe('[preview] When true, run pixel-art quality checks without re-processing pixels'),
  width: z.number().int().min(1).max(512).optional().describe('[save/preview] Texture width in pixels (1–512; default 16 for raw pixel save)'),
  height: z.number().int().min(1).max(512).optional().describe('[save/preview] Texture height in pixels (1–512; default 16 for raw pixel save)'),
  pixelsBase64: z.string().optional().describe('[save/preview] Raw RGBA byte buffer encoded as base64 (width * height * 4 bytes)'),
  pngBase64: z.string().optional().describe('[save] Complete PNG file bytes encoded as base64'),
  expectedRevision: z.string().nullable().optional().describe('[save] Last read SHA-256 revision for conflict safety, or null when creating a new texture'),
  description: z.string().optional().describe('[prompt/synthesize] Plain-language description of the item or visual motif'),
  itemId: z.string().optional().describe('[prompt] Target item ID used to infer archetype, material, and output path'),
  archetype: z.string().optional().describe('[synthesize] Weapon/tool/item silhouette archetype (sword, dagger, spear, pickaxe, axe, shovel, hoe, hammer, staff, bow, shield, potion, food, gem)'),
  material: z.string().optional().describe('[synthesize] Material palette hint (wood, stone, iron, gold, diamond, netherite, amethyst, ruby, emerald, etc.)'),
  size: z.union([z.literal(16), z.literal(32), z.literal(64)]).optional().describe('[prompt/synthesize] Output pixel grid size: 16, 32, or 64'),
  sourcePath: z.string().optional().describe('[import] Absolute path to a local source PNG file'),
  sourceBase64: z.string().optional().describe('[import] Source PNG bytes encoded as base64'),
  options: z.record(z.string(), z.unknown()).optional().describe('[import/preview/save candidate] Pixelization pipeline overrides (size, background, paletteSize, dither, outline, recolor, etc.)')
})

export type TextureToolRequest = z.input<typeof textureToolInputSchema>

function resolveCandidateTextureId(root: string, textureId?: string, texturePath?: string): string {
  if (textureId && textureId.includes(':')) return textureId
  const raw = textureId || texturePath || ''
  if (!raw) throw new CoreError('INVALID_ARGUMENT', '保存候选贴图需要 textureId（例如 <modid>:item/<name>）或 texturePath。')
  if (raw.includes(':')) return raw
  const inspected = inspectFabricProject(root)
  const modId = inspected.modId
  if (!modId) throw new CoreError('PROJECT_UNAVAILABLE', '无法识别工程 modId；请传完整 textureId（<modid>:item/<name>）。')
  const normalized = raw.replaceAll('\\', '/').replace(/\.png$/i, '').replace(/^\/+/, '')
  return `${modId}:${normalized.startsWith('item/') ? normalized : `item/${normalized}`}`
}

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
    // Route candidate/preview-backed saves (from `synthesize`/`import`/`preview`) through textureWorkspace.
    if (input.candidateId || input.previewRevision) {
      const textureId = resolveCandidateTextureId(root, input.textureId, input.texturePath)
      const parsed = textureRequestSchema.parse({
        action: 'save',
        projectPath: root,
        textureId,
        ...(input.candidateId ? { candidateId: input.candidateId } : {}),
        ...(input.previewRevision ? { previewRevision: input.previewRevision } : {}),
        expectedRevision: input.expectedRevision ?? null,
        ...(input.pixelsBase64 ? { pixelsBase64: input.pixelsBase64 } : {}),
        ...(input.width ? { width: input.width } : {}),
        ...(input.height ? { height: input.height } : {}),
        ...(input.options ? { options: input.options } : {})
      })
      const value = textureWorkspace(paths, parsed)
      return { value: value as unknown as Record<string, unknown>, ...(typeof value.image === 'string' ? { image: value.image } : {}) }
    }
    const key = input.texturePath || input.textureId
    if (!key) throw new CoreError('INVALID_ARGUMENT', 'save 需要 texturePath（直接保存 PNG/像素）或 candidateId + previewRevision（保存合成/导入候选）。')
    const value = saveNativeTexture({
      projectPath: root, texturePath: key, width: input.width ?? 16, height: input.height ?? 16,
      pixelsBase64: input.pixelsBase64, pngBase64: input.pngBase64, expectedRevision: input.expectedRevision,
      paths
    })
    return { value: value as unknown as Record<string, unknown>, ...(typeof value.image === 'string' ? { image: value.image } : {}) }
  }
  const parsed = textureRequestSchema.parse({
    action: input.action,
    projectPath: root,
    ...(input.textureId ? { textureId: input.textureId } : {}),
    ...(input.candidateId ? { candidateId: input.candidateId } : {}),
    ...(input.analyzeOnly !== undefined ? { analyzeOnly: input.analyzeOnly } : {}),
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
  return { value: value as unknown as Record<string, unknown>, ...(typeof value.image === 'string' ? { image: value.image } : {}) }
}
