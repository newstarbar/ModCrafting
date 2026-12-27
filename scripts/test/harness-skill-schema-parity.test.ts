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
    'plugins/modcrafting-fabric/src/tools/extension-tools.ts',
    'plugins/modcrafting-fabric/src/tools/enhance-tools.ts'
  ]) {
    const src = readFileSync(path.join(root, rel), 'utf8')
    for (const match of src.matchAll(/\b(?:ctx\.)?registerTool\('([a-z0-9_]+)'/g)) {
      names.add(match[1])
    }
  }
  return names
}

const LEGACY_TOOL_PATTERN = /\b(?:modcrafting_(?:session|open_workbench|environment_status|toolchain|prepare_assets|test_profile|targets|quest_workspace|pack_discover|pack_baseline|pack_workspace|bridge_scaffold|transform)|fabric_(?:project_inspect|project_scaffold|validate|build_start|job_status|job_stop|docs_search|gui_workspace|content_workspace|voxel_workspace|build_workspace|texture_workspace|gui_texture_workspace|recipe_workspace)|minecraft_(?:data_lookup|log_read|run_client|runtime_status|stop_client|control|snapshot|entity_query|widgets|entity_nbt|screenshot|command|input|reload_assets|test_template|test_start|test_status|test_batch|build_studio)|mc_wiki_search)\b/

test('All skills, host packs, commands, and CLI rules cite only real consolidated MCP tools and stay compact (< 20 KB total)', () => {
  const validTools = extractRegisteredToolNames()
  assert.equal(validTools.size, 22, `expected 16 core + 6 extension tools, found ${validTools.size}`)

  const coreSkillDocs = [
    'plugins/modcrafting-fabric/skills/modcrafting-start/SKILL.md',
    'plugins/modcrafting-fabric/skills/modcrafting-plan/SKILL.md',
    'plugins/modcrafting-fabric/skills/fabric-mod-development/SKILL.md',
    'plugins/modcrafting-fabric/skills/fabric-game-validation/SKILL.md'
  ]

  const allPromptDocs = [
    ...coreSkillDocs,
    'packages/modcrafting-cli/lib/rules.mjs',
    'packages/modcrafting-cli/lib/host-commands.mjs',
    'plugins/modcrafting-workbuddy/agents/modcrafting.md',
    'plugins/modcrafting-workbuddy/skills/workbuddy-workflow/SKILL.md',
    'plugins/modcrafting-workbuddy/commands/mc-build.md',
    'plugins/modcrafting-workbuddy/commands/mc-inspect.md',
    'plugins/modcrafting-workbuddy/commands/mc-test.md',
    'plugins/modcrafting-qoder/commands/build.md',
    'plugins/modcrafting-qoder/commands/inspect.md',
    'plugins/modcrafting-qoder/commands/test.md',
    'plugins/modcrafting-agent-packs/gemini-cli/GEMINI.md',
    'plugins/modcrafting-agent-packs/qwen-code/QWEN.md',
    'plugins/modcrafting-agent-packs/kiro/POWER.md',
    'plugins/modcrafting-agent-packs/kiro/steering/modcrafting.md'
  ]

  let totalSkillBytes = 0
  for (const rel of allPromptDocs) {
    const content = readFileSync(path.join(root, rel), 'utf8')
    if (coreSkillDocs.includes(rel)) totalSkillBytes += Buffer.byteLength(content, 'utf8')

    // Every backtick-quoted consolidated tool name must actually exist
    for (const match of content.matchAll(/`((?:mod|mc|modpack)_[a-z0-9_]+)`/g)) {
      const name = match[1]
      assert.ok(validTools.has(name), `${rel} references nonexistent tool: ${name}`)
    }

    // No prompt, skill, command, or host pack may drift back to legacy v0 tool names
    assert.doesNotMatch(content, LEGACY_TOOL_PATTERN, `${rel} must cite consolidated v1.0 tools, not legacy aliases`)

    // Guard against known historical schema/prose contradictions
    assert.doesNotMatch(content, /size\s*:?\s*\[\s*x\s*,\s*y\s*,\s*z\s*\]/i, `${rel} must use object size:{x,y,z}, not array`)
    assert.doesNotMatch(content, /without restarting Qoder/i, `${rel} must stay host-neutral`)
    assert.doesNotMatch(content, /建筑[^。\n]{0,20}选\s*build|建筑进入\s*build/i, `${rel} must map structures to replay, not Gradle build`)
    assert.doesNotMatch(content, /能不用 Java 就不用/, `${rel} must follow Code-First, not legacy anti-Java guidance`)

    // Every backtick-quoted view: "<panel>" must be a real panel ID
    for (const match of content.matchAll(/view:\s*"([a-z0-9_-]+)"/g)) {
      assert.ok((PANEL_IDS as readonly string[]).includes(match[1]), `${rel} cites invalid panel id: ${match[1]}`)
    }
  }

  // Texture edition skill must cite only texture-edition tools (mod_texture, texture_workbench)
  const textureSkill = readFileSync(path.join(root, 'plugins/modcrafting-fabric/editions/texture/skills/texture-authoring/SKILL.md'), 'utf8')
  const textureTools = new Set(['mod_texture', 'texture_workbench'])
  for (const match of textureSkill.matchAll(/`((?:mod|mc|modpack|texture)_[a-z0-9_]+)`/g)) {
    assert.ok(textureTools.has(match[1]), `texture-authoring/SKILL.md cites out-of-scope tool: ${match[1]}`)
  }
  assert.doesNotMatch(textureSkill, LEGACY_TOOL_PATTERN, 'texture-authoring/SKILL.md must not cite legacy tools')

  assert.ok(totalSkillBytes < 20 * 1024, `All 4 skills combined must stay lean (<20KB), got ${totalSkillBytes} bytes`)
})
