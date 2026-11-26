import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { stageAgentPacks } from './stage-agent-packs.mjs'
import { validateAgentPacks } from './validate-agent-packs.mjs'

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

test('stages and validates Gemini and Kiro packs', async () => {
  const f = await staged()
  assert.equal(f.result.packs.length, 2)
  assert.equal(existsSync(path.join(f.output, 'gemini-cli', 'gemini-extension.json')), true)
  assert.equal(existsSync(path.join(f.output, 'kiro', 'POWER.md')), true)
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
  assert.throws(() => validateAgentPacks(version.output), /unresolved template token/)
  const args = await staged()
  await writeFile(path.join(args.output, 'gemini-cli', 'GEMINI.md'), '# {{args}}\n')
  assert.throws(() => validateAgentPacks(args.output), /unresolved template token/)
  const toml = await staged()
  await writeFile(path.join(toml.output, 'gemini-cli', 'commands', 'mc-build.toml'), 'description = "x"\nprompt = """\n$ARGUMENTS\n"""\n')
  assert.throws(() => validateAgentPacks(toml.output), /TOML command still contains \$ARGUMENTS/)
})

test('rejects personal absolute paths', async () => {
  const drive = await staged()
  await writeFile(path.join(drive.output, 'gemini-cli', 'GEMINI.md'), '# ModCrafting\n\nC:\\Users\\alice\\mods\n')
  assert.throws(() => validateAgentPacks(drive.output), /contains a personal absolute path/)
  const home = await staged()
  await writeFile(path.join(home.output, 'gemini-cli', 'GEMINI.md'), '# ModCrafting\n\n/home/alice/mods\n')
  assert.throws(() => validateAgentPacks(home.output), /contains a personal absolute path/)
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
    /AGENT_PACKS_UNKNOWN_HOST: nope\. Available hosts: gemini, kiro/
  )
})

test('CLI notes that a partial --host output cannot pass the default validator', async () => {
  const f = await fixture()
  const result = spawnSync(process.execPath, [SCRIPT, '--source', f.source, '--output', f.output, '--host', 'gemini'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /"ok":true/)
  assert.match(result.stdout, /note: partial output cannot pass the default validator/)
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
