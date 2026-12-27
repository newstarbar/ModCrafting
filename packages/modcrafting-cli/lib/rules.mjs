/** Managed rules/context files. Only the sentinel block is owned; everything else is preserved. */
import fs from 'node:fs'
import path from 'node:path'
import { CliError, EXIT } from './args.mjs'
import { capabilitiesOf, statusOf } from './host-capabilities.mjs'
import { assertWritablePath, atomicWrite, backupFile, detectEol, ensureDir, exists, readText, sha256, stripBom } from './fsx.mjs'
import { backupsDir } from './paths.mjs'

export const RULES_BEGIN = '<!-- modcrafting:begin -->'
export const RULES_END = '<!-- modcrafting:end -->'

/** Byte-order mark is preserved when present and never added to files that lack one. */
const BOM = String.fromCharCode(0xfeff)

export const RULES_BODY = `# ModCrafting

当用户要求制作、复刻、还原、修改、构建或验证 Minecraft 模组、整合包或建筑结构时：

- **默认工作台已随 MCP 自动开启**：先调用 \`mod_session\` 创建会话，再调用 \`mod_workbench\` 打开/聚焦浏览器可视化工作室（空目录、模组、整合包均支持，自动 SSE 实时同步）。
- **按复杂度自适应路由**：简单模组改动直接进 \`fabric-mod-development\`；复杂多系统模组、复刻还原或整合包先读 \`modcrafting-plan\`（不要先走通用 brainstorming），确认方案后再大范围动工。
- **Code-First + 查真签名**：新建 Fabric 1.21.4 工程默认采用 Mojmap（\`loom.officialMojangMappings()\`，支持 \`mappings: "yarn"\` 与 NeoForge 1.21.4）；写 Java 代码前优先用 \`mod_api_lookup\` 查询工程本地真实 classpath 类签名与源码，绝不盲猜 API。
- **原生资产双向协同**：用 \`mod_texture\`、\`mod_model\`、\`mod_data\` 直接读写原生 MC 贴图/3D 模型/配方/语言；若响应附带 \`_workbench.pendingUserActions\`，优先响应用户在浏览器里的修改与批注。
- **极速编译与严格三态验收**：先 \`mod_validate\` 再 \`mod_build\`（优先 \`compileJava\`/\`classes\` 并按结构化 \`diagnostics\` 修复）；实机验证走 \`fabric-game-validation\`（\`mc_client\` / \`mc_observe\` / \`mc_test\`），区分 PASS / FAIL / INCONCLUSIVE，绝不把构建或截图当作功能通过。
- **扩展能力**：整合包（\`modpack_workspace\` / \`modpack_quest\` / \`modpack_transform\`）与建筑工作室（\`mc_build_workspace\` / \`mc_build_studio\`，空白工位传对象 \`size: { x, y, z }\`）通过 \`--toolsets=all\` 按需启用。
- 详细技能：\`modcrafting-start\`、\`modcrafting-plan\`、\`fabric-mod-development\`、\`fabric-game-validation\`。`

export function renderRulesBlock(body = RULES_BODY, eol = '\n') {
  const normalized = body.replace(/\r\n/g, '\n').trimEnd()
  return `${RULES_BEGIN}${eol}${normalized}${eol}${RULES_END}`
}

/**
 * Find the single managed block. Markers must occupy a whole line (a trailing
 * space/tab is tolerated), so prose that merely mentions both sentinels is not
 * treated as a block. Duplicates, mismatched markers and reversed order are a
 * configuration conflict rather than a guess.
 */
function locateRulesBlocks(text) {
  const bom = text.charCodeAt(0) === 0xfeff
  const normalized = stripBom(text).replace(/\r\n/g, '\n')
  const begins = [...normalized.matchAll(/^<!-- modcrafting:begin -->[ \t]*$/gm)]
  const ends = [...normalized.matchAll(/^<!-- modcrafting:end -->[ \t]*$/gm)]
  if (begins.length === 0 && ends.length === 0) return { bom, normalized, block: undefined }
  if (begins.length !== 1 || ends.length !== 1 || ends[0].index < begins[0].index) {
    throw new CliError('共享规则文件里的 modcrafting 托管块不完整或重复；请先修复或删除多余的块。', { code: 'CONFIG_CONFLICT', exitCode: EXIT.CONFIG })
  }
  const begin = begins[0]
  const end = ends[0]
  // Canonicalise the block: marker trailing whitespace is dropped and line
  // endings are already LF, so its hash matches renderRulesBlock() exactly.
  const body = normalized
    .slice(begin.index + begin[0].length, end.index)
    .replace(/^\n/, '')
    .replace(/\n$/, '')
  return {
    bom,
    normalized,
    block: `${RULES_BEGIN}\n${body}\n${RULES_END}`,
    begin: begin.index,
    after: end.index + end[0].length
  }
}

export function extractRulesBlock(text) {
  return locateRulesBlocks(text).block
}

export function upsertRulesBlock(text, body = RULES_BODY, eol = '\n') {
  const located = locateRulesBlocks(text)
  const prefix = located.bom ? BOM : ''
  if (!located.block) {
    // Trim newlines only: trailing spaces can be a Markdown hard break.
    const base = located.normalized.replace(/\n+$/, '')
    return prefix + `${base}${base ? '\n\n' : ''}${renderRulesBlock(body, '\n')}\n`.replace(/\n/g, eol)
  }
  const before = located.normalized.slice(0, located.begin)
  const after = located.normalized.slice(located.after)
  return prefix + `${before}${renderRulesBlock(body, '\n')}${after}`.replace(/\n/g, eol)
}

export function removeRulesBlock(text) {
  const located = locateRulesBlocks(text)
  if (!located.block) return { changed: false, text }
  // compute in LF space, then restore the file's dominant ending
  const eol = detectEol(text)
  const prefix = located.bom ? BOM : ''
  // Strip newline runs only; spaces/tabs may carry Markdown meaning (hard break, code indent).
  const before = located.normalized.slice(0, located.begin).replace(/\n+$/, '')
  const after = located.normalized.slice(located.after).replace(/^\n+/, '')
  const joined = [before, after].filter(Boolean).join('\n\n')
  const output = joined && !joined.endsWith('\n') ? `${joined}\n` : joined
  return { changed: true, text: prefix + output.replace(/\n/g, eol) }
}

function descriptors(host, options) {
  const capability = capabilitiesOf(host).rules
  if (!capability) return []
  const scope = options.flags.has('project') ? 'project' : 'global'
  return (capability[scope] ?? []).map((entry) => ({ ...entry, scope }))
}

/**
 * Project descriptors may be cwd-relative (`GEMINI.md`) while records are the
 * stable identity used later from another cwd. Resolve once, store absolute.
 */
function resolveFile(entry, ctx) {
  const raw = typeof entry.file === 'function' ? entry.file(ctx) : entry.file
  return path.resolve(raw)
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
    const file = resolveFile(entry, ctx)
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
    assertWritablePath(file)
    if (!exists(parent)) {
      if (dryRun) {
        records.push({ file, scope: entry.scope, block: Boolean(entry.block), action: 'create', sha256: sha256(Buffer.from(renderRulesBlock())) })
        continue
      }
      ensureDir(parent)
    }
    const existing = readText(file)
    const next = existing.exists
      ? upsertRulesBlock(existing.text, RULES_BODY, detectEol(existing.text))
      : `${renderRulesBlock(RULES_BODY)}\n`
    const action = !existing.exists ? 'created' : next === existing.text ? 'unchanged' : 'updated'
    const record = { file, scope: entry.scope, block: Boolean(entry.block), sha256: sha256(Buffer.from(renderRulesBlock())), action }
    if (dryRun) records.push({ ...record, preview: next })
    else if (existing.exists && next === existing.text) {
      // Nothing to write: never rotate backups or touch mtime for a no-op install.
      records.push(record)
    } else {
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
    if (!record?.file) continue
    // Records may predate the absolute-path fix; resolve before touching disk.
    const file = path.resolve(record.file)
    if (!exists(file)) continue
    assertWritablePath(file)
    const text = readText(file).text
    const block = extractRulesBlock(text)
    if (!block) continue
    if (!record.sha256) {
      kept.push({ ...record, reason: '缺少校验值，保留不删' })
      continue
    }
    if (sha256(Buffer.from(block)) !== record.sha256) {
      kept.push({ ...record, reason: '托管块已被修改，保留不删' })
      continue
    }
    const result = removeRulesBlock(text)
    if (!dryRun) {
      if (!result.text && record.block === false) fs.rmSync(file, { force: true })
      else atomicWrite(file, result.text)
    }
    removed.push(record)
  }
  return { removed, kept }
}

export function rulesStatus(host, ctx, options) {
  const result = []
  for (const entry of descriptors(host, options)) {
    const file = resolveFile(entry, ctx)
    if (!exists(file)) {
      result.push({ file, scope: entry.scope, installed: false, current: false })
      continue
    }
    const block = extractRulesBlock(readText(file).text)
    result.push({ file, scope: entry.scope, installed: Boolean(block), current: Boolean(block) && sha256(Buffer.from(block)) === sha256(Buffer.from(renderRulesBlock())) })
  }
  return result
}
