/** Human and machine readable output. `--json` prints the raw envelope. */
const ICONS = { created: '＋', updated: '↻', unchanged: '＝', removed: '－', absent: '·', create: '＋', update: '↻', remove: '－', delegated: '⇢' }

const PLAIN = { bold: (text) => text, dim: (text) => text, green: (text) => text, yellow: (text) => text, red: (text) => text, cyan: (text) => text }

function line(text) {
  return text
}

function renderInstallResult(out, result, ui, heading) {
  out.push(ui.bold(heading))
  out.push(ui.dim(`bundle：${result.bundle.source}`))
  for (const host of result.hosts) {
    if (host.snippet) {
      out.push('')
      out.push(`# ${host.label}`)
      out.push(host.snippet)
      continue
    }
    const config = host.config ?? {}
    const action = host.delegate ? 'delegated' : config.action
    out.push('')
    out.push(`${ui.green(ICONS[action] ?? '·')} ${ui.bold(host.label)} — ${config.file ?? ''}`)
    if (host.delegate) out.push(`  ${host.delegate.output.split('\n')[0] ?? ''}`)
    const skills = host.skills ?? []
    const created = skills.filter((item) => item.action === 'created').length
    const updated = skills.filter((item) => item.action === 'updated').length
    const summary = created || updated ? `新建 ${created}，更新 ${updated}` : '无变化'
    out.push(`  技能：${skills.length ? `${skills.length} 个（${summary}）` : '该宿主未安装技能'}`)
    const rules = host.rules ?? []
    const commands = host.commands ?? []
    if (rules.length) {
      const changed = rules.filter((item) => item.action === 'created' || item.action === 'updated').length
      out.push(`  规则：${changed ? `${changed} 个变更` : '无变化'}`)
    }
    if (commands.length) {
      const changed = commands.filter((item) => item.action === 'created' || item.action === 'updated').length
      out.push(`  命令：${changed ? `${changed} 个变更` : '无变化'}`)
    }
    const hooks = host.hooks ?? []
    if (hooks.length) {
      const changes = hooks.filter((item) => item.action === 'created' || item.action === 'updated').length
      out.push(`  钩子：${changes ? `${changes} 个变更` : '无变化'}`)
    }
    if (host.restartHint) out.push(`  下一步：${host.restartHint}`)
  }
  out.push('')
  out.push(ui.dim('验证：npx -y modcrafting@latest doctor'))
}

export function renderHuman(result, { ui = PLAIN } = {}) {
  const out = []
  if (result.command === 'install') {
    renderInstallResult(out, result, ui, `ModCrafting ${result.bundle.version}${result.dryRun ? '（预演，未写入）' : ''}`)
    return out.join('\n')
  }

  if (result.command === 'update') {
    if (result.check) {
      out.push(ui.bold('ModCrafting 更新检查'))
      out.push(`当前 CLI：${result.current}`)
      out.push(`最新版本：${result.latest}`)
      if (result.release?.publishedAt) out.push(`发布时间：${result.release.publishedAt}`)
      if (result.release?.url) out.push(`发布说明：${result.release.url}`)
      out.push('')
      out.push(result.updateAvailable
        ? ui.yellow(`发现新版本 ${result.latest}。更新：npx -y modcrafting@latest update`)
        : ui.green('已是最新版本。'))
      return out.join('\n')
    }
    if (result.upToDate) {
      out.push(ui.green(`ModCrafting 已是最新版本（v${result.latest}），无需更新。`))
      return out.join('\n')
    }
    renderInstallResult(out, result, ui, ui.green(`ModCrafting 已更新到 ${result.bundle.version}${result.dryRun ? '（预演，未写入）' : ''}`))
    out.push('')
    out.push(ui.yellow('更新将在重启对应宿主后生效。'))
    return out.join('\n')
  }

  if (result.command === 'uninstall') {
    out.push(`卸载${result.dryRun ? '（预演）' : ''}`)
    for (const host of result.hosts) {
      if (host.error) {
        out.push(`✗ ${host.label}：${host.error}`)
        continue
      }
      out.push(`${ICONS[host.config.action] ?? '·'} ${host.label}：配置 ${host.config.action}${host.config.file ? `（${host.config.file}）` : ''}`)
      if (host.skills.removed.length) out.push(`  技能：删除 ${host.skills.removed.length} 个`)
      if (host.skills.kept.length) out.push(`  技能：保留 ${host.skills.kept.length} 个（文件已被修改）`)
      if (host.rules?.removed.length) out.push(`  规则：删除 ${host.rules.removed.length} 个`)
      if (host.rules?.kept.length) {
        const reasons = [...new Set(host.rules.kept.map((item) => item.reason).filter(Boolean))].join('；')
        out.push(`  规则：保留 ${host.rules.kept.length} 个${reasons ? `（${reasons}）` : ''}`)
      }
      if (host.commands?.removed.length) out.push(`  命令：删除 ${host.commands.removed.length} 个`)
      if (host.hooks?.removed.length) out.push(`  钩子：删除 ${host.hooks.removed.length} 个`)
      const keptHooks = host.hooks?.kept ?? []
      if (keptHooks.length) {
        const reasons = [...new Set(keptHooks.map((item) => item.reason).filter(Boolean))].join('；')
        out.push(`  钩子：保留 ${keptHooks.length} 个${reasons ? `（${reasons}）` : ''}`)
      }
    }
    return out.join('\n')
  }

  if (result.command === 'doctor') {
    out.push(`ModCrafting doctor`)
    out.push(`node：${result.node.executable} (${result.node.version})`)
    out.push(`数据：${result.root}`)
    out.push('')
    for (const host of result.hosts) {
      const config = host.config
      const state = config.hasEntry ? '已配置' : config.exists ? '配置存在但无条目' : '未配置'
      out.push(`${host.label} [${host.host}] ${host.status === 'verified' ? '' : `(${host.status})`}`)
      out.push(`  配置：${config.file || '—'} — ${state}`)
      if (config.error) out.push(`  错误：${config.error}`)
      if (host.installedVersion) out.push(`  安装版本：${host.installedVersion}`)
      const skills = host.skills.filter((item) => item.installed)
      out.push(`  技能：${skills.length ? skills.map((item) => `${item.name}${item.current === false ? '(过期)' : ''}`).join('、') : '未安装'}`)
    }
    if (result.problems.length) {
      out.push('')
      out.push('问题：')
      for (const problem of result.problems) out.push(`  - ${problem}`)
    } else out.push('\n没有发现问题。')
    return out.join('\n')
  }

  if (result.command === 'versions') {
    out.push(`CLI ${result.cli}`)
    out.push(`缓存版本：${result.cached.length ? result.cached.map((item) => `${item.version}${item.valid ? '' : '(损坏)'}`).join('、') : '无'}`)
    out.push(`已安装宿主：${result.installed.length ? result.installed.map((item) => `${item.host}@${item.version}`).join('、') : '无'}`)
    return out.join('\n')
  }

  if (result.command === 'verify') {
    return `bundle 校验通过：${result.directory}（${result.version}，${result.files} 个文件）`
  }

  return line(JSON.stringify(result, null, 2))
}

export function renderError(error, { json = false } = {}) {
  if (json) return JSON.stringify({ ok: false, code: error.code ?? 'ERROR', message: error.message, details: error.details }, null, 2)
  return `✗ ${error.message}`
}
