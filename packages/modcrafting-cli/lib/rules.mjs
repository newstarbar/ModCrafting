/** Managed rules/context files. Only the sentinel block is owned; everything else is preserved. */
import fs from 'node:fs'
import path from 'node:path'
import { CliError, EXIT } from './args.mjs'
import { capabilitiesOf, statusOf } from './host-capabilities.mjs'
import { assertWritablePath, atomicWrite, backupFile, detectEol, ensureDir, exists, readText, sha256 } from './fsx.mjs'
import { backupsDir } from './paths.mjs'

export const RULES_BEGIN = '<!-- modcrafting:begin -->'
export const RULES_END = '<!-- modcrafting:end -->'

export const RULES_BODY = `# ModCrafting Fabric

当用户要求制作、修改、构建或验证 Minecraft Fabric 1.21.4 模组时：

- 先读取 ModCrafting 的 \`modcrafting-start\` 技能，按其中的沟通与 session 约定执行。
- MCP 工具由 \`modcrafting-fabric\` 服务提供；构建、游戏准备与测试以真实工具结果为准。
- 不把截图、桥接成功或构建成功当作玩法验收；报告需区分通过、失败与暂时无法验证。
- 详细技能：\`fabric-mod-development\`、\`fabric-game-validation\`。`

export function renderRulesBlock(body = RULES_BODY, eol = '\n') {
  const normalized = body.replace(/\r\n/g, '\n').trimEnd()
  return `${RULES_BEGIN}${eol}${normalized}${eol}${RULES_END}`
}

export function extractRulesBlock(text) {
  const normalized = text.replace(/\r\n/g, '\n')
  const begin = normalized.indexOf(RULES_BEGIN)
  const end = normalized.indexOf(RULES_END)
  if (begin === -1 && end === -1) return undefined
  if (begin === -1 || end === -1 || end < begin) {
    throw Object.assign(new CliError('共享规则文件里的 modcrafting 托管块不完整；请先修复或删除该块。', { code: 'CONFIG_CONFLICT', exitCode: EXIT.CONFIG }), { code: 'CONFIG_CONFLICT' })
  }
  return normalized.slice(begin, end + RULES_END.length)
}

export function upsertRulesBlock(text, body = RULES_BODY, eol = '\n') {
  const normalized = text.replace(/\r\n/g, '\n')
  const begin = normalized.indexOf(RULES_BEGIN)
  const end = normalized.indexOf(RULES_END)
  if (begin === -1 && end === -1) {
    const base = normalized.trimEnd()
    return `${base}${base ? '\n\n' : ''}${renderRulesBlock(body, '\n')}\n`.replace(/\n/g, eol)
  }
  extractRulesBlock(normalized)
  const before = normalized.slice(0, begin)
  const after = normalized.slice(end + RULES_END.length)
  return `${before}${renderRulesBlock(body, '\n')}${after}`.replace(/\n/g, eol)
}

export function removeRulesBlock(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const normalized = text.replace(/\r\n/g, '\n')
  const begin = normalized.indexOf(RULES_BEGIN)
  const end = normalized.indexOf(RULES_END)
  if (begin === -1 && end === -1) return { changed: false, text }
  extractRulesBlock(normalized)
  const before = normalized.slice(0, begin).replace(/\s+$/, '')
  const after = normalized.slice(end + RULES_END.length).replace(/^\s+/, '')
  const joined = [before, after].filter(Boolean).join('\n\n')
  const output = joined ? `${joined}\n` : ''
  return { changed: true, text: output.replace(/\n/g, eol) }
}

function descriptors(host, options) {
  const capability = capabilitiesOf(host).rules
  if (!capability) return []
  const scope = options.flags.has('project') ? 'project' : 'global'
  return (capability[scope] ?? []).map((entry) => ({ ...entry, scope }))
}

function skipReason(host, file, scope) {
  const parent = path.dirname(file)
  if (exists(parent)) return undefined
  if (scope === 'project') return undefined
  if (statusOf(host) === 'verified' && exists(path.dirname(parent))) return undefined
  return `目录不存在：${parent}`
}

export function installRules(host, ctx, options) {
  const dryRun = options.flags.has('dry-run')
  const records = []
  for (const entry of descriptors(host, options)) {
    const file = typeof entry.file === 'function' ? entry.file(ctx) : entry.file
    const reason = skipReason(host, file, entry.scope)
    if (reason) {
      records.push({ file, scope: entry.scope, block: Boolean(entry.block), action: 'skipped', reason })
      continue
    }
    // A shared file is never created, not even its parent directory; only dedicated files may be.
    if (entry.block && !exists(file)) {
      records.push({ file, scope: entry.scope, block: true, action: 'skipped', reason: '共享文件不存在，不创建' })
      continue
    }
    const parent = path.dirname(file)
    if (!exists(parent)) {
      if (dryRun) {
        records.push({ file, scope: entry.scope, block: Boolean(entry.block), action: 'create', sha256: sha256(Buffer.from(renderRulesBlock())) })
        continue
      }
      ensureDir(parent)
    }
    assertWritablePath(file)
    const existing = readText(file)
    const next = existing.exists
      ? upsertRulesBlock(existing.text, RULES_BODY, detectEol(existing.text))
      : `${renderRulesBlock(RULES_BODY)}\n`
    const action = !existing.exists ? 'created' : next === existing.text ? 'unchanged' : 'updated'
    const record = { file, scope: entry.scope, block: Boolean(entry.block), sha256: sha256(Buffer.from(renderRulesBlock())), action }
    if (dryRun) records.push({ ...record, preview: next })
    else {
      if (existing.exists) backupFile(file, path.join(backupsDir(), host.id))
      atomicWrite(file, next)
      records.push(record)
    }
  }
  return records
}

export function removeRules(records, { dryRun = false } = {}) {
  const removed = []
  const kept = []
  for (const record of records ?? []) {
    if (!record?.file || !exists(record.file)) continue
    const text = readText(record.file).text
    const block = extractRulesBlock(text)
    if (!block) continue
    if (record.sha256 && sha256(Buffer.from(block)) !== record.sha256) {
      kept.push({ ...record, reason: '托管块已被修改，保留不删' })
      continue
    }
    const result = removeRulesBlock(text)
    if (!dryRun) {
      if (!result.text && record.block === false) fs.rmSync(record.file, { force: true })
      else atomicWrite(record.file, result.text)
    }
    removed.push(record)
  }
  return { removed, kept }
}

export function rulesStatus(host, ctx, options) {
  const result = []
  for (const entry of descriptors(host, options)) {
    const file = typeof entry.file === 'function' ? entry.file(ctx) : entry.file
    if (!exists(file)) {
      result.push({ file, scope: entry.scope, installed: false, current: false })
      continue
    }
    const block = extractRulesBlock(readText(file).text)
    result.push({ file, scope: entry.scope, installed: Boolean(block), current: Boolean(block) && sha256(Buffer.from(block)) === sha256(Buffer.from(renderRulesBlock())) })
  }
  return result
}
