#!/usr/bin/env node
/** Build host-native/starter packs from the verified bundle plus hand-written templates. */
import { cp, lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { PACKS, PACK_BY_HOST } from './pack-registry.mjs'
import { COMMAND_TEMPLATES, renderCommand } from '../../packages/modcrafting-cli/lib/host-commands.mjs'
import { renderGooseExtension } from '../../packages/modcrafting-cli/lib/goose-yaml.mjs'
import { RULES_BODY } from '../../packages/modcrafting-cli/lib/rules.mjs'
import { inside } from '../../packages/modcrafting-cli/lib/paths.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const SHARED = ['dist', 'skills', 'assets', 'LICENSE', 'THIRD_PARTY_NOTICES.txt']
const TEXT_FILE = /\.(json|md|toml|yaml|yml|txt)$/

function starterReadme(pack, version) {
  const lines = [
    `# ModCrafting Fabric — ${pack.id}`,
    '',
    '这是一个 starter pack，不是可一键安装的宿主扩展。',
    '',
    `1. 运行 \`npx -y github:newstarbar/ModCrafting#release install --host ${pack.host}\` 写入 MCP 配置。`,
    `2. 或把 \`${pack.snippet.file}\` 中的 \`MODCRAFTING_DATA\` 替换为绝对路径后粘贴到宿主设置。`,
    `3. 项目级规则：把 \`${pack.rules}\` 按相对路径复制到项目根目录。`
  ]
  if (pack.globalRules) {
    lines.push(`4. 全局规则：把同样内容复制到宿主全局配置目录的 \`${pack.globalRules}\`（保留现有内容）。`)
    if (pack.snippet?.kind === 'zed') lines.push('   Windows 下的全局规则路径为 `%APPDATA%\\Zed\\AGENTS.md`。')
  } else if (pack.globalRulesNote) {
    lines.push(`4. 全局规则：${pack.globalRulesNote}`)
  } else {
    lines.push('4. 全局规则：该宿主没有官方全局规则机制，只使用项目级规则。')
  }
  if (pack.commands) lines.push(`5. 把 \`${pack.commands.directory}/\` 中的命令复制到宿主的命令/工作流目录。`)
  lines.push('', `版本：${version}`, '')
  return lines.join('\n')
}

/** List ordinary files while refusing junctions, symlinks and special files. */
async function walk(directory, prefix = '') {
  const files = []
  for (const name of await readdir(directory)) {
    const file = path.join(directory, name), relative = `${prefix}${name}`
    const stat = await lstat(file)
    if (stat.isSymbolicLink()) throw new Error(`AGENT_PACKS_UNSAFE_ENTRY: ${relative} is a junction/symlink`)
    if (stat.isDirectory()) files.push(...await walk(file, `${relative}/`))
    else if (stat.isFile()) files.push(relative)
    else throw new Error(`AGENT_PACKS_UNSAFE_ENTRY: ${relative} is not an ordinary file`)
  }
  return files.sort()
}

/**
 * Reject output paths that could delete user data; never touches the disk.
 * Only temp/agent-packs may be cleaned automatically; everything else must be new.
 */
export async function assertSafeOutput(output, source, { cwd = process.cwd(), home = os.homedir() } = {}) {
  const resolved = path.resolve(output)
  const sourceDir = path.resolve(source)
  if (path.parse(resolved).root === resolved) throw new Error(`AGENT_PACKS_UNSAFE_OUTPUT: refusing the filesystem root: ${resolved}`)
  if (inside(resolved, sourceDir) || inside(sourceDir, resolved)) {
    throw new Error(`AGENT_PACKS_UNSAFE_OUTPUT: output must not overlap the plugin source: ${resolved}`)
  }
  for (const guarded of [root, cwd, home]) {
    if (inside(resolved, guarded)) throw new Error(`AGENT_PACKS_UNSAFE_OUTPUT: refusing ${resolved} because it contains ${guarded}`)
  }
  for (let current = resolved; ; current = path.dirname(current)) {
    let stat = null
    try {
      stat = await lstat(current)
    } catch (error) {
      if (error.code === 'ENOENT') stat = null
      else if (error.code === 'ENOTDIR') throw new Error(`AGENT_PACKS_UNSAFE_OUTPUT: a path component is not a directory: ${current}`)
      else throw error
    }
    if (stat?.isSymbolicLink()) throw new Error(`AGENT_PACKS_UNSAFE_OUTPUT: output traverses a junction/symlink: ${current}`)
    if (path.dirname(current) === current) break
  }
  const temp = path.join(root, 'temp')
  // `inside` is case-insensitive on Windows, so this also catches `...\TEMP`.
  if (inside(temp, resolved) && inside(resolved, temp)) {
    throw new Error(`AGENT_PACKS_UNSAFE_OUTPUT: refusing to replace the temp root itself: ${resolved}`)
  }
  if (inside(path.join(temp, 'agent-packs'), resolved)) return
  if (existsSync(resolved)) {
    throw new Error(`AGENT_PACKS_OUTPUT_EXISTS: ${resolved} already exists; choose a new directory or remove it manually first`)
  }
}

/** Missing/invalid plugin artifacts are reported before the output is touched. */
async function preflightSource(source) {
  const hint = 'run pnpm run plugin:build && pnpm run plugin:stage first'
  let sourceStat
  try {
    sourceStat = await lstat(source)
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`AGENT_PACKS_MISSING_PLUGIN: ${hint}`)
    throw error
  }
  if (sourceStat.isSymbolicLink()) throw new Error(`AGENT_PACKS_UNSAFE_ENTRY: source ${source} is a junction/symlink`)
  if (!sourceStat.isDirectory()) throw new Error(`AGENT_PACKS_MISSING_PLUGIN: ${source} is not a directory; ${hint}`)
  if (!existsSync(path.join(source, 'dist/mcp-server.js'))) throw new Error(`AGENT_PACKS_MISSING_PLUGIN: ${hint}`)
  const manifestFile = path.join(source, '.codex-plugin/plugin.json')
  if (!existsSync(manifestFile)) throw new Error(`AGENT_PACKS_MISSING_PLUGIN: ${hint}`)
  let manifest
  try {
    manifest = JSON.parse(await readFile(manifestFile, 'utf8'))
  } catch (error) {
    throw new Error(`AGENT_PACKS_INVALID_PLUGIN_MANIFEST: ${manifestFile} is not valid JSON: ${error.message}`)
  }
  if (!manifest || typeof manifest !== 'object' || typeof manifest.version !== 'string' || !manifest.version.trim()) {
    throw new Error(`AGENT_PACKS_INVALID_PLUGIN_MANIFEST: ${manifestFile} must contain a non-empty version`)
  }
  for (const relative of SHARED) {
    const from = path.join(source, relative)
    if (!existsSync(from)) throw new Error(`AGENT_PACKS_MISSING_PLUGIN: staged plugin is missing ${relative}; ${hint}`)
    const stat = await lstat(from)
    if (stat.isSymbolicLink()) throw new Error(`AGENT_PACKS_UNSAFE_ENTRY: ${relative} is a junction/symlink`)
    if (stat.isDirectory()) await walk(from, `${relative}/`)
    else if (!stat.isFile()) throw new Error(`AGENT_PACKS_UNSAFE_ENTRY: ${relative} is not an ordinary file`)
  }
  return manifest
}

function selectPacks(hosts) {
  if (!hosts) return PACKS
  return hosts.map((host) => {
    const pack = PACK_BY_HOST.get(host)
    if (!pack) throw new Error(`AGENT_PACKS_UNKNOWN_HOST: ${host}. Available hosts: ${PACKS.map((entry) => entry.host).join(', ')}`)
    return pack
  })
}

/** Starter data files must be plain relative paths, exactly like manifest keys. */
function starterFileProblem(file) {
  if (typeof file !== 'string' || !file.trim()) return 'must declare a non-empty file'
  if (path.isAbsolute(file) || path.win32.isAbsolute(file)) return 'must use a relative path'
  if (file.includes('\\')) return 'must use forward slashes'
  if (file.split('/').some((segment) => !segment || segment === '.' || segment === '..')) return 'must be a plain relative file'
  return undefined
}

function starterRulesProblem(rules) {
  if (typeof rules !== 'string' || !rules.trim()) return 'must declare a non-empty rules file'
  return starterFileProblem(rules)
}

/** Each starter snippet is rendered in the host's native MCP configuration shape. */
const SNIPPET_KINDS = ['mcpServers', 'goose', 'crush', 'zed']

function starterSnippetProblem(snippet) {
  if (!snippet || typeof snippet !== 'object') return 'must declare a snippet descriptor'
  if (!SNIPPET_KINDS.includes(snippet.kind)) return `snippet.kind must be one of ${SNIPPET_KINDS.join(', ')}`
  return starterFileProblem(snippet.file)
}

function starterSnippet(pack, version) {
  // `--web` starts the browser workbench; without it modcrafting_open_workbench returns WORKBENCH_DISABLED.
  const args = ['-y', `modcrafting-mcp@${version}`, '--web']
  const env = { MODCRAFTING_DATA: '<absolute path to a writable data directory>' }
  if (pack.snippet.kind === 'goose') {
    return `${renderGooseExtension({ node: 'npx', args, dataDir: env.MODCRAFTING_DATA })}\n`
  }
  if (pack.snippet.kind === 'crush') {
    return `${JSON.stringify({
      mcp: {
        'modcrafting-fabric': { type: 'stdio', command: 'npx', args, env }
      }
    }, null, 2)}\n`
  }
  if (pack.snippet.kind === 'zed') {
    return `${JSON.stringify({
      context_servers: {
        'modcrafting-fabric': { source: 'custom', command: 'npx', args, env }
      }
    }, null, 2)}\n`
  }
  return `${JSON.stringify({
    mcpServers: {
      'modcrafting-fabric': { command: 'npx', args, env }
    }
  }, null, 2)}\n`
}

/** Validate every selected pack (template presence, starter rules, unsafe entries) before staging. */
async function preflightPacks(packs) {
  const templateFiles = new Map()
  for (const pack of packs) {
    if (pack.template) {
      const directory = path.join(root, pack.template)
      if (!existsSync(directory)) throw new Error(`AGENT_PACKS_TEMPLATE_MISSING: ${pack.template} for host ${pack.host}`)
      const stat = await lstat(directory)
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`AGENT_PACKS_UNSAFE_ENTRY: template ${pack.template} is not an ordinary directory`)
      templateFiles.set(pack.id, await walk(directory))
    } else {
      const rulesProblem = starterRulesProblem(pack.rules)
      if (rulesProblem) throw new Error(`AGENT_PACKS_STARTER_RULES: ${pack.id} ${rulesProblem}`)
      const snippetProblem = starterSnippetProblem(pack.snippet)
      if (snippetProblem) throw new Error(`AGENT_PACKS_STARTER_SNIPPET: ${pack.id} ${snippetProblem}`)
    }
  }
  return templateFiles
}

async function copyShared(source, target) {
  for (const relative of SHARED) await cp(path.join(source, relative), path.join(target, relative), { recursive: true })
}

/** Only hand-written template files are rendered; shared source content is copied verbatim. */
async function renderFiles(directory, relatives, version) {
  for (const relative of relatives) {
    if (!TEXT_FILE.test(relative)) continue
    const file = path.join(directory, relative)
    const text = await readFile(file, 'utf8')
    if (text.includes('{{VERSION}}')) await writeFile(file, text.replaceAll('{{VERSION}}', version))
  }
}

export async function stageAgentPacks({ source = path.join(root, 'temp/plugin-artifacts/modcrafting-fabric'), output = path.join(root, 'temp/agent-packs'), hosts } = {}) {
  const sourceDir = path.resolve(source)
  const outputDir = path.resolve(output)
  const packs = selectPacks(hosts)
  const manifest = await preflightSource(sourceDir)
  const templateFiles = await preflightPacks(packs)
  await assertSafeOutput(outputDir, sourceDir)
  await rm(outputDir, { recursive: true, force: true })
  const staged = []
  for (const pack of packs) {
    const directory = path.join(outputDir, pack.id)
    await mkdir(directory, { recursive: true })
    await copyShared(sourceDir, directory)
    if (pack.template) await cp(path.join(root, pack.template), directory, { recursive: true })
    else {
      await mkdir(path.dirname(path.join(directory, pack.rules)), { recursive: true })
      await writeFile(path.join(directory, pack.rules), `${RULES_BODY}\n`)
      await mkdir(path.dirname(path.join(directory, pack.snippet.file)), { recursive: true })
      await writeFile(path.join(directory, pack.snippet.file), starterSnippet(pack, manifest.version))
      await writeFile(path.join(directory, 'README.md'), starterReadme(pack, manifest.version))
    }
    if (pack.commands) {
      await mkdir(path.join(directory, pack.commands.directory), { recursive: true })
      for (const template of COMMAND_TEMPLATES) {
        await writeFile(
          path.join(directory, pack.commands.directory, `${template.name}.${pack.commands.format === 'toml' ? 'toml' : 'md'}`),
          renderCommand(template, pack.commands.format, pack.commands.argsPlaceholder, { argumentHint: pack.commands.argumentHint !== false })
        )
      }
    }
    await walk(directory, `${pack.id}/`)
    await renderFiles(directory, templateFiles.get(pack.id) ?? [], manifest.version)
    const files = {}
    for (const relative of await walk(directory)) files[relative] = sha256(await readFile(path.join(directory, relative)))
    await writeFile(path.join(directory, 'pack.json'), `${JSON.stringify({
      packVersion: 1,
      host: pack.host,
      hostLabel: pack.id,
      kind: pack.kind,
      version: manifest.version,
      status: 'documented',
      install: pack.install ?? `运行 npx -y github:newstarbar/ModCrafting#release install --host ${pack.host}，或按 README 复制`,
      files
    }, null, 2)}\n`)
    staged.push({ host: pack.host, directory, files: Object.keys(files).length + 1 })
  }
  return { directory: outputDir, packs: staged }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { source: { type: 'string' }, output: { type: 'string' }, host: { type: 'string' }, help: { type: 'boolean' } } })
  if (values.help) console.log('Usage: agent-packs:stage [--source DIR] [--output DIR] [--host id]')
  else {
    const result = await stageAgentPacks({
      source: values.source ? path.resolve(values.source) : undefined,
      output: values.output ? path.resolve(values.output) : undefined,
      hosts: values.host ? values.host.split(',') : undefined
    })
    console.log(JSON.stringify({ ok: true, ...result }))
    if (values.host && result.packs.length < PACKS.length) console.error('note: partial output cannot pass the default validator')
  }
}
