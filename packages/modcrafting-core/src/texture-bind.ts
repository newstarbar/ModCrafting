import { contentRequestSchema, contentWorkspace } from './content-workspace.ts'
import type { ContentObject } from './content-model.ts'
import { CoreError } from './runtime.ts'
import { textureBindRequestSchema, textureBindingTarget } from './texture-workspace.ts'
import type { RuntimePaths } from './contracts.ts'

const fail = (code: string, message: string): never => { throw new CoreError(code, message) }

/**
 * Optional integration between the texture and content modules: bind an
 * already-saved texture to an authored item/block object. Kept out of the
 * texture workspace so a texture-only edition never imports content code.
 */
export function bindTextureToContent(paths: RuntimePaths, raw: unknown): Record<string, unknown> {
  const request = textureBindRequestSchema.parse(raw)
  textureBindingTarget(request.projectPath, request.textureId)
  const read = contentWorkspace(paths, contentRequestSchema.parse({ action: 'read', projectPath: request.projectPath, id: request.contentId })) as { document?: { editable: boolean; revision: string; value?: ContentObject; reason?: string } }
  const document = read.document
  if (!document?.value) fail('CONTENT_NOT_FOUND', '没有找到要绑定的内容对象。')
  if (!document.editable) fail('CONTENT_READ_ONLY', document.reason || '内容对象不可安全编辑。')
  if (document.value.held) fail('CONTENT_UNSUPPORTED', '这个对象使用手持三维模型，纹理图集由 held.archetype/material 自动生成，不能绑定外部图标；请修改 held 设置或新建普通物品图标。')
  if (request.expectedRevision !== null && request.expectedRevision !== document.revision) fail('CONTENT_CONFLICT', '内容对象已改变；请重新读取后再绑定。')
  const value = { ...document.value, texture: request.textureId }
  const preview = contentWorkspace(paths, contentRequestSchema.parse({ action: 'preview', projectPath: request.projectPath, value, expectedRevision: document.revision })) as { previewRevision?: string }
  if (!preview.previewRevision) fail('CONTENT_CONFLICT', '内容预览未返回 revision，未写入。')
  const saved = contentWorkspace(paths, contentRequestSchema.parse({ action: 'save', projectPath: request.projectPath, value, expectedRevision: document.revision, previewRevision: preview.previewRevision })) as { document?: unknown }
  return { ok: true, contentId: request.contentId, textureId: request.textureId, document: saved.document }
}
