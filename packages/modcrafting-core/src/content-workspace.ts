import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { contentObjectSchema, contentKinds, contentForms, newContentObject, type ContentObject, type ContentDocument, type ContentFile } from './content-model.ts'
import { generateContent } from './content-codegen.ts'
import { neoForgeContentIndex, registrationFor } from './loaders/neoforge-content.ts'
import { forgeRegistrationFor } from './loaders/forge-content.ts'
import { baseTextureSize, entityAnimationPresets, entityRigPresets, validateEntityTexture, validatePixelTexture } from './entity-appearance.ts'
import { ENTITY_COLOR_THEMES } from './entity-art.ts'
import { inspectFabricProject, lookupMinecraftData } from './node.ts'
import { gateFabricProject, projectLayout } from './version/project-gate.ts'
import { dialectSignature, deriveResourceLayout } from './resources/layout.ts'
import { FABRIC_TARGET } from './domain.ts'
import { platformMetadataPath } from './version/platform-metadata.ts'
import type { LoaderId } from './version/schema.ts'
import { getRegistry } from './version/registry.ts'
import { resolveVisualVersion } from './visual-assets.ts'
import { CoreError, projectRuntimePaths } from './runtime.ts'
import type { RuntimePaths } from './contracts.ts'

const revisionSchema = z.string().regex(/^[a-f0-9]{64}$/)
const texturePng = z.string().min(1).max(8_000_000).optional()
const fields = { projectPath: z.string().min(1), value: contentObjectSchema, expectedRevision: revisionSchema.nullable() }
export const contentRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('template'), projectPath: fields.projectPath, kind: z.enum(contentKinds) }).strict(),
  z.object({ action: z.literal('list'), projectPath: fields.projectPath }).strict(),
  z.object({ action: z.literal('read'), projectPath: fields.projectPath, id: z.string().min(1) }).strict(),
  z.object({ action: z.literal('preview'), ...fields, texturePng }).strict(),
  z.object({ action: z.literal('save'), ...fields, previewRevision: revisionSchema, texturePng }).strict(),
  // Rewrites an object's resources for a new target. Explicit and revision-checked on purpose:
  // a target change must never silently rewrite or delete files.
  z.object({ action: z.literal('migrate'), projectPath: fields.projectPath, id: z.string().min(1), expectedRevision: revisionSchema, confirm: z.literal(true) }).strict()
])
export type ContentRequest = z.input<typeof contentRequestSchema>
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n'
const fail = (code: string, message: string): never => { throw new CoreError(code, message) }
function safe(file: string): string {
  for (let current = path.resolve(file); ; current = path.dirname(current)) {
    if (existsSync(current) && lstatSync(current).isSymbolicLink()) fail('CONTENT_PATH_UNSAFE', '内容路径不能经过链接或 junction')
    if (path.dirname(current) === current) return file
  }
}
function bytes(root: string, file: string): Buffer | null {
  const absolute = safe(path.join(root, file))
  if (!existsSync(absolute)) return null
  const stat = lstatSync(absolute)
  if (!stat.isFile() || stat.size > 1024 * 1024) fail('CONTENT_LIMIT', '目标不是普通文件或超过 1MB：' + file)
  return readFileSync(absolute)
}
function walk(root: string, directory: string): string[] {
  const output: string[] = []
  const visit = (relative: string, depth: number) => {
    if (depth > 24 || output.length > 3000) fail('CONTENT_LIMIT', '内容目录过深或文件过多')
    const absolute = safe(path.join(root, relative)); if (!existsSync(absolute)) return
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) fail('CONTENT_PATH_UNSAFE', '资源目录包含链接')
      const name = relative + '/' + entry.name
      if (entry.isDirectory()) visit(name, depth + 1)
      else if (entry.isFile()) output.push(name)
    }
  }
  visit(directory, 0); return output
}
function idName(id: string, modId: string): string {
  if (!new RegExp(`^${modId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:[a-z][a-z0-9_]{0,47}$`).test(id)) fail('INVALID_CONTENT_ID', '内容 ID 必须使用当前模组命名空间和小写英文/数字/下划线')
  return id.split(':')[1]
}
const manifestPath = (name: string) => `.modcrafting/content/${name}.json`
const contentIndexPath = (modId: string) => `src/main/java/modcrafting/generated/${modId.replaceAll('-', '_')}/ContentIndex.java`
/** Every manifest in the workspace, mapped back to its registration class. */
function contentRegistrations(root: string, modId: string, loader: string): Array<{ packageName: string; className: string }> {
  const directory = path.join(root, '.modcrafting', 'content')
  if (!existsSync(directory)) return []
  const registrations: Array<{ packageName: string; className: string }> = []
  for (const name of readdirSync(directory).filter((file) => file.endsWith('.json'))) {
    try {
      const stored = JSON.parse(readFileSync(path.join(directory, name), 'utf8'))
      const value = stored?.value as ContentObject | undefined
      if (!value?.id) continue
      const registration = loader === 'forge' ? forgeRegistrationFor(modId, value) : registrationFor(modId, value)
      if (registration) registrations.push(registration)
    } catch { /* a broken manifest is reported elsewhere; skip it here */ }
  }
  return registrations
}
const sharedFiles = (modId: string, loader: string, minecraft: string) => [platformMetadataPath(loader as LoaderId, minecraft), `src/main/resources/assets/${modId}/lang/zh_cn.json`, `src/main/resources/assets/${modId}/lang/en_us.json`, 'build.gradle', 'build.gradle.kts']
const LOADERS = ['fabric', 'neoforge', 'forge'] as const
function objectJson(root: string, file: string): Record<string, any> {
  const content = bytes(root, file)
  if (!content) return {}
  try { const value = JSON.parse(content.toString('utf8')); if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(); return value }
  catch { return fail('CONTENT_READ_ONLY', '无法安全合并 JSON，原文件保持不变：' + file) }
}
const layoutFor = (root: string) => projectLayout(inspectFabricProject(root)).layout
function splitClient(root: string) { return ['build.gradle', 'build.gradle.kts'].some(file => bytes(root, file)?.toString('utf8').includes('splitEnvironmentSourceSets')) }
function entrypoints(metadata: Record<string, any>, type: string): unknown[] {
  const entries = metadata.entrypoints?.[type] ?? []
  if (!Array.isArray(entries)) fail('CONTENT_READ_ONLY', '无法安全合并非数组 Fabric entrypoints')
  return entries
}
function textureFile(value: ContentObject) {
  const [ns, name] = value.texture.split(':')
  return `src/main/resources/assets/${ns}/textures/${name}.png`
}
function previewImage(paths: RuntimePaths | undefined, root: string, value: ContentObject, png?: Buffer): string | undefined {
  if (png) return 'data:image/png;base64,' + png.toString('base64')
  const file = textureFile(value)
  // Cache root is per Minecraft version; a 1.20.x project must not silently render 1.21.4 art.
  const assetsVersion = paths ? resolveVisualVersion(paths, inspectFabricProject(root).minecraftVersion).version : undefined
  const image = value.texture.startsWith('minecraft:') && assetsVersion
    ? bytes(paths!.assetsRoot, `minecraft-textures/${assetsVersion}/${file.slice('src/main/resources/'.length)}`)
    : bytes(root, file)
  return image && image.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'data:image/png;base64,' + image.toString('base64') : undefined
}
function decodeTexturePng(raw?: string): Buffer | undefined {
  if (raw === undefined) return undefined
  const encoded = raw.replace(/^data:image\/png;base64,/, '').replace(/\s+/g, '')
  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) fail('INVALID_ARGUMENT', 'texturePng 必须是 PNG base64')
  const buffer = Buffer.from(encoded, 'base64')
  if (!buffer.length) fail('INVALID_ARGUMENT', 'texturePng 不能为空')
  return buffer
}
function validateContentTexture(root: string, value: ContentObject, supplied?: Buffer): Buffer | undefined {
  // Voxel and held models compile their own atlas PNG; no external icon is needed.
  if (value.voxel || value.held) return undefined
  if (value.kind === 'entity' && value.appearance) {
    const custom = value.appearance.mode === 'custom'
    const expected = custom ? value.appearance.textureSize : baseTextureSize(value.parameters.baseEntity)
    if (custom && value.texture.startsWith('minecraft:')) fail('CONTENT_RESOURCE_MISSING', '自定义模型必须使用工程内 PNG 纹理')
    if (!custom && value.texture.startsWith('minecraft:')) {
      if (supplied) fail('CONTENT_RESOURCE_MISSING', '绘制纹理需要把纹理引用改为工程路径')
      return undefined
    }
    const png = supplied ?? bytes(root, textureFile(value))
    if (!png) fail('CONTENT_RESOURCE_MISSING', '请先绘制并保存生物纹理：' + textureFile(value))
    const problem = validateEntityTexture(png, expected as [number, number])
    if (problem) fail('CONTENT_RESOURCE_MISSING', problem)
    return png
  }
  if (value.texture.startsWith('minecraft:')) {
    if (supplied) fail('CONTENT_RESOURCE_MISSING', '绘制纹理需要把纹理引用改为工程路径')
    return undefined
  }
  const png = supplied ?? bytes(root, textureFile(value))
  if (!png) fail('CONTENT_RESOURCE_MISSING', '请先绘制并保存纹理：' + textureFile(value))
  const problem = validatePixelTexture(png)
  if (problem) fail('CONTENT_RESOURCE_MISSING', problem)
  return png
}
function validateResources(paths: RuntimePaths, root: string, value: ContentObject, suppliedTexture?: Buffer) {
  const knowledge = projectRuntimePaths(paths, root)
  if (!value.voxel && !value.held) {
    const vanilla = value.texture.startsWith('minecraft:')
    if (!vanilla) {
      const png = suppliedTexture ?? bytes(root, textureFile(value))
      if (!png || png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') fail('CONTENT_RESOURCE_MISSING', '工程纹理必须是已存在的 PNG：' + textureFile(value))
    } else if (value.kind === 'entity') {
      if (!['minecraft:entity/pig/pig', 'minecraft:entity/zombie/zombie'].includes(value.texture)) fail('CONTENT_RESOURCE_MISSING', '原版生物纹理目前支持猪或僵尸；其他纹理请放入工程')
    } else {
      const kind = value.texture.startsWith('minecraft:block/') ? 'block' : 'item'
      if (!value.texture.startsWith(`minecraft:${kind}/`)) fail('CONTENT_RESOURCE_MISSING', '使用原版 item/ 或 block/ 纹理引用')
      const query = 'minecraft:' + value.texture.split('/').slice(1).join('/')
      if (!lookupMinecraftData(knowledge, kind, query, { minecraft: inspectFabricProject(root).minecraftVersion, allowFallback: true }).ok) fail('CONTENT_RESOURCE_MISSING', '知识库无法确认原版纹理关联：' + query)
    }
  }
  // Knowledge checks precede registration generation; missing data never becomes a guessed baseline.
  const baseline = value.kind === 'block' ? ['block', 'minecraft:stone'] : value.kind === 'entity' ? ['entity', `minecraft:${value.parameters.baseEntity}`] : ['item', value.kind === 'food' ? 'minecraft:apple' : 'minecraft:iron_ingot']
  if (!lookupMinecraftData(knowledge, baseline[0] as 'block' | 'entity' | 'item', baseline[1], { minecraft: inspectFabricProject(root).minecraftVersion, allowFallback: true }).ok) fail('ASSET_UNAVAILABLE', '原版基准知识不可用，请先准备知识数据')
  if (value.kind === 'tool' || value.kind === 'armor') {
    const material = String(value.parameters.material)
    const prefix = material === 'wood' ? 'wooden' : material === 'gold' ? 'golden' : material
    const item = `minecraft:${prefix}_${value.kind === 'tool' ? value.parameters.toolType : value.parameters.armorType}`
    if (!lookupMinecraftData(knowledge, 'item', item, { minecraft: inspectFabricProject(root).minecraftVersion, allowFallback: true }).ok) fail('ASSET_UNAVAILABLE', '知识库无法确认所选材质/部位基准：' + item)
  }
}
function readManaged(root: string, modId: string, id: string, image = false, paths?: RuntimePaths): ContentDocument {
  const file = manifestPath(idName(id, modId)), raw = bytes(root, file)
  if (!raw) fail('CONTENT_NOT_FOUND', '没有可编辑对象；手写/第三方内容保持只读')
  const document: ContentDocument = { id, editable: false, revision: hash(raw), files: [file] }
  try {
    const stored = JSON.parse(raw.toString('utf8'))
    if (stored.version !== 1 && stored.version !== 2) throw Error('不支持的声明版本')
    const value = contentObjectSchema.parse(stored.value)
    if (value.id !== id) throw Error('内容 ID 与声明文件名不一致')
    document.value = value; document.kind = value.kind
    // Compare against the tree this object was *written* with, never against the
    // current project target: otherwise changing gradle.properties turns every
    // saved object into a false "externally modified" read-only document.
    const storedMinecraft = stored.version === 2 && typeof stored.target?.minecraft === 'string' ? stored.target.minecraft : FABRIC_TARGET.minecraft
    const storedLayout = deriveResourceLayout(storedMinecraft, getRegistry())
    const storedLoader = (stored.target?.loader as string) ?? 'fabric'
    if (!(LOADERS as readonly string[]).includes(storedLoader)) throw Error(`声明里的 loader=${storedLoader} 无法识别；保留源码并交由 Agent 检查`)
    document.target = { loader: storedLoader, minecraft: storedMinecraft }
    const generated = generateContent(value, { splitClient: splitClient(root), layout: storedLayout, loader: storedLoader })
    const generatedAll: Array<{ path: string; content: string | Buffer }> = [...generated.files, ...generated.assets]
    const owned = generatedAll.map(target => target.path)
    const shared = sharedFiles(modId, storedLoader, storedMinecraft)
    const tracked = [...new Set([file, ...owned, ...shared, ...(value.texture.startsWith('minecraft:') || value.voxel || value.held ? [] : [textureFile(value)])])].sort()
    document.files = owned
    document.revision = hash(JSON.stringify(tracked.map(file => [file, bytes(root, file)?.toString('base64') ?? null])))
    if (!stored.files || JSON.stringify(Object.keys(stored.files).sort()) !== JSON.stringify([...owned].sort())) throw Error('生成文件清单不匹配，请交由 Agent 检查')
    const storedTexture = stored.texture && typeof stored.texture === 'object' ? stored.texture as { path?: unknown; sha256?: unknown } : undefined
    if (storedTexture && (typeof storedTexture.path !== 'string' || typeof storedTexture.sha256 !== 'string')) throw Error('纹理清单格式无效，保留源码并交由 Agent 检查')
    if (storedTexture && (storedTexture.path !== textureFile(value) || !bytes(root, storedTexture.path) || hash(bytes(root, storedTexture.path)!) !== storedTexture.sha256)) throw Error('绘制纹理已被外部修改，保留源码并交由 Agent 合并：' + String(storedTexture.path))
    for (const target of generatedAll) {
      const current = bytes(root, target.path)
      // Saved hashes detect external edits; generator evolution is applied only through preview/save.
      if (!current || hash(current) !== stored.files[target.path]) throw Error('生成文件已被外部修改，保留源码并交由 Agent 合并：' + target.path)
    }
    const currentLoader = inspectFabricProject(root).loader ?? 'fabric'
    if (storedLoader !== currentLoader) {
      // A loader switch is not a resource migration: the entrypoints, registry API and
      // metadata file all differ. Refuse instead of reporting a misleading external edit.
      document.editable = false
      document.requiresMigration = false
      document.reason = `对象由 ${storedLoader} ${storedMinecraft} 生成，当前工程是 ${currentLoader}；资源不能跨加载器迁移，请在新工程重建对象`
      return document
    }
    if (storedLoader === 'fabric') {
      const metadata = objectJson(root, shared[0])
      if (!entrypoints(metadata, 'main').includes(generated.main) || generated.client && !entrypoints(metadata, 'client').includes(generated.client)) throw Error('生成的 Fabric 入口已被外部修改')
    } else {
      // NeoForge/Forge register through ContentIndex; a missing call means someone edited it.
      const index = bytes(root, contentIndexPath(modId))?.toString('utf8') ?? ''
      const registration = generated.registration
      if (registration && !index.includes(`${registration.packageName}.${registration.className}.register(modEventBus);`)) throw Error('生成的 ContentIndex 注册已被外部修改')
    }
    for (const file of shared.slice(1, 3)) if (objectJson(root, file)[generated.langKey] !== value.displayName) throw Error('对象名称已被外部修改：' + file)
    const currentLayout = layoutFor(root)
    const storedDialect = typeof stored.dialect === 'string' ? stored.dialect : dialectSignature(storedLayout)
    if (dialectSignature(currentLayout) !== storedDialect) {
      document.editable = false
      document.requiresMigration = true
      document.reason = `对象按 ${storedMinecraft} 生成，当前工程目标是 ${currentLayout.minecraft}；运行 migrate 重写资源后再编辑`
      return document
    }
    document.editable = true
    if (image) document.image = previewImage(paths, root, value, generated.previewPng)
  } catch (cause) { document.editable = false; document.reason = String(cause) }
  return document
}
function preview(paths: RuntimePaths, root: string, modId: string, rawValue: ContentObject, expected: string | null, suppliedTexture?: string) {
  // Held models compile their own atlas; point the manifest/UI at that atlas so a
  // saved object never advertises an unrelated placeholder icon.
  const value: ContentObject = rawValue.held && !rawValue.voxel
    ? { ...rawValue, texture: `${rawValue.id.split(':')[0]}:${rawValue.kind === 'block' ? 'block' : 'item'}/${rawValue.id.split(':')[1]}_atlas` }
    : rawValue
  const name = idName(value.id, modId), file = manifestPath(name), exists = bytes(root, file), textureBytes = decodeTexturePng(suppliedTexture)
  const existing = exists ? readManaged(root, modId, value.id) : undefined
  if (existing) {
    if (existing.revision !== expected) fail('CONTENT_CONFLICT', '对象或相关文件已改变，草稿已保留；重新读取比较后再应用')
    if (!existing.editable) fail('CONTENT_READ_ONLY', existing.reason || '对象不可安全编辑')
    if (existing.value!.kind !== value.kind) fail('CONTENT_READ_ONLY', '已有对象不能改变注册类型；请新建不同 ID')
  } else if (expected !== null) fail('CONTENT_CONFLICT', '原对象已被移走，不能按旧版本写入')
  validateResources(paths, root, value, textureBytes)
  // Voxel/held objects compile their atlas PNG through generated assets; a painted texture is not part of that flow.
  const contentTexture = value.voxel || value.held ? undefined : validateContentTexture(root, value, textureBytes)
  const texturePath = contentTexture ? textureFile(value) : undefined
  const textureSha256 = contentTexture ? hash(contentTexture) : undefined
  const generated = generateContent(value, { splitClient: splitClient(root), layout: layoutFor(root), loader: inspectFabricProject(root).loader })
  const generatedAll: Array<{ path: string; content: string | Buffer }> = [...generated.files, ...generated.assets]
  if (existing) {
    for (const target of generatedAll) {
      if (!existing.files.includes(target.path) && bytes(root, target.path)) fail('CONTENT_READ_ONLY', '目标文件已存在且不受当前对象管理，不能覆盖：' + target.path)
    }
  }
  const previewLayout = layoutFor(root)
  if (!exists) {
    const resourcePrefix = `src/main/resources/assets/${modId}`
    const existingResources = [`${resourcePrefix}/models/item/${name}.json`, `${resourcePrefix}/models/block/${name}.json`]
    if (previewLayout.itemModelDefinition === 'assets-items') existingResources.unshift(`${resourcePrefix}/items/${name}.json`)
    for (const target of existingResources) if (bytes(root, target)) fail('CONTENT_READ_ONLY', '已有资源未受此编辑器管理，不能覆盖：' + target)
    for (const file of walk(root, 'src/main/java').filter(file => file.endsWith('.java'))) {
      if (bytes(root, file)?.toString('utf8').includes(JSON.stringify(name))) fail('CONTENT_READ_ONLY', '源码已有同名 ID 引用，请交由 Agent 核对：' + file)
    }
    for (const target of generatedAll) if (bytes(root, target.path)) fail('CONTENT_READ_ONLY', '目标文件已存在，不能覆盖：' + target.path)
  }
  const projectLoader = inspectFabricProject(root).loader ?? 'fabric'
  const shared = sharedFiles(modId, projectLoader, previewLayout.minecraft)
  const targets: Array<{ path: string; content: string | Buffer }> = [...generatedAll]
  if (projectLoader === 'fabric') {
    const metadataFile = shared[0], metadata = objectJson(root, metadataFile)
    metadata.entrypoints = { ...metadata.entrypoints }
    for (const [type, entry] of [['main', generated.main], ['client', generated.client]]) if (entry) {
      const entries = entrypoints(metadata, type); metadata.entrypoints[type] = entries.includes(entry) ? entries : [...entries, entry]
    }
    targets.push({ path: metadataFile, content: json(metadata) })
  } else {
    // NeoForge has no entrypoint list: registration is aggregated in ContentIndex,
    // regenerated from every content manifest so adding or removing content is a
    // pure function of what the workspace holds.
    const registrations = contentRegistrations(root, modId, projectLoader)
    if (generated.registration) registrations.push(generated.registration)
    const unique = [...new Map(registrations.map((entry) => [`${entry.packageName}.${entry.className}`, entry])).values()]
    const busImport = projectLoader === 'forge' ? 'net.minecraftforge.eventbus.api.IEventBus' : 'net.neoforged.bus.api.IEventBus'
    targets.push({ path: contentIndexPath(modId), content: neoForgeContentIndex(modId, unique, busImport) })
  }
  for (const file of shared.slice(1, 3)) {
    const lang = objectJson(root, file)
    if (!exists && Object.hasOwn(lang, generated.langKey)) fail('CONTENT_READ_ONLY', '同名语言键已存在，请先由 Agent 核对')
    targets.push({ path: file, content: json({ ...lang, [generated.langKey]: value.displayName }) })
  }
  targets.push({ path: file, content: json({ version: 2, target: { loader: projectLoader, minecraft: previewLayout.minecraft }, dialect: dialectSignature(previewLayout), value, files: Object.fromEntries(generatedAll.map(target => [target.path, hash(target.content)])), ...(texturePath && textureSha256 ? { texture: { path: texturePath, sha256: textureSha256 } } : {}) }) })
  const changes: ContentFile[] = targets.map(target => {
    const binary = Buffer.isBuffer(target.content)
    const before = bytes(root, target.path)
    return {
      path: target.path,
      before: before ? (binary ? before.toString('base64') : before.toString('utf8')) : null,
      after: binary ? (target.content as Buffer).toString('base64') : target.content as string,
      ...(binary ? { binary: true, size: (target.content as Buffer).length } : {})
    }
  })
  const context = [...shared.slice(3), ...(texturePath ? [texturePath] : []), ...(value.texture.startsWith('minecraft:') || value.voxel || value.held || texturePath ? [] : [textureFile(value)])].map(file => [file, file === texturePath ? contentTexture?.toString('base64') ?? null : bytes(root, file)?.toString('base64') ?? null])
  const previousTexture = texturePath ? bytes(root, texturePath) : undefined
  return { ok: true, value, files: changes, image: previewImage(paths, root, value, generated.previewPng ?? contentTexture), texture: texturePath ? { path: texturePath, base64: contentTexture!.toString('base64'), sha256: textureSha256, beforeSha256: previousTexture ? hash(previousTexture) : null, width: contentTexture!.readUInt32BE(16), height: contentTexture!.readUInt32BE(20) } : undefined, previewRevision: hash(JSON.stringify({ changes, context })) }
}

/**
 * Rewrite one object's resources for the project's current target.
 *
 * Deliberately explicit: the manifest is versioned, every tracked file must still
 * match the manifest, and deletions are backed up so a failure restores the tree.
 */
function migrate(paths: RuntimePaths, root: string, modId: string, id: string, expectedRevision: string): Record<string, unknown> {
  const name = idName(id, modId), file = manifestPath(name), raw = bytes(root, file)
  if (!raw) fail('CONTENT_NOT_FOUND', '没有可迁移的对象；手写/第三方内容保持只读')
  const stored = JSON.parse(raw.toString('utf8')) as Record<string, any>
  const value = contentObjectSchema.parse(stored.value)
  const fromMinecraft = stored.version === 2 && typeof stored.target?.minecraft === 'string' ? stored.target.minecraft : FABRIC_TARGET.minecraft
  const fromLayout = deriveResourceLayout(fromMinecraft, getRegistry()), toLayout = layoutFor(root)
  const projectLoader = inspectFabricProject(root).loader ?? 'fabric'
  const fromLoader = (stored.target?.loader as string) ?? 'fabric'
  if (!(LOADERS as readonly string[]).includes(fromLoader)) fail('MIGRATION_UNSUPPORTED', `声明里的 loader=${fromLoader} 无法识别；不能迁移到 ${projectLoader}`)
  if (fromLoader !== projectLoader) {
    // Per-object conversion would have to rewrite entrypoints/ContentIndex and could
    // strand other manifests on the old loader. Refuse before touching anything.
    fail('MIGRATION_UNSUPPORTED', `对象由 ${fromLoader} ${fromMinecraft} 生成，当前工程是 ${projectLoader}；资源不能跨加载器迁移，请在新工程重建对象`)
  }
  const fromGenerated = generateContent(value, { splitClient: splitClient(root), layout: fromLayout, loader: fromLoader })
  const toGenerated = generateContent(value, { splitClient: splitClient(root), layout: toLayout, loader: projectLoader })
  const fromAll = [...fromGenerated.files, ...fromGenerated.assets], toAll = [...toGenerated.files, ...toGenerated.assets]
  const storedFiles = stored.files && typeof stored.files === 'object' ? stored.files as Record<string, string> : {}
  // Integrity first: an externally edited file must produce MIGRATION_BLOCKED, not a generic conflict.
  const blocked = fromAll.filter(target => { const existing = bytes(root, target.path); return !existing || hash(existing) !== storedFiles[target.path] })
  if (blocked.length) fail('MIGRATION_BLOCKED', '以下文件与清单不一致，拒绝迁移（请先核对是否被外部修改）：' + blocked.map(target => target.path).join('; '))
  const current = readManaged(root, modId, id)
  if (current.revision !== expectedRevision) fail('CONTENT_CONFLICT', '对象已改变，请重新读取后再迁移')
  const targetPaths = new Set(toAll.map(target => target.path))
  const deletes = fromAll.filter(target => !targetPaths.has(target.path)).map(target => target.path)
  const writes = toAll.filter(target => { const existing = bytes(root, target.path); const next = Buffer.isBuffer(target.content) ? target.content : Buffer.from(target.content); return !existing || !existing.equals(next) })
  const manifest = json({ version: 2, target: { loader: fromLoader, minecraft: toLayout.minecraft }, dialect: dialectSignature(toLayout), value, files: Object.fromEntries(toAll.map(target => [target.path, hash(target.content)])), ...(stored.texture ? { texture: stored.texture } : {}) })
  const targetChanged = fromMinecraft !== toLayout.minecraft || (typeof stored.dialect === 'string' ? stored.dialect : dialectSignature(fromLayout)) !== dialectSignature(toLayout)
  const backup = safe(path.join(paths.dataRoot, 'content-backups', hash(root), randomUUID() + '.json'))
  mkdirSync(path.dirname(backup), { recursive: true })
  writeFileSync(backup, json({
    kind: 'migration', objectId: id, from: fromMinecraft, to: toLayout.minecraft, fromLoader, toLoader: projectLoader,
    writes: writes.map(target => ({ path: target.path, binary: Buffer.isBuffer(target.content), before: bytes(root, target.path)?.toString('base64') ?? null })),
    deletes: deletes.map(target => ({ path: target, base64: bytes(root, target)?.toString('base64') ?? '' }))
  }), { flag: 'wx' })
  const lock = safe(path.join(root, '.modcrafting/content.lock'))
  mkdirSync(path.dirname(lock), { recursive: true })
  try { writeFileSync(lock, String(process.pid), { flag: 'wx' }) } catch { return fail('CONTENT_BUSY', '工程内容正在保存或存在未恢复事务，请检查 content.lock；不自动删除') }
  const written: Array<{ path: string; before: Buffer | null }> = [], removed: Array<{ path: string; bytes: Buffer }> = []
  try {
    for (const target of writes) {
      const destination = safe(path.join(root, target.path)), next = Buffer.isBuffer(target.content) ? target.content : Buffer.from(target.content)
      const before = bytes(root, target.path) ?? null
      mkdirSync(path.dirname(destination), { recursive: true })
      const temporary = destination + '.modcrafting-' + randomUUID() + '.tmp'
      try { writeFileSync(temporary, next, { flag: 'wx' }); renameSync(temporary, destination) } finally { if (existsSync(temporary)) { try { unlinkSync(temporary) } catch { /* ignore */ } } }
      written.push({ path: target.path, before })
    }
    for (const target of deletes) {
      const destination = safe(path.join(root, target))
      if (!existsSync(destination)) continue
      removed.push({ path: target, bytes: readFileSync(destination) })
      unlinkSync(destination)
    }
    const manifestDest = safe(path.join(root, file))
    const manifestTmp = manifestDest + '.modcrafting-' + randomUUID() + '.tmp'
    try { writeFileSync(manifestTmp, manifest, { flag: 'wx' }); renameSync(manifestTmp, manifestDest) } finally { if (existsSync(manifestTmp)) { try { unlinkSync(manifestTmp) } catch { /* ignore */ } } }
  } catch (cause) {
    for (const entry of written.reverse()) {
      try {
        const destination = safe(path.join(root, entry.path))
        if (entry.before === null) { if (existsSync(destination)) unlinkSync(destination) }
        else { mkdirSync(path.dirname(destination), { recursive: true }); writeFileSync(destination, entry.before, { flag: 'w' }) }
      } catch { /* best effort */ }
    }
    for (const entry of removed.reverse()) { try { const destination = safe(path.join(root, entry.path)); mkdirSync(path.dirname(destination), { recursive: true }); writeFileSync(destination, entry.bytes, { flag: 'w' }) } catch { /* best effort */ } }
    throw cause
  } finally {
    try { unlinkSync(lock) } catch { /* ignore */ }
  }
  if (!written.length && !removed.length && !targetChanged) return { ok: true, noop: true, from: fromMinecraft, to: toLayout.minecraft, fromLoader, toLoader: projectLoader, document: readManaged(root, modId, id, true, paths) }
  return { ok: true, migrated: true, from: fromMinecraft, to: toLayout.minecraft, fromLoader, toLoader: projectLoader, wrote: written.map((entry) => entry.path), deleted: removed.map(entry => entry.path), backup, document: readManaged(root, modId, id, true, paths) }
}

export function contentWorkspace(paths: RuntimePaths, raw: ContentRequest): Record<string, unknown> {
  const request = contentRequestSchema.parse(raw)
  if (!path.isAbsolute(request.projectPath)) fail('PROJECT_UNAVAILABLE', '需要 mod 工程绝对路径')
  const root = safe(path.resolve(request.projectPath)), project = inspectFabricProject(root)
  const projectGate = gateFabricProject(project)
  if (!projectGate.ok) fail('PROJECT_UNAVAILABLE', projectGate.message)
  const modId = project.modId!
  if (request.action === 'template') {
    const template = { ok: true, value: newContentObject(request.kind, modId), fields: contentForms[request.kind].fields, hint: contentForms[request.kind].hint }
    if (request.kind !== 'entity') return template
    return {
      ...template,
      rigPresets: entityRigPresets().map(preset => ({ id: preset.id, name: preset.name, description: preset.description, boxCount: preset.boxes.length })),
      animationPresets: Object.fromEntries(entityRigPresets().map(preset => [preset.id, entityAnimationPresets(preset.id)])),
      colorThemes: ENTITY_COLOR_THEMES.map(theme => ({ id: theme.id, name: theme.name, fur: theme.fur, belly: theme.belly, accent: theme.accent })),
      animationGuide: '在 appearance.animations 加入动作：trigger=idle 常驻循环、walk 随步幅强度混合、attack/use/hurt 自动触发、manual 用 ContentEntity#playAnimation("name") 手动触发；rotation 单位为度（x=pitch 前后摆，y=yaw 转向，z=roll 侧抬），translation 单位为模型像素，scale=1 为原大。关键帧从 0 到 duration 严格递增。'
    }
  }
  if (request.action === 'read') return { ok: true, document: readManaged(root, modId, request.id, true, paths) }
  if (request.action === 'list') {
    const documents = walk(root, '.modcrafting/content').filter(file => /^\.modcrafting\/content\/[a-z][a-z0-9_]{0,47}\.json$/.test(file)).map(file => readManaged(root, modId, `${modId}:${path.basename(file, '.json')}`))
    const unmanaged = new Map<string, string[]>()
    const prefix = `src/main/resources/assets/${modId}`
    const managedPattern = layoutFor(root).itemModelDefinition === 'assets-items' ? /\/(items|models\/item)\/[^/]+\.json$/ : /\/models\/item\/[^/]+\.json$/
    for (const file of walk(root, prefix).filter(file => managedPattern.test(file))) {
      const id = `${modId}:${path.basename(file, '.json')}`
      if (!documents.some(doc => doc.id === id)) unmanaged.set(id, [...(unmanaged.get(id) || []), file])
    }
    for (const [id, files] of unmanaged) documents.push({ id, editable: false, reason: '已有手写/第三方内容；参数无法可靠反向解析，交由 Agent 修改', revision: hash(JSON.stringify(files.map(file => bytes(root, file)?.toString('base64')))), files })
    return { ok: true, documents }
  }
  if (request.action === 'migrate') return migrate(paths, root, modId, request.id, request.expectedRevision)
  if (request.action === 'preview') return preview(paths, root, modId, request.value, request.expectedRevision, request.texturePng)
  const lock = safe(path.join(root, '.modcrafting/content.lock'))
  mkdirSync(path.dirname(lock), { recursive: true })
  try { writeFileSync(lock, String(process.pid), { flag: 'wx' }) } catch { return fail('CONTENT_BUSY', '工程内容正在保存或存在未恢复事务，请检查 content.lock；不自动删除') }
  const written: ContentFile[] = []
  const sameBefore = (current: Buffer | null, file: ContentFile): boolean => {
    if (file.before === null) return current === null
    if (!current) return false
    return file.binary ? current.equals(Buffer.from(file.before, 'base64')) : current.toString('utf8') === file.before
  }
  const payloadOf = (file: ContentFile): string | Buffer => file.binary ? Buffer.from(file.after, 'base64') : file.after
  let textureWritten: { target: string; before: Buffer | null; after: Buffer } | undefined
  try {
    const planned = preview(paths, root, modId, request.value, request.expectedRevision, request.texturePng)
    if (planned.previewRevision !== request.previewRevision) fail('CONTENT_CONFLICT', '预览后内容发生改变，请重新预览；草稿保持不变')
    const backup = safe(path.join(paths.dataRoot, 'content-backups', hash(root), randomUUID() + '.json'))
    mkdirSync(path.dirname(backup), { recursive: true }); writeFileSync(backup, json({ objectId: request.value.id, files: planned.files }), { flag: 'wx' })
    for (const file of planned.files.filter(file => file.before !== file.after)) {
      const target = safe(path.join(root, file.path)), current = bytes(root, file.path) ?? null
      if (!sameBefore(current, file) || existsSync(target) && lstatSync(target).nlink > 1) fail('CONTENT_CONFLICT', '保存时文件发生修改或存在硬链接：' + file.path)
      mkdirSync(path.dirname(target), { recursive: true })
      if (file.before === null) writeFileSync(target, payloadOf(file), { flag: 'wx' })
      else {
        const temporary = target + '.modcrafting-' + randomUUID() + '.tmp'
        try { writeFileSync(temporary, payloadOf(file), { flag: 'wx' }); renameSync(temporary, target) } finally { if (existsSync(temporary)) { try { unlinkSync(temporary) } catch { /* ignore */ } } }
      }
      written.push(file)
    }
    const texture = planned.texture as { path: string; beforeSha256: string | null; base64: string } | undefined
    if (texture) {
      const target = safe(path.join(root, texture.path)), before = bytes(root, texture.path), after = Buffer.from(texture.base64, 'base64')
      if ((before ? hash(before) : null) !== texture.beforeSha256 || existsSync(target) && lstatSync(target).nlink > 1) fail('CONTENT_CONFLICT', '保存时纹理发生修改或存在硬链接：' + texture.path)
      mkdirSync(path.dirname(target), { recursive: true })
      if (!before) writeFileSync(target, after, { flag: 'wx' })
      else {
        const temporary = target + '.modcrafting-' + randomUUID() + '.tmp'
        try { writeFileSync(temporary, after, { flag: 'wx' }); renameSync(temporary, target) } finally { if (existsSync(temporary)) { try { unlinkSync(temporary) } catch { /* ignore */ } } }
      }
      textureWritten = { target, before, after }
    }
    return { ok: true, document: readManaged(root, modId, request.value.id, true, paths), backup }
  } catch (cause) {
    if (textureWritten) {
      try {
        const current = bytes(root, path.relative(root, textureWritten.target))
        if (current && hash(current) === hash(textureWritten.after)) {
          if (textureWritten.before) writeFileSync(textureWritten.target, textureWritten.before)
          else unlinkSync(textureWritten.target)
        }
      } catch { /* best effort rollback */ }
    }
    for (const file of written.reverse()) {
      try {
        const current = bytes(root, file.path)
        const after = Buffer.from(file.after, 'base64')
        const unchanged = file.binary ? current !== null && current.equals(after) : current?.toString('utf8') === file.after
        if (unchanged) {
          if (file.before === null) unlinkSync(safe(path.join(root, file.path)))
          else writeFileSync(safe(path.join(root, file.path)), file.binary ? Buffer.from(file.before, 'base64') : file.before)
        }
      } catch { /* best effort rollback */ }
    }
    throw cause
  } finally {
    try { unlinkSync(lock) } catch { /* ignore */ }
  }
}
