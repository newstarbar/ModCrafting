import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PACKS } from './pack-registry.mjs'
import { assertSafeOutput, stageAgentPacks } from './stage-agent-packs.mjs'
import { validateAgentPacks } from './validate-agent-packs.mjs'
import { SKILL_NAMES } from '../../packages/modcrafting-cli/lib/hosts.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SCRIPT = path.join(root, 'scripts/hosts/stage-agent-packs.mjs')
const roots = []

test.after(async () => {
  for (const directory of roots) await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'mc-packs-'))
  roots.push(directory)
  const source = path.join(directory, 'plugin')
  const files = {
    '.codex-plugin/plugin.json': JSON.stringify({ name: 'modcrafting-fabric', version: '0.2.2' }),
    'dist/mcp-server.js': '// bundle\n',
    'LICENSE': 'license\n',
    'THIRD_PARTY_NOTICES.txt': 'notices\n',
    'assets/modcrafting.png': 'png\n',
    'skills/modcrafting-plan/SKILL.md': '---\nname: modcrafting-plan\ndescription: test\n---\n',
    'skills/modcrafting-start/SKILL.md': '---\nname: modcrafting-start\ndescription: test\n---\n',
    'skills/fabric-mod-development/SKILL.md': '---\nname: fabric-mod-development\ndescription: test\n---\n',
    'skills/fabric-game-validation/SKILL.md': '---\nname: fabric-game-validation\ndescription: test\n---\n'
  }
  for (const [relative, text] of Object.entries(files)) {
    const file = path.join(source, relative)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, text)
  }
  return { root: directory, source, output: path.join(directory, 'packs') }
}

async function staged(options = {}) {
  const f = await fixture()
  const result = await stageAgentPacks({ source: f.source, output: f.output, ...options })
  return { ...f, result }
}

const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'))
const linkDirectory = (target, link) => symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir')

test('every advertised skill exists and the plan skill carries the anti-interception route', async () => {
  for (const name of SKILL_NAMES) {
    const file = path.join(root, 'plugins/modcrafting-fabric/skills', name, 'SKILL.md')
    assert.equal(existsSync(file), true, `${name}/SKILL.md is missing`)
    const text = await readFile(file, 'utf8')
    assert.match(text, new RegExp(`^---\\r?\\nname: ${name}\\r?\\n`, 'm'))
    assert.match(text, /description:/)
  }
  const plan = await readFile(path.join(root, 'plugins/modcrafting-fabric/skills/modcrafting-plan/SKILL.md'), 'utf8')
  for (const trigger of ['整合包', '复刻', '还原', 'brainstorming', '用户批准规划前']) assert.match(plan, new RegExp(trigger))
  const start = await readFile(path.join(root, 'plugins/modcrafting-fabric/skills/modcrafting-start/SKILL.md'), 'utf8')
  assert.match(start, /modcrafting-plan/)
  assert.match(start, /整合包/)
  const rules = await readFile(path.join(root, 'packages/modcrafting-cli/lib/rules.mjs'), 'utf8')
  assert.match(rules, /modcrafting-plan/)
})

test('plan skill keeps the two-file, source-reviewed, base-pack contract', async () => {
  const plan = await readFile(path.join(root, 'plugins/modcrafting-fabric/skills/modcrafting-plan/SKILL.md'), 'utf8')
  for (const required of [
    'plan.agent.md',
    'plan.md',
    '源码复盘',
    '需求 × 源码证据',
    '底座包',
    '垂直切片',
    '内容冻结',
    '决策日志',
    '用户版',
    'Agent 版',
    '测试矩阵',
    '模组总清单',
    '前置依赖',
    '客户端/服务端',
    '许可证',
    '交表前确认',
    '玩家实际能玩到',
    '用户批准规划前',
    '客户端渲染',
    '批准规划',
    'resolve_comment'
  ]) assert.match(plan, new RegExp(required), `plan skill must keep: ${required}`)
  assert.match(plan, /拒绝空话与“待定”占位/)
  assert.doesNotMatch(plan, /固定 8 段/)
  assert.doesNotMatch(plan, /方案阶段就把整包规划完整/)
  assert.doesNotMatch(plan, /方案确认前必须填满/)
})

test('stages and validates installable and starter packs', async () => {
  const f = await staged()
  assert.equal(f.result.packs.length, 11)
  assert.equal(existsSync(path.join(f.output, 'gemini-cli', 'gemini-extension.json')), true)
  assert.equal(existsSync(path.join(f.output, 'kiro', 'POWER.md')), true)
  assert.equal(existsSync(path.join(f.output, 'qwen-code', 'qwen-extension.json')), true)
  assert.equal(existsSync(path.join(f.output, 'amazon-q', '.amazonq', 'rules', 'modcrafting.md')), true)
  assert.equal(existsSync(path.join(f.output, 'goose', 'AGENTS.md')), true)
  assert.equal(existsSync(path.join(f.output, 'crush', 'CRUSH.md')), true)
  assert.equal(existsSync(path.join(f.output, 'cline', '.cline', 'rules', 'modcrafting.md')), true)
  assert.equal(existsSync(path.join(f.output, 'cline', '.cline', 'workflows', 'mc-build.md')), true)
  assert.equal(existsSync(path.join(f.output, 'roo-code', '.roo', 'rules', 'modcrafting.md')), true)
  assert.equal(existsSync(path.join(f.output, 'roo-code', '.roo', 'commands', 'mc-build.md')), true)
  assert.equal(existsSync(path.join(f.output, 'junie', '.junie', 'AGENTS.md')), true)
  assert.equal(existsSync(path.join(f.output, 'zed', '.rules')), true)
  assert.equal(existsSync(path.join(f.output, 'zed', 'settings-snippet.json')), true)
  assert.equal(existsSync(path.join(f.output, 'warp', 'WARP.md')), true)
  const pack = await readJson(path.join(f.output, 'gemini-cli', 'pack.json'))
  assert.equal(pack.version, '0.2.2')
  assert.equal(pack.host, 'gemini')
  assert.equal((await readJson(path.join(f.output, 'gemini-cli', 'gemini-extension.json'))).version, '0.2.2')
  validateAgentPacks(f.output)
})

test('gemini pack carries three TOML commands with the runtime args placeholder', async () => {
  const f = await staged()
  const pack = await readJson(path.join(f.output, 'gemini-cli', 'pack.json'))
  for (const name of ['mc-inspect', 'mc-build', 'mc-test']) {
    const relative = `commands/${name}.toml`
    const text = await readFile(path.join(f.output, 'gemini-cli', relative), 'utf8')
    assert.match(text, /\{\{args\}\}/)
    assert.doesNotMatch(text, /\$ARGUMENTS/)
    assert.ok(pack.files[relative], `manifest missing ${relative}`)
  }
  assert.equal(Object.keys(pack.files).filter((file) => file.startsWith('commands/')).length, 3)
})

test('qwen pack carries Markdown commands with {{args}} and no argument-hint', async () => {
  const f = await staged()
  const pack = await readJson(path.join(f.output, 'qwen-code', 'pack.json'))
  for (const name of ['mc-inspect', 'mc-build', 'mc-test']) {
    const relative = `commands/${name}.md`
    const text = await readFile(path.join(f.output, 'qwen-code', relative), 'utf8')
    assert.match(text, /\{\{args\}\}/)
    assert.doesNotMatch(text, /\$ARGUMENTS/)
    assert.doesNotMatch(text, /argument-hint/)
    assert.ok(pack.files[relative], `manifest missing ${relative}`)
  }
  assert.equal(Object.keys(pack.files).filter((file) => file.startsWith('commands/')).length, 3)
})

test('rejects the wrong placeholder in a Qwen Markdown command', async () => {
  const f = await staged()
  const file = path.join(f.output, 'qwen-code', 'commands', 'mc-build.md')
  await writeFile(file, '---\ndescription: "x"\n---\n\n$ARGUMENTS\n')
  assert.throws(() => validateAgentPacks(f.output), /qwen-code: commands\/mc-build\.md: command still contains \$ARGUMENTS/)
})

test('cline pack carries Markdown workflows without argument substitution', async () => {
  const f = await staged()
  const pack = await readJson(path.join(f.output, 'cline', 'pack.json'))
  for (const name of ['mc-inspect', 'mc-build', 'mc-test']) {
    const relative = `.cline/workflows/${name}.md`
    const text = await readFile(path.join(f.output, 'cline', relative), 'utf8')
    assert.ok(text.includes('本次消息中说明的工程路径或需求'), `missing Cline phrase in ${relative}`)
    assert.doesNotMatch(text, /\$ARGUMENTS/)
    assert.doesNotMatch(text, /\{\{args\}\}/)
    assert.doesNotMatch(text, /argument-hint/)
    assert.ok(pack.files[relative], `manifest missing ${relative}`)
  }
  const build = await readFile(path.join(f.output, 'cline', '.cline', 'workflows', 'mc-build.md'), 'utf8')
  assert.ok(build.includes('优先使用 本次消息中说明的工程路径或需求，否则使用当前工作目录'))
  const inspect = await readFile(path.join(f.output, 'cline', '.cline', 'workflows', 'mc-inspect.md'), 'utf8')
  assert.ok(inspect.includes('使用 本次消息中说明的工程路径或需求；省略时使用当前工作目录'))
  assert.equal(Object.keys(pack.files).filter((file) => file.startsWith('.cline/workflows/')).length, 3)
  validateAgentPacks(f.output)
})

test('roo pack carries Markdown commands with the runtime placeholder', async () => {
  const f = await staged()
  const pack = await readJson(path.join(f.output, 'roo-code', 'pack.json'))
  for (const name of ['mc-inspect', 'mc-build', 'mc-test']) {
    const relative = `.roo/commands/${name}.md`
    const text = await readFile(path.join(f.output, 'roo-code', relative), 'utf8')
    assert.match(text, /\$ARGUMENTS/)
    assert.doesNotMatch(text, /\{\{args\}\}/)
    assert.match(text, /argument-hint/)
    assert.ok(pack.files[relative], `manifest missing ${relative}`)
  }
  assert.equal(Object.keys(pack.files).filter((file) => file.startsWith('.roo/commands/')).length, 3)
  validateAgentPacks(f.output)
})

test('rejects both placeholders in a Cline workflow', async () => {
  const args = await staged()
  await writeFile(path.join(args.output, 'cline', '.cline', 'workflows', 'mc-build.md'), '---\ndescription: "x"\n---\n\n$ARGUMENTS\n')
  assert.throws(() => validateAgentPacks(args.output), /cline: \.cline\/workflows\/mc-build\.md: command still contains \$ARGUMENTS/)
  const templated = await staged()
  await writeFile(path.join(templated.output, 'cline', '.cline', 'workflows', 'mc-build.md'), '---\ndescription: "x"\n---\n\n{{args}}\n')
  assert.throws(() => validateAgentPacks(templated.output), /cline: \.cline\/workflows\/mc-build\.md: command still contains \{\{args\}\}/)
})

test('starter packs register their rules file', async () => {
  const f = await staged()
  const cases = [
    ['amazon-q', '.amazonq/rules/modcrafting.md'],
    ['goose', 'AGENTS.md'],
    ['crush', 'CRUSH.md'],
    ['cline', '.cline/rules/modcrafting.md'],
    ['roo-code', '.roo/rules/modcrafting.md'],
    ['junie', '.junie/AGENTS.md'],
    ['zed', '.rules'],
    ['warp', 'WARP.md']
  ]
  for (const [id, rules] of cases) {
    const pack = await readJson(path.join(f.output, id, 'pack.json'))
    assert.equal(pack.kind, 'starter')
    assert.ok(pack.files[rules], `${id} manifest missing ${rules}`)
    assert.match(await readFile(path.join(f.output, id, 'README.md'), 'utf8'), /不是可一键安装的宿主扩展/)
  }
  const goose = await readFile(path.join(f.output, 'goose', 'README.md'), 'utf8')
  assert.match(goose, /\.goosehints/)
  const crush = await readFile(path.join(f.output, 'crush', 'README.md'), 'utf8')
  assert.match(crush, /CRUSH\.md/)
  const amazon = await readFile(path.join(f.output, 'amazon-q', 'README.md'), 'utf8')
  assert.match(amazon, /没有官方全局规则机制/)
  validateAgentPacks(f.output)
})

test('starter READMEs point at global rules or explain the UI-only path', async () => {
  const f = await staged()
  const warp = await readFile(path.join(f.output, 'warp', 'README.md'), 'utf8')
  assert.match(warp, /Settings → AI → Rules/)
  assert.match(warp, /Warp Drive/)
  assert.doesNotMatch(warp, /没有官方全局规则机制/)
  const junie = await readFile(path.join(f.output, 'junie', 'README.md'), 'utf8')
  assert.ok(junie.includes('~/.junie/AGENTS.md'))
  const zed = await readFile(path.join(f.output, 'zed', 'README.md'), 'utf8')
  assert.ok(zed.includes('~/.config/zed/AGENTS.md'))
  assert.ok(zed.includes('%APPDATA%\\Zed\\AGENTS.md'))
  validateAgentPacks(f.output)
})

test('starter snippets use each host’s native MCP shape', async () => {
  const f = await staged()
  const amazon = await readJson(path.join(f.output, 'amazon-q', 'mcp-snippet.json'))
  assert.deepEqual(amazon, {
    mcpServers: {
      'modcrafting-fabric': {
        command: 'npx',
        args: ['-y', 'modcrafting-mcp@0.2.2', '--web'],
        env: { MODCRAFTING_DATA: '<absolute path to a writable data directory>' }
      }
    }
  })
  const goose = await readFile(path.join(f.output, 'goose', 'config-snippet.yaml'), 'utf8')
  assert.match(goose, /^extensions:\n  modcrafting-fabric:\n    type: stdio\n    cmd: "npx"\n    args:\n      - "-y"\n      - "modcrafting-mcp@0\.2\.2"\n      - "--web"\n    envs:\n      MODCRAFTING_DATA: "<absolute path to a writable data directory>"\n    enabled: true\n$/)
  const crush = await readJson(path.join(f.output, 'crush', 'config-snippet.json'))
  assert.deepEqual(crush, {
    mcp: {
      'modcrafting-fabric': {
        type: 'stdio',
        command: 'npx',
        args: ['-y', 'modcrafting-mcp@0.2.2', '--web'],
        env: { MODCRAFTING_DATA: '<absolute path to a writable data directory>' }
      }
    }
  })
  const zed = await readJson(path.join(f.output, 'zed', 'settings-snippet.json'))
  assert.deepEqual(zed, {
    context_servers: {
      'modcrafting-fabric': {
        source: 'custom',
        command: 'npx',
        args: ['-y', 'modcrafting-mcp@0.2.2', '--web'],
        env: { MODCRAFTING_DATA: '<absolute path to a writable data directory>' }
      }
    }
  })
  const mcpServersShape = {
    mcpServers: {
      'modcrafting-fabric': {
        command: 'npx',
        args: ['-y', 'modcrafting-mcp@0.2.2', '--web'],
        env: { MODCRAFTING_DATA: '<absolute path to a writable data directory>' }
      }
    }
  }
  for (const id of ['cline', 'roo-code', 'junie', 'warp']) {
    assert.deepEqual(await readJson(path.join(f.output, id, 'mcp-snippet.json')), mcpServersShape, `${id} snippet shape`)
  }
  const files = [
    ['amazon-q', 'mcp-snippet.json'],
    ['goose', 'config-snippet.yaml'],
    ['crush', 'config-snippet.json'],
    ['cline', 'mcp-snippet.json'],
    ['roo-code', 'mcp-snippet.json'],
    ['junie', 'mcp-snippet.json'],
    ['zed', 'settings-snippet.json'],
    ['warp', 'mcp-snippet.json']
  ]
  for (const [id, file] of files) {
    const pack = await readJson(path.join(f.output, id, 'pack.json'))
    assert.ok(pack.files[file], `${id} manifest missing ${file}`)
    assert.ok((await readFile(path.join(f.output, id, 'README.md'), 'utf8')).includes(`\`${file}\``), `${id} README missing ${file}`)
  }
  validateAgentPacks(f.output)
})

test('stage rejects an unsafe starter snippet before creating the output', async () => {
  const f = await fixture()
  const starter = {
    host: 'starter-test',
    id: 'starter-test',
    kind: 'starter',
    template: null,
    required: [],
    snippet: { file: '../snippet.json', kind: 'mcpServers' },
    rules: 'AGENTS.md',
    commands: null
  }
  PACKS.push(starter)
  try {
    await assert.rejects(stageAgentPacks({ source: f.source, output: f.output }), /AGENT_PACKS_STARTER_SNIPPET: starter-test/)
  } finally {
    PACKS.splice(PACKS.indexOf(starter), 1)
  }
  assert.equal(existsSync(f.output), false)
})

test('renders only template files, never shared skill content', async () => {
  const f = await fixture()
  const skill = path.join(f.source, 'skills/modcrafting-start/SKILL.md')
  await writeFile(skill, '---\nname: modcrafting-start\ndescription: test\n---\n\n{{VERSION}}\n')
  await stageAgentPacks({ source: f.source, output: f.output })
  const stagedSkill = await readFile(path.join(f.output, 'gemini-cli', 'skills/modcrafting-start/SKILL.md'), 'utf8')
  assert.match(stagedSkill, /\{\{VERSION\}\}/)
})

test('rejects a hash mismatch', async () => {
  const f = await staged()
  await writeFile(path.join(f.output, 'gemini-cli', 'GEMINI.md'), '# changed\n')
  assert.throws(() => validateAgentPacks(f.output), /hash mismatch GEMINI\.md/)
})

test('rejects an extra file that the manifest does not register', async () => {
  const f = await staged()
  await writeFile(path.join(f.output, 'gemini-cli', 'EXTRA.md'), 'extra\n')
  assert.throws(() => validateAgentPacks(f.output), /unregistered file EXTRA\.md/)
})

test('rejects a missing required file', async () => {
  const f = await staged()
  await rm(path.join(f.output, 'kiro', 'POWER.md'))
  assert.throws(() => validateAgentPacks(f.output), /kiro: missing POWER\.md/)
})

test('rejects unresolved template tokens', async () => {
  const version = await staged()
  await writeFile(path.join(version.output, 'gemini-cli', 'GEMINI.md'), '# {{VERSION}}\n')
  assert.throws(() => validateAgentPacks(version.output), /gemini-cli: GEMINI\.md: unresolved template token/)
  const args = await staged()
  await writeFile(path.join(args.output, 'gemini-cli', 'GEMINI.md'), '# {{args}}\n')
  assert.throws(() => validateAgentPacks(args.output), /gemini-cli: GEMINI\.md: unresolved template token/)
  const toml = await staged()
  await writeFile(path.join(toml.output, 'gemini-cli', 'commands', 'mc-build.toml'), 'description = "x"\nprompt = """\n$ARGUMENTS\n"""\n')
  assert.throws(() => validateAgentPacks(toml.output), /gemini-cli: commands\/mc-build\.toml: TOML command still contains \$ARGUMENTS/)
})

test('rejects personal absolute paths', async () => {
  const drive = await staged()
  await writeFile(path.join(drive.output, 'gemini-cli', 'GEMINI.md'), '# ModCrafting\n\nC:\\Users\\alice\\mods\n')
  assert.throws(() => validateAgentPacks(drive.output), /gemini-cli: GEMINI\.md: contains a personal absolute path/)
  const home = await staged()
  await writeFile(path.join(home.output, 'gemini-cli', 'GEMINI.md'), '# ModCrafting\n\n/home/alice/mods\n')
  assert.throws(() => validateAgentPacks(home.output), /gemini-cli: GEMINI\.md: contains a personal absolute path/)
})

test('does not treat URL paths as personal absolute paths', async () => {
  const f = await staged()
  await writeFile(path.join(f.output, 'gemini-cli', 'GEMINI.md'), 'See https://example.com/Users/alice/page for details.\n')
  assert.throws(() => validateAgentPacks(f.output), (error) => /hash mismatch GEMINI\.md/.test(error.message) && !/personal absolute path/.test(error.message))
})

test('stage refuses junctions and symlinks in the source tree', async () => {
  const f = await fixture()
  await linkDirectory(path.join(f.source, 'assets'), path.join(f.source, 'skills', 'unsafe-link'))
  await assert.rejects(stageAgentPacks({ source: f.source, output: f.output }), /AGENT_PACKS_UNSAFE_ENTRY/)
  assert.equal(existsSync(f.output), false)
})

test('validator refuses junctions and symlinks inside a pack', async () => {
  const f = await staged()
  await linkDirectory(path.join(f.output, 'gemini-cli', 'assets'), path.join(f.output, 'gemini-cli', 'linked'))
  assert.throws(() => validateAgentPacks(f.output), /junction\/symlink is not allowed/)
})

test('repeated stage produces byte-identical manifests', async () => {
  const f = await fixture()
  const first = path.join(f.root, 'out-a')
  const second = path.join(f.root, 'out-b')
  await stageAgentPacks({ source: f.source, output: first })
  await stageAgentPacks({ source: f.source, output: second })
  assert.deepEqual(
    await readFile(path.join(first, 'gemini-cli', 'pack.json')),
    await readFile(path.join(second, 'gemini-cli', 'pack.json'))
  )
})

test('--host limits staging and unknown hosts fail with the available list', async () => {
  const f = await fixture()
  await stageAgentPacks({ source: f.source, output: f.output, hosts: ['gemini'] })
  assert.equal(existsSync(path.join(f.output, 'gemini-cli')), true)
  assert.equal(existsSync(path.join(f.output, 'kiro')), false)
  await assert.rejects(
    stageAgentPacks({ source: f.source, output: path.join(f.root, 'other'), hosts: ['nope'] }),
    /AGENT_PACKS_UNKNOWN_HOST: nope\. Available hosts: gemini, kiro, qwen, amazon-q, goose, crush, cline, roo, junie, zed, warp/
  )
})

test('CLI notes on stderr that a partial --host output cannot pass the default validator', async () => {
  const f = await fixture()
  const result = spawnSync(process.execPath, [SCRIPT, '--source', f.source, '--output', f.output, '--host', 'gemini'], { encoding: 'utf8', windowsHide: true })
  assert.equal(result.status, 0, result.stderr)
  const stdout = result.stdout.trim().split('\n')
  assert.equal(stdout.length, 1)
  assert.equal(JSON.parse(stdout[0]).ok, true)
  assert.match(result.stderr, /note: partial output cannot pass the default validator/)
})

test('refuses to clean an existing external output directory', async () => {
  const f = await fixture()
  const existing = path.join(f.root, 'existing-output')
  await mkdir(existing)
  await writeFile(path.join(existing, 'user.txt'), 'keep\n')
  await assert.rejects(stageAgentPacks({ source: f.source, output: existing }), /AGENT_PACKS_OUTPUT_EXISTS/)
  assert.equal(await readFile(path.join(existing, 'user.txt'), 'utf8'), 'keep\n')
})

test('refuses an output that contains or equals the source', async () => {
  const f = await fixture()
  await assert.rejects(stageAgentPacks({ source: f.source, output: f.root }), /AGENT_PACKS_UNSAFE_OUTPUT/)
  assert.equal(existsSync(path.join(f.source, 'dist', 'mcp-server.js')), true)
  await assert.rejects(stageAgentPacks({ source: f.source, output: f.source }), /AGENT_PACKS_UNSAFE_OUTPUT/)
  assert.equal(existsSync(path.join(f.source, 'dist', 'mcp-server.js')), true)
})

test('validates the source manifest before creating the output', async () => {
  const f = await fixture()
  await writeFile(path.join(f.source, '.codex-plugin/plugin.json'), '{')
  await assert.rejects(stageAgentPacks({ source: f.source, output: f.output }), /AGENT_PACKS_INVALID_PLUGIN_MANIFEST/)
  assert.equal(existsSync(f.output), false)
})

test('assertSafeOutput rejects unsafe paths before any cleanup', async () => {
  const f = await fixture()
  const temp = path.join(root, 'temp')
  await assert.rejects(assertSafeOutput(temp, f.source), /AGENT_PACKS_UNSAFE_OUTPUT/)
  if (process.platform === 'win32') {
    await assert.rejects(assertSafeOutput(path.join(root, 'TEMP'), f.source), /AGENT_PACKS_UNSAFE_OUTPUT/)
  }
  await assert.rejects(assertSafeOutput(f.source, f.source), /AGENT_PACKS_UNSAFE_OUTPUT/)
  await assert.rejects(assertSafeOutput(f.root, f.source), /AGENT_PACKS_UNSAFE_OUTPUT/)
  await assert.rejects(assertSafeOutput(path.dirname(root), f.source), /AGENT_PACKS_UNSAFE_OUTPUT/)
  const guarded = path.join(f.root, 'guarded-output')
  await assert.rejects(assertSafeOutput(guarded, f.source, { cwd: path.join(guarded, 'project') }), /AGENT_PACKS_UNSAFE_OUTPUT/)
  await assert.rejects(assertSafeOutput(guarded, f.source, { home: path.join(guarded, 'home') }), /AGENT_PACKS_UNSAFE_OUTPUT/)
  const existing = path.join(f.root, 'existing')
  await mkdir(existing)
  await assert.rejects(assertSafeOutput(existing, f.source), /AGENT_PACKS_OUTPUT_EXISTS/)
})

test('assertSafeOutput only allows cleanup inside temp/agent-packs', async () => {
  const f = await fixture()
  const packsRoot = path.join(root, 'temp/agent-packs')
  await mkdir(packsRoot, { recursive: true })
  await assert.doesNotReject(assertSafeOutput(packsRoot, f.source))
  const child = await mkdtemp(path.join(packsRoot, 'mc-safe-'))
  try {
    await assert.doesNotReject(assertSafeOutput(child, f.source))
  } finally {
    await rm(child, { recursive: true, force: true })
  }
})

test('stage refuses a symlinked source root', async () => {
  const f = await fixture()
  const linkedSource = path.join(f.root, 'linked-source')
  await linkDirectory(f.source, linkedSource)
  await assert.rejects(stageAgentPacks({ source: linkedSource, output: f.output }), /AGENT_PACKS_UNSAFE_ENTRY/)
  assert.equal(existsSync(f.output), false)
})

test('validator refuses a symlinked input root', async () => {
  const f = await staged()
  const linkedRoot = path.join(f.root, 'linked-root')
  await linkDirectory(f.output, linkedRoot)
  assert.throws(() => validateAgentPacks(linkedRoot), /root: .*junction\/symlink is not allowed/)
})

test('validator refuses a symlinked pack directory', async () => {
  const f = await staged()
  const moved = path.join(f.root, 'gemini-moved')
  await rename(path.join(f.output, 'gemini-cli'), moved)
  await linkDirectory(moved, path.join(f.output, 'gemini-cli'))
  assert.throws(() => validateAgentPacks(f.output), /gemini-cli: junction\/symlink is not allowed/)
})

test('requires licenses and assets to be present and registered', async () => {
  const f = await staged()
  const manifestFile = path.join(f.output, 'gemini-cli', 'pack.json')
  const manifest = await readJson(manifestFile)
  await rm(path.join(f.output, 'gemini-cli', 'LICENSE'))
  await rm(path.join(f.output, 'gemini-cli', 'assets', 'modcrafting.png'))
  delete manifest.files.LICENSE
  delete manifest.files['assets/modcrafting.png']
  await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`)
  assert.throws(() => validateAgentPacks(f.output), (error) => /gemini-cli: missing LICENSE/.test(error.message) && /gemini-cli: missing assets\/modcrafting\.png/.test(error.message))
})

test('stage rejects unsafe starter rules before creating the output', async () => {
  const f = await fixture()
  const starter = { host: 'starter-test', id: 'starter-test', kind: 'starter', template: null, required: [], rules: '../evil.md', commands: null }
  PACKS.push(starter)
  try {
    await assert.rejects(stageAgentPacks({ source: f.source, output: f.output }), /AGENT_PACKS_STARTER_RULES: starter-test/)
  } finally {
    PACKS.splice(PACKS.indexOf(starter), 1)
  }
  assert.equal(existsSync(f.output), false)
})
