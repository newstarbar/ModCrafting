#!/usr/bin/env node
/** Build host-native/starter packs from the verified bundle plus hand-written templates. */
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { PACKS } from './pack-registry.mjs'
import { COMMAND_TEMPLATES, renderCommand } from '../../packages/modcrafting-cli/lib/host-commands.mjs'
import { RULES_BODY } from '../../packages/modcrafting-cli/lib/rules.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

function starterReadme(pack, version) {
  return `# ModCrafting Fabric — ${pack.id}

这是一个 starter pack，不是可一键安装的宿主扩展。

1. 运行 \`npx -y github:newstarbar/ModCrafting#release install --host ${pack.host}\` 写入 MCP 配置。
2. 或把 \`mcp-snippet.json\` 中的 \`MODCRAFTING_DATA\` 替换为绝对路径后粘贴到宿主设置。
3. 把 \`${pack.rules}\` 复制到宿主规则目录（项目级或全局）。
${pack.commands ? `4. 把 \`${pack.commands.directory}/\` 中的命令复制到宿主的命令/工作流目录。\n` : ''}
版本：${version}
`
}

async function copyShared(source, target) {
  for (const relative of ['dist', 'skills', 'assets', 'LICENSE', 'THIRD_PARTY_NOTICES.txt']) {
    const from = path.join(source, relative)
    if (!existsSync(from)) throw new Error(`pack source missing: ${relative}`)
    await cp(from, path.join(target, relative), { recursive: true })
  }
}

async function renderTemplates(directory, version) {
  for (const name of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, name.name)
    if (name.isDirectory()) await renderTemplates(file, version)
    else if (name.isFile() && /\.(json|md|toml|yaml|yml|txt)$/.test(name.name)) {
      const text = await readFile(file, 'utf8')
      if (text.includes('{{VERSION}}')) await writeFile(file, text.replaceAll('{{VERSION}}', version))
    }
  }
}

async function walk(directory, prefix = '') {
  const files = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name), relative = `${prefix}${entry.name}`
    if (entry.isDirectory()) files.push(...await walk(file, `${relative}/`))
    else if (entry.isFile()) files.push(relative)
  }
  return files.sort()
}

export async function stageAgentPacks({ source = path.join(root, 'temp/plugin-artifacts/modcrafting-fabric'), output = path.join(root, 'temp/agent-packs'), hosts } = {}) {
  if (!existsSync(path.join(source, 'dist/mcp-server.js'))) throw new Error('AGENT_PACKS_MISSING_PLUGIN: run pnpm run plugin:build && pnpm run plugin:stage first')
  const manifest = JSON.parse(await readFile(path.join(source, '.codex-plugin/plugin.json'), 'utf8'))
  await rm(output, { recursive: true, force: true })
  const packs = []
  for (const pack of PACKS) {
    if (hosts && !hosts.includes(pack.host)) continue
    const directory = path.join(output, pack.id)
    await mkdir(directory, { recursive: true })
    await copyShared(source, directory)
    if (pack.template) {
      await cp(path.join(root, pack.template), directory, { recursive: true })
    } else {
      await mkdir(path.dirname(path.join(directory, pack.rules)), { recursive: true })
      await writeFile(path.join(directory, pack.rules), `${RULES_BODY}\n`)
      await writeFile(path.join(directory, 'mcp-snippet.json'), `${JSON.stringify({
        mcpServers: {
          'modcrafting-fabric': {
            command: 'npx',
            args: ['-y', `modcrafting-mcp@${manifest.version}`],
            env: { MODCRAFTING_DATA: '<absolute path to a writable data directory>' }
          }
        }
      }, null, 2)}\n`)
      await writeFile(path.join(directory, 'README.md'), starterReadme(pack, manifest.version))
    }
    if (pack.commands) {
      await mkdir(path.join(directory, pack.commands.directory), { recursive: true })
      for (const template of COMMAND_TEMPLATES) {
        await writeFile(path.join(directory, pack.commands.directory, `${template.name}.${pack.commands.format === 'toml' ? 'toml' : 'md'}`), renderCommand(template, pack.commands.format))
      }
    }
    await renderTemplates(directory, manifest.version)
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
    packs.push({ host: pack.host, directory, files: Object.keys(files).length + 1 })
  }
  return { directory: output, packs }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { source: { type: 'string' }, output: { type: 'string' }, host: { type: 'string' }, help: { type: 'boolean' } } })
  if (values.help) console.log('Usage: agent-packs:stage [--source DIR] [--output DIR] [--host id]')
  else console.log(JSON.stringify({ ok: true, ...await stageAgentPacks({ source: values.source ? path.resolve(values.source) : undefined, output: values.output ? path.resolve(values.output) : undefined, hosts: values.host ? values.host.split(',') : undefined }) }))
}
