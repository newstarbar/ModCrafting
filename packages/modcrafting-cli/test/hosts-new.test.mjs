import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { makeBundle, makeHome, repoRoot, run } from './helpers.mjs'

const bundle = makeBundle('new-hosts')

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

test('qwen installs commands, goose uses YAML, amazon-q and crush write JSON', () => {
  const qwenHome = makeHome('qwen')
  fs.mkdirSync(path.join(qwenHome, '.qwen'), { recursive: true })
  const qwen = run(['install', '--host', 'qwen', '--bundle-dir', bundle, '--json'], { home: qwenHome })
  assert.equal(qwen.status, 0, qwen.stderr)
  assert.equal(fs.existsSync(path.join(qwenHome, '.qwen', 'commands', 'mc-test.toml')), true)

  const gooseHome = makeHome('goose')
  fs.mkdirSync(path.join(gooseHome, '.config', 'goose'), { recursive: true })
  const goose = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--json'], { home: gooseHome })
  assert.equal(goose.status, 0, goose.stderr)
  assert.match(fs.readFileSync(path.join(gooseHome, '.config', 'goose', 'config.yaml'), 'utf8'), /modcrafting-fabric/)

  const qHome = makeHome('amazon-q')
  fs.mkdirSync(path.join(qHome, '.aws', 'amazonq'), { recursive: true })
  const q = run(['install', '--host', 'amazon-q', '--bundle-dir', bundle, '--json'], { home: qHome })
  assert.equal(q.status, 0, q.stderr)
  assert.ok(JSON.parse(fs.readFileSync(path.join(qHome, '.aws', 'amazonq', 'mcp.json'), 'utf8')).mcpServers['modcrafting-fabric'])

  const crushHome = makeHome('crush')
  fs.mkdirSync(path.join(crushHome, '.config', 'crush'), { recursive: true })
  const crush = run(['install', '--host', 'crush', '--bundle-dir', bundle, '--json'], { home: crushHome })
  assert.equal(crush.status, 0, crush.stderr)
  assert.ok(JSON.parse(fs.readFileSync(path.join(crushHome, '.config', 'crush', 'crush.json'), 'utf8')).mcp['modcrafting-fabric'])
})

test('goose is idempotent, prints a snippet and removes only its block', () => {
  const home = makeHome('goose-lifecycle')
  const configFile = path.join(home, '.config', 'goose', 'config.yaml')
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
    { host: 'qwen', label: 'qwen-uninstall', dir: '.qwen', file: 'settings.json' },
    { host: 'amazon-q', label: 'amazon-q-uninstall', dir: '.aws/amazonq', file: 'mcp.json' },
    { host: 'crush', label: 'crush-uninstall', dir: '.config/crush', file: 'crush.json' }
  ]
  for (const item of cases) {
    const home = makeHome(item.label)
    const configFile = path.join(home, ...item.dir.split('/'), item.file)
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
  const configFile = path.join(home, '.config', 'goose', 'config.yaml')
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
  const configFile = path.join(home, '.config', 'goose', 'config.yaml')
  const original = 'extensions: {other: {type: stdio}}\n'
  fs.mkdirSync(path.dirname(configFile), { recursive: true })
  fs.writeFileSync(configFile, original)

  const result = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(result.status, 3)
  assert.equal(result.json.code, 'CONFIG_CONFLICT')
  assert.match(result.json.message, /flow|锚点/)
  assert.equal(fs.readFileSync(configFile, 'utf8'), original)
})

test('goose dry-run previews the YAML without writing', () => {
  const home = makeHome('goose-dry-run')
  const configFile = path.join(home, '.config', 'goose', 'config.yaml')
  fs.mkdirSync(path.dirname(configFile), { recursive: true })

  const result = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--dry-run', '--json'], { home })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.json.hosts[0].config.action, 'create')
  assert.match(result.json.hosts[0].config.preview, /modcrafting-fabric:/)
  assert.equal(fs.existsSync(configFile), false)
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
