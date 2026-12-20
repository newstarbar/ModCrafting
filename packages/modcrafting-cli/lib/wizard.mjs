/**
 * Interactive install wizard: pick hosts, confirm, then run the same install
 * command that `--host`/`--auto` use. Only ever called on a real terminal;
 * agents and pipes keep the explicit flags and help text.
 */
import readline from 'node:readline'
import { HOSTS } from './hosts.mjs'
import { detectHosts } from './detect.mjs'
import { cliVersion } from './args.mjs'

export class WizardCancelled extends Error {
  constructor() {
    super('已取消')
    this.name = 'WizardCancelled'
    this.code = 'CANCELLED'
  }
}

/** True only for an interactive human terminal. Pipes, CI and --json never prompt. */
export function canInteract({ stdin = process.stdin, stdout = process.stdout, env = process.env } = {}) {
  if (!stdin?.isTTY || !stdout?.isTTY) return false
  if (env.CI) return false
  if (String(env.TERM ?? '').toLowerCase() === 'dumb') return false
  return typeof stdin.setRawMode === 'function'
}

/**
 * Pure choice list builder. Detected hosts come first with strong evidence
 * pre-checked; when nothing is detected every host is listed so the wizard is
 * still usable on a fresh machine.
 */
export function buildHostRows(detected, { showAll = false } = {}) {
  const hosts = HOSTS.filter((host) => host.id !== 'generic')
  const seen = new Map(detected.map((item) => [item.id, item]))
  const ordered = showAll
    ? [
        ...detected.map((item) => item.host),
        ...hosts.filter((host) => !seen.has(host.id))
      ]
    : detected.length
      ? detected.map((item) => item.host)
      : hosts
  const rows = ordered.map((host) => {
    const hit = seen.get(host.id)
    return {
      kind: 'host',
      id: host.id,
      label: host.label,
      evidence: hit ? (hit.strong ? 'strong' : 'weak') : undefined
    }
  })
  const orderedIds = new Set(ordered.map((host) => host.id))
  const hidden = hosts.filter((host) => !orderedIds.has(host.id))
  if (!showAll && hidden.length) rows.push({ kind: 'expand', id: '__all__', label: `其他宿主…（还有 ${hidden.length} 个）` })
  if (showAll && detected.length && hidden.length === 0 && ordered.length > detected.length) {
    rows.push({ kind: 'collapse', id: '__detected__', label: '只显示已检测的宿主' })
  }
  return rows
}

export function initialSelection(detected) {
  return new Set(detected.filter((item) => item.strong).map((item) => item.id))
}

function createKeyReader(stdin) {
  readline.emitKeypressEvents(stdin)
  const wasRaw = Boolean(stdin.isRaw)
  stdin.setRawMode(true)
  stdin.resume()
  let waiter
  const queue = []
  const onKey = (str, key) => {
    const event = { str: str ?? '', key: key ?? {} }
    if (waiter) {
      const resolve = waiter
      waiter = undefined
      resolve(event)
    } else queue.push(event)
  }
  stdin.on('keypress', onKey)
  return {
    next: () => queue.length ? Promise.resolve(queue.shift()) : new Promise((resolve) => { waiter = resolve }),
    close() {
      stdin.off('keypress', onKey)
      try {
        stdin.setRawMode(wasRaw)
        stdin.pause()
      } catch { /* terminal already gone */ }
    }
  }
}

function isCancel(event) {
  return Boolean(event.key.ctrl && event.key.name === 'c')
}

function createScreen(stdout, ui) {
  let previous = 0
  stdout.write('\x1b[?25l')
  return {
    render(lines) {
      if (previous > 0) stdout.write(`\r\x1b[${previous - 1}A\x1b[J`)
      stdout.write(lines.join('\n'))
      previous = lines.length
    },
    finish() {
      stdout.write('\n\x1b[?25h')
      previous = 0
    }
  }
}

function windowRows(rows, cursor, height) {
  const size = Math.max(5, Math.min(rows.length, (height || 24) - 8))
  let start = Math.max(0, cursor - size + 1)
  if (start + size > rows.length) start = Math.max(0, rows.length - size)
  return { start, end: Math.min(rows.length, start + size), size }
}

function evidenceText(evidence, ui) {
  if (evidence === 'strong') return ui.green('已检测')
  if (evidence === 'weak') return ui.yellow('环境提示')
  return ui.dim('未检测')
}

async function pickHosts({ detected, stdin, stdout, ui }) {
  const state = {
    showAll: detected.length === 0,
    rows: buildHostRows(detected, { showAll: detected.length === 0 }),
    checked: initialSelection(detected),
    cursor: 0,
    notice: ''
  }
  const screen = createScreen(stdout, ui)
  const reader = createKeyReader(stdin)
  try {
    for (;;) {
      const { start, end } = windowRows(state.rows, state.cursor, stdout.rows)
      const lines = [
        `${ui.cyan('?')} ${ui.bold('选择要安装 ModCrafting 的宿主')} ${ui.dim('(空格勾选 · a 全选 · ↑↓ 移动 · Enter 确认 · Ctrl+C 取消)')}`,
        ''
      ]
      if (start > 0) lines.push(ui.dim(`  ↑ 还有 ${start} 项`))
      for (let index = start; index < end; index += 1) {
        const row = state.rows[index]
        const pointer = index === state.cursor ? '❯' : ' '
        if (row.kind !== 'host') {
          lines.push(`${pointer} ${ui.cyan(row.label)}`)
          continue
        }
        const box = state.checked.has(row.id) ? ui.green('◉') : ui.dim('○')
        lines.push(`${pointer} ${box} ${row.label} ${ui.dim(row.id)} · ${evidenceText(row.evidence, ui)}`)
      }
      if (end < state.rows.length) lines.push(ui.dim(`  ↓ 还有 ${state.rows.length - end} 项`))
      lines.push('')
      lines.push(`${ui.dim('已选')} ${state.checked.size} 个${state.notice ? ` · ${ui.yellow(state.notice)}` : ''}`)
      screen.render(lines)

      const event = await reader.next()
      if (isCancel(event)) throw new WizardCancelled()
      const name = event.key.name
      if (name === 'up' || name === 'k') state.cursor = (state.cursor - 1 + state.rows.length) % state.rows.length
      else if (name === 'down' || name === 'j') state.cursor = (state.cursor + 1) % state.rows.length
      else if (event.str === ' ') {
        const row = state.rows[state.cursor]
        if (row.kind === 'host') {
          if (state.checked.has(row.id)) state.checked.delete(row.id)
          else state.checked.add(row.id)
          state.notice = ''
        }
      } else if (event.str === 'a' || event.str === 'A') {
        const hostRows = state.rows.filter((row) => row.kind === 'host')
        const allChecked = hostRows.every((row) => state.checked.has(row.id))
        for (const row of hostRows) {
          if (allChecked) state.checked.delete(row.id)
          else state.checked.add(row.id)
        }
      } else if (name === 'return' || name === 'enter') {
        const row = state.rows[state.cursor]
        if (row.kind === 'expand' || row.kind === 'collapse') {
          state.showAll = row.kind === 'expand'
          state.rows = buildHostRows(detected, { showAll: state.showAll })
          state.cursor = state.showAll ? Math.max(0, detected.length) : 0
          state.notice = ''
        } else if (!state.checked.size) state.notice = '至少选择一个宿主'
        else {
          const ids = state.rows.filter((item) => item.kind === 'host' && state.checked.has(item.id)).map((item) => item.id)
          const ordered = [...ids].sort((left, right) => labelsOf(detected, state.rows, left).localeCompare(labelsOf(detected, state.rows, right), 'zh-CN'))
          screen.finish()
          return ordered
        }
      }
      state.cursor = Math.min(state.cursor, state.rows.length - 1)
    }
  } catch (error) {
    screen.finish()
    throw error
  } finally {
    reader.close()
  }
}

function labelsOf(_detected, rows, id) {
  return rows.find((row) => row.id === id)?.label ?? id
}

async function confirmSelection(labels, { stdin, stdout, ui }) {
  const screen = createScreen(stdout, ui)
  const reader = createKeyReader(stdin)
  try {
    for (;;) {
      screen.render([
        `${ui.cyan('?')} 将安装到 ${ui.bold(labels.join('、'))}`,
        `  ${ui.dim('Enter / y 确认，n 取消，Esc 返回重选')}`
      ])
      const event = await reader.next()
      if (isCancel(event)) throw new WizardCancelled()
      const name = event.key.name
      if (name === 'return' || name === 'enter' || event.str === 'y' || event.str === 'Y') {
        screen.finish()
        return true
      }
      if (event.str === 'n' || event.str === 'N') {
        screen.finish()
        return false
      }
      if (name === 'escape') {
        screen.finish()
        return undefined
      }
    }
  } catch (error) {
    screen.finish()
    throw error
  } finally {
    reader.close()
  }
}

/** Pick hosts on a TTY and remember them on `options.hosts`; returns undefined when cancelled. */
export async function chooseHostsInteractively(options, context, { stdin = process.stdin, stdout = process.stdout, ui } = {}) {
  const detected = detectHosts(context)
  for (;;) {
    const ids = await pickHosts({ detected, stdin, stdout, ui })
    const labels = ids.map((id) => HOSTS.find((host) => host.id === id)?.label ?? id)
    const confirmed = await confirmSelection(labels, { stdin, stdout, ui })
    if (confirmed === undefined) continue
    if (!confirmed) return undefined
    options.hosts.push(...ids)
    return ids
  }
}

/**
 * Menu shown when `modcrafting` is run with no subcommand on a terminal.
 * `install` is injected so the wizard adds no second install implementation.
 */
export async function runInstallWizard({ options, context, install, ui, stdin = process.stdin, stdout = process.stdout }) {
  stdout.write(`${ui.bold('ModCrafting')} ${ui.dim(`v${cliVersion()} · 安装向导`)}\n\n`)
  const ids = await chooseHostsInteractively(options, context, { stdin, stdout, ui })
  if (!ids) return undefined
  const spinner = ui.spinner(`正在准备 ModCrafting ${cliVersion()}（下载并校验安装包）…`)
  try {
    return await install(options)
  } finally {
    spinner.stop()
  }
}
