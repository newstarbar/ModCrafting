#!/usr/bin/env node
/**
 * Materialise the Claude Code plugin + marketplace entry that live in git, so
 * `claude plugin marketplace add newstarbar/ModCrafting` works without the
 * bundle being committed.
 *
 * The plugin is intentionally thin: it points at the published npm package
 * (`npx modcrafting-mcp@<version>`) instead of shipping dist/mcp-server.js.
 * `--check` fails instead of writing, which keeps the three committed version
 * strings from drifting.
 */
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const fabric = path.join(root, 'plugins/modcrafting-fabric')
const plugin = path.join(root, 'plugins/modcrafting-claude')
const marketplace = path.join(root, '.claude-plugin/marketplace.json')

async function render() {
  const manifest = JSON.parse(await readFile(path.join(fabric, '.codex-plugin/plugin.json'), 'utf8'))
  const version = manifest.version
  const pluginManifest = {
    name: 'modcrafting-fabric',
    description: 'Develop Minecraft mods across Fabric, NeoForge and Forge (Fabric 1.21.4 default), and author modpacks from Claude Code.',
    version,
    author: manifest.author,
    homepage: manifest.homepage,
    repository: manifest.repository,
    license: manifest.license,
    keywords: manifest.keywords
  }
  // `--web` starts the browser workbench; without it modcrafting_open_workbench returns WORKBENCH_DISABLED.
  const mcp = {
    mcpServers: {
      'modcrafting-fabric': {
        command: 'npx',
        args: ['-y', `modcrafting-mcp@${version}`, '--web']
      }
    }
  }
  const index = {
    name: 'modcrafting',
    owner: { name: 'newstarbar', url: 'https://github.com/newstarbar' },
    plugins: [{
      name: 'modcrafting-fabric',
      source: './plugins/modcrafting-claude',
      description: 'Fabric 1.21.4 主线，支持 NeoForge / Forge 多加载器工程与内容生成、整合包创作、构建与测试报告（MCP + Skills）。',
      version,
      author: manifest.author,
      homepage: manifest.homepage,
      keywords: manifest.keywords,
      category: 'developer-tools'
    }]
  }
  const skills = (await readdir(path.join(fabric, 'skills'), { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
  const hooksJson = `${JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/user-prompt-submit.mjs"', timeout: 5 }] }] } }, null, 2)}\n`
  return { version, pluginManifest, mcp, index, skills, hooksJson }
}

export async function stageClaude({ check = false } = {}) {
  const { version, pluginManifest, mcp, index, skills, hooksJson } = await render()
  const outputs = new Map([
    [path.join(plugin, '.claude-plugin/plugin.json'), `${JSON.stringify(pluginManifest, null, 2)}\n`],
    [path.join(plugin, '.mcp.json'), `${JSON.stringify(mcp, null, 2)}\n`],
    [path.join(plugin, 'README.md'), `# ModCrafting Fabric for Claude Code\n\n安装：\n\n\`\`\`\n/plugin marketplace add newstarbar/ModCrafting\n/plugin install modcrafting-fabric@modcrafting\n\`\`\`\n\n首次启动时 Claude Code 通过 \`npx -y modcrafting-mcp@${version} --web\` 拉起 MCP，技能随插件加载；\`--web\` 会启动可视化工作台。\n需要绝对 node 路径、离线安装或多宿主管理时改用安装器：\n\n\`\`\`\nnpx -y modcrafting@latest install --host claude\n\`\`\`\n`],
    [marketplace, `${JSON.stringify(index, null, 2)}\n`],
    [path.join(plugin, 'hooks/hooks.json'), hooksJson]
  ])
  const copies = new Map()
  for (const name of skills) copies.set(path.join(plugin, 'skills', name, 'SKILL.md'), path.join(fabric, 'skills', name, 'SKILL.md'))
  copies.set(path.join(plugin, 'hooks/user-prompt-submit.mjs'), path.join(fabric, 'hooks/user-prompt-submit.mjs'))

  // Git normalises EOL on checkout (Windows runners get CRLF), so drift is a
  // content comparison, not a byte comparison.
  const normalize = (value) => (value === undefined ? undefined : value.replace(/\r\n/g, '\n'))
  const drift = []
  for (const [file, content] of outputs) {
    if (check) {
      const current = existsSync(file) ? await readFile(file, 'utf8') : undefined
      if (normalize(current) !== normalize(content)) drift.push(path.relative(root, file))
    } else {
      await mkdir(path.dirname(file), { recursive: true })
      await writeFile(file, content)
    }
  }
  for (const [target, source] of copies) {
    if (check) {
      const current = existsSync(target) ? await readFile(target, 'utf8') : undefined
      if (normalize(current) !== normalize(await readFile(source, 'utf8'))) drift.push(path.relative(root, target))
    } else {
      await mkdir(path.dirname(target), { recursive: true })
      await copyFile(source, target)
    }
  }
  if (check && drift.length) throw new Error(`Claude 插件文件已漂移，运行 pnpm run claude:stage 重新生成：\n${drift.join('\n')}`)
  return { ok: true, version, check, files: [...outputs.keys(), ...copies.keys()].map((file) => path.relative(root, file)) }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { check: { type: 'boolean' }, help: { type: 'boolean' } } })
  if (values.help) console.log('Usage: claude:stage [--check]. Generates the thin Claude Code plugin and marketplace entry (no bundle committed).')
  else console.log(JSON.stringify(await stageClaude({ check: Boolean(values.check) })))
}
