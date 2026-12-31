import { z } from 'zod'
import {
  recipeRequestSchema, contentRequestSchema, textureRequestSchema, guiTextureRequestSchema,
  questRequestSchema, packDiscoverRequestSchema, packBaselineRequestSchema,
  packActionRequestSchema, bridgeScaffoldRequestSchema, transformActionRequestSchema
} from '../../../packages/modcrafting-core/src/index.ts'
import { guiRequestSchema } from '../../../packages/modcrafting-core/src/gui-workspace.ts'
import { gameTestSpecSchema, testProfileSchema } from '../../../packages/modcrafting-core/src/domain.ts'

const projectPath = z.string().min(1)
const instanceId = z.string().min(1)
const feedbackKindSchema = z.enum(['asset_edited', 'plan_approved', 'plan_comment', 'issue_pin', 'config_changed'])

export const actionSchema = z.discriminatedUnion('operation', [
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
  /** Chronological process reel (过程回放) for the current session. */
  z.object({ operation: z.literal('film_read') }).strict(),
  /** Host hook: record the real user prompt verbatim as a reel scene. */
  z.object({ operation: z.literal('user_prompt'), prompt: z.string().min(1).max(8000) }).strict(),
  /** Saved revision history for one project texture (creation playback). */
  z.object({ operation: z.literal('native_texture_history'), projectPath, texturePath: z.string().min(1) }).strict(),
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
  /** Historical focus for the film stage: resolve a source target onto the real atlas cards without changing the live journey. */
  z.object({
    operation: z.literal('atlas_focus'),
    projectPath: projectPath.optional(),
    target: z.object({
      kind: z.enum(['vanilla', 'mod', 'concept']),
      className: z.string().max(300).optional(),
      path: z.string().max(400).optional(),
      member: z.string().max(160).optional(),
      memberKind: z.enum(['method', 'constructor']).optional(),
      occurrence: z.number().int().min(1).max(50).optional(),
      lineStart: z.number().int().min(1).optional(),
      lineEnd: z.number().int().min(1).optional(),
      journeyId: z.string().max(80).optional(),
      stationId: z.string().max(80).optional(),
      label: z.string().max(160).optional(),
      mapping: z.enum(['mojmap', 'yarn', 'unknown']).optional()
    }).strict().optional(),
    reason: z.string().max(400).optional(),
    change: z.object({
      title: z.string().min(1).max(160),
      current: z.string().min(1).max(600),
      desired: z.string().min(1).max(600),
      status: z.enum(['planned', 'editing', 'verifying', 'done', 'blocked']).optional(),
      modFiles: z.array(z.string().max(300)).max(20).optional()
    }).strict().optional()
  }).strict(),
  /** Process-reel source scene tour: resolve the real card path and prefetched node details for a history target. */
  z.object({
    operation: z.literal('atlas_tour'),
    projectPath: projectPath.optional(),
    target: z.object({
      kind: z.enum(['vanilla', 'mod', 'concept']),
      className: z.string().max(300).optional(),
      path: z.string().max(400).optional(),
      member: z.string().max(160).optional(),
      memberKind: z.enum(['method', 'constructor']).optional(),
      occurrence: z.number().int().min(1).max(50).optional(),
      lineStart: z.number().int().min(1).optional(),
      lineEnd: z.number().int().min(1).optional(),
      journeyId: z.string().max(80).optional(),
      stationId: z.string().max(80).optional(),
      label: z.string().max(160).optional(),
      mapping: z.enum(['mojmap', 'yarn', 'unknown']).optional()
    }).strict().optional(),
    reason: z.string().max(400).optional(),
    change: z.object({
      id: z.string().max(120).optional(),
      title: z.string().min(1).max(160),
      current: z.string().min(1).max(600),
      desired: z.string().min(1).max(600),
      status: z.enum(['planned', 'editing', 'verifying', 'done', 'blocked']).optional(),
      modFiles: z.array(z.string().max(300)).max(20).optional()
    }).strict().optional(),
    modFiles: z.array(z.string().max(300)).max(20).optional(),
    /** All source scenes of the session film so the journey planner can build one continuous, non-repeating route. */
    journeyScenes: z.array(z.object({
      id: z.string().min(1).max(120),
      title: z.string().max(300).optional(),
      durationMs: z.number().min(200).max(60000).optional(),
      data: z.record(z.string(), z.unknown()).optional()
    }).strict()).max(80).optional()
  }).strict(),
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

/**
 * Actions the read-only offline viewer may answer from persisted session data.
 * Everything else is rejected with VIEWER_READONLY so an offline viewer never
 * mutates project files, starts jobs, or records collaboration events.
 */
export const VIEWER_READONLY_ACTIONS = new Set<string>([
  'select_session', 'profile_read', 'template', 'project', 'scan', 'validate', 'plan_read',
  'native_textures', 'native_texture_read', 'native_sounds', 'native_models', 'native_model_read',
  'native_blockstate_read', 'native_lang_read', 'feedback_list', 'reports_catalog', 'report_file',
  'environment', 'builds', 'build_replay', 'film_read', 'native_texture_history',
  'source_overview', 'source_station', 'source_read', 'source_search', 'source_job',
  'atlas_overview', 'atlas_node', 'atlas_search', 'atlas_relations', 'atlas_live', 'atlas_focus', 'atlas_tour'
])

export const VIEWER_READONLY_ERROR = '实时工作台已结束，当前为离线回看模式，只能查看运行产物。'

/**
 * The browser writes are the half of the collaboration feed the Agent cannot
 * infer from files alone (it may not be active when the user clicks). Only
 * successful, mutating actions are recorded; reads and navigation stay silent.
 */
export const BROWSER_WRITES: Record<string, readonly string[] | true> = {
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

export const BROWSER_LABELS: Record<string, string> = {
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
export const FEEDBACK_WORTHY: ReadonlySet<string> = new Set([
  'gui.save', 'content.save', 'texture.save', 'texture.bind', 'recipe.save', 'gui-texture.save',
  'native_texture_save', 'native_model_save', 'native_lang_save', 'plan_save', 'quest.save', 'profile_write'
])

function nestedAction(action: BrowserAction): string | undefined {
  const request = (action as unknown as { request?: unknown }).request
  if (!request || typeof request !== 'object') return undefined
  const value = (request as { action?: unknown }).action
  return typeof value === 'string' ? value : undefined
}

function topLevelAction(action: BrowserAction): string | undefined {
  const value = (action as unknown as { action?: unknown }).action
  return typeof value === 'string' ? value : undefined
}

export function isMutatingBrowserAction(action: BrowserAction): boolean {
  const operation = nestedAction(action) ?? topLevelAction(action) ?? action.operation
  const allowed = BROWSER_WRITES[action.operation]
  if (allowed === true) return true
  return Array.isArray(allowed) && allowed.includes(operation)
}

export function browserEvent(action: BrowserAction): { kind: string; summary: string; operation: string; feedbackKey: string; targetPath?: string } | undefined {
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
