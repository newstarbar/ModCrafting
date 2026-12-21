import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { makeBundle, makeHome, repoRoot, run } from './helpers.mjs'
import { HOST_IDS, crushConfigDir, gooseConfigDir, zedConfigDir } from '../lib/hosts.mjs'
import { HELP } from '../lib/args.mjs'

const bundle = makeBundle('new-hosts')

/** helpers.mjs sets XDG_CONFIG_HOME to <home>/.config by default. */
function gooseFile(home, env = {}) {
  if (process.platform === 'win32') return path.join(home, 'AppData', 'Roaming', 'Block', 'goose', 'config', 'config.yaml')
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'goose', 'config.yaml')
}

function crushFile(home) {
  return path.join(home, '.config', 'crush', 'crush.json')
}

/** Zed uses the roaming AppData directory on Windows and XDG config elsewhere. */
function zedConfigDirectory(home) {
  return process.platform === 'win32' ? path.join(home, 'AppData', 'Roaming', 'Zed') : path.join(home, '.config', 'zed')
}

function clineStorageSettings(home, flavor = 'Code') {
  return path.join(home, 'AppData', 'Roaming', flavor, 'User', 'globalStorage', 'saoudrizwan.claude-dev', 'settings')
}

function rooStorageSettings(home, flavor = 'Code') {
  return path.join(home, 'AppData', 'Roaming', flavor, 'User', 'globalStorage', 'rooveterinaryinc.roo-cline', 'settings')
}

test('gemini installs MCP, rules and commands idempotently', () => {
  const home = makeHome('gemini')
  fs.mkdirSync(path.join(home, '.gemini'), { recursive: true })
  const first = run(['install', '--host', 'gemini', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(first.status, 0, first.stderr)
  const settings = JSON.parse(fs.readFileSync(path.join(home, '.gemini', 'settings.json'), 'utf8'))
  assert.ok(settings.mcpServers['modcrafting-fabric'])
  assert.match(fs.readFileSync(path.join(home, '.gemini', 'GEMINI.md'), 'utf8'), /modcrafting:begin/)
  assert.equal(fs.existsSync(path.join(home, '.gemini', 'commands', 'mc-build.toml')), true)
  const second = run(['install', '--host', 'gemini', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(second.status, 0, second.stderr)
  assert.equal(second.json.hosts[0].config.action, 'unchanged')
  assert.equal(second.json.hosts[0].rules[0].action, 'unchanged')
  assert.equal(second.json.hosts[0].commands[0].action, 'unchanged')
  // No-op records are not re-sent, but mergeRecords keeps the original three.
  const state = JSON.parse(fs.readFileSync(path.join(home, '.modcrafting', 'state.json'), 'utf8'))
  assert.equal(state.installs.gemini.commands.length, 3)
  const removed = run(['uninstall', '--host', 'gemini', '--json'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  assert.equal(fs.existsSync(path.join(home, '.gemini', 'commands', 'mc-build.toml')), false)
  const rulesFile = path.join(home, '.gemini', 'GEMINI.md')
  assert.equal(!fs.existsSync(rulesFile) || !fs.readFileSync(rulesFile, 'utf8').includes('modcrafting:begin'), true)
})

test('doctor reports installed rules and commands', () => {
  const home = makeHome('gemini-doctor')
  fs.mkdirSync(path.join(home, '.gemini'), { recursive: true })
  const installed = run(['install', '--host', 'gemini', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)

  const doctor = run(['doctor', '--host', 'gemini', '--json'], { home })
  assert.equal(doctor.status, 0, doctor.stderr)
  const host = doctor.json.hosts[0]
  assert.equal(host.capabilities.rules.supported, true)
  assert.equal(host.capabilities.rules.installed, 1)
  assert.equal(host.capabilities.rules.total, 1)
  assert.equal(host.capabilities.rules.current, true)
  assert.equal(host.capabilities.commands.supported, true)
  assert.equal(host.capabilities.commands.installed, 3)
  assert.equal(host.capabilities.commands.total, 3)
  assert.equal(host.rules[0].installed, true)
  assert.equal(host.commands[0].current, true)
  assert.equal(doctor.json.problems.some((problem) => /规则文件|命令文件/.test(problem)), false)
})

test('doctor surfaces an unreadable rule status instead of reporting clean', () => {
  const home = makeHome('gemini-doctor-conflict')
  fs.mkdirSync(path.join(home, '.gemini'), { recursive: true })
  const installed = run(['install', '--host', 'gemini', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)

  const rulesFile = path.join(home, '.gemini', 'GEMINI.md')
  fs.writeFileSync(rulesFile, fs.readFileSync(rulesFile, 'utf8').replace('<!-- modcrafting:end -->', ''))

  const doctor = run(['doctor', '--host', 'gemini', '--json'], { home })
  assert.equal(doctor.status, 3)
  assert.equal(doctor.json.ok, false)
  assert.match(doctor.json.hosts[0].capabilities.rules.error, /托管块/)
  assert.equal(doctor.json.problems.some((problem) => /规则状态无法读取/.test(problem)), true)
})

test('doctor reports a missing config file for an installed host', () => {
  const home = makeHome('gemini-missing-config')
  fs.mkdirSync(path.join(home, '.gemini'), { recursive: true })
  const installed = run(['install', '--host', 'gemini', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)

  fs.rmSync(path.join(home, '.gemini', 'settings.json'))

  const doctor = run(['doctor', '--host', 'gemini', '--json'], { home })
  assert.equal(doctor.status, 3)
  assert.equal(doctor.json.ok, false)
  assert.equal(doctor.json.problems.some((problem) => /已安装但配置里找不到条目/.test(problem)), true)
  // Rules and commands are still intact and must not be reported as unreadable.
  assert.equal(doctor.json.problems.some((problem) => /规则状态无法读取|命令状态无法读取/.test(problem)), false)
  assert.equal(doctor.json.hosts[0].capabilities.rules.error, undefined)
})

test('a per-host rule conflict does not abort uninstall or clear state', () => {
  const home = makeHome('gemini-conflict')
  fs.mkdirSync(path.join(home, '.gemini'), { recursive: true })
  for (const host of ['claude', 'gemini']) {
    const installed = run(['install', '--host', host, '--bundle-dir', bundle, '--json'], { home })
    assert.equal(installed.status, 0, installed.stderr)
  }

  const rulesFile = path.join(home, '.gemini', 'GEMINI.md')
  fs.writeFileSync(rulesFile, fs.readFileSync(rulesFile, 'utf8').replace('<!-- modcrafting:end -->', ''))

  // Explicit order: the failing host is processed first, the later host must still be handled.
  const removed = run(['uninstall', '--host', 'gemini', '--host', 'claude', '--json'], { home })
  assert.equal(removed.status, 3)
  assert.equal(removed.json.ok, false)
  const gemini = removed.json.hosts.find((item) => item.host === 'gemini')
  const claude = removed.json.hosts.find((item) => item.host === 'claude')
  assert.equal(gemini.code, 'CONFIG_CONFLICT')
  assert.match(gemini.error, /托管块/)
  assert.equal(claude.error, undefined)

  const stateFile = path.join(home, '.modcrafting', 'state.json')
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  assert.ok(state.installs.gemini)
  assert.equal(state.installs.claude, undefined)
  assert.match(fs.readFileSync(path.join(home, '.gemini', 'settings.json'), 'utf8'), /modcrafting-fabric/)

  // Retry after the user repairs the file: state clears and the uninstall succeeds.
  fs.writeFileSync(rulesFile, '# Project\n\nkeep me\n')
  const retry = run(['uninstall', '--host', 'gemini', '--json'], { home })
  assert.equal(retry.status, 0, retry.stderr)
  const after = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  assert.equal(after.installs.gemini, undefined)
})

test('install persists earlier hosts when a later host fails', () => {
  const home = makeHome('install-partial')
  fs.mkdirSync(path.join(home, '.gemini'), { recursive: true })
  fs.writeFileSync(path.join(home, '.gemini', 'GEMINI.md'), '<!-- modcrafting:begin -->\n')

  const failed = run(['install', '--host', 'claude', '--host', 'gemini', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(failed.status, 3)
  const state = JSON.parse(fs.readFileSync(path.join(home, '.modcrafting', 'state.json'), 'utf8'))
  assert.ok(state.installs.claude)
  assert.equal(state.installs.gemini, undefined)
})

test('kiro installs steering and optional hook', () => {
  const home = makeHome('kiro')
  const hookFile = path.join(home, '.kiro', 'hooks', 'modcrafting-session.json')
  const steeringFile = path.join(home, '.kiro', 'steering', 'modcrafting.md')
  fs.mkdirSync(path.join(home, '.kiro', 'settings'), { recursive: true })
  fs.mkdirSync(path.join(home, '.kiro', 'steering'), { recursive: true })
  const first = run(['install', '--host', 'kiro', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(first.status, 0, first.stderr)
  assert.equal(fs.existsSync(steeringFile), true)
  assert.match(fs.readFileSync(steeringFile, 'utf8'), /modcrafting:begin/)
  assert.equal(fs.existsSync(hookFile), false)
  // Hooks are opt-in: the plain install records none and creates no hook directory.
  assert.deepEqual(first.json.hosts[0].hooks, [])
  assert.equal(fs.existsSync(path.join(home, '.kiro', 'hooks')), false)
  const hooked = run(['install', '--host', 'kiro', '--bundle-dir', bundle, '--hooks', '--json'], { home })
  assert.equal(hooked.status, 0, hooked.stderr)
  assert.equal(fs.existsSync(hookFile), true)
  const document = JSON.parse(fs.readFileSync(hookFile, 'utf8'))
  assert.equal(document.version, 'v1')
  assert.equal(document.hooks.length, 1)
  assert.equal(document.hooks[0].trigger, 'SessionStart')
  assert.equal(document.hooks[0].action.type, 'agent')
  assert.match(document.hooks[0].action.prompt, /modcrafting_session/)
  assert.equal(document.hooks[0].enabled, true)
  const state = JSON.parse(fs.readFileSync(path.join(home, '.modcrafting', 'state.json'), 'utf8'))
  assert.equal(state.installs.kiro.hooks.length, 1)
  const again = run(['install', '--host', 'kiro', '--bundle-dir', bundle, '--hooks', '--json'], { home })
  assert.equal(again.status, 0, again.stderr)
  assert.equal(again.json.hosts[0].hooks[0].action, 'unchanged')
  const doctor = run(['doctor', '--host', 'kiro', '--json'], { home })
  assert.equal(doctor.status, 0, doctor.stderr)
  assert.equal(doctor.json.hosts[0].capabilities.hooks.supported, true)
  assert.equal(doctor.json.hosts[0].capabilities.hooks.installed, 1)
  assert.equal(doctor.json.hosts[0].capabilities.hooks.total, 1)
  assert.equal(doctor.json.hosts[0].capabilities.hooks.current, true)
  assert.equal(doctor.json.hosts[0].hooks[0].current, true)
  assert.equal(doctor.json.problems.some((problem) => /钩子/.test(problem)), false)
  const removed = run(['uninstall', '--host', 'kiro', '--json'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  assert.equal(removed.json.hosts[0].hooks.removed.length, 1)
  assert.equal(fs.existsSync(hookFile), false)
  assert.equal(!fs.existsSync(steeringFile) || !fs.readFileSync(steeringFile, 'utf8').includes('modcrafting:begin'), true)
})

test('kiro honours an absolute KIRO_HOME', () => {
  const home = makeHome('kiro-home')
  const custom = path.join(home, 'custom', 'kiro')
  fs.mkdirSync(path.join(custom, 'settings'), { recursive: true })
  fs.mkdirSync(path.join(custom, 'skills'), { recursive: true })
  fs.mkdirSync(path.join(custom, 'steering'), { recursive: true })
  const env = { KIRO_HOME: custom }

  const installed = run(['install', '--host', 'kiro', '--bundle-dir', bundle, '--hooks', '--json'], { home, env })
  assert.equal(installed.status, 0, installed.stderr)
  const settings = JSON.parse(fs.readFileSync(path.join(custom, 'settings', 'mcp.json'), 'utf8'))
  assert.ok(settings.mcpServers['modcrafting-fabric'])
  assert.equal(fs.existsSync(path.join(custom, 'skills', 'modcrafting-start', 'SKILL.md')), true)
  assert.match(fs.readFileSync(path.join(custom, 'steering', 'modcrafting.md'), 'utf8'), /modcrafting:begin/)
  assert.equal(fs.existsSync(path.join(custom, 'hooks', 'modcrafting-session.json')), true)
  assert.equal(fs.existsSync(path.join(home, '.kiro')), false)

  const doctor = run(['doctor', '--host', 'kiro', '--json'], { home, env })
  assert.equal(doctor.status, 0, doctor.stderr)
  const host = doctor.json.hosts[0]
  assert.equal(host.config.file, path.join(custom, 'settings', 'mcp.json'))
  assert.equal(host.config.hasEntry, true)
  assert.equal(host.capabilities.rules.installed, 1)
  assert.equal(host.capabilities.hooks.installed, 1)
  assert.equal(host.capabilities.hooks.current, true)

  const removed = run(['uninstall', '--host', 'kiro', '--json'], { home, env })
  assert.equal(removed.status, 0, removed.stderr)
  assert.equal(fs.existsSync(path.join(custom, 'hooks', 'modcrafting-session.json')), false)
  assert.equal(fs.existsSync(path.join(custom, 'steering', 'modcrafting.md')), false)
  assert.equal(fs.existsSync(path.join(custom, 'skills', 'modcrafting-start', 'SKILL.md')), false)
  assert.equal(fs.readFileSync(path.join(custom, 'settings', 'mcp.json'), 'utf8').includes('modcrafting-fabric'), false)
  assert.equal(fs.existsSync(path.join(home, '.kiro')), false)
})

test('kiro ignores a relative KIRO_HOME and falls back to ~/.kiro', () => {
  const home = makeHome('kiro-relative-home')
  fs.mkdirSync(path.join(home, '.kiro', 'settings'), { recursive: true })
  fs.mkdirSync(path.join(home, '.kiro', 'steering'), { recursive: true })
  const installed = run(['install', '--host', 'kiro', '--bundle-dir', bundle, '--json'], { home, env: { KIRO_HOME: 'relative/kiro' } })
  assert.equal(installed.status, 0, installed.stderr)
  assert.equal(fs.existsSync(path.join(home, '.kiro', 'settings', 'mcp.json')), true)
  assert.match(fs.readFileSync(path.join(home, '.kiro', 'steering', 'modcrafting.md'), 'utf8'), /modcrafting:begin/)
  assert.equal(fs.existsSync(path.join(repoRoot, 'relative', 'kiro')), false)
})

test('kiro ignores KIRO_HOME pointing at the home directory', () => {
  const home = makeHome('kiro-home-dir')
  fs.mkdirSync(path.join(home, '.kiro', 'settings'), { recursive: true })
  fs.mkdirSync(path.join(home, '.kiro', 'steering'), { recursive: true })
  const installed = run(['install', '--host', 'kiro', '--bundle-dir', bundle, '--json'], { home, env: { KIRO_HOME: home } })
  assert.equal(installed.status, 0, installed.stderr)
  assert.equal(fs.existsSync(path.join(home, '.kiro', 'settings', 'mcp.json')), true)
  assert.equal(fs.existsSync(path.join(home, 'settings', 'mcp.json')), false)
})

test('kiro ignores KIRO_HOME pointing at an ancestor of home', () => {
  const ancestor = makeHome('kiro-ancestor')
  const home = path.join(ancestor, 'home')
  fs.mkdirSync(path.join(home, 'AppData', 'Roaming'), { recursive: true })
  fs.mkdirSync(path.join(home, '.kiro', 'settings'), { recursive: true })
  fs.mkdirSync(path.join(home, '.kiro', 'steering'), { recursive: true })
  const installed = run(['install', '--host', 'kiro', '--bundle-dir', bundle, '--json'], { home, env: { KIRO_HOME: ancestor } })
  assert.equal(installed.status, 0, installed.stderr)
  assert.equal(fs.existsSync(path.join(home, '.kiro', 'settings', 'mcp.json')), true)
  assert.equal(fs.existsSync(path.join(ancestor, 'settings', 'mcp.json')), false)
})

test('kiro ignores KIRO_HOME pointing at the filesystem root', () => {
  const home = makeHome('kiro-root')
  fs.mkdirSync(path.join(home, '.kiro', 'settings'), { recursive: true })
  fs.mkdirSync(path.join(home, '.kiro', 'steering'), { recursive: true })
  const root = path.parse(home).root
  const installed = run(['install', '--host', 'kiro', '--bundle-dir', bundle, '--json'], { home, env: { KIRO_HOME: root } })
  assert.equal(installed.status, 0, installed.stderr)
  assert.equal(fs.existsSync(path.join(home, '.kiro', 'settings', 'mcp.json')), true)
  assert.equal(fs.existsSync(path.join(root, 'settings', 'mcp.json')), false)
})

test('an invalid KIRO_HOME does not make Kiro a strong detection', () => {
  const home = makeHome('kiro-detect-home')
  const result = run(['install', '--auto', '--bundle-dir', bundle, '--json'], { home, env: { KIRO_HOME: home } })
  assert.equal(result.status, 2)
  assert.equal(result.json.code, 'WEAK_HOST_EVIDENCE')
  assert.match(result.json.message, /弱证据/)
  assert.equal(fs.existsSync(path.join(home, '.kiro')), false)
})

test('kiro uninstall reports removed and kept hooks in human output', () => {
  const home = makeHome('kiro-human')
  const hookFile = path.join(home, '.kiro', 'hooks', 'modcrafting-session.json')
  fs.mkdirSync(path.join(home, '.kiro', 'settings'), { recursive: true })
  fs.mkdirSync(path.join(home, '.kiro', 'steering'), { recursive: true })
  const installed = run(['install', '--host', 'kiro', '--bundle-dir', bundle, '--hooks'], { home })
  assert.equal(installed.status, 0, installed.stderr)
  assert.match(installed.stdout, /钩子：1 个变更/)

  fs.writeFileSync(hookFile, '{"version":"v1","hooks":[]}\n')
  const kept = run(['uninstall', '--host', 'kiro'], { home })
  assert.equal(kept.status, 0, kept.stderr)
  assert.match(kept.stdout, /钩子：保留 1 个（文件已被修改，保留不删）/)
  assert.equal(fs.existsSync(hookFile), true)

  const again = run(['install', '--host', 'kiro', '--bundle-dir', bundle, '--hooks'], { home })
  assert.equal(again.status, 0, again.stderr)
  const removed = run(['uninstall', '--host', 'kiro'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  assert.match(removed.stdout, /钩子：删除 1 个/)
  assert.equal(fs.existsSync(hookFile), false)
})

test('qwen installs Markdown commands, goose uses YAML, amazon-q and crush write JSON', () => {
  const qwenHome = makeHome('qwen')
  fs.mkdirSync(path.join(qwenHome, '.qwen'), { recursive: true })
  const qwen = run(['install', '--host', 'qwen', '--bundle-dir', bundle, '--json'], { home: qwenHome })
  assert.equal(qwen.status, 0, qwen.stderr)
  assert.ok(JSON.parse(fs.readFileSync(path.join(qwenHome, '.qwen', 'settings.json'), 'utf8')).mcpServers['modcrafting-fabric'])
  const qwenCommand = path.join(qwenHome, '.qwen', 'commands', 'mc-test.md')
  assert.equal(fs.existsSync(qwenCommand), true)
  const qwenText = fs.readFileSync(qwenCommand, 'utf8')
  assert.match(qwenText, /\{\{args\}\}/)
  assert.equal(qwenText.includes('$ARGUMENTS'), false)
  assert.equal(qwenText.includes('argument-hint'), false)

  const gooseHome = makeHome('goose')
  fs.mkdirSync(path.dirname(gooseFile(gooseHome)), { recursive: true })
  const goose = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--json'], { home: gooseHome })
  assert.equal(goose.status, 0, goose.stderr)
  assert.match(fs.readFileSync(gooseFile(gooseHome), 'utf8'), /modcrafting-fabric/)

  const qHome = makeHome('amazon-q')
  fs.mkdirSync(path.join(qHome, '.aws', 'amazonq'), { recursive: true })
  const q = run(['install', '--host', 'amazon-q', '--bundle-dir', bundle, '--json'], { home: qHome })
  assert.equal(q.status, 0, q.stderr)
  assert.ok(JSON.parse(fs.readFileSync(path.join(qHome, '.aws', 'amazonq', 'mcp.json'), 'utf8')).mcpServers['modcrafting-fabric'])

  const crushHome = makeHome('crush')
  fs.mkdirSync(path.dirname(crushFile(crushHome)), { recursive: true })
  const crush = run(['install', '--host', 'crush', '--bundle-dir', bundle, '--json'], { home: crushHome })
  assert.equal(crush.status, 0, crush.stderr)
  assert.ok(JSON.parse(fs.readFileSync(crushFile(crushHome), 'utf8')).mcp['modcrafting-fabric'])
})

test('goose is idempotent, prints a snippet and removes only its block', () => {
  const home = makeHome('goose-lifecycle')
  const configFile = gooseFile(home)
  fs.mkdirSync(path.dirname(configFile), { recursive: true })

  const first = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(first.status, 0, first.stderr)
  const second = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(second.status, 0, second.stderr)
  assert.equal(second.json.hosts[0].config.action, 'unchanged')

  // `--print-snippet` is an install option; `mcp` always writes.
  const snippet = run(['install', '--print-snippet', '--host', 'goose', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(snippet.status, 0, snippet.stderr)
  assert.match(snippet.json.hosts[0].snippet, /extensions:/)
  assert.match(snippet.json.hosts[0].snippet, /cmd:/)

  const doctor = run(['doctor', '--host', 'goose', '--json'], { home })
  assert.equal(doctor.status, 0, doctor.stderr)
  assert.equal(doctor.json.hosts[0].config.hasEntry, true)

  const removed = run(['uninstall', '--host', 'goose', '--json'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  assert.equal(fs.readFileSync(configFile, 'utf8').includes('modcrafting-fabric'), false)
})

test('qwen, amazon-q and crush uninstall without leaving an entry', () => {
  const cases = [
    { host: 'qwen', label: 'qwen-uninstall', file: (home) => path.join(home, '.qwen', 'settings.json') },
    { host: 'amazon-q', label: 'amazon-q-uninstall', file: (home) => path.join(home, '.aws', 'amazonq', 'mcp.json') },
    { host: 'crush', label: 'crush-uninstall', file: crushFile }
  ]
  for (const item of cases) {
    const home = makeHome(item.label)
    const configFile = item.file(home)
    fs.mkdirSync(path.dirname(configFile), { recursive: true })
    const installed = run(['install', '--host', item.host, '--bundle-dir', bundle, '--json'], { home })
    assert.equal(installed.status, 0, installed.stderr)
    const removed = run(['uninstall', '--host', item.host, '--json'], { home })
    assert.equal(removed.status, 0, removed.stderr)
    assert.equal(fs.readFileSync(configFile, 'utf8').includes('modcrafting-fabric'), false)
  }
})

test('goose keeps CRLF and foreign extensions through install and uninstall', () => {
  const home = makeHome('goose-crlf')
  const configFile = gooseFile(home)
  fs.mkdirSync(path.dirname(configFile), { recursive: true })
  fs.writeFileSync(configFile, 'extensions:\r\n  other:\r\n    type: stdio\r\n    cmd: other\r\n')

  const installed = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)
  const written = fs.readFileSync(configFile, 'utf8')
  assert.match(written, /modcrafting-fabric:/)
  assert.equal(/(?<!\r)\n/.test(written), false)

  const removed = run(['uninstall', '--host', 'goose', '--json'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  const after = fs.readFileSync(configFile, 'utf8')
  assert.equal(after.includes('modcrafting-fabric'), false)
  assert.match(after, /other:\r\n/)
  assert.equal(/(?<!\r)\n/.test(after), false)
})

test('goose refuses flow style with a config conflict and leaves the file untouched', () => {
  const home = makeHome('goose-flow')
  const configFile = gooseFile(home)
  const original = 'extensions: {other: {type: stdio}}\n'
  fs.mkdirSync(path.dirname(configFile), { recursive: true })
  fs.writeFileSync(configFile, original)

  const result = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(result.status, 3)
  assert.equal(result.json.code, 'CONFIG_CONFLICT')
  assert.match(result.json.message, /flow|锚点/)
  assert.equal(fs.readFileSync(configFile, 'utf8'), original)
})

test('goose refuses ambiguous extension indentation without touching the file', () => {
  const variants = [
    'extensions:\n    other:\n      type: stdio\n',
    'extensions:\n   other:\n     type: stdio\n',
    'extensions:\n other:\n   type: stdio\n',
    'extensions:\n  - other\n'
  ]
  for (const [index, original] of variants.entries()) {
    const home = makeHome(`goose-indent-${index}`)
    const configFile = gooseFile(home)
    fs.mkdirSync(path.dirname(configFile), { recursive: true })
    fs.writeFileSync(configFile, original)
    const result = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--json'], { home })
    assert.equal(result.status, 3)
    assert.equal(result.json.code, 'CONFIG_CONFLICT')
    assert.equal(fs.readFileSync(configFile, 'utf8'), original)
  }

  const home = makeHome('goose-indent-ok')
  const configFile = gooseFile(home)
  fs.mkdirSync(path.dirname(configFile), { recursive: true })
  fs.writeFileSync(configFile, 'extensions:\n  other:\n    type: stdio\n')
  const result = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(result.status, 0, result.stderr)
  assert.match(fs.readFileSync(configFile, 'utf8'), /modcrafting-fabric:/)
})

test('goose dry-run previews the YAML without writing', () => {
  const home = makeHome('goose-dry-run')
  const configFile = gooseFile(home)
  fs.mkdirSync(path.dirname(configFile), { recursive: true })

  const result = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--dry-run', '--json'], { home })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.json.hosts[0].config.action, 'create')
  assert.match(result.json.hosts[0].config.preview, /modcrafting-fabric:/)
  assert.equal(fs.existsSync(configFile), false)
})

test('goose and crush config dirs follow the platform and absolute overrides', () => {
  const home = path.resolve('virtual-home')
  const base = { env: {}, home, appData: path.join(home, 'appdata'), configHome: path.join(home, 'config-home') }
  assert.equal(gooseConfigDir({ ...base, platform: 'win32' }), path.join(base.appData, 'Block', 'goose', 'config'))
  const xdg = path.join(home, 'xdg-config')
  assert.equal(gooseConfigDir({ ...base, platform: 'darwin', configHome: path.join(home, 'Library', 'Application Support') }), path.join(home, '.config', 'goose'))
  assert.equal(gooseConfigDir({ ...base, platform: 'darwin', env: { XDG_CONFIG_HOME: xdg } }), path.join(xdg, 'goose'))
  assert.equal(gooseConfigDir({ ...base, platform: 'linux' }), path.join(home, '.config', 'goose'))
  assert.equal(gooseConfigDir({ ...base, platform: 'linux', env: { XDG_CONFIG_HOME: xdg } }), path.join(xdg, 'goose'))
  const gooseRoot = path.resolve('goose-root')
  assert.equal(gooseConfigDir({ ...base, platform: 'linux', env: { GOOSE_PATH_ROOT: gooseRoot } }), path.join(gooseRoot, 'config'))
  assert.equal(gooseConfigDir({ ...base, platform: 'linux', env: { GOOSE_PATH_ROOT: 'relative' } }), path.join(home, '.config', 'goose'))
  assert.equal(gooseConfigDir({ ...base, platform: 'darwin', env: { XDG_CONFIG_HOME: 'relative' } }), path.join(home, '.config', 'goose'))

  assert.equal(crushConfigDir({ ...base, platform: 'linux', env: {} }), path.join(home, '.config', 'crush'))
  assert.equal(crushConfigDir({ ...base, platform: 'win32', env: { XDG_CONFIG_HOME: path.join(home, 'xdg') } }), path.join(home, 'xdg', 'crush'))
  const crushRoot = path.resolve('crush-root')
  assert.equal(crushConfigDir({ ...base, platform: 'linux', env: { CRUSH_GLOBAL_CONFIG: crushRoot } }), crushRoot)
  assert.equal(crushConfigDir({ ...base, platform: 'linux', env: { CRUSH_GLOBAL_CONFIG: 'relative' } }), path.join(home, '.config', 'crush'))
})

test('goose installs under the platform dir and honours GOOSE_PATH_ROOT', () => {
  const home = makeHome('goose-platform')
  const configFile = gooseFile(home)
  fs.mkdirSync(path.dirname(configFile), { recursive: true })
  const installed = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)
  assert.match(fs.readFileSync(configFile, 'utf8'), /modcrafting-fabric/)
  assert.equal(fs.existsSync(path.join(path.dirname(configFile), '.goosehints')), true)

  const doctor = run(['doctor', '--host', 'goose', '--json'], { home })
  assert.equal(doctor.status, 0, doctor.stderr)
  assert.equal(doctor.json.hosts[0].config.file, configFile)
  assert.equal(doctor.json.hosts[0].config.hasEntry, true)

  const removed = run(['uninstall', '--host', 'goose', '--json'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  assert.equal(fs.readFileSync(configFile, 'utf8').includes('modcrafting-fabric'), false)
  assert.equal(fs.existsSync(path.join(path.dirname(configFile), '.goosehints')), false)

  const rootHome = makeHome('goose-root')
  const root = path.join(rootHome, 'goose-root')
  fs.mkdirSync(path.join(root, 'config'), { recursive: true })
  const env = { GOOSE_PATH_ROOT: root }
  const overridden = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--json'], { home: rootHome, env })
  assert.equal(overridden.status, 0, overridden.stderr)
  const rootFile = path.join(root, 'config', 'config.yaml')
  assert.match(fs.readFileSync(rootFile, 'utf8'), /modcrafting-fabric/)
  assert.equal(fs.existsSync(path.join(root, 'config', '.goosehints')), true)
  const rootDoctor = run(['doctor', '--host', 'goose', '--json'], { home: rootHome, env })
  assert.equal(rootDoctor.json.hosts[0].config.file, rootFile)
  assert.equal(rootDoctor.json.hosts[0].config.hasEntry, true)
  const rootRemoved = run(['uninstall', '--host', 'goose', '--json'], { home: rootHome, env })
  assert.equal(rootRemoved.status, 0, rootRemoved.stderr)
  assert.equal(fs.readFileSync(rootFile, 'utf8').includes('modcrafting-fabric'), false)
  assert.equal(fs.existsSync(gooseFile(rootHome)), false)

  const relativeHome = makeHome('goose-relative')
  fs.mkdirSync(path.dirname(gooseFile(relativeHome)), { recursive: true })
  const relative = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--json'], { home: relativeHome, env: { GOOSE_PATH_ROOT: 'relative-goose' } })
  assert.equal(relative.status, 0, relative.stderr)
  assert.equal(fs.existsSync(gooseFile(relativeHome)), true)
  assert.equal(fs.existsSync(path.join(process.cwd(), 'relative-goose')), false)
})

test('goose follows an absolute XDG_CONFIG_HOME on macOS and Linux', { skip: process.platform === 'win32' }, () => {
  const home = makeHome('goose-xdg')
  const xdg = path.join(home, 'xdg-config')
  const configFile = path.join(xdg, 'goose', 'config.yaml')
  fs.mkdirSync(path.dirname(configFile), { recursive: true })
  const installed = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--json'], { home, env: { XDG_CONFIG_HOME: xdg } })
  assert.equal(installed.status, 0, installed.stderr)
  assert.match(fs.readFileSync(configFile, 'utf8'), /modcrafting-fabric/)
  assert.equal(fs.existsSync(path.join(path.dirname(configFile), '.goosehints')), true)
  assert.equal(fs.existsSync(gooseFile(home)), false)

  const doctor = run(['doctor', '--host', 'goose', '--json'], { home, env: { XDG_CONFIG_HOME: xdg } })
  assert.equal(doctor.status, 0, doctor.stderr)
  assert.equal(doctor.json.hosts[0].config.file, configFile)
  assert.equal(doctor.json.hosts[0].config.hasEntry, true)
})

test('crush uses the XDG config dir and honours CRUSH_GLOBAL_CONFIG', () => {
  const home = makeHome('crush-config')
  const configFile = crushFile(home)
  fs.mkdirSync(path.dirname(configFile), { recursive: true })
  const installed = run(['install', '--host', 'crush', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)
  assert.match(fs.readFileSync(configFile, 'utf8'), /modcrafting-fabric/)
  assert.equal(fs.existsSync(path.join(path.dirname(configFile), 'CRUSH.md')), true)

  const doctor = run(['doctor', '--host', 'crush', '--json'], { home })
  assert.equal(doctor.status, 0, doctor.stderr)
  assert.equal(doctor.json.hosts[0].config.file, configFile)
  assert.equal(doctor.json.hosts[0].config.hasEntry, true)

  const removed = run(['uninstall', '--host', 'crush', '--json'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  assert.equal(fs.readFileSync(configFile, 'utf8').includes('modcrafting-fabric'), false)
  assert.equal(fs.existsSync(path.join(path.dirname(configFile), 'CRUSH.md')), false)

  const rootHome = makeHome('crush-root')
  const directory = path.join(rootHome, 'crush-global')
  fs.mkdirSync(directory, { recursive: true })
  const env = { CRUSH_GLOBAL_CONFIG: directory }
  const overridden = run(['install', '--host', 'crush', '--bundle-dir', bundle, '--json'], { home: rootHome, env })
  assert.equal(overridden.status, 0, overridden.stderr)
  const rootFile = path.join(directory, 'crush.json')
  assert.match(fs.readFileSync(rootFile, 'utf8'), /modcrafting-fabric/)
  const rootDoctor = run(['doctor', '--host', 'crush', '--json'], { home: rootHome, env })
  assert.equal(rootDoctor.json.hosts[0].config.file, rootFile)
  assert.equal(rootDoctor.json.hosts[0].config.hasEntry, true)
  const rootRemoved = run(['uninstall', '--host', 'crush', '--json'], { home: rootHome, env })
  assert.equal(rootRemoved.status, 0, rootRemoved.stderr)
  assert.equal(fs.readFileSync(rootFile, 'utf8').includes('modcrafting-fabric'), false)
  assert.equal(fs.existsSync(crushFile(rootHome)), false)

  const relativeHome = makeHome('crush-relative')
  fs.mkdirSync(path.dirname(crushFile(relativeHome)), { recursive: true })
  const relative = run(['install', '--host', 'crush', '--bundle-dir', bundle, '--json'], { home: relativeHome, env: { CRUSH_GLOBAL_CONFIG: 'relative-crush' } })
  assert.equal(relative.status, 0, relative.stderr)
  assert.equal(fs.existsSync(crushFile(relativeHome)), true)
  assert.equal(fs.existsSync(path.join(process.cwd(), 'relative-crush')), false)
})

test('qwen backs up edits, rejects symlinked directories and reports stale commands', () => {
  const home = makeHome('qwen-regressions')
  fs.mkdirSync(path.join(home, '.qwen'), { recursive: true })
  const installed = run(['install', '--host', 'qwen', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)

  const commandFile = path.join(home, '.qwen', 'commands', 'mc-build.md')
  fs.appendFileSync(commandFile, '\nuser edit\n')
  const second = run(['install', '--host', 'qwen', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(second.status, 0, second.stderr)
  const record = second.json.hosts[0].commands.find((item) => item.file === commandFile)
  assert.equal(record.action, 'updated')
  const backupDir = path.join(home, '.modcrafting', 'backups', 'qwen')
  assert.ok(fs.readdirSync(backupDir).some((name) => name.startsWith('mc-build.md.') && name.endsWith('.bak')))

  fs.appendFileSync(commandFile, '\nuser edit again\n')
  const doctor = run(['doctor', '--host', 'qwen', '--json'], { home })
  assert.equal(doctor.status, 3)
  const stale = doctor.json.hosts[0].commands.find((item) => item.file === commandFile)
  assert.equal(stale.current, false)
  assert.equal(doctor.json.problems.some((problem) => /命令文件不是最新版本/.test(problem)), true)

  const symlinkHome = makeHome('qwen-symlink')
  const real = path.join(symlinkHome, 'real-qwen')
  fs.mkdirSync(real)
  fs.symlinkSync(real, path.join(symlinkHome, '.qwen'), process.platform === 'win32' ? 'junction' : 'dir')
  const blocked = run(['install', '--host', 'qwen', '--bundle-dir', bundle, '--json'], { home: symlinkHome })
  assert.equal(blocked.status, 1)
  assert.match(blocked.json.message, /符号链接|junction/)
  assert.equal(fs.existsSync(path.join(real, 'settings.json')), false)
})

test('amazon-q has no global rules and round-trips project rules', () => {
  const home = makeHome('amazon-q-rules')
  fs.mkdirSync(path.join(home, '.aws', 'amazonq'), { recursive: true })
  const globalInstall = run(['install', '--host', 'amazon-q', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(globalInstall.status, 0, globalInstall.stderr)
  assert.equal(fs.existsSync(path.join(home, '.aws', 'amazonq', 'AGENTS.md')), false)

  const project = makeHome('amazon-q-project')
  const rulesFile = path.join(project, '.amazonq', 'rules', 'modcrafting.md')
  const installed = run(['install', '--host', 'amazon-q', '--bundle-dir', bundle, '--project', '--json'], { home, cwd: project })
  assert.equal(installed.status, 0, installed.stderr)
  assert.equal(fs.existsSync(rulesFile), true)
  assert.match(fs.readFileSync(rulesFile, 'utf8'), /modcrafting:begin/)
  const again = run(['install', '--host', 'amazon-q', '--bundle-dir', bundle, '--project', '--json'], { home, cwd: project })
  assert.equal(again.status, 0, again.stderr)
  assert.equal(again.json.hosts[0].rules[0].action, 'unchanged')

  const removed = run(['uninstall', '--host', 'amazon-q', '--json'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  assert.equal(fs.existsSync(rulesFile), false)
})

test('HELP lists every host id', () => {
  for (const id of HOST_IDS) assert.ok(HELP.includes(id), `HELP 缺少宿主 ${id}`)
})

test('an identical pre-existing command file is not claimed and survives uninstall', () => {
  const home = makeHome('gemini-untouched-command')
  const commandsDir = path.join(home, '.gemini', 'commands')
  const buildFile = path.join(commandsDir, 'mc-build.toml')
  fs.mkdirSync(path.join(home, '.gemini'), { recursive: true })

  const first = run(['install', '--host', 'gemini', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(first.status, 0, first.stderr)
  const content = fs.readFileSync(buildFile, 'utf8')
  const clean = run(['uninstall', '--host', 'gemini', '--json'], { home })
  assert.equal(clean.status, 0, clean.stderr)
  assert.equal(fs.existsSync(buildFile), false)

  fs.mkdirSync(commandsDir, { recursive: true })
  fs.writeFileSync(buildFile, content)
  const again = run(['install', '--host', 'gemini', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(again.status, 0, again.stderr)
  const record = again.json.hosts[0].commands.find((item) => item.file === buildFile)
  assert.equal(record.action, 'unchanged')

  const removed = run(['uninstall', '--host', 'gemini', '--json'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  assert.equal(fs.existsSync(buildFile), true)
})

test('cline writes MCP under ~/.cline/data and creates workflows only', () => {
  const home = makeHome('cline')
  const dataSettings = path.join(home, '.cline', 'data', 'settings')
  fs.mkdirSync(dataSettings, { recursive: true })
  const mcpFile = path.join(dataSettings, 'cline_mcp_settings.json')

  const first = run(['install', '--host', 'cline', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(first.status, 0, first.stderr)
  const document = JSON.parse(fs.readFileSync(mcpFile, 'utf8'))
  const entry = document.mcpServers['modcrafting-fabric']
  assert.ok(entry)
  assert.equal(entry.command, process.execPath)
  assert.deepEqual(entry.args, [path.join(bundle, 'dist', 'mcp-server.js'), '--web'])
  assert.equal(entry.env.MODCRAFTING_DATA, path.join(home, '.modcrafting', 'data', 'cline'))
  assert.equal(entry.type, undefined)

  const workflow = path.join(home, '.cline', 'workflows', 'mc-build.md')
  assert.equal(fs.existsSync(workflow), true)
  const workflowText = fs.readFileSync(workflow, 'utf8')
  assert.ok(workflowText.includes('本次消息中说明的工程路径或需求'))
  assert.ok(workflowText.includes('优先使用 本次消息中说明的工程路径或需求，否则使用当前工作目录'))
  assert.equal(workflowText.includes('$ARGUMENTS'), false)
  assert.equal(workflowText.includes('{{args}}'), false)
  assert.equal(workflowText.includes('argument-hint'), false)
  // The rules directory does not exist yet, so documented Cline must not create it.
  assert.equal(fs.existsSync(path.join(home, '.cline', 'rules')), false)

  const second = run(['install', '--host', 'cline', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(second.status, 0, second.stderr)
  assert.equal(second.json.hosts[0].config.action, 'unchanged')
  assert.equal(second.json.hosts[0].commands[0].action, 'unchanged')

  const removed = run(['uninstall', '--host', 'cline', '--json'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  assert.equal(fs.readFileSync(mcpFile, 'utf8').includes('modcrafting-fabric'), false)
  assert.equal(fs.existsSync(workflow), false)
})

test('cline falls back to an existing VS Code globalStorage file', () => {
  const home = makeHome('cline-fallback')
  const settings = clineStorageSettings(home)
  fs.mkdirSync(settings, { recursive: true })
  const fallbackFile = path.join(settings, 'cline_mcp_settings.json')
  fs.writeFileSync(fallbackFile, `${JSON.stringify({ mcpServers: { other: { command: 'other' } } }, null, 2)}\n`)

  const installed = run(['install', '--host', 'cline', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)
  const document = JSON.parse(fs.readFileSync(fallbackFile, 'utf8'))
  assert.ok(document.mcpServers['modcrafting-fabric'])
  assert.ok(document.mcpServers.other)
  assert.equal(fs.existsSync(path.join(home, '.cline', 'data', 'settings', 'cline_mcp_settings.json')), false)
})

test('cline honours an absolute CLINE_DATA_DIR', () => {
  const home = makeHome('cline-data')
  const dataRoot = path.join(home, 'custom-cline-data')
  fs.mkdirSync(path.join(dataRoot, 'settings'), { recursive: true })

  const installed = run(['install', '--host', 'cline', '--bundle-dir', bundle, '--json'], { home, env: { CLINE_DATA_DIR: dataRoot } })
  assert.equal(installed.status, 0, installed.stderr)
  assert.ok(JSON.parse(fs.readFileSync(path.join(dataRoot, 'settings', 'cline_mcp_settings.json'), 'utf8')).mcpServers['modcrafting-fabric'])
  assert.equal(fs.existsSync(path.join(home, '.cline', 'data', 'settings', 'cline_mcp_settings.json')), false)
})

test('roo writes globalStorage MCP and project rules only', () => {
  const home = makeHome('roo')
  const settings = rooStorageSettings(home)
  fs.mkdirSync(settings, { recursive: true })
  const mcpFile = path.join(settings, 'mcp_settings.json')

  const installed = run(['install', '--host', 'roo', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)
  assert.ok(JSON.parse(fs.readFileSync(mcpFile, 'utf8')).mcpServers['modcrafting-fabric'])
  // ~/.roo does not exist; documented Roo must not create its rules directory.
  assert.equal(fs.existsSync(path.join(home, '.roo', 'rules')), false)

  const project = makeHome('roo-project')
  const projectInstall = run(['install', '--host', 'roo', '--bundle-dir', bundle, '--project', '--json'], { home, cwd: project })
  assert.equal(projectInstall.status, 0, projectInstall.stderr)
  const rulesFile = path.join(project, '.roo', 'rules', 'modcrafting.md')
  assert.equal(fs.existsSync(rulesFile), true)
  assert.match(fs.readFileSync(rulesFile, 'utf8'), /modcrafting:begin/)

  const removed = run(['uninstall', '--host', 'roo', '--json'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  assert.equal(fs.readFileSync(mcpFile, 'utf8').includes('modcrafting-fabric'), false)
  assert.equal(!fs.existsSync(rulesFile) || !fs.readFileSync(rulesFile, 'utf8').includes('modcrafting:begin'), true)
})

test('junie writes ~/.junie/mcp/mcp.json and AGENTS.md, honouring JUNIE_HOME', () => {
  const home = makeHome('junie')
  fs.mkdirSync(path.join(home, '.junie', 'mcp'), { recursive: true })
  const installed = run(['install', '--host', 'junie', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)
  assert.ok(JSON.parse(fs.readFileSync(path.join(home, '.junie', 'mcp', 'mcp.json'), 'utf8')).mcpServers['modcrafting-fabric'])
  const agentsFile = path.join(home, '.junie', 'AGENTS.md')
  assert.equal(fs.existsSync(agentsFile), true)
  assert.match(fs.readFileSync(agentsFile, 'utf8'), /modcrafting:begin/)
  assert.equal(fs.existsSync(path.join(home, '.junie', 'guidelines.md')), false)

  const overrideHome = makeHome('junie-home')
  const custom = path.join(overrideHome, 'custom', 'junie')
  fs.mkdirSync(path.join(custom, 'mcp'), { recursive: true })
  const overridden = run(['install', '--host', 'junie', '--bundle-dir', bundle, '--json'], { home: overrideHome, env: { JUNIE_HOME: custom } })
  assert.equal(overridden.status, 0, overridden.stderr)
  assert.ok(JSON.parse(fs.readFileSync(path.join(custom, 'mcp', 'mcp.json'), 'utf8')).mcpServers['modcrafting-fabric'])
  assert.match(fs.readFileSync(path.join(custom, 'AGENTS.md'), 'utf8'), /modcrafting:begin/)
  assert.equal(fs.existsSync(path.join(overrideHome, '.junie', 'mcp', 'mcp.json')), false)
})

test('zed preserves settings, writes flat context_servers and creates AGENTS.md', () => {
  const home = makeHome('zed')
  const configDir = zedConfigDirectory(home)
  fs.mkdirSync(configDir, { recursive: true })
  const settingsFile = path.join(configDir, 'settings.json')
  fs.writeFileSync(settingsFile, `${JSON.stringify({ theme: 'One Dark' }, null, 2)}\n`)

  const installed = run(['install', '--host', 'zed', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)
  const document = JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
  assert.equal(document.theme, 'One Dark')
  const entry = document.context_servers['modcrafting-fabric']
  assert.equal(entry.source, 'custom')
  assert.equal(entry.command, process.execPath)
  assert.deepEqual(entry.args, [path.join(bundle, 'dist', 'mcp-server.js'), '--web'])
  assert.equal(entry.env.MODCRAFTING_DATA, path.join(home, '.modcrafting', 'data', 'zed'))
  assert.equal(entry.command?.path, undefined)
  const agentsFile = path.join(configDir, 'AGENTS.md')
  assert.equal(fs.existsSync(agentsFile), true)
  assert.match(fs.readFileSync(agentsFile, 'utf8'), /modcrafting:begin/)

  const removed = run(['uninstall', '--host', 'zed', '--json'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  const after = JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
  assert.equal(after.theme, 'One Dark')
  assert.equal(after.context_servers?.['modcrafting-fabric'], undefined)
})

test('zed refuses comment-bearing JSONC without touching the file', () => {
  const home = makeHome('zed-jsonc')
  const configDir = zedConfigDirectory(home)
  fs.mkdirSync(configDir, { recursive: true })
  const settingsFile = path.join(configDir, 'settings.json')
  const original = '{\n  // Zed 设置允许注释\n  "theme": "One Dark"\n}\n'
  fs.writeFileSync(settingsFile, original)

  const failed = run(['install', '--host', 'zed', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(failed.status, 3)
  assert.equal(failed.json.code, 'CONFIG_INVALID')
  assert.equal(fs.readFileSync(settingsFile, 'utf8'), original)
  assert.equal(fs.existsSync(path.join(configDir, 'AGENTS.md')), false)
})

test('warp writes ~/.warp/.mcp.json and project WARP.md', () => {
  const home = makeHome('warp')
  fs.mkdirSync(path.join(home, '.warp'), { recursive: true })
  const mcpFile = path.join(home, '.warp', '.mcp.json')

  const installed = run(['install', '--host', 'warp', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)
  assert.ok(JSON.parse(fs.readFileSync(mcpFile, 'utf8')).mcpServers['modcrafting-fabric'])

  const project = makeHome('warp-project')
  const projectInstall = run(['install', '--host', 'warp', '--bundle-dir', bundle, '--project', '--json'], { home, cwd: project })
  assert.equal(projectInstall.status, 0, projectInstall.stderr)
  const rulesFile = path.join(project, 'WARP.md')
  assert.equal(fs.existsSync(rulesFile), true)
  assert.match(fs.readFileSync(rulesFile, 'utf8'), /modcrafting:begin/)

  const removed = run(['uninstall', '--host', 'warp', '--json'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  assert.equal(fs.readFileSync(mcpFile, 'utf8').includes('modcrafting-fabric'), false)
  assert.equal(!fs.existsSync(rulesFile) || !fs.readFileSync(rulesFile, 'utf8').includes('modcrafting:begin'), true)
})

test('zed config dir follows Zed XDG rules on every platform', () => {
  const home = path.resolve('virtual-home')
  const base = {
    env: {},
    home,
    appData: path.join(home, 'appdata'),
    configHome: path.join(home, 'Library', 'Application Support')
  }
  // macOS uses ~/.config/zed, not ~/Library/Application Support.
  assert.equal(zedConfigDir({ ...base, platform: 'darwin' }), path.join(home, '.config', 'zed'))
  const xdg = path.join(home, 'xdg-config')
  assert.equal(zedConfigDir({ ...base, platform: 'darwin', env: { XDG_CONFIG_HOME: xdg } }), path.join(xdg, 'zed'))
  assert.equal(zedConfigDir({ ...base, platform: 'linux' }), path.join(home, '.config', 'zed'))
  assert.equal(zedConfigDir({ ...base, platform: 'linux', env: { XDG_CONFIG_HOME: 'relative' } }), path.join(home, '.config', 'zed'))
  assert.equal(zedConfigDir({ ...base, platform: 'win32' }), path.join(base.appData, 'Zed'))
})

test('cline honours an absolute CLINE_MCP_SETTINGS_PATH over globalStorage', () => {
  const home = makeHome('cline-settings-path')
  const customDir = path.join(home, 'custom', 'cline-settings')
  fs.mkdirSync(customDir, { recursive: true })
  const customFile = path.join(customDir, 'cline_mcp_settings.json')
  const legacyFile = path.join(clineStorageSettings(home), 'cline_mcp_settings.json')
  fs.mkdirSync(path.dirname(legacyFile), { recursive: true })
  fs.writeFileSync(legacyFile, `${JSON.stringify({ mcpServers: { other: { command: 'other' } } }, null, 2)}\n`)
  const legacyBefore = fs.readFileSync(legacyFile, 'utf8')

  const installed = run(['install', '--host', 'cline', '--bundle-dir', bundle, '--json'], {
    home,
    env: { CLINE_MCP_SETTINGS_PATH: customFile }
  })
  assert.equal(installed.status, 0, installed.stderr)
  assert.ok(JSON.parse(fs.readFileSync(customFile, 'utf8')).mcpServers['modcrafting-fabric'])
  assert.equal(fs.readFileSync(legacyFile, 'utf8'), legacyBefore)
})

test('cline honours an absolute CLINE_DIR and keeps legacy globalStorage untouched', () => {
  const home = makeHome('cline-dir')
  const root = path.join(home, 'custom-cline')
  fs.mkdirSync(path.join(root, 'data', 'settings'), { recursive: true })
  const legacyFile = path.join(clineStorageSettings(home), 'cline_mcp_settings.json')
  fs.mkdirSync(path.dirname(legacyFile), { recursive: true })
  fs.writeFileSync(legacyFile, `${JSON.stringify({ mcpServers: { other: { command: 'other' } } }, null, 2)}\n`)
  const legacyBefore = fs.readFileSync(legacyFile, 'utf8')

  const installed = run(['install', '--host', 'cline', '--bundle-dir', bundle, '--json'], { home, env: { CLINE_DIR: root } })
  assert.equal(installed.status, 0, installed.stderr)
  assert.ok(JSON.parse(fs.readFileSync(path.join(root, 'data', 'settings', 'cline_mcp_settings.json'), 'utf8')).mcpServers['modcrafting-fabric'])
  assert.equal(fs.readFileSync(legacyFile, 'utf8'), legacyBefore)
  assert.equal(fs.existsSync(path.join(home, '.cline', 'data', 'settings', 'cline_mcp_settings.json')), false)
})

test('cline fails instead of creating a missing settings directory', () => {
  const home = makeHome('cline-missing')
  const failed = run(['install', '--host', 'cline', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(failed.status, 5)
  assert.equal(failed.json.code, 'UNSUPPORTED_HOST')
  assert.equal(fs.existsSync(path.join(home, '.cline')), false)
})

test('roo-code alias writes an existing Insiders globalStorage file', () => {
  const home = makeHome('roo-insiders')
  const settings = rooStorageSettings(home, 'Code - Insiders')
  fs.mkdirSync(settings, { recursive: true })
  const file = path.join(settings, 'mcp_settings.json')
  fs.writeFileSync(file, `${JSON.stringify({ mcpServers: { other: { command: 'other' } } }, null, 2)}\n`)

  const installed = run(['install', '--host', 'roo-code', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)
  const document = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.ok(document.mcpServers['modcrafting-fabric'])
  assert.ok(document.mcpServers.other)
  assert.equal(fs.existsSync(path.join(rooStorageSettings(home), 'mcp_settings.json')), false)
})

test('zed refuses a trailing-comma JSONC file without touching it', () => {
  const home = makeHome('zed-jsonc-trailing')
  const configDir = zedConfigDirectory(home)
  fs.mkdirSync(configDir, { recursive: true })
  const settingsFile = path.join(configDir, 'settings.json')
  const original = '{\n  "theme": "One Dark",\n}\n'
  fs.writeFileSync(settingsFile, original)

  const failed = run(['install', '--host', 'zed', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(failed.status, 3)
  assert.equal(failed.json.code, 'CONFIG_INVALID')
  assert.equal(fs.readFileSync(settingsFile, 'utf8'), original)
  assert.equal(fs.existsSync(path.join(configDir, 'AGENTS.md')), false)
})

test('claude-desktop auto-detects, writes the Claude Desktop config with an absolute node path, and preserves other servers', () => {
  const home = makeHome('claude-desktop')
  const directory = path.join(home, 'AppData', 'Roaming', 'Claude')
  fs.mkdirSync(directory, { recursive: true })
  const file = path.join(directory, 'claude_desktop_config.json')
  fs.writeFileSync(file, `${JSON.stringify({
    mcpServers: { github: { command: 'npx', args: ['-y', 'github-mcp'] } },
    preferences: { theme: 'dark' }
  }, null, 2)}\n`)

  const installed = run(['install', '--auto', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)
  assert.equal(installed.json.hosts[0].host, 'claude-desktop')
  const document = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.deepEqual(document.preferences, { theme: 'dark' })
  assert.deepEqual(document.mcpServers.github, { command: 'npx', args: ['-y', 'github-mcp'] })
  const entry = document.mcpServers['modcrafting-fabric']
  assert.equal(entry.command, process.execPath)
  assert.equal(path.isAbsolute(entry.command), true)
  assert.match(entry.args[0], /mcp-server\.js$/)
  assert.equal(entry.args.at(-1), '--web')
  assert.equal(path.isAbsolute(entry.env.MODCRAFTING_DATA), true)

  const again = run(['install', '--host', 'claude-desktop', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(again.status, 0, again.stderr)
  assert.equal(again.json.hosts[0].config.action, 'unchanged')

  const removed = run(['uninstall', '--host', 'claude-desktop', '--json'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  const after = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(after.mcpServers['modcrafting-fabric'], undefined)
  assert.ok(after.mcpServers.github)
})

test('claude-desktop creates the Claude directory when explicitly requested', () => {
  const home = makeHome('claude-desktop-new')
  const file = path.join(home, 'AppData', 'Roaming', 'Claude', 'claude_desktop_config.json')
  assert.equal(fs.existsSync(file), false)
  const installed = run(['install', '--host', 'claude-desktop', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)
  assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers['modcrafting-fabric'])
})
