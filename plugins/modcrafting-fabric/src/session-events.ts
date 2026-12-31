import type { SessionEventSource } from '../../../packages/modcrafting-core/src/contracts.ts'

type EventTarget = {
  sessionIdForPath(target?: string): string | undefined
  recordEvent(sessionId: string, input: { source: SessionEventSource; kind: string; summary: string; operation?: string }): unknown
  recordFilmToolCall?(sessionId: string, name: string, action: string | undefined, request: Record<string, unknown>, structured: Record<string, unknown> | undefined): void
}

/**
 * Agent half of the collaboration feed. The MCP handler wrapper records only
 * successful, mutating calls; authoring tools carry a path instead of a
 * sessionId, so the runtime maps that path back to the active task session.
 */
const AGENT_WRITES: Record<string, readonly string[] | true> = {
  // Consolidated v1.0 tools
  mod_session: ['create', 'update', 'end', 'ack_feedback'],
  mod_plan: ['write', 'set_status', 'toggle_milestone', 'add_milestone', 'add_comment', 'resolve_comment'],
  mod_environment: ['toolchain_write', 'toolchain_clear', 'storage_write', 'storage_migrate', 'storage_clean', 'prepare_assets'],
  mod_project: ['scaffold'],
  mod_source: ['change', 'prepare'],
  mod_build: ['start', 'stop'],
  mod_texture: ['save', 'import', 'synthesize'],
  mod_model: ['save_model'],
  mod_data: ['recipe_save', 'recipe_migrate', 'lang_save'],
  mc_client: ['run', 'stop', 'profile_write', 'reload_assets', 'hotswap'],
  mc_control: ['takeover_take', 'takeover_release', 'command', 'input'],
  mc_test: ['start', 'batch'],
  mod_enhance: ['save', 'stage', 'feedback'],
  modpack_workspace: ['create', 'save', 'add_entries', 'add_candidate', 'remove_entries', 'set_enabled', 'write_lock', 'solve', 'export', 'write'],
  modpack_quest: ['save'],
  modpack_transform: ['bridge', 'apply', 'rollback'],
  mc_build_workspace: ['generate', 'save'],
  mc_build_studio: ['open', 'commit', 'apply', 'undo', 'clear'],
  // Legacy tools
  modcrafting_session: ['create', 'update', 'end', 'ack_feedback'],
  modcrafting_test_profile: ['write'],
  fabric_project_scaffold: true,
  modcrafting_prepare_assets: true,
  modcrafting_toolchain: ['write', 'clear', 'storage-write', 'migrate', 'clean'],
  fabric_gui_workspace: ['save'],
  fabric_content_workspace: ['save', 'migrate'],
  fabric_voxel_workspace: ['save'],
  fabric_build_workspace: ['generate', 'save'],
  fabric_texture_workspace: ['import', 'save', 'bind'],
  fabric_gui_texture_workspace: ['save'],
  fabric_recipe_workspace: ['save', 'migrate'],
  modcrafting_quest_workspace: ['save'],
  modcrafting_pack_baseline: ['write'],
  modcrafting_pack_workspace: ['create', 'save', 'add_entries', 'add_candidate', 'remove_entries', 'set_enabled', 'write_lock', 'solve', 'export'],
  modcrafting_bridge_scaffold: true,
  modcrafting_transform: ['apply', 'rollback'],
  fabric_build_start: true,
  minecraft_run_client: true,
  minecraft_stop_client: true,
  minecraft_test_start: true,
  minecraft_test_batch: true,
  minecraft_reload_assets: true,
  minecraft_build_studio: ['open', 'commit', 'apply', 'undo', 'clear'],
  minecraft_control: ['take', 'release']
}
const AGENT_LABELS: Record<string, string> = {
  mod_session: 'Agent 更新了任务会话',
  mod_plan: 'Agent 更新了开发规划',
  mod_environment: 'Agent 更新了环境/工具链',
  mod_project: 'Agent 创建了 Code-First 模组工程',
  mod_source: 'Agent 更新了源码之旅/准备任务',
  mod_build: 'Agent 操作了工程构建',
  mod_texture: 'Agent 更新了原生贴图',
  mod_model: 'Agent 保存了 3D 模型',
  mod_data: 'Agent 更新了配方/语言数据',
  mc_client: 'Agent 操作了 Minecraft 客户端',
  mc_control: 'Agent 控制了游戏状态',
  mc_test: 'Agent 启动了游戏测试',
  mod_enhance: 'Agent 更新了模组增强方案',
  modpack_workspace: 'Agent 更新了整合包',
  modpack_quest: 'Agent 更新了任务书',
  modpack_transform: 'Agent 执行了桥接/改造',
  mc_build_workspace: 'Agent 更新了离线建筑方案',
  mc_build_studio: 'Agent 操作了游戏内建筑工作室',
  modcrafting_session: 'Agent 更新了任务会话',
  modcrafting_test_profile: 'Agent 保存了游戏设置',
  fabric_project_scaffold: 'Agent 创建了模组工程脚手架',
  modcrafting_prepare_assets: 'Agent 准备了离线知识资产',
  modcrafting_toolchain: 'Agent 更新了工具链/缓存配置',
  fabric_gui_workspace: 'Agent 应用了界面变更',
  fabric_content_workspace: 'Agent 保存了内容',
  fabric_voxel_workspace: 'Agent 保存了模型',
  fabric_build_workspace: 'Agent 更新了离线建筑方案',
  fabric_texture_workspace: 'Agent 更新了贴图',
  fabric_gui_texture_workspace: 'Agent 保存了 GUI 纹理',
  fabric_recipe_workspace: 'Agent 保存了配方',
  modcrafting_quest_workspace: 'Agent 保存了任务书修改',
  modcrafting_pack_baseline: 'Agent 替换了通用底座',
  modcrafting_pack_workspace: 'Agent 更新了整合包',
  modcrafting_bridge_scaffold: 'Agent 生成了桥接工程',
  modcrafting_transform: 'Agent 执行了改造',
  fabric_build_start: 'Agent 启动了构建',
  minecraft_run_client: 'Agent 启动了 Minecraft',
  minecraft_stop_client: 'Agent 停止了游戏',
  minecraft_test_start: 'Agent 启动了游戏测试',
  minecraft_test_batch: 'Agent 启动了批量游戏测试',
  minecraft_reload_assets: 'Agent 重载了游戏资源',
  minecraft_build_studio: 'Agent 操作了游戏内建筑工作室',
  minecraft_control: 'Agent 切换了游戏控制权'
}

function agentAction(request: unknown): string | undefined {
  if (!request || typeof request !== 'object') return undefined
  const record = request as Record<string, unknown>
  if (typeof record.action === 'string') return record.action
  const nested = record.request
  if (nested && typeof nested === 'object' && typeof (nested as { action?: unknown }).action === 'string') return (nested as { action: string }).action
  if (record.mode === 'bridge') return 'bridge'
  return undefined
}

export function recordAgentEvent(
  runtime: EventTarget,
  name: string,
  request: unknown,
  response: { isError?: boolean; structuredContent?: unknown }
): void {
  if (response.isError) return
  const action = agentAction(request)
  const record = (request && typeof request === 'object' ? request : {}) as Record<string, unknown>
  const nested = record.request && typeof record.request === 'object' ? record.request as Record<string, unknown> : undefined
  let sessionId = typeof record.sessionId === 'string' ? record.sessionId : undefined
  if (!sessionId) {
    const structured = response.structuredContent && typeof response.structuredContent === 'object'
      ? response.structuredContent as { session?: { sessionId?: unknown } }
      : undefined
    if (typeof structured?.session?.sessionId === 'string') sessionId = structured.session.sessionId
  }
  if (!sessionId) {
    for (const candidate of [record.projectPath, record.workspacePath, nested?.projectPath, nested?.workspacePath]) {
      if (typeof candidate !== 'string' || !candidate) continue
      sessionId = runtime.sessionIdForPath(candidate)
      if (sessionId) break
    }
  }
  if (!sessionId) return
  // Process reel sees every successful tool call (reads included, e.g. report inspection),
  // while the collaboration feed below stays write-only.
  try {
    const structured = response.structuredContent && typeof response.structuredContent === 'object'
      ? response.structuredContent as Record<string, unknown>
      : undefined
    runtime.recordFilmToolCall?.(sessionId, name, action, record, structured)
  } catch {
    // Process-reel recording is best-effort and must never fail the tool call.
  }
  const allowed = AGENT_WRITES[name]
  if (!allowed) return
  if (allowed !== true && (!action || !allowed.includes(action))) return
  const object = record.value && typeof record.value === 'object' ? record.value as Record<string, unknown> : undefined
  const details = [...['level', 'entryId', 'textureId', 'texturePath', 'modelId', 'recipeId', 'contentId', 'memberId', 'activeMemberId', 'doc', 'status'].map((key) => record[key] ?? nested?.[key]), object?.id]
    .filter((value) => typeof value === 'string' && value)
    .slice(0, 2)
  const label = AGENT_LABELS[name] ?? `Agent 调用了 ${name}`
  const summary = details.length ? `${label} · ${details.join(' · ')}` : label
  try {
    runtime.recordEvent(sessionId, { source: 'agent', kind: name, operation: action ?? name, summary })
  } catch {
    // The tool call already succeeded; a feed write must never turn it into a failure.
  }
}
