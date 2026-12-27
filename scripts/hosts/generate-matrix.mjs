#!/usr/bin/env node
/** Generate the host matrix from the single host catalog. Never hand-edit the tables. */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { HOSTS } from '../../packages/modcrafting-cli/lib/hosts.mjs'
import { capabilitiesOf, statusOf } from '../../packages/modcrafting-cli/lib/host-capabilities.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const VIEW = { platform: 'win32', env: {}, home: '~', appData: '%APPDATA%', configHome: '~/.config' }
const STATUS_LABEL = { verified: '已验证', documented: '按文档核对', delegated: '官方命令' }

const mark = (value) => (value ? '✓' : '—')

function mcpLabel(host, mcp) {
  if (host.id === 'generic') return '指定文件'
  if (mcp.kind === 'cli') return '官方命令'
  if (mcp.kind === 'manual') return '手动'
  return mcp.kind === 'none' ? '—' : '✓'
}

function skillsSupported(capabilities) {
  if (typeof capabilities.skills?.global !== 'function') return false
  return capabilities.skills.global(VIEW).length > 0
}

export function renderReadmeTable(hosts = HOSTS) {
  const rows = hosts.map((host) => {
    const capabilities = capabilitiesOf(host)
    return `| ${host.label} | \`${host.id}\` | ${mcpLabel(host, capabilities.mcp)} | ${mark(skillsSupported(capabilities))} | ${mark(capabilities.rules)} | ${mark(capabilities.commands)} | ${mark(capabilities.hooks)} | ${mark(capabilities.native)} | ${STATUS_LABEL[statusOf(host)]} |`
  })
  return [
    '| 宿主 | `--host` | MCP | Skills | Rules | Commands | Hooks | Native | 状态 |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows
  ].join('\n')
}

const formatViewPath = (file) => (VIEW.platform === 'win32' ? file.replace(/\//g, '\\') : file)

function installMcpLabel(host, mcp) {
  if (host.id === 'generic') return '`--config-path` 指定'
  if (mcp.kind === 'manual') return '手动粘贴片段'
  if (mcp.kind === 'cli') return '官方命令'
  if (mcp.kind === 'none') return '—'
  const paths = typeof mcp.paths === 'function' ? mcp.paths(VIEW) : []
  return paths.length ? paths.map((file) => `\`${formatViewPath(file)}\``).join(' 或 ') : '—'
}

function installSkillsLabel(capabilities) {
  const skills = typeof capabilities.skills?.global === 'function' ? capabilities.skills.global(VIEW) : []
  return skills.length ? skills.map((file) => `\`${formatViewPath(file)}/\``).join('、') : '—'
}

export function renderInstallTable(hosts = HOSTS) {
  const rows = hosts.map((host) => {
    const capabilities = capabilitiesOf(host)
    return `| ${host.label} | \`${host.id}\` | ${installMcpLabel(host, capabilities.mcp)} | ${installSkillsLabel(capabilities)} | ${STATUS_LABEL[statusOf(host)]} |`
  })
  return [
    '| 宿主 | `--host` | MCP 配置 | 技能目录 | 状态 |',
    '|---|---|---|---|---|',
    ...rows
  ].join('\n')
}

export function renderHostsDoc(hosts = HOSTS) {
  const lines = [
    '# 宿主矩阵',
    '',
    '此文件由 `pnpm run hosts:matrix` 从宿主目录生成；`pnpm run hosts:check` 在 CI 拦截漂移。',
    '',
    renderReadmeTable(hosts),
    '',
    '## 安装与排错',
    ''
  ]
  for (const host of hosts) {
    const capabilities = capabilitiesOf(host)
    lines.push(`### ${host.label} (\`${host.id}\`)`)
    lines.push('')
    lines.push(`- 状态：${STATUS_LABEL[statusOf(host)]}`)
    if (host.id === 'generic') lines.push('- 安装：`modcrafting install --host generic --config-path <JSON 文件>`')
    else lines.push(`- 安装：\`npx -y modcrafting@latest install --host ${host.id}\``)
    lines.push(`- 重启：${host.restartHint ?? '重启宿主'}`)
    if (host.docsUrl) lines.push(`- 官方文档：${host.docsUrl}`)
    lines.push(`- 原生包：${capabilities.native ? '有（随发布包提供）' : '无'}`)
    if (host.quirks?.length) lines.push(`- 注意：${host.quirks.join('；')}`)
    lines.push('')
  }
  return `${lines.join('\n').trimEnd()}\n`
}

function countOf(text, needle) {
  return text.split(needle).length - 1
}

export function replaceBlock(text, begin, end, body) {
  const beginCount = countOf(text, begin)
  const endCount = countOf(text, end)
  if (beginCount === 0 || endCount === 0) throw new Error(`缺少标记 ${begin} / ${end}`)
  if (beginCount > 1 || endCount > 1) throw new Error(`标记重复：${begin}（${beginCount} 次） / ${end}（${endCount} 次）`)
  const start = text.indexOf(begin)
  const stop = text.indexOf(end)
  if (stop < start + begin.length) throw new Error(`标记顺序错误：${begin} / ${end}`)
  return `${text.slice(0, start + begin.length)}\n${body}\n${text.slice(stop)}`
}

function normalize(text) {
  return text.replace(/\r\n/g, '\n')
}

function main() {
  const { values } = parseArgs({ options: { check: { type: 'boolean' }, help: { type: 'boolean' } } })
  if (values.help) {
    console.log('Usage: generate-matrix [--check]. Regenerates README.md, docs/install.md and docs/hosts.md from hosts.mjs.')
    return
  }
  const readmeFile = path.join(root, 'README.md')
  const hostsFile = path.join(root, 'docs/hosts.md')
  const installFile = path.join(root, 'docs/install.md')
  const nextReadme = replaceBlock(readFileSync(readmeFile, 'utf8'), '<!-- hosts:begin -->', '<!-- hosts:end -->', renderReadmeTable())
  const nextHosts = renderHostsDoc()
  const nextInstall = replaceBlock(readFileSync(installFile, 'utf8'), '<!-- install-hosts:begin -->', '<!-- install-hosts:end -->', renderInstallTable())
  if (values.check) {
    const drift = []
    if (normalize(readFileSync(readmeFile, 'utf8')) !== normalize(nextReadme)) drift.push('README.md')
    if (normalize(readFileSync(hostsFile, 'utf8')) !== normalize(nextHosts)) drift.push('docs/hosts.md')
    if (normalize(readFileSync(installFile, 'utf8')) !== normalize(nextInstall)) drift.push('docs/install.md')
    if (drift.length) {
      console.error(`宿主矩阵已漂移：${drift.join('、')}。运行 pnpm run hosts:matrix 后提交。`)
      process.exitCode = 1
    } else {
      console.log('宿主矩阵与宿主目录一致。')
    }
  } else {
    writeFileSync(readmeFile, nextReadme)
    writeFileSync(hostsFile, nextHosts)
    writeFileSync(installFile, nextInstall)
    console.log('已更新 README.md、docs/install.md 与 docs/hosts.md。')
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
