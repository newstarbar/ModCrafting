import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { stageAgentPacks } from './stage-agent-packs.mjs'
import { validateAgentPacks } from './validate-agent-packs.mjs'

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mc-packs-'))
  const source = path.join(root, 'plugin')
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
  return { root, source, output: path.join(root, 'packs') }
}

test('stages and validates Gemini and Kiro packs', async () => {
  const f = await fixture()
  const result = await stageAgentPacks({ source: f.source, output: f.output })
  assert.equal(result.packs.length, 2)
  assert.equal(existsSync(path.join(f.output, 'gemini-cli', 'gemini-extension.json')), true)
  assert.equal(existsSync(path.join(f.output, 'kiro', 'POWER.md')), true)
  const pack = JSON.parse(await readFile(path.join(f.output, 'gemini-cli', 'pack.json'), 'utf8'))
  assert.equal(pack.version, '0.2.2')
  assert.equal(pack.host, 'gemini')
  validateAgentPacks(f.output)
})
