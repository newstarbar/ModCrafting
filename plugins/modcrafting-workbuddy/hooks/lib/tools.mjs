/** Tool classification used by pre-tool-use.mjs. Keep in sync with the registered tool list. */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** Tools that require an explicit task session. Missing ids are filled from current-session.json. */
export const NEEDS_SESSION = new Set([
  // Consolidated v1.0 surface
  'mod_build', 'mc_client', 'mc_control', 'mc_observe', 'mc_test', 'mc_build_studio',
  // Legacy compatibility surface
  'modcrafting_test_profile',
  'fabric_build_start', 'fabric_job_status', 'minecraft_log_read', 'fabric_job_stop',
  'minecraft_run_client', 'minecraft_runtime_status', 'minecraft_stop_client', 'minecraft_snapshot',
  'minecraft_entity_query', 'minecraft_widgets', 'minecraft_entity_nbt', 'minecraft_screenshot',
  'minecraft_command', 'minecraft_input', 'minecraft_test_start', 'minecraft_test_status', 'minecraft_test_batch', 'minecraft_build_studio',
  'minecraft_control', 'minecraft_reload_assets'
])

/**
 * Action-aware risk rules for consolidated v1.0 tools so read-only sub-actions
 * (status, template, read, takeover_status) never trigger spurious permission prompts.
 */
export const CONSOLIDATED_HIGH_RISK = {
  mod_project: {
    scaffold: '将在目标目录写入新的 Gradle 工程与 Wrapper。'
  },
  mod_environment: {
    prepare_assets: '将联网下载 Minecraft / Fabric 知识资料到工程或数据目录。',
    storage_migrate: '将迁移本地 Gradle 缓存目录并更新存储配置。',
    storage_clean: '将清理本地 Gradle 缓存文件。'
  },
  mod_build: {
    stop: '将立即终止本次构建任务；已生成的文件会保留，但结果可能不完整。'
  },
  mc_client: {
    run: '将启动 Minecraft 客户端（独立游戏目录），首次启动可能下载依赖。',
    stop: '将关闭本任务的 Minecraft 客户端；未保存的游戏内状态会丢失。'
  },
  mc_control: {
    command: '将向当前游戏世界执行原版命令，可能改变或破坏方块与实体。',
    input: '将向当前游戏窗口发送键鼠或界面输入。'
  },
  mc_test: {
    start: '将在测试世界预留区域执行测试动作并清理方块；请确认目标世界正确。',
    batch: '将连续执行多个游戏测试用例，并在测试世界预留区域放置、清理方块；请确认目标世界正确。'
  },
  mc_build_studio: {
    open: '将在游戏内虚空建筑工位打开结构。',
    apply: '将在目标世界中放置建筑结构，并可能把你传送过去。',
    clear: '将清空虚空建筑工位中的方块。'
  }
}

/**
 * Unconditional tool-level risk rules (consolidated mode-based tools + legacy compatibility tools).
 * The reason string is shown in the host permission dialog, so it must explain what will happen.
 */
export const HIGH_RISK = {
  modpack_transform: '将对整合包条目生成桥接或 L1-L4 改造产物，请确认目标与许可证合规。',
  fabric_job_stop: '将立即终止本次构建或测试任务；已生成的文件和报告会保留，但结果可能不完整。',
  minecraft_stop_client: '将关闭本任务的 Minecraft 客户端；未保存的游戏内状态会丢失。',
  minecraft_test_start: '将在测试世界的预留区域执行动作并清理方块；请确认目标世界正确。',
  minecraft_test_batch: '将连续执行多个游戏测试用例，并在测试世界预留区域放置、清理方块；请确认目标世界正确。',
  minecraft_command: '将向当前游戏世界执行原版命令，可能改变或破坏方块与实体。',
  minecraft_build_studio: '将在测试世界中放置或清除建筑结构，并可能把你传送过去。',
  fabric_project_scaffold: '将在目标空目录写入新的 Gradle 工程与 Wrapper。',
  modcrafting_prepare_assets: '将联网下载 Minecraft / Fabric 知识资料到工程或数据目录。',
  minecraft_run_client: '将启动 Minecraft 客户端（独立游戏目录），首次启动可能下载依赖。',
  modcrafting_transform: '将对整合包条目执行改造，请确认目标与许可证合规。'
}

export function highRiskReason(name, input) {
  const byAction = CONSOLIDATED_HIGH_RISK[name]
  if (byAction) {
    const action = typeof input?.action === 'string' ? input.action : ''
    return byAction[action]
  }
  return HIGH_RISK[name]
}

export const isUuid = (value) => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)

const statePath = (root) => path.join(root, 'workbuddy', 'current-session.json')

export function readState(root) {
  try {
    const value = JSON.parse(readFileSync(statePath(root), 'utf8'))
    if (!isUuid(value?.sessionId)) return undefined
    return value
  } catch { return undefined }
}

/** Atomic, 0600. A failed write is not fatal: the hook simply has no cached session next time. */
export function writeState(root, value) {
  try {
    const file = statePath(root)
    mkdirSync(path.dirname(file), { recursive: true })
    const temporary = `${file}.${process.pid}.tmp`
    writeFileSync(temporary, JSON.stringify(value, null, 2), { mode: 0o600 })
    renameSync(temporary, file)
  } catch { /* advisory cache only */ }
}

/** The cached session is only usable while its record still exists and is not ended. */
export function usableSession(root, sessionId) {
  if (!isUuid(sessionId)) return false
  try {
    const record = JSON.parse(readFileSync(path.join(root, 'sessions', `${sessionId}.json`), 'utf8'))
    return record?.schemaVersion === 1 && record.status === 'active'
  } catch { return false }
}
