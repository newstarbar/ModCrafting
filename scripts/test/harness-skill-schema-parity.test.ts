import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PANEL_IDS } from '../../packages/modcrafting-core/src/panels.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function extractRegisteredToolNames(): Set<string> {
  const names = new Set<string>()
  for (const rel of [
    'plugins/modcrafting-fabric/src/tools/core-tools.ts',
    'plugins/modcrafting-fabric/src/tools/source-tools.ts',
    'plugins/modcrafting-fabric/src/tools/extension-tools.ts'
  ]) {
    const src = readFileSync(path.join(root, rel), 'utf8')
    for (const match of src.matchAll(/\b(?:ctx\.)?registerTool\('([a-z0-9_]+)'/g)) {
      names.add(match[1])
    }
  }
  return names
}

test('All skills and CLI rules cite only real consolidated MCP tools and stay compact (< 20 KB total)', () => {
  const validTools = extractRegisteredToolNames()
  assert.equal(validTools.size, 21, `expected 16 core + 5 extension tools, found ${validTools.size}`)

  const docs = [
    'plugins/modcrafting-fabric/skills/modcrafting-start/SKILL.md',
    'plugins/modcrafting-fabric/skills/modcrafting-plan/SKILL.md',
    'plugins/modcrafting-fabric/skills/fabric-mod-development/SKILL.md',
    'plugins/modcrafting-fabric/skills/fabric-game-validation/SKILL.md',
    'packages/modcrafting-cli/lib/rules.mjs'
  ]

  let totalSkillBytes = 0
  for (const rel of docs) {
    const content = readFileSync(path.join(root, rel), 'utf8')
    if (rel.endsWith('SKILL.md')) totalSkillBytes += Buffer.byteLength(content, 'utf8')

    // Every backtick-quoted consolidated tool name must actually exist
    for (const match of content.matchAll(/`((?:mod|mc|modpack)_[a-z0-9_]+)`/g)) {
      const name = match[1]
      assert.ok(validTools.has(name), `${rel} references nonexistent tool: ${name}`)
    }

    // Guard against known historical schema/prose contradictions
    assert.doesNotMatch(content, /size\s*:?\s*\[\s*x\s*,\s*y\s*,\s*z\s*\]/i, `${rel} must use object size:{x,y,z}, not array`)
    assert.doesNotMatch(content, /without restarting Qoder/i, `${rel} must stay host-neutral`)
    assert.doesNotMatch(content, /建筑[^。\n]{0,20}选\s*build|建筑进入\s*build/i, `${rel} must map structures to replay, not Gradle build`)

    // Every backtick-quoted view: "<panel>" must be a real panel ID
    for (const match of content.matchAll(/view:\s*"([a-z0-9_-]+)"/g)) {
      assert.ok((PANEL_IDS as readonly string[]).includes(match[1]), `${rel} cites invalid panel id: ${match[1]}`)
    }
  }

  assert.ok(totalSkillBytes < 20 * 1024, `All 4 skills combined must stay lean (<20KB), got ${totalSkillBytes} bytes`)
})
