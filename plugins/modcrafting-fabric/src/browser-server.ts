import { createServer, type ServerResponse } from 'node:http'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import {
  FabricRuntime, CoreError, inspectFabricProject, resolveProjectPath, validateFabricProject,
  recipeWorkspace, recipeRequestSchema, contentWorkspace, contentRequestSchema,
  textureWorkspace, textureRequestSchema, guiTextureWorkspace, guiTextureRequestSchema, bindTextureToContent,
  isPng, gateFabricProject, questWorkspace, questRequestSchema, readQuestBook,
  discoverPack, packDiscoverRequestSchema, packBaseline, packBaselineRequestSchema,
  packWorkspaceAction, packActionRequestSchema, bridgeScaffold, bridgeScaffoldRequestSchema,
  transformAction, transformActionRequestSchema, workspaceRevisions, buildWorkspace,
  scanModProject, listNativeTextures, readNativeTexture, saveNativeTexture, listNativeSounds,
  listNativeModels, resolveNativeModel, saveNativeModelJson, readBlockstateJson,
  readNativeLang, saveNativeLang, readPlanWorkspace, savePlanDocument, updatePlanMeta,
  SOURCE_JOURNEYS, sourceJourneySummary, sourceStatus, searchSource,
  readGuideStation, readStationSource, readVanillaSource, readModSource,
  loadSourceAtlas, atlasNodeDetail, searchAtlas, atlasLive
} from '../../../packages/modcrafting-core/src/index.ts'
import { guiWorkspace, guiRequestSchema } from '../../../packages/modcrafting-core/src/gui-workspace.ts'
import { readBuildForReplay } from '../../../packages/modcrafting-core/src/build-workspace.ts'
import { previewBlockTexture, previewColorResolver } from '../../../packages/modcrafting-core/src/build-preview.ts'
import { encodePng, pngDataUrl } from '../../../packages/modcrafting-core/src/texture-png.ts'
import { visualAssets } from '../../../packages/modcrafting-core/src/visual-assets.ts'
import { discoveryReaderFor } from './registry-reader.ts'
import { ProjectWatcher } from './project-watcher.ts'
import { createPluginUpdateService, type PluginUpdateController } from './plugin-update-service.ts'
import { launchBrowser, openWorkbench } from './workbench.ts'
import { DEFAULT_TEST_PROFILE, gameTestTemplate, gameTestSpecSchema, testProfileSchema, type GameFeatureType } from '../../../packages/modcrafting-core/src/domain.ts'

const projectPath = z.string().min(1), instanceId = z.string().min(1)
const feedbackKindSchema = z.enum(['asset_edited', 'plan_approved', 'plan_comment', 'issue_pin', 'config_changed'])
const actionSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('resume_session'), sessionId: z.string().uuid() }).strict(),
  z.object({ operation: z.literal('select_session'), sessionId: z.string().uuid() }).strict(),
  z.object({ operation: z.literal('select_member'), memberId: z.string().min(1).max(64) }).strict(),
  z.object({ operation: z.literal('profile_read'), projectPath: projectPath.optional() }).strict(),
  z.object({ operation: z.literal('profile_write'), projectPath: projectPath.optional(), profile: testProfileSchema, saveAsProjectDefault: z.boolean().default(false) }).strict(),
  z.object({ operation: z.literal('template'), featureType: z.enum(['new_item', 'new_block', 'new_recipe', 'entity_behavior', 'player_interaction', 'hud_gui']).default('new_item') }).strict(),
  z.object({ operation: z.literal('gui'), request: guiRequestSchema }).strict(),
  z.object({ operation: z.literal('visuals'), projectPath, itemIds: z.array(z.string().min(1).max(200)).max(80), textureIds: z.array(z.string().min(1).max(200)).max(16) }).strict(),
  z.object({ operation: z.literal('content'), request: contentRequestSchema }).strict(),
  z.object({ operation: z.literal('texture'), request: textureRequestSchema }).strict(),
  z.object({ operation: z.literal('recipe'), request: recipeRequestSchema }).strict(),
  z.object({ operation: z.literal('project'), projectPath }).strict(),
  z.object({ operation: z.literal('scan'), projectPath }).strict(),
  z.object({ operation: z.literal('validate'), projectPath }).strict(),
  z.object({ operation: z.literal('plan_read'), projectPath }).strict(),
  z.object({ operation: z.literal('plan_save'), projectPath, doc: z.enum(['user', 'agent']), content: z.string().max(500_000), expectedRevision: z.string().nullable().optional(), summary: z.string().max(200).optional() }).strict(),
  z.object({
    operation: z.literal('plan_meta'),
    projectPath,
    status: z.enum(['draft', 'reviewing', 'approved', 'executing', 'completed']).optional(),
    approve: z.boolean().optional(),
    requestChanges: z.boolean().optional(),
    toggleMilestoneId: z.string().max(120).optional(),
    addMilestone: z.object({ title: z.string().min(1).max(200), phase: z.string().max(60).optional() }).optional(),
    removeMilestoneId: z.string().max(120).optional(),
    addComment: z.object({ sectionId: z.string().max(120).optional(), sectionTitle: z.string().max(120).optional(), doc: z.enum(['user', 'agent']).optional(), body: z.string().min(1).max(2000) }).optional(),
    resolveCommentId: z.string().max(120).optional(),
    reopenCommentId: z.string().max(120).optional(),
    deleteCommentId: z.string().max(120).optional()
  }).strict(),
  z.object({ operation: z.literal('native_textures'), projectPath }).strict(),
  z.object({ operation: z.literal('native_texture_read'), projectPath, texturePath: z.string().min(1) }).strict(),
  z.object({ operation: z.literal('native_texture_save'), projectPath, texturePath: z.string().min(1), width: z.number().int().min(1).max(512), height: z.number().int().min(1).max(512), pixelsBase64: z.string().optional(), pngBase64: z.string().optional(), expectedRevision: z.string().nullable().optional() }).strict(),
  z.object({ operation: z.literal('native_sounds'), projectPath }).strict(),
  z.object({ operation: z.literal('native_models'), projectPath }).strict(),
  z.object({ operation: z.literal('native_model_read'), projectPath, modelId: z.string().min(1) }).strict(),
  z.object({ operation: z.literal('native_model_save'), projectPath, modelId: z.string().min(1), json: z.record(z.string(), z.unknown()), expectedRevision: z.string().nullable().optional() }).strict(),
  z.object({ operation: z.literal('native_blockstate_read'), projectPath, name: z.string().min(1) }).strict(),
  z.object({ operation: z.literal('native_lang_read'), projectPath }).strict(),
  z.object({ operation: z.literal('native_lang_save'), projectPath, zh_cn: z.record(z.string(), z.string()).optional(), en_us: z.record(z.string(), z.string()).optional(), expectedRevisions: z.object({ zh_cn: z.string().nullable().optional(), en_us: z.string().nullable().optional() }).optional() }).strict(),
  z.object({ operation: z.literal('reload_assets'), instanceId: instanceId.optional() }).strict(),
  z.object({ operation: z.literal('hotswap'), instanceId: instanceId.optional() }).strict(),
  z.object({ operation: z.literal('command'), command: z.string().regex(/^\/[^\r\n]{1,999}$/), instanceId: instanceId.optional() }).strict(),
  z.object({ operation: z.literal('feedback_list') }).strict(),
  z.object({ operation: z.literal('feedback_add'), kind: feedbackKindSchema, panel: z.string().min(1).max(64), targetPath: z.string().max(400).optional(), summary: z.string().min(1).max(400), detail: z.string().max(2000).optional() }).strict(),
  z.object({ operation: z.literal('feedback_ack'), ids: z.array(z.string().uuid()).max(50).optional() }).strict(),
  z.object({ operation: z.literal('feedback_delete'), ids: z.array(z.string().uuid()).min(1).max(50) }).strict(),
  z.object({ operation: z.literal('reports_catalog'), projectPath: projectPath.optional() }).strict(),
  z.object({ operation: z.literal('report_file'), filePath: z.string().min(1).max(500) }).strict(),
  z.object({ operation: z.literal('environment'), projectPath: projectPath.optional() }).strict(),
  z.object({ operation: z.literal('prepare'), projectPath: projectPath.optional() }).strict(),
  z.object({ operation: z.literal('build'), projectPath, task: z.string().regex(/^[A-Za-z][A-Za-z0-9:.-]*$/).default('build') }).strict(),
  z.object({ operation: z.literal('run'), projectPath }).strict(),
  z.object({ operation: z.literal('stop'), jobId: z.string().min(1) }).strict(),
  z.object({ operation: z.literal('runtime'), instanceId: instanceId.optional() }).strict(),
  z.object({ operation: z.literal('snapshot'), instanceId: instanceId.optional() }).strict(),
  z.object({ operation: z.literal('screenshot'), instanceId: instanceId.optional(), hideObserverHud: z.boolean().optional() }).strict(),
  z.object({ operation: z.literal('capture_sequence'), instanceId: instanceId.optional(), mode: z.enum(['live', 'ticks', 'frames']).optional(), frames: z.number().int().min(2).max(120).optional(), intervalMs: z.number().int().min(120).max(3000).optional(), preRoll: z.number().int().min(0).max(3).optional(), triggerCommands: z.array(z.string().min(1).max(500)).max(8).optional(), tickRate: z.number().min(1).max(20).optional(), durationMs: z.number().int().min(200).max(15000).optional(), maxFrames: z.number().int().min(60).max(1800).optional(), scale: z.number().min(0.25).max(1).optional(), format: z.enum(['jpg', 'png']).optional(), readback: z.enum(['auto', 'screenshot', 'pbo']).optional(), view: z.enum(['main', 'follow', 'topdown']).optional(), hideObserverHud: z.boolean().optional(), label: z.string().max(32).optional() }).strict(),
  z.object({ operation: z.literal('test'), instanceId: instanceId.optional(), spec: gameTestSpecSchema, mode: z.enum(['auto', 'live', 'headless']).optional(), projectPath: projectPath.optional() }).strict(),
  z.object({ operation: z.literal('takeover'), action: z.enum(['status', 'take', 'release']), instanceId: instanceId.optional() }).strict(),
  z.object({ operation: z.literal('gui-texture'), request: guiTextureRequestSchema }).strict(),
  z.object({ operation: z.literal('quest'), request: questRequestSchema }).strict(),
  z.object({ operation: z.literal('pack_discover'), request: packDiscoverRequestSchema }).strict(),
  z.object({ operation: z.literal('pack_baseline'), request: packBaselineRequestSchema }).strict(),
  z.object({ operation: z.literal('pack_workspace'), request: packActionRequestSchema }).strict(),
  z.object({ operation: z.literal('bridge_scaffold'), request: bridgeScaffoldRequestSchema }).strict(),
  z.object({ operation: z.literal('transform'), request: transformActionRequestSchema }).strict(),
  /** Saved builds for the replay panel; the path is always the session project. */
  z.object({ operation: z.literal('builds'), projectPath }).strict(),
  /** One saved build's blocks in replay order, plus its op labels. */
  z.object({ operation: z.literal('build_replay'), projectPath, buildId: z.string().regex(/^[a-z0-9_]{1,64}$/) }).strict(),
  /** Source journey: read-only browsing, guided stations and explicit local source preparation. */
  z.object({ operation: z.literal('source_overview'), projectPath: projectPath.optional() }).strict(),
  z.object({ operation: z.literal('source_station'), projectPath: projectPath.optional(), journeyId: z.string().min(1).max(80), stationId: z.string().min(1).max(80) }).strict(),
  z.object({
    operation: z.literal('source_read'),
    projectPath: projectPath.optional(),
    kind: z.enum(['vanilla', 'mod']),
    className: z.string().min(1).max(300).optional(),
    member: z.string().min(1).max(160).optional(),
    memberKind: z.enum(['method', 'constructor']).optional(),
    occurrence: z.number().int().min(1).max(50).optional(),
    path: z.string().min(1).max(400).optional(),
    lineStart: z.number().int().min(1).optional(),
    lineEnd: z.number().int().min(1).optional()
  }).strict(),
  z.object({ operation: z.literal('source_search'), projectPath: projectPath.optional(), query: z.string().min(1).max(160) }).strict(),
  z.object({ operation: z.literal('source_prepare'), projectPath: projectPath.optional() }).strict(),
  z.object({ operation: z.literal('source_job'), jobId: z.string().min(1).max(160) }).strict(),
  /** Source atlas: nested cards for the whole game, read-only. */
  z.object({ operation: z.literal('atlas_overview'), projectPath: projectPath.optional() }).strict(),
  z.object({
    operation: z.literal('atlas_node'),
    projectPath: projectPath.optional(),
    nodeId: z.string().min(1).max(80),
    offset: z.number().int().min(0).optional(),
    limit: z.number().int().min(1).max(600).optional()
  }).strict(),
  z.object({ operation: z.literal('atlas_search'), projectPath: projectPath.optional(), query: z.string().min(1).max(120) }).strict(),
  /** Just the card and its relations: what hovering a card needs, without its children. */
  z.object({ operation: z.literal('atlas_relations'), projectPath: projectPath.optional(), nodeId: z.string().min(1).max(80) }).strict(),
  z.object({ operation: z.literal('atlas_live'), projectPath: projectPath.optional() }).strict(),
  /** Plugin self-update: check, confirm-and-install (background job), and auto-check preference. */
  z.object({ operation: z.literal('plugin_update_check') }).strict(),
  z.object({
    operation: z.literal('plugin_update_install'),
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    confirm: z.boolean()
  }).strict(),
  z.object({ operation: z.literal('plugin_update_preferences'), autoCheck: z.boolean() }).strict()
])
export type BrowserAction = z.input<typeof actionSchema>
export type BrowserAssets = { html: string; js: string; css: string }

/**
 * Actions the read-only offline viewer may answer from persisted session data.
 * Everything else is rejected with VIEWER_READONLY so an offline viewer never
 * mutates project files, starts jobs, or records collaboration events.
 */
const VIEWER_READONLY_ACTIONS = new Set<string>([
  'select_session', 'profile_read', 'template', 'project', 'scan', 'validate', 'plan_read',
  'native_textures', 'native_texture_read', 'native_sounds', 'native_models', 'native_model_read',
  'native_blockstate_read', 'native_lang_read', 'feedback_list', 'reports_catalog', 'report_file',
  'environment', 'builds', 'build_replay',
  'source_overview', 'source_station', 'source_read', 'source_search', 'source_job',
  'atlas_overview', 'atlas_node', 'atlas_search', 'atlas_relations', 'atlas_live'
])
const VIEWER_READONLY_ERROR = '实时工作台已结束，当前为离线回看模式，只能查看运行产物。'

export interface BrowserViewHandle {
  url: string
  origin: string
  port: number
  hasActiveClient: (sessionId?: string) => boolean
  notifyNavigate: (sessionId: string, view: string, projectPath?: string) => boolean
  close: () => Promise<void>
  /** Resolves after the HTTP server has been closed (including viewer idle shutdown). */
  closed: Promise<void>
  /** Test hook: resolves after any pending auto-reopen launch attempt settles. */
  autoReopenForTesting?: () => Promise<Record<string, unknown>>
}

/**
 * The browser writes are the half of the collaboration feed the Agent cannot
 * infer from files alone (it may not be active when the user clicks). Only
 * successful, mutating actions are recorded; reads and navigation stay silent.
 */
const BROWSER_WRITES: Record<string, readonly string[] | true> = {
  select_member: true,
  profile_write: true,
  prepare: true,
  build: true,
  run: true,
  stop: true,
  test: true,
  takeover: ['take', 'release'],
  bridge_scaffold: true,
  gui: ['save'],
  content: ['save', 'migrate'],
  texture: ['import', 'save', 'bind'],
  recipe: ['save', 'migrate'],
  'gui-texture': ['save'],
  native_texture_save: true,
  native_model_save: true,
  native_lang_save: true,
  plan_save: true,
  plan_meta: true,
  command: true,
  capture_sequence: true,
  reload_assets: true,
  hotswap: true,
  quest: ['save'],
  pack_baseline: ['write'],
  pack_workspace: ['create', 'save', 'add_entries', 'add_candidate', 'remove_entries', 'set_enabled', 'write_lock', 'solve', 'export'],
  transform: ['apply', 'rollback']
}
const BROWSER_LABELS: Record<string, string> = {
  select_member: '浏览器切换了成员工程',
  profile_write: '浏览器保存了本会话游戏设置',
  prepare: '浏览器准备了离线资料',
  build: '浏览器启动了构建',
  run: '浏览器启动了 Minecraft',
  stop: '浏览器停止了任务',
  test: '浏览器启动了游戏测试',
  'takeover.take': '浏览器手动接管了游戏控制',
  'takeover.release': '浏览器交还了 AI 控制',
  bridge_scaffold: '浏览器生成了桥接工程',
  'gui.save': '浏览器应用了界面变更',
  'content.save': '浏览器保存了内容',
  'content.migrate': '浏览器迁移了内容资源',
  'texture.import': '浏览器导入了贴图',
  'texture.save': '浏览器保存了贴图',
  'texture.bind': '浏览器绑定了贴图',
  'recipe.save': '浏览器保存了配方',
  'recipe.migrate': '浏览器迁移了配方',
  'gui-texture.save': '浏览器保存了 GUI 纹理',
  native_texture_save: '浏览器保存了原生贴图',
  native_model_save: '浏览器保存了原生 3D 模型',
  native_lang_save: '浏览器保存了中英语言表',
  plan_save: '浏览器保存了开发规划',
  plan_meta: '浏览器更新了规划审阅状态',
  command: '浏览器执行了游戏命令',
  capture_sequence: '浏览器采集了实机帧序列',
  reload_assets: '浏览器热重载了游戏资源',
  hotswap: '浏览器执行了 JDWP 代码热替换',
  'quest.save': '浏览器保存了任务书修改',
  'pack_baseline.write': '浏览器替换了通用底座',
  'pack_workspace.create': '浏览器创建了整合包',
  'pack_workspace.save': '浏览器保存了整合包清单',
  'pack_workspace.add_entries': '浏览器向整合包加入了条目',
  'pack_workspace.add_candidate': '浏览器向整合包加入了候选',
  'pack_workspace.remove_entries': '浏览器从整合包移除了条目',
  'pack_workspace.set_enabled': '浏览器切换了整合包条目',
  'pack_workspace.write_lock': '浏览器写入了整合包锁文件',
  'pack_workspace.solve': '浏览器求解了整合包',
  'pack_workspace.export': '浏览器导出了整合包',
  'transform.apply': '浏览器应用了改造',
  'transform.rollback': '浏览器回滚了改造'
}

/** Actions in the browser that represent human asset/config edits the AI should know about. */
const FEEDBACK_WORTHY: ReadonlySet<string> = new Set([
  'gui.save', 'content.save', 'texture.save', 'texture.bind', 'recipe.save', 'gui-texture.save',
  'native_texture_save', 'native_model_save', 'native_lang_save', 'plan_save', 'quest.save', 'profile_write'
])

function nestedAction(action: BrowserAction): string | undefined {
  const request = (action as unknown as { request?: unknown }).request
  if (!request || typeof request !== 'object') return undefined
  const value = (request as { action?: unknown }).action
  return typeof value === 'string' ? value : undefined
}

/** Some actions (takeover) carry their sub-action at the top level, not under request. */
function topLevelAction(action: BrowserAction): string | undefined {
  const value = (action as unknown as { action?: unknown }).action
  return typeof value === 'string' ? value : undefined
}

function browserEvent(action: BrowserAction): { kind: string; summary: string; operation: string; feedbackKey: string; targetPath?: string } | undefined {
  const operation = nestedAction(action) ?? topLevelAction(action) ?? action.operation
  const allowed = BROWSER_WRITES[action.operation]
  if (allowed !== true && (!allowed || !allowed.includes(operation))) return undefined
  const feedbackKey = BROWSER_LABELS[`${action.operation}.${operation}`] ? `${action.operation}.${operation}` : action.operation
  const label = BROWSER_LABELS[action.operation] ?? BROWSER_LABELS[`${action.operation}.${operation}`]
  if (!label) return undefined
  const leaf = ((action as unknown as { request?: Record<string, unknown> }).request ?? action) as Record<string, unknown>
  const detail = ['level', 'entryId', 'textureId', 'texturePath', 'modelId', 'recipeId', 'contentId', 'memberId', 'doc', 'command'].map((key) => leaf[key]).find((value) => typeof value === 'string' && value)
  const targetPath = typeof leaf.texturePath === 'string'
    ? leaf.texturePath
    : typeof leaf.modelId === 'string'
      ? leaf.modelId
      : action.operation === 'plan_save'
        ? (leaf.doc === 'agent' ? '.modcrafting/plan.agent.md' : '.modcrafting/plan.md')
        : action.operation === 'native_lang_save'
          ? 'lang/{zh_cn,en_us}.json'
          : typeof detail === 'string' ? detail : undefined
  return { kind: action.operation, operation, feedbackKey, ...(targetPath ? { targetPath } : {}), summary: detail ? `${label} · ${String(detail)}` : label }
}

/** Reuse a stable per-dataRoot 32-byte key so open browser tabs seamlessly reconnect across MCP restarts. */
function loadOrCreateAuthToken(dataRoot: string): string {
  try {
    mkdirSync(dataRoot, { recursive: true })
    const keyFile = path.join(dataRoot, 'workbench-auth.key')
    if (existsSync(keyFile)) {
      const existing = readFileSync(keyFile, 'utf8').trim()
      if (/^[0-9a-f]{64}$/i.test(existing)) return existing
    }
    const generated = randomBytes(32).toString('hex')
    const tmp = `${keyFile}.${process.pid}.tmp`
    writeFileSync(tmp, `${generated}\n`, { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, keyFile)
    return generated
  } catch {
    return randomBytes(32).toString('hex')
  }
}

function writeWorkbenchState(dataRoot: string, payload: { origin: string; port: number; backendId: string; pid: number; startedAt: string }): void {
  try {
    mkdirSync(dataRoot, { recursive: true })
    const file = path.join(dataRoot, 'workbench-state.json')
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, file)
  } catch { /* non-fatal metadata file */ }
}

function clearWorkbenchState(dataRoot: string, backendId: string): void {
  try {
    const file = path.join(dataRoot, 'workbench-state.json')
    if (!existsSync(file)) return
    const current = JSON.parse(readFileSync(file, 'utf8')) as { backendId?: string }
    if (current.backendId === backendId) unlinkSync(file)
  } catch { /* ignore cleanup races */ }
}

function tokenMatches(suppliedRaw: string, expectedToken: string): boolean {
  const supplied = Buffer.from(suppliedRaw)
  const expected = Buffer.from(expectedToken)
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
}

function sameDir(left?: string, right?: string): boolean {
  if (!left || !right) return false
  return path.resolve(left).replaceAll('\\', '/').toLowerCase() === path.resolve(right).replaceAll('\\', '/').toLowerCase()
}

type SseClient = { id: string; sessionId: string; response: ServerResponse }

const MEDIA_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav'
}

function isInsideRoot(root: string, target: string): boolean {
  const rel = path.relative(root, target)
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel)
}

interface MediaShotItem {
  id: string
  label: string
  path: string
  source: string
  mtimeMs: number
  sizeBytes: number
  isSequence?: boolean
  frames?: string[]
  captureMode?: string
  /** Observer witness camera used for this frames sequence (absent on ticks/live captures). */
  view?: 'main' | 'follow' | 'topdown'
  keyFrames?: string[]
  metricsPath?: string
  framesJsonPath?: string
  captureMeta?: { durationMs?: number; frameCount?: number; avgFps?: number; droppedFrames?: number; format?: string; scale?: number }
}

function readSequenceCapture(full: string): Record<string, unknown> | undefined {
  try { return JSON.parse(readFileSync(path.join(full, 'capture.json'), 'utf8')) as Record<string, unknown> } catch { return undefined }
}

function collectMediaShots(dir: string, source: 'docs' | 'runtime', out: MediaShotItem[], max = 80): void {
  if (!existsSync(dir) || out.length >= max) return
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (out.length >= max) return
      const full = path.join(dir, entry.name)
      if (entry.isDirectory() && entry.name.startsWith('seq-')) {
        const sheet = path.join(full, 'contact-sheet.png')
        const frames = readdirSync(full).filter((f) => /^frame-\d+\.(png|jpe?g)$/i.test(f)).sort().map((f) => path.join(full, f))
        const capture = readSequenceCapture(full)
        const captureMode = typeof capture?.mode === 'string' ? capture.mode : undefined
        const keyFrames = Array.isArray(capture?.keyFrames)
          ? (capture.keyFrames as Array<Record<string, unknown>>)
              .map((row) => (typeof row?.file === 'string' ? path.join(full, row.file) : path.join(full, path.basename(String(row?.relativePath ?? '')))))
              .filter((file) => existsSync(file))
          : []
        const metricsPath = existsSync(path.join(full, 'metrics.json')) ? path.join(full, 'metrics.json') : undefined
        const framesJsonPath = existsSync(path.join(full, 'frames.json')) ? path.join(full, 'frames.json') : undefined
        const captureObj = capture?.capture && typeof capture.capture === 'object' ? capture.capture as Record<string, unknown> : undefined
        // capture.json stores `view` at the top level and inside `capture`; older files have neither.
        const rawView = typeof capture?.view === 'string' ? capture.view : typeof captureObj?.view === 'string' ? captureObj.view : undefined
        const view = rawView === 'main' || rawView === 'follow' || rawView === 'topdown' ? rawView : undefined
        const captureMeta = capture ? {
          ...(typeof capture.durationMs === 'number' ? { durationMs: capture.durationMs } : {}),
          ...(typeof capture.frameCount === 'number' ? { frameCount: capture.frameCount } : {}),
          ...(typeof captureObj?.avgFps === 'number' ? { avgFps: captureObj.avgFps } : {}),
          ...(typeof captureObj?.droppedFrames === 'number' ? { droppedFrames: captureObj.droppedFrames } : {}),
          ...(typeof captureObj?.format === 'string' ? { format: captureObj.format } : {}),
          ...(typeof captureObj?.scale === 'number' ? { scale: captureObj.scale } : {})
        } : undefined
        const cover = existsSync(sheet) ? sheet : frames[0]
        if (cover) {
          const st = statSync(cover)
          const modeLabel = captureMode === 'ticks' ? '按 tick' : captureMode === 'frames' ? '全帧' : captureMode === 'live' ? '间隔' : ''
          out.push({
            id: `${source}:${entry.name}`,
            label: `帧序列 ${entry.name} (${frames.length} 帧${modeLabel ? ` · ${modeLabel}` : ''})`,
            path: cover, source, mtimeMs: st.mtimeMs, sizeBytes: st.size, isSequence: true, frames,
            ...(captureMode ? { captureMode } : {}),
            ...(view ? { view } : {}),
            ...(keyFrames.length > 0 ? { keyFrames } : {}),
            ...(metricsPath ? { metricsPath } : {}),
            ...(framesJsonPath ? { framesJsonPath } : {}),
            ...(captureMeta ? { captureMeta } : {})
          })
        }
      } else if (entry.isFile() && /\.(png|jpg|jpeg|webp)$/i.test(entry.name)) {
        const st = statSync(full)
        out.push({ id: `${source}:${entry.name}`, label: entry.name, path: full, source, mtimeMs: st.mtimeMs, sizeBytes: st.size })
      }
    }
  } catch { /* ignore unreadable dirs */ }
}

/** Loopback visual workbench server sharing the MCP FabricRuntime owner. */
/** Gradle home lookups are slow enough to be worth remembering per runtime and project. */
const gradleHomeCache = new WeakMap<object, Map<string, { at: number; home?: string }>>()

export async function startBrowserView(
  runtime: FabricRuntime,
  assets: BrowserAssets,
  port = 0,
  options: { embed?: boolean; bootstrapSession?: boolean; cwd?: string; preferredPorts?: number[]; viewer?: boolean; exactPort?: boolean; viewerIdleMs?: number; updates?: PluginUpdateController; workbenchMode?: 'system' | 'builtin' | 'link'; autoReopenGraceMs?: number; autoReopenCooldownMs?: number; openBrowser?: (url: string) => Promise<void> } = {}
): Promise<BrowserViewHandle> {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('INVALID_BROWSER_PORT')
  const viewer = options.viewer === true
  const exactPort = options.exactPort ?? viewer
  const viewerIdleMs = viewer ? Math.max(1000, options.viewerIdleMs ?? 10 * 60_000) : 0
  const token = loadOrCreateAuthToken(runtime.paths.dataRoot)
  // Embedding only changes who may frame the static page. Host/Origin checks and the
  // 32-byte token still decide who may read or mutate API data.
  const frameAncestors = options.embed ? "frame-ancestors *" : "frame-ancestors 'none'"
  let origin = ''
  const discovery = () => discoveryReaderFor(runtime.paths.dataRoot)
  const sseClients = new Set<SseClient>()
  let sseSeq = 0

  /**
   * Auto-reopen the browser when the user closes the workbench tab.
   *
   * The workbench URL is normally opened only when the agent calls mod_workbench.
   * If the user closes the browser tab (or the OS browser exits), nothing brings
   * it back even though this server keeps running. Watch the session's last SSE
   * client: after a grace period without any tab reconnecting (refreshes and
   * flaky connections land well inside it), open the system browser again.
   * Disabled by MODCRAFTING_WORKBENCH_AUTO_REOPEN=0.
   */
  const autoReopenEnabled = !viewer && process.env.MODCRAFTING_WORKBENCH_AUTO_REOPEN !== '0'
  // `builtin`/`link` hosts present URLs themselves; silently launching a system
  // browser would break that contract, so auto-reopen only applies to `system`.
  const autoReopenAllowed = (options.workbenchMode ?? 'system') === 'system'
  const autoReopenGraceMs = Math.max(0, options.autoReopenGraceMs ?? 90_000)
  const autoReopenCooldownMs = Math.max(0, options.autoReopenCooldownMs ?? 120_000)
  const autoReopenOpen = options.openBrowser ?? launchBrowser
  let autoReopenTimer: ReturnType<typeof setTimeout> | undefined
  let lastAutoReopenAt = 0
  const cancelAutoReopen = () => {
    if (autoReopenTimer) { clearTimeout(autoReopenTimer); autoReopenTimer = undefined }
  }

  let lastAutoReopen: Promise<Record<string, unknown>> | undefined
  const scheduleAutoReopen = (sessionId: string) => {
    if (!autoReopenEnabled || !autoReopenAllowed) return
    cancelAutoReopen()
    autoReopenTimer = setTimeout(() => {
      autoReopenTimer = undefined
      if (sseClients.size > 0) return
      try {
        const session = runtime.readSession(sessionId)
        if (!session || session.status === 'ended') return
        if (Date.now() - lastAutoReopenAt < autoReopenCooldownMs) return
        lastAutoReopenAt = Date.now()
        // Reuse the mod_workbench URL pipeline (token hash + session/view params).
        lastAutoReopen = openWorkbench(`${origin}/#token=${token}`, {
          sessionId,
          backendId: runtime.backendId,
          forceOpen: true,
          ...(session.currentModule ? { view: session.currentModule } : {})
        }, autoReopenOpen) as Promise<Record<string, unknown>>
        lastAutoReopen.catch(() => { /* best-effort: the agent can still re-open via mod_workbench */ })
      } catch { /* session vanished; nothing to reopen */ }
    }, autoReopenGraceMs)
    autoReopenTimer.unref?.()
  }

  const sendSse = (client: SseClient, eventType: string, data: unknown) => {
    try {
      sseSeq += 1
      client.response.write(`id: ${sseSeq}\nevent: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`)
    } catch {
      sseClients.delete(client)
    }
  }

  const broadcastSession = (sessionId: string | undefined, eventType: string, data: unknown): boolean => {
    let delivered = false
    for (const client of sseClients) {
      if (sessionId && client.sessionId !== sessionId) continue
      sendSse(client, eventType, data)
      delivered = true
    }
    return delivered
  }

  /**
   * Plugin update checks and installer-managed updates. Injected by tests; the
   * real service reads the installer home, checks GitHub Releases in the
   * background and spawns the bundle's own CLI to apply an update.
   */
  const updates: PluginUpdateController = options.updates ?? createPluginUpdateService({
    currentVersion: runtime.version,
    dataRoot: runtime.paths.dataRoot,
    entryScript: process.argv[1],
    env: process.env,
    readOnly: viewer,
    onChange: (status) => { broadcastSession(undefined, 'plugin_update', status) }
  })

  /**
   * Which `Host` header may open the workbench.
   *
   * The default is the address the server printed, so a DNS-rebinding attempt
   * (a page on another origin resolving to 127.0.0.1) is refused. `localhost`
   * is the same loopback address under another name, so a local preview that
   * reaches the workbench through `localhost` may be allowed explicitly with
   * `MODCRAFTING_WORKBENCH_ALLOW_LOCALHOST=1`. That switch never widens the
   * boundary past the loopback interface.
   */
  const allowLocalhost = process.env.MODCRAFTING_WORKBENCH_ALLOW_LOCALHOST === '1'
  const localHostAllowed = (host: string | undefined): boolean => {
    if (!host) return false
    const own = origin.slice('http://'.length)
    if (host === own) return true
    if (!allowLocalhost) return false
    const port = own.split(':')[1]
    return host === `localhost:${port}` || host === 'localhost'
  }
  const originAllowed = (value: string | undefined): boolean => {
    if (!value) return true
    if (value === origin) return true
    if (!allowLocalhost) return false
    const port = origin.slice('http://'.length).split(':')[1]
    return value === `http://localhost:${port}` || value === 'http://localhost'
  }

  const lastWatchEventAt = new Map<string, number>()
  const watcher = new ProjectWatcher((change) => {
    const sessions = runtime.listSessions()
    for (const session of sessions) {
      if (session.status === 'ended') continue
      if (!sameDir(session.projectPath, change.root) && !sameDir(session.workspacePath, change.root)) continue
      try { runtime.recordSourceFileEvidence(session.sessionId, change.paths) } catch { /* evidence is best-effort */ }
    }
    for (const client of sseClients) {
      const session = sessions.find((row) => row.sessionId === client.sessionId)
      if (!session) continue
      if (sameDir(session.projectPath, change.root) || sameDir(session.workspacePath, change.root)) {
        sendSse(client, 'fs_changed', {
          scope: change.scope,
          paths: change.paths,
          timestamp: change.timestamp,
          revisions: workspaceRevisions({ workspacePath: session.workspacePath, projectPath: session.projectPath })
        })
        const prevAt = lastWatchEventAt.get(session.sessionId) ?? 0
        if (session.status !== 'ended' && Date.now() - prevAt > 4000 && change.paths.length > 0) {
          lastWatchEventAt.set(session.sessionId, Date.now())
          const preview = change.paths.slice(0, 2).join('、') + (change.paths.length > 2 ? ` 等 ${change.paths.length} 个文件` : '')
          try {
            runtime.recordEvent(session.sessionId, {
              source: 'system',
              kind: `fs.${change.scope}`,
              operation: 'file_changed',
              summary: `检测到文件变动（${change.scope}）· ${preview}`
            })
          } catch { /* ignore */ }
        }
      }
    }
  })

  const ensureWatchingSession = (sessionId: string) => {
    try {
      const session = runtime.readSession(sessionId)
      if (session.projectPath) watcher.watch(session.projectPath)
      if (session.workspacePath && session.workspacePath !== session.projectPath) watcher.watch(session.workspacePath)
    } catch { /* session might not exist yet */ }
  }

  const unsubscribeRuntime = runtime.subscribe((event) => {
    if (event.type === 'session_updated') {
      if (event.session.projectPath) watcher.watch(event.session.projectPath)
      if (event.session.workspacePath) watcher.watch(event.session.workspacePath)
    }
    broadcastSession(event.sessionId, event.type, event)
  })

  const keepalive = setInterval(() => {
    for (const client of sseClients) {
      try { client.response.write(': ping\n\n') } catch { sseClients.delete(client) }
    }
  }, 15_000)
  keepalive.unref()

  let lastActivity = Date.now()
  const server = createServer(async (request, response) => {
    lastActivity = Date.now()
    const json = (status: number, value: unknown) => { response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); response.end(JSON.stringify(value)) }
    response.setHeader('cache-control', 'no-store')
    response.setHeader('x-content-type-options', 'nosniff')
    response.setHeader('referrer-policy', 'no-referrer')
    response.setHeader('content-security-policy', `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self'; ${frameAncestors}; base-uri 'none'; form-action 'self'`)
    const url = new URL(request.url || '/', origin)
    const publicAssets: Record<string, [string, string]> = { '/': ['text/html; charset=utf-8', assets.html], '/view.js': ['text/javascript; charset=utf-8', assets.js], '/view.css': ['text/css; charset=utf-8', assets.css] }
    const isPublicStatic = request.method === 'GET' && Boolean(publicAssets[url.pathname])
    // Host blocks DNS rebinding; Origin and Fetch Metadata block cross-site actions.
    // When `--web-embed` is active, embedded webviews load `/` with `Sec-Fetch-Site: cross-site`;
    // allow that ONLY on the unauthenticated static shell while keeping `/api/*` strictly locked.
    const crossSiteBlocked = request.headers['sec-fetch-site'] === 'cross-site' && !(options.embed && isPublicStatic)
    if (!localHostAllowed(request.headers.host) || !originAllowed(request.headers.origin) || crossSiteBlocked) {
      json(403, { ok: false, code: 'ORIGIN_FORBIDDEN', error: 'Use the local browser URL' }); return
    }    if (isPublicStatic) {
      const [type, contents] = publicAssets[url.pathname]; response.writeHead(200, { 'content-type': type }); response.end(contents); return
    }

    // SSE and media endpoints accept token via Authorization header or query param
    // (native EventSource, <img>, and <audio> tags cannot send custom headers).
    const isSse = request.method === 'GET' && url.pathname === '/api/events'
    const isMedia = request.method === 'GET' && url.pathname === '/api/media'
    const rawToken = (request.headers.authorization || '').replace(/^Bearer /, '') || ((isSse || isMedia) ? (url.searchParams.get('token') || '') : '')
    if (!tokenMatches(rawToken, token)) {
      json(401, { ok: false, code: 'VIEW_AUTH_REQUIRED', error: 'Open the complete URL printed by the server' }); return
    }

    // Seamless reconnect handshake across MCP server restarts: authenticated by persisted token,
    // does NOT require matching the old backendId.
    if (request.method === 'GET' && url.pathname === '/api/bootstrap') {
      try {
        const preferred = url.searchParams.get('sessionId') || ''
        if (viewer) {
          // Offline artifact viewer: never resume a session, acquire a lease, or create one.
          const sessions = runtime.listSessions()
          let recommendedSessionId = ''
          if (preferred && /^[0-9a-f-]{36}$/i.test(preferred) && sessions.some((row) => row.sessionId === preferred)) {
            recommendedSessionId = preferred
          }
          if (!recommendedSessionId) recommendedSessionId = (sessions.find((row) => row.status !== 'ended') ?? sessions[0])?.sessionId || ''
          if (!recommendedSessionId) {
            json(200, { ok: false, code: 'VIEWER_NO_SESSION', error: '没有可以回看的任务记录。' })
            return
          }
          json(200, { ok: true, backendId: runtime.backendId, sessionId: recommendedSessionId, sessions, viewer: true })
          return
        }
        let sessions = runtime.state().sessions ?? []
        let recommendedSessionId = ''
        if (preferred && /^[0-9a-f-]{36}$/i.test(preferred)) {
          const match = sessions.find((row) => row.sessionId === preferred)
          if (match) {
            if (match.status === 'ended') {
              recommendedSessionId = match.sessionId
            } else {
              try {
                runtime.resumeSession(match.sessionId)
                recommendedSessionId = match.sessionId
              } catch { /* another live backend owns this session */ }
            }
          }
        }
        if (!recommendedSessionId) {
          for (const candidate of sessions) {
            if (candidate.status === 'ended') continue
            try {
              runtime.resumeSession(candidate.sessionId)
              recommendedSessionId = candidate.sessionId
              break
            } catch { /* try next active session */ }
          }
          if (!recommendedSessionId) {
            recommendedSessionId = runtime.createSession({ name: '本地工作台' }).sessionId
          }
        }
        sessions = runtime.state(recommendedSessionId).sessions ?? []
        json(200, { ok: true, backendId: runtime.backendId, sessionId: recommendedSessionId, sessions })
      } catch (cause) {
        json(200, { ok: false, code: cause instanceof CoreError ? cause.code : 'BOOTSTRAP_FAILED', error: String(cause) })
      }
      return
    }

    try {
      const suppliedBackend = String(request.headers['x-modcrafting-backend'] || ((isSse || isMedia) ? url.searchParams.get('backendId') || '' : ''))
      if (suppliedBackend !== runtime.backendId) throw new CoreError('BACKEND_MISMATCH', '这个浏览器链接连接的不是原来的任务后端，请从当前任务重新打开工作台。')
      const sessionId = String(request.headers['x-modcrafting-session'] || ((isSse || isMedia) ? url.searchParams.get('sessionId') || '' : ''))
      if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new CoreError('SESSION_REQUIRED', '工作台没有选择任务会话，请从当前任务链接重新打开。')

      if (isMedia) {
        const session = runtime.readSession(sessionId)
        const rawTarget = url.searchParams.get('path') || ''
        if (!rawTarget) { json(400, { ok: false, code: 'INVALID_ARGUMENT', error: '缺少 path 参数' }); return }
        const baseProject = session.projectPath || session.workspacePath || ''
        const resolvedCandidate = path.isAbsolute(rawTarget) ? path.resolve(rawTarget) : (baseProject ? path.resolve(baseProject, rawTarget) : '')
        if (!resolvedCandidate || !existsSync(resolvedCandidate)) { json(404, { ok: false, code: 'NOT_FOUND', error: '媒体文件不存在' }); return }
        const ext = path.extname(resolvedCandidate).toLowerCase()
        const mime = MEDIA_MIME[ext]
        if (!mime) { json(403, { ok: false, code: 'MEDIA_TYPE_FORBIDDEN', error: '不支持的媒体类型' }); return }
        const realFile = await realpath(resolvedCandidate)
        const allowedRoots: string[] = [runtime.paths.reportsRoot]
        if (session.projectPath) allowedRoots.push(session.projectPath)
        if (session.workspacePath) allowedRoots.push(session.workspacePath)
        for (const inst of session.instances) if (inst.gameDirectory) allowedRoots.push(inst.gameDirectory)
        let allowed = false
        for (const root of allowedRoots) {
          if (!existsSync(root)) continue
          try {
            const realRoot = await realpath(root)
            if (isInsideRoot(realRoot, realFile)) { allowed = true; break }
          } catch { /* ignore */ }
        }
        if (!allowed) { json(403, { ok: false, code: 'MEDIA_FORBIDDEN', error: '媒体路径不在当前会话允许的目录范围内' }); return }
        const fileStat = await stat(realFile)
        if (!fileStat.isFile() || fileStat.size > 32 * 1024 * 1024) { json(413, { ok: false, code: 'MEDIA_TOO_LARGE' }); return }
        const bytes = await readFile(realFile)
        const rangeHeader = request.headers.range
        if (rangeHeader && /^bytes=\d+-\d*$/.test(rangeHeader)) {
          const [startStr, endStr] = rangeHeader.slice(6).split('-')
          const start = Math.min(bytes.length - 1, Math.max(0, Number(startStr) || 0))
          const end = endStr ? Math.min(bytes.length - 1, Number(endStr)) : bytes.length - 1
          const chunk = bytes.subarray(start, end + 1)
          response.writeHead(206, {
            'content-type': mime,
            'accept-ranges': 'bytes',
            'content-range': `bytes ${start}-${end}/${bytes.length}`,
            'content-length': String(chunk.length)
          })
          response.end(chunk)
          return
        }
        response.writeHead(200, { 'content-type': mime, 'accept-ranges': 'bytes', 'content-length': String(bytes.length) })
        response.end(bytes)
        return
      }

      if (isSse) {
        runtime.readSession(sessionId)
        ensureWatchingSession(sessionId)
        response.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-store',
          connection: 'keep-alive',
          'x-accel-buffering': 'no'
        })
        const client: SseClient = { id: randomUUID(), sessionId, response }
        sseClients.add(client)
        cancelAutoReopen()
        sendSse(client, 'connected', { ok: true, backendId: runtime.backendId, sessionId, at: new Date().toISOString(), ...(viewer ? { viewer: true } : {}) })
        const dropClient = () => {
          sseClients.delete(client)
          if (!viewer && sseClients.size === 0) scheduleAutoReopen(sessionId)
        }
        request.on('close', dropClient)
        response.on('error', dropClient)
        return
      }

      if (request.method === 'GET' && url.pathname === '/api/plugin-update') {
        json(200, { ...updates.status() })
        return
      }
      if (request.method === 'GET' && url.pathname === '/api/state') {
        const value = viewer ? runtime.readState(sessionId) : runtime.state(sessionId)
        const current = value.sessions?.find((row) => row.sessionId === value.sessionId)
        if (current?.projectPath) watcher.watch(current.projectPath)
        if (current?.workspacePath) watcher.watch(current.workspacePath)
        json(200, { ...value, revisions: workspaceRevisions({ workspacePath: current?.workspacePath, projectPath: current?.projectPath }), ...(viewer ? { viewer: true } : {}) }); return
      }
      if (request.method === 'GET' && url.pathname === '/api/sessions') { json(200, { sessions: viewer ? runtime.listSessions() : runtime.state(sessionId).sessions || [], ...(viewer ? { viewer: true } : {}) }); return }
      if (request.method === 'GET' && url.pathname === '/api/quest-book') {
        const session = runtime.readSession(sessionId)
        const requested = url.searchParams.get('workspace') || session.workspacePath || session.projectPath
        if (!requested) throw new CoreError('WORKSPACE_REQUIRED', '工作台还没有绑定工作区；先在任务书面板顶部选择整合包目录。')
        if (session.workspacePath && path.resolve(session.workspacePath).toLowerCase() !== path.resolve(requested).toLowerCase()) {
          throw new CoreError('WORKSPACE_MISMATCH', '只能读取当前任务会话绑定的任务书；换一个整合包请新建任务会话。')
        }
        json(200, readQuestBook(requested, url.searchParams.get('member') || undefined, url.searchParams.get('locale') || undefined)); return
      }
      if (request.method === 'GET' && url.pathname.startsWith('/api/report/')) {
        const jobId = decodeURIComponent(url.pathname.slice('/api/report/'.length))
        const job = viewer ? runtime.readSession(sessionId).jobs.find((row) => row.id === jobId) : runtime.jobStatus(jobId, sessionId)
        if (!job || !('result' in job) || typeof job.result?.reportPath !== 'string') throw new CoreError('REPORT_UNAVAILABLE', 'This job has no report')
        const root = await realpath(runtime.paths.reportsRoot), file = await realpath(job.result.reportPath)
        const relative = path.relative(root, file)
        if (relative.startsWith('..') || path.isAbsolute(relative) || !(await stat(file)).isFile()) throw new CoreError('REPORT_UNAVAILABLE', 'Report is outside the runtime report directory')
        json(200, JSON.parse(await readFile(file, 'utf8'))); return
      }
      if (request.method === 'POST' && url.pathname === '/api/texture-source') {
        if (viewer) { json(403, { ok: false, code: 'VIEWER_READONLY', error: VIEWER_READONLY_ERROR }); return }
        const type = String(request.headers['content-type'] || '')
        if (!type.startsWith('image/png') && !type.startsWith('application/octet-stream')) { json(415, { ok: false, code: 'PNG_REQUIRED', error: '只接受 PNG 源图' }); return }
        const parts: Buffer[] = []; let length = 0
        for await (const part of request) {
          length += part.length
          if (length > 8 * 1024 * 1024) { json(413, { ok: false, code: 'SOURCE_TOO_LARGE', error: '源图超过 8MB' }); return }
          parts.push(part)
        }
        const bytes = Buffer.concat(parts)
        if (!isPng(bytes)) { json(400, { ok: false, code: 'SOURCE_INVALID', error: '文件不是有效的 PNG' }); return }
        const uploadRoot = path.join(runtime.paths.dataRoot, 'texture-uploads', sessionId)
        await mkdir(uploadRoot, { recursive: true })
        const sourceToken = randomUUID() + '.png'
        await writeFile(path.join(uploadRoot, sourceToken), bytes, { flag: 'wx' })
        json(200, { ok: true, sourceToken, size: bytes.length }); return
      }
      if (request.method !== 'POST' || url.pathname !== '/api/action') { json(404, { ok: false, code: 'NOT_FOUND' }); return }
      if (!request.headers['content-type']?.startsWith('application/json')) { json(415, { ok: false, code: 'JSON_REQUIRED' }); return }
      const parts: Buffer[] = []; let length = 0
      for await (const part of request) {
        length += part.length
        if (length > 4 * 1024 * 1024) { json(413, { ok: false, code: 'REQUEST_TOO_LARGE' }); return }
        parts.push(part)
      }
      const parsed = actionSchema.safeParse(JSON.parse(Buffer.concat(parts).toString('utf8')))
      if (!parsed.success) { json(400, { ok: false, code: 'INVALID_ARGUMENT', error: parsed.error.message }); return }
      const action = parsed.data
      if (viewer && !VIEWER_READONLY_ACTIONS.has(action.operation)) {
        throw new CoreError('VIEWER_READONLY', VIEWER_READONLY_ERROR)
      }
      /**
       * Source pages may inspect only the selected session's bound project or a
       * path inside its workspace (a modpack's member projects). A caller with
       * the local token cannot point source reads at an unrelated directory.
       */
      const isWithin = (root: string, candidate: string): boolean => {
        const relative = path.relative(path.resolve(root), path.resolve(candidate))
        return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
      }
      const sourceProject = (requested?: string): string => {
        const session = runtime.readSession(sessionId)
        const roots = [session.projectPath, session.workspacePath].filter((value): value is string => Boolean(value))
        if (requested) {
          const resolved = resolveProjectPath(requested)
          if (!roots.some((root) => isWithin(root, resolved))) {
            throw new CoreError('SOURCE_PROJECT_FORBIDDEN', '源码之旅只能读取当前会话绑定的工程或它的成员工程。')
          }
          return resolved
        }
        const base = session.projectPath || session.workspacePath
        if (!base) throw new CoreError('SOURCE_PROJECT_REQUIRED', '这个会话还没有绑定工程；导览仍可阅读，源码位置需要打开一个工程后显示。')
        return resolveProjectPath(base)
      }
      const sourceOptionalProject = (requested?: string): string | undefined => {
        if (requested) return sourceProject(requested)
        const session = runtime.readSession(sessionId)
        const base = session.projectPath || session.workspacePath
        return base ? resolveProjectPath(base) : undefined
      }
      const sourceCacheRoot = async (root: string): Promise<string | undefined> => {
        const cache = gradleHomeCache.get(runtime) || new Map<string, { at: number; home?: string }>()
        gradleHomeCache.set(runtime, cache)
        const hit = cache.get(root)
        if (hit && Date.now() - hit.at < 60_000) return hit.home
        let home: string | undefined
        try { home = (await runtime.environmentStatus(root)).storage?.gradleUserHome } catch { home = undefined }
        cache.set(root, { at: Date.now(), home })
        return home
      }
      const compactSourceJob = (job: Record<string, unknown>) => ({
        id: job.id,
        status: job.status,
        startedAt: job.startedAt,
        ...(job.finishedAt ? { finishedAt: job.finishedAt } : {}),
        ...(job.error ? { error: job.error } : {}),
        ...(job.code ? { code: job.code } : {}),
        ...(job.result ? { result: job.result } : {}),
        output: Array.isArray(job.output) ? job.output.slice(-12) : []
      })
      let value: unknown
      switch (action.operation) {
        case 'gui': {
          const project = inspectFabricProject(resolveProjectPath(action.request.projectPath))
          const targetGate = gateFabricProject(project)
          if (!targetGate.ok) throw new CoreError('PROJECT_UNAVAILABLE', targetGate.message)
          runtime.updateSession(sessionId, { projectPath: project.path })
          value = guiWorkspace(runtime.paths, action.request); break
        }
        case 'visuals': {
          const project = inspectFabricProject(resolveProjectPath(action.projectPath))
          const targetGate = gateFabricProject(project)
          if (!targetGate.ok) throw new CoreError('PROJECT_UNAVAILABLE', targetGate.message)
          runtime.updateSession(sessionId, { projectPath: project.path })
          value = await visualAssets(runtime.paths, project.path, action.itemIds, action.textureIds, project.minecraftVersion); break
        }
        case 'content': {
          const project = inspectFabricProject(resolveProjectPath(action.request.projectPath))
          const targetGate = gateFabricProject(project)
          if (!targetGate.ok) throw new CoreError('PROJECT_UNAVAILABLE', targetGate.message)
          runtime.updateSession(sessionId, { projectPath: project.path })
          value = contentWorkspace(runtime.paths, action.request); break
        }
        case 'texture': {
          const project = inspectFabricProject(resolveProjectPath(action.request.projectPath))
          const targetGate = gateFabricProject(project)
          if (!targetGate.ok) throw new CoreError('PROJECT_UNAVAILABLE', targetGate.message)
          runtime.updateSession(sessionId, { projectPath: project.path })
          value = action.request.action === 'bind'
            ? bindTextureToContent(runtime.paths, action.request)
            : textureWorkspace(runtime.paths, action.request, { uploadRoot: path.join(runtime.paths.dataRoot, 'texture-uploads', sessionId) }); break
        }
        case 'recipe': {
          const project = inspectFabricProject(resolveProjectPath(action.request.projectPath))
          const targetGate = gateFabricProject(project)
          if (!targetGate.ok) throw new CoreError('PROJECT_UNAVAILABLE', targetGate.message)
          runtime.updateSession(sessionId, { projectPath: project.path })
          value = recipeWorkspace(runtime.paths, action.request); break
        }
        case 'resume_session': value = { ok: true, session: runtime.resumeSession(action.sessionId) }; break
        case 'select_session': {
          const session = runtime.readSession(action.sessionId)
          value = viewer
            ? { ok: true, session, readOnly: true }
            : { ok: true, session: session.status === 'ended' ? session : runtime.resumeSession(action.sessionId), readOnly: session.status === 'ended' }
          break
        }
        case 'select_member': value = { ok: true, session: runtime.selectMember(sessionId, action.memberId) }; break
        case 'profile_read': {
          if (viewer) {
            const parsedProfile = testProfileSchema.safeParse(runtime.readSession(sessionId).profile)
            value = { ok: true, sessionId, profile: parsedProfile.success ? parsedProfile.data : structuredClone(DEFAULT_TEST_PROFILE) }
          } else value = { ok: true, sessionId, profile: runtime.getTestProfile(sessionId, action.projectPath) }
          break
        }
        case 'profile_write': value = runtime.setTestProfile(sessionId, action.profile, { projectPath: action.projectPath, saveAsProjectDefault: action.saveAsProjectDefault }); break
        case 'template': value = { ok: true, spec: gameTestTemplate(action.featureType as GameFeatureType), schema: gameTestSpecSchema.toJSONSchema() }; break
        case 'project': {
          const root = resolveProjectPath(action.projectPath)
          const isPack = existsSync(path.join(root, 'pack.json')) || existsSync(path.join(root, '.modcrafting', 'workspace.json'))
          const project = inspectFabricProject(root)
          watcher.watch(root)
          if (!viewer) {
            if (isPack) {
              try { runtime.updateSession(sessionId, { workspacePath: root, workspaceKind: 'modpack', ...(project.valid ? { projectPath: project.path } : {}) }) } catch { /* ignore conflict */ }
            } else if (project.valid) {
              try { runtime.updateSession(sessionId, { projectPath: project.path, workspacePath: project.path, workspaceKind: 'mod' }) } catch { /* ignore conflict */ }
            } else if (existsSync(root)) {
              // Bind empty/planning directory so Plan Mode and SSE fs_changed work pre-scaffold
              try {
                const cur = runtime.readSession(sessionId)
                if (!cur.projectPath && !cur.workspacePath) runtime.updateSession(sessionId, { projectPath: root, workspacePath: root })
              } catch { /* ignore */ }
            }
          }
          value = { ok: true, project, workspaceKind: isPack ? 'modpack' : project.valid ? 'mod' : 'empty' }; break
        }
        case 'scan': {
          const root = resolveProjectPath(action.projectPath)
          watcher.watch(root)
          value = { ok: true, index: scanModProject(root) }; break
        }
        case 'native_textures': value = listNativeTextures(resolveProjectPath(action.projectPath)); break
        case 'native_texture_read': value = readNativeTexture(resolveProjectPath(action.projectPath), action.texturePath); break
        case 'native_texture_save': value = saveNativeTexture({ projectPath: resolveProjectPath(action.projectPath), texturePath: action.texturePath, width: action.width, height: action.height, pixelsBase64: action.pixelsBase64, pngBase64: action.pngBase64, expectedRevision: action.expectedRevision }); break
        case 'native_sounds': value = listNativeSounds(resolveProjectPath(action.projectPath)); break
        case 'native_models': value = listNativeModels(resolveProjectPath(action.projectPath)); break
        case 'native_model_read': value = resolveNativeModel(resolveProjectPath(action.projectPath), action.modelId, runtime.paths); break
        case 'native_model_save': value = saveNativeModelJson({ projectPath: resolveProjectPath(action.projectPath), modelId: action.modelId, json: action.json, expectedRevision: action.expectedRevision }); break
        case 'native_blockstate_read': value = readBlockstateJson(resolveProjectPath(action.projectPath), action.name); break
        case 'native_lang_read': value = readNativeLang(resolveProjectPath(action.projectPath)); break
        case 'native_lang_save': value = saveNativeLang({ projectPath: resolveProjectPath(action.projectPath), zh_cn: action.zh_cn, en_us: action.en_us, expectedRevisions: action.expectedRevisions }); break
        case 'reload_assets': value = await runtime.reloadAssets(action.instanceId, sessionId); break
        case 'hotswap':
          value = await runtime.hotswapClient(action.instanceId, sessionId)
          break
        case 'command':
          value = await runtime.command(action.command, action.instanceId, sessionId)
          break
        case 'validate': {
          const root = resolveProjectPath(action.projectPath)
          value = validateFabricProject(root); break
        }
        case 'plan_read': {
          const root = resolveProjectPath(action.projectPath)
          watcher.watch(root)
          value = readPlanWorkspace(root); break
        }
        case 'plan_save': {
          const root = resolveProjectPath(action.projectPath)
          value = savePlanDocument({ rootPath: root, doc: action.doc, content: action.content, expectedRevision: action.expectedRevision, summary: action.summary })
          break
        }
        case 'plan_meta': {
          const root = resolveProjectPath(action.projectPath)
          const { state: planState, createdComment } = updatePlanMeta({
            rootPath: root,
            status: action.status,
            approve: action.approve,
            requestChanges: action.requestChanges,
            toggleMilestoneId: action.toggleMilestoneId,
            addMilestone: action.addMilestone,
            removeMilestoneId: action.removeMilestoneId,
            addComment: action.addComment ? { ...action.addComment, author: 'user' } : undefined,
            resolveCommentId: action.resolveCommentId,
            reopenCommentId: action.reopenCommentId,
            deleteCommentId: action.deleteCommentId
          })
          if (action.approve) {
            try { runtime.addUserFeedback(sessionId, { kind: 'plan_approved', panel: 'plan', targetPath: '.modcrafting/plan.md', summary: '用户已在规划工作台批准当前方案，可以开始按里程碑落地实施。' }) } catch { /* ignore */ }
          } else if (createdComment) {
            const loc = createdComment.sectionTitle ? `【${createdComment.sectionTitle}】` : ''
            try { runtime.addUserFeedback(sessionId, { kind: 'plan_comment', panel: 'plan', targetPath: createdComment.doc === 'agent' ? '.modcrafting/plan.agent.md' : '.modcrafting/plan.md', summary: `规划批注${loc}：${createdComment.body.slice(0, 120)}`, detail: createdComment.body }) } catch { /* ignore */ }
          }
          value = { ...planState, ...(createdComment ? { createdComment } : {}) }
          break
        }
        case 'feedback_list': {
          value = { ok: true, items: runtime.allUserFeedback(sessionId), pendingCount: runtime.pendingUserActions(sessionId).length }
          break
        }
        case 'feedback_add': {
          const item = runtime.addUserFeedback(sessionId, { kind: action.kind, panel: action.panel, targetPath: action.targetPath, summary: action.summary, detail: action.detail })
          value = { ok: true, item, pendingCount: runtime.pendingUserActions(sessionId).length }; break
        }
        case 'feedback_ack': {
          const acked = runtime.acknowledgeUserFeedback(sessionId, action.ids)
          value = { ok: true, acknowledged: acked, pendingCount: runtime.pendingUserActions(sessionId).length }; break
        }
        case 'feedback_delete': {
          const removed = runtime.deleteUserFeedback(sessionId, action.ids)
          value = { ok: true, removed, pendingCount: runtime.pendingUserActions(sessionId).length }; break
        }
        case 'reports_catalog': {
          const session = runtime.readSession(sessionId)
          const projectRoot = action.projectPath ? resolveProjectPath(action.projectPath) : (session.projectPath || session.workspacePath)
          const shots: MediaShotItem[] = []
          if (projectRoot) {
            collectMediaShots(path.join(projectRoot, 'docs', 'screenshots'), 'docs', shots)
            collectMediaShots(path.join(projectRoot, 'screenshots'), 'docs', shots)
          }
          const crashReports: Array<{ id: string; name: string; path: string; mtimeMs: number; sizeBytes: number }> = []
          const seenDirs = new Set<string>()
          for (const inst of session.instances) {
            if (!inst.gameDirectory || seenDirs.has(inst.gameDirectory)) continue
            seenDirs.add(inst.gameDirectory)
            collectMediaShots(path.join(inst.gameDirectory, 'modcrafting-shots'), 'runtime', shots)
            const crashDir = path.join(inst.gameDirectory, 'crash-reports')
            if (existsSync(crashDir)) {
              try {
                for (const entry of readdirSync(crashDir, { withFileTypes: true })) {
                  if (!entry.isFile() || !entry.name.endsWith('.txt')) continue
                  const full = path.join(crashDir, entry.name)
                  const st = statSync(full)
                  crashReports.push({ id: `${inst.instanceId}:${entry.name}`, name: entry.name, path: full, mtimeMs: st.mtimeMs, sizeBytes: st.size })
                }
              } catch { /* ignore */ }
            }
          }
          shots.sort((a, b) => b.mtimeMs - a.mtimeMs)
          crashReports.sort((a, b) => b.mtimeMs - a.mtimeMs)

          const planReports: Array<{ planId: string; name: string; verdict: string; createdAt: string; path: string; stepsCount: number }> = []
          if (existsSync(runtime.paths.reportsRoot)) {
            try {
              for (const entry of readdirSync(runtime.paths.reportsRoot, { withFileTypes: true })) {
                if (!entry.isDirectory() || !entry.name.startsWith('plan-')) continue
                const reportJson = path.join(runtime.paths.reportsRoot, entry.name, 'report.json')
                if (!existsSync(reportJson)) continue
                try {
                  const data = JSON.parse(readFileSync(reportJson, 'utf8')) as { planId?: string; name?: string; verdict?: string; createdAt?: string; steps?: unknown[] }
                  planReports.push({
                    planId: data.planId || entry.name,
                    name: data.name || entry.name,
                    verdict: data.verdict || 'INCONCLUSIVE',
                    createdAt: data.createdAt || '',
                    path: reportJson,
                    stepsCount: Array.isArray(data.steps) ? data.steps.length : 0
                  })
                } catch { /* ignore malformed */ }
              }
            } catch { /* ignore */ }
          }
          planReports.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          value = { ok: true, screenshots: shots.slice(0, 80), crashReports: crashReports.slice(0, 20), planReports: planReports.slice(0, 20) }
          break
        }
        case 'report_file': {
          const session = runtime.readSession(sessionId)
          const target = path.resolve(action.filePath)
          if (!existsSync(target)) throw new CoreError('REPORT_UNAVAILABLE', '指定的报告文件不存在。')
          const realTarget = await realpath(target)
          const allowedRoots = [runtime.paths.reportsRoot, ...session.instances.map((i) => i.gameDirectory).filter(Boolean)]
          let permitted = false
          for (const root of allowedRoots) {
            if (!existsSync(root)) continue
            try { if (isInsideRoot(await realpath(root), realTarget)) { permitted = true; break } } catch { /* ignore */ }
          }
          if (!permitted) throw new CoreError('REPORT_UNAVAILABLE', '报告路径不在允许的会话目录范围内。')
          const rawText = await readFile(realTarget, 'utf8')
          if (realTarget.endsWith('.json')) {
            value = { ok: true, kind: 'json', data: JSON.parse(rawText), path: realTarget }
          } else {
            value = { ok: true, kind: 'text', text: rawText.slice(0, 120_000), path: realTarget }
          }
          break
        }
        case 'environment': value = await runtime.environmentStatus(action.projectPath); break
        case 'prepare': value = await runtime.prepareAssets(undefined, action.projectPath); break
        case 'build': value = runtime.startBuild(action.projectPath, action.task, sessionId); break
        case 'run': value = runtime.runClient(action.projectPath, undefined, sessionId); break
        case 'stop': value = runtime.stopJob(action.jobId, sessionId); break
        case 'runtime': value = await runtime.runtimeStatus(action.instanceId, sessionId); break
        case 'gui-texture': value = guiTextureWorkspace(action.request); break
        case 'quest': {
          runtime.updateSession(sessionId, { workspacePath: action.request.workspacePath })
          value = questWorkspace(action.request.workspacePath, action.request); break
        }
        case 'pack_discover': value = await discoverPack(discovery(), action.request); break
        case 'pack_baseline': value = await packBaseline(discovery(), action.request); break
        case 'pack_workspace': value = await packWorkspaceAction(discovery(), action.request); break
        case 'bridge_scaffold': value = await bridgeScaffold(action.request); break
        case 'transform': value = await transformAction(action.request); break
        case 'builds': {
          const project = inspectFabricProject(resolveProjectPath(action.projectPath))
          if (!project.valid) throw new CoreError('PROJECT_UNAVAILABLE', '回放需要一个有效的 Fabric 工程。')
          if (!viewer) runtime.updateSession(sessionId, { projectPath: project.path })
          const listed = buildWorkspace(runtime.paths, { action: 'list', projectPath: project.path }) as { builds?: Array<{ buildId: string; name?: string; revision?: string; blockCount?: number; size?: [number, number, number] }> }
          const builds = (listed.builds ?? []).filter(build => build.blockCount !== undefined)
          value = { ok: true, builds: builds.map(build => ({ buildId: build.buildId, name: build.name, revision: build.revision, blockCount: build.blockCount, size: build.size })) }
          break
        }
        case 'build_replay': {
          const project = inspectFabricProject(resolveProjectPath(action.projectPath))
          if (!project.valid) throw new CoreError('PROJECT_UNAVAILABLE', '回放需要一个有效的 Fabric 工程。')
          if (!viewer) runtime.updateSession(sessionId, { projectPath: project.path })
          const replay = readBuildForReplay(project.path, action.buildId)
          const color = previewColorResolver(runtime.paths, project.minecraftVersion)
          const textures: Record<number, string> = {}
          replay.palette.forEach((state, index) => {
            if (state.id === 'minecraft:air') return
            const tile = previewBlockTexture(runtime.paths, state, project.minecraftVersion)
            if (tile) {
              try { textures[index] = pngDataUrl(encodePng({ width: tile.width, height: tile.height, data: tile.data })) } catch { /* fall through to colour */ }
            }
          })
          const colors = replay.palette.map(state => color(state))
          value = { ok: true, ...replay, textures, colors, textured: Object.keys(textures).length > 0 }
          break
        }
        case 'snapshot': value = await runtime.snapshot(action.instanceId, undefined, sessionId); break
        case 'test': {
          const mode = action.mode ?? 'live'
          if (mode !== 'headless') await runtime.assertNoManualTakeover(action.instanceId, sessionId)
          value = runtime.startTest(action.spec, action.instanceId, sessionId, { mode, projectPath: action.projectPath })
          break
        }
        case 'takeover': value = await runtime.control(action.action, action.instanceId, sessionId); break
        case 'screenshot': {
          const result = await runtime.screenshot(action.instanceId, sessionId, { hideObserverHud: action.hideObserverHud })
          const base64 = result.data.base64
          value = typeof base64 === 'string' && base64.length <= 16 * 1024 * 1024 && /^[A-Za-z0-9+/=\r\n]+$/.test(base64)
            ? { ok: result.ok, image: `data:image/png;base64,${base64}`, path: result.data.path }
            : { ok: false, code: 'SCREENSHOT_UNAVAILABLE', error: result.error || 'Observer did not return image data' }
          break
        }
        case 'capture_sequence': {
          const seq = await runtime.captureSequence({
            mode: action.mode,
            frames: action.frames,
            intervalMs: action.intervalMs,
            preRoll: action.preRoll,
            triggerCommands: action.triggerCommands,
            tickRate: action.tickRate,
            durationMs: action.durationMs,
            maxFrames: action.maxFrames,
            scale: action.scale,
            format: action.format,
            readback: action.readback,
            view: action.view,
            hideObserverHud: action.hideObserverHud,
            label: action.label
          }, action.instanceId, sessionId)
          const b64 = seq.data.contactSheetBase64
          value = {
            ...seq.data,
            ok: seq.ok,
            ...(typeof b64 === 'string' ? { contactSheetImage: `data:image/png;base64,${b64}` } : {}),
            ...(seq.error ? { error: seq.error } : {})
          }
          break
        }
        case 'source_overview': {
          const root = sourceOptionalProject(action.projectPath)
          const cacheRoot = root ? await sourceCacheRoot(root) : undefined
          value = {
            ok: true,
            journey: runtime.readSourceJourney(sessionId),
            source: sourceStatus(root, { cacheRoot }),
            journeys: SOURCE_JOURNEYS.map((journey) => ({ ...journey, ...sourceJourneySummary(journey) })),
            viewer
          }
          break
        }
        case 'source_station': {
          const guide = readGuideStation(action.journeyId, action.stationId)
          if (!guide) throw new CoreError('STATION_NOT_FOUND', '没有找到这一站导览，请刷新后重试。')
          const base = { journey: guide.journey, station: guide.station, stationIndex: guide.stationIndex }
          const root = sourceOptionalProject(action.projectPath)
          if (!root) {
            value = { ok: true, guide: base, sourceUnavailable: '这个会话还没有绑定工程；故事可以阅读，源码位置暂时无法定位。', sourceUnavailableCode: 'SOURCE_PROJECT_REQUIRED' }
            break
          }
          const cacheRoot = await sourceCacheRoot(root)
          const read = readStationSource(root, action.journeyId, action.stationId, { cacheRoot })
          value = read.ok
            ? { ok: true, guide: base, source: read.value }
            : { ok: true, guide: base, sourceUnavailable: read.message, sourceUnavailableCode: read.code }
          break
        }
        case 'source_read': {
          const root = sourceProject(action.projectPath)
          const cacheRoot = await sourceCacheRoot(root)
          if (action.kind === 'vanilla') {
            if (!action.className) throw new CoreError('INVALID_ARGUMENT', '阅读原版源码需要类名。')
            const read = readVanillaSource(root, {
              className: action.className,
              ...(action.member ? { member: action.member } : {}),
              ...(action.memberKind ? { memberKind: action.memberKind } : {}),
              ...(action.occurrence ? { occurrence: action.occurrence } : {})
            }, { cacheRoot })
            if (!read.ok) throw new CoreError(read.code, read.message)
            value = { ok: true, source: read.value }
          } else {
            if (!action.path) throw new CoreError('INVALID_ARGUMENT', '阅读模组源码需要工程内 Java 文件路径。')
            const read = readModSource(root, action.path, {
              mapping: sourceStatus(root, { cacheRoot }).mapping,
              ...(action.lineStart ? { lineStart: action.lineStart } : {}),
              ...(action.lineEnd ? { lineEnd: action.lineEnd } : {})
            })
            if (!read.ok) throw new CoreError(read.code, read.message)
            value = { ok: true, source: read.value }
          }
          break
        }
        case 'source_search': {
          const root = sourceOptionalProject(action.projectPath)
          const cacheRoot = root ? await sourceCacheRoot(root) : undefined
          value = { ok: true, ...searchSource(root, action.query, { cacheRoot }) }
          break
        }
        case 'source_prepare': {
          const root = sourceProject(action.projectPath)
          value = await runtime.startSourcePrepare(root, sessionId)
          break
        }
        case 'atlas_overview': {
          const root = sourceOptionalProject(action.projectPath)
          const cacheRoot = root ? await sourceCacheRoot(root) : undefined
          const index = await loadSourceAtlas(root, { cacheRoot })
          value = {
            ok: true,
            revision: index.revision,
            status: index.status,
            root: atlasNodeDetail(index, 'root'),
            live: atlasLive(index, runtime.readSourceJourney(sessionId)),
            viewer
          }
          break
        }
        case 'atlas_node': {
          const root = sourceOptionalProject(action.projectPath)
          const cacheRoot = root ? await sourceCacheRoot(root) : undefined
          const index = await loadSourceAtlas(root, { cacheRoot })
          const node = atlasNodeDetail(index, action.nodeId, { ...(action.offset !== undefined ? { offset: action.offset } : {}), ...(action.limit !== undefined ? { limit: action.limit } : {}) })
          if (!node) throw new CoreError('ATLAS_NODE_NOT_FOUND', '图谱里没有这张卡片；它可能属于另一个工程，或索引刚刚更新，请回到顶层重新进入。')
          value = { ok: true, revision: index.revision, node }
          break
        }
        case 'atlas_search': {
          const root = sourceOptionalProject(action.projectPath)
          const cacheRoot = root ? await sourceCacheRoot(root) : undefined
          const index = await loadSourceAtlas(root, { cacheRoot })
          value = { ok: true, revision: index.revision, hits: searchAtlas(index, action.query) }
          break
        }
        case 'atlas_relations': {
          const root = sourceOptionalProject(action.projectPath)
          const cacheRoot = root ? await sourceCacheRoot(root) : undefined
          const index = await loadSourceAtlas(root, { cacheRoot })
          const node = atlasNodeDetail(index, action.nodeId, { limit: 1 })
          if (!node) throw new CoreError('ATLAS_NODE_NOT_FOUND', '图谱里没有这张卡片；它可能属于另一个工程，或索引刚刚更新，请回到顶层重新进入。')
          value = { ok: true, revision: index.revision, node: node.node, relations: node.relations }
          break
        }
        case 'atlas_live': {
          const root = sourceOptionalProject(action.projectPath)
          const cacheRoot = root ? await sourceCacheRoot(root) : undefined
          const index = await loadSourceAtlas(root, { cacheRoot })
          value = { ok: true, revision: index.revision, live: atlasLive(index, runtime.readSourceJourney(sessionId)) }
          break
        }
        case 'source_job': {
          if (viewer) {
            const saved = runtime.readSession(sessionId).jobs.find((job) => job.id === action.jobId)
            value = { ok: true, job: saved ? compactSourceJob(saved as unknown as Record<string, unknown>) : null }
            break
          }
          const job = runtime.jobStatus(action.jobId, sessionId)
          if (!('status' in job)) throw new CoreError('JOB_NOT_FOUND', '找不到这个源码准备作业，可能属于其他会话。')
          value = { ok: true, job: compactSourceJob(job as unknown as Record<string, unknown>) }
          break
        }
        case 'plugin_update_check': {
          value = await updates.check({ manual: true })
          break
        }
        case 'plugin_update_install': {
          value = await updates.install(action.version, action.confirm)
          break
        }
        case 'plugin_update_preferences': {
          value = await updates.setAutoCheck(action.autoCheck)
          break
        }
      }
      const event = browserEvent(action)
      if (event && !viewer) {
        runtime.recordEvent(sessionId, { kind: event.kind, operation: event.operation, summary: event.summary, source: 'browser' })
        // Also queue human-in-the-loop asset/config edits so the AI automatically notices them on its next tool call.
        if (FEEDBACK_WORTHY.has(event.feedbackKey)) {
          try {
            runtime.addUserFeedback(sessionId, {
              kind: event.kind === 'profile_write' ? 'config_changed' : event.kind === 'plan_save' ? 'plan_comment' : 'asset_edited',
              panel: event.kind === 'plan_save' ? 'plan' : event.kind,
              ...(event.targetPath ? { targetPath: event.targetPath } : {}),
              summary: event.summary
            }, { recordFeed: false })
          } catch { /* session might be read-only */ }
        }
      }
      json(200, value)
    } catch (cause) {
      json(cause instanceof SyntaxError ? 400 : 200, { ok: false, code: cause instanceof CoreError ? cause.code : cause instanceof SyntaxError ? 'INVALID_JSON' : 'OPERATION_FAILED', error: String(cause) })
    }
  })
  server.requestTimeout = 180_000
  server.headersTimeout = 15_000

  const listen = (value: number) => new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => reject(err)
    server.once('error', onError)
    server.listen(value, '127.0.0.1', () => { server.removeListener('error', onError); resolve() })
  })
  const candidates: number[] = exactPort
    ? (port > 0 ? [port] : [0])
    : port > 0
      ? [port, ...(options.preferredPorts ?? []), 0]
      : options.preferredPorts && options.preferredPorts.length > 0
        ? [...options.preferredPorts, 0]
        : [0]

  let bound = false
  let lastError: unknown
  for (const candidate of candidates) {
    try {
      await listen(candidate)
      bound = true
      if (port > 0 && candidate !== port) {
        process.stderr.write(`ModCrafting: port ${port} is busy, the workbench switched to port ${(server.address() as { port: number }).port}\n`)
      }
      break
    } catch (cause) {
      lastError = cause
      if ((cause as { code?: string })?.code !== 'EADDRINUSE') throw cause
    }
  }
  if (!bound) {
    clearInterval(keepalive)
    unsubscribeRuntime()
    watcher.close()
    throw lastError ?? Error('WORKBENCH_LISTEN_FAILED')
  }

  const actualPort = (server.address() as { port: number }).port
  origin = `http://127.0.0.1:${actualPort}`
  if (!viewer) writeWorkbenchState(runtime.paths.dataRoot, { origin, port: actualPort, backendId: runtime.backendId, pid: process.pid, startedAt: new Date().toISOString() })
  updates.startAutoCheck()

  let bootstrap = ''
  if (options.bootstrapSession) {
    let bootSessionId = ''
    let bootProject: string | undefined
    const cwd = options.cwd ? path.resolve(options.cwd) : undefined
    if (cwd && existsSync(cwd)) {
      const existingId = runtime.sessionIdForPath(cwd)
      if (existingId) {
        try {
          const resumed = runtime.resumeSession(existingId)
          bootSessionId = resumed.sessionId
          bootProject = resumed.projectPath || resumed.workspacePath || cwd
        } catch { /* another backend owns it */ }
      }
      if (!bootSessionId) {
        const isPack = existsSync(path.join(cwd, 'pack.json')) || existsSync(path.join(cwd, '.modcrafting', 'workspace.json'))
        const inspected = inspectFabricProject(cwd)
        const hasPlan = existsSync(path.join(cwd, '.modcrafting', 'plan.md'))
        if (isPack || inspected.valid || hasPlan) {
          const label = inspected.modId || path.basename(cwd) || '本地工作台'
          const created = runtime.createSession({ name: label, projectPath: cwd, workspacePath: cwd, workspaceKind: isPack ? 'modpack' : 'mod' })
          bootSessionId = created.sessionId
          bootProject = cwd
        }
      }
    }
    if (!bootSessionId) {
      bootSessionId = runtime.createSession({ name: '本地工作台' }).sessionId
    }
    bootstrap = `&sessionId=${bootSessionId}&backendId=${runtime.backendId}${bootProject ? `&project=${encodeURIComponent(bootProject)}` : ''}`
  }
  let closing: Promise<void> | undefined
  let markClosed!: () => void
  const closed = new Promise<void>((resolve) => { markClosed = resolve })
  const close = () => closing ??= new Promise<void>((resolve, reject) => {
    clearInterval(keepalive)
    if (idleTimer) clearInterval(idleTimer)
    cancelAutoReopen()
    updates.dispose()
    unsubscribeRuntime()
    watcher.close()
    for (const client of sseClients) {
      try { client.response.end() } catch { /* ignore */ }
    }
    sseClients.clear()
    if (!viewer) clearWorkbenchState(runtime.paths.dataRoot, runtime.backendId)
    server.close((error) => { markClosed(); error ? reject(error) : resolve() })
    server.closeIdleConnections()
    server.closeAllConnections?.()
  })
  // The offline viewer is an on-demand process; exit once nobody has watched for a while.
  let idleTimer: ReturnType<typeof setInterval> | undefined
  if (viewer) {
    idleTimer = setInterval(() => {
      if (sseClients.size === 0 && Date.now() - lastActivity >= viewerIdleMs) void close()
    }, Math.min(30_000, Math.max(250, Math.floor(viewerIdleMs / 2))))
    idleTimer.unref()
  }
  return {
    url: `${origin}/#token=${token}${bootstrap}`,
    origin,
    port: actualPort,
    hasActiveClient: (sessionId?: string) => {
      if (!sessionId) return sseClients.size > 0
      for (const client of sseClients) if (client.sessionId === sessionId) return true
      return false
    },
    notifyNavigate: (sessionId: string, view: string, targetProjectPath?: string) => {
      if (targetProjectPath) watcher.watch(targetProjectPath)
      return broadcastSession(sessionId, 'navigate', { view, ...(targetProjectPath ? { projectPath: targetProjectPath } : {}), at: new Date().toISOString() })
    },
    close,
    closed,
    autoReopenForTesting: async () => {
      while (autoReopenTimer) await new Promise<void>((resolve) => setTimeout(resolve, 10))
      await (lastAutoReopen ?? Promise.resolve())
      return lastAutoReopen ?? {}
    }
  }
}
