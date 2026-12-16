import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  ensureHeadlessHarness, evaluateHeadlessBatchReport, evaluateHeadlessReport, headlessBatchPlan, headlessHarnessModId,
  headlessIneligibility, headlessPlan, HeadlessError, unsupportedGameTestEvidence, type GameTestSpec
} from '../../packages/modcrafting-core/src/index.ts'

const base: GameTestSpec = {
  version: 2,
  id: 'headless_fixture',
  featureType: 'new_item',
  subject: {},
  setup: [{ type: 'command', command: 'fill -1 100 -1 1 100 1 minecraft:stone' }],
  actions: [{ type: 'command', command: 'setblock 0 100 0 minecraft:diamond_block', label: 'place' }],
  assertions: [{ type: 'block_equals', x: 0, y: 100, z: 0, blockId: 'minecraft:diamond_block' }],
  cleanup: [{ type: 'command', command: 'fill -1 100 -1 1 100 1 minecraft:air' }]
}
const snapshot = (requestId: string, observedAt: number, extra: Record<string, unknown> = {}) => ({
  ok: true, requestId, observedAt,
  inventory: { ok: true, selectedSlot: 0, hotbar: [], main: [{ empty: false, id: 'minecraft:stone', count: 2 }], armor: [], offhand: [] },
  blocks: [{ x: 0, y: 100, z: 0, blockId: 'minecraft:stone' }],
  entities: [{ type: 'minecraft:pig', name: 'Fixture Pig', tags: ['probe'], health: 10 }],
  player: { ok: true, health: 20 },
  ...extra
})

test('Headless eligibility keeps client-only evidence on the live lane', () => {
  assert.deepEqual(headlessIneligibility(base), [])
  assert.match(headlessIneligibility({ ...base, actions: [{ type: 'input', action: 'use' }] }).join('；'), /客户端输入/)
  assert.match(headlessIneligibility({ ...base, assertions: [{ type: 'snapshot_value', source: 'screen', pointer: '/inWorld', equals: true }] }).join('；'), /screen/)
  assert.match(headlessIneligibility({ ...base, assertions: [{ type: 'hud_text', text: 'hello' }] }).join('；'), /hud_text/)
  assert.match(headlessIneligibility({ ...base, cleanup: [{ type: 'command', command: '/reload' }] }).join('；'), /服务器管理命令/)
  assert.match(headlessIneligibility({ ...base, visualOnly: true }).join('；'), /visualOnly/)
  assert.deepEqual(headlessIneligibility({ ...base, assertions: [{ type: 'entity_exists', entityType: 'minecraft:pig', tag: 'probe' }] }), [])
})

test('MCP evidence precheck enforces lane options for server tags and client HUD traces', () => {
  const tagged: GameTestSpec = { ...base, assertions: [{ type: 'entity_exists', entityType: 'minecraft:pig', tag: 'probe' }] }
  assert.match(unsupportedGameTestEvidence(tagged, { allowServerTags: false }).join('；'), /tag/)
  assert.deepEqual(unsupportedGameTestEvidence(tagged, { allowServerTags: true }), [])
  const hud: GameTestSpec = { ...base, assertions: [{ type: 'hud_text', text: 'hello' }] }
  assert.match(unsupportedGameTestEvidence(hud, { allowLiveTraces: false }).join('；'), /hud_text/)
  assert.deepEqual(unsupportedGameTestEvidence(hud, { allowLiveTraces: true }), [])
})

test('Headless plan keeps executable steps and block coordinates only', () => {
  const plan = headlessPlan({
    ...base,
    setup: [{ type: 'command', command: 'say setup', label: 'label' }, { type: 'wait', ms: 250 }],
    assertions: [...base.assertions, { type: 'inventory_contains', itemId: 'minecraft:stone' }]
  })
  assert.deepEqual(plan.setup, [{ type: 'command', command: 'say setup' }, { type: 'wait', ms: 250 }])
  assert.deepEqual(plan.blocks, [{ x: 0, y: 100, z: 0 }])
  assert.equal(JSON.stringify(plan).includes('label'), false)
})

test('A headless batch plan carries every spec into one harness run', () => {
  const second: GameTestSpec = { ...base, id: 'headless_fixture_2', actions: [{ type: 'command', command: 'setblock 1 100 0 minecraft:gold_block' }], assertions: [{ type: 'block_equals', x: 1, y: 100, z: 0, blockId: 'minecraft:gold_block' }] }
  const plan = headlessBatchPlan([base, second])
  assert.equal(plan.schemaVersion, 2)
  assert.deepEqual((plan.tests as Array<Record<string, unknown>>).map((row) => row.id), ['headless_fixture', 'headless_fixture_2'])
  assert.deepEqual((plan.tests as Array<Record<string, unknown>>)[1].blocks, [{ x: 1, y: 100, z: 0 }])
})

test('Batch evaluation keeps each spec independent and never hides a failure', () => {
  const second: GameTestSpec = { ...base, id: 'headless_fixture_2' }
  const third: GameTestSpec = { ...base, id: 'headless_fixture_3' }
  const report = {
    ok: false, code: 'TESTS_INCOMPLETE', complete: true,
    tests: [
      { id: 'headless_fixture', ok: true, code: 'OK', before: snapshot('before_1', 100), after: snapshot('after_1', 200, { blocks: [{ x: 0, y: 100, z: 0, blockId: 'minecraft:diamond_block' }] }), cleanup: { attempted: true, completed: 1, failed: false } },
      { id: 'headless_fixture_2', ok: true, code: 'OK', before: snapshot('before_2', 300), after: snapshot('after_2', 400), cleanup: { attempted: true, completed: 1, failed: false } }
    ]
  }
  const evaluated = evaluateHeadlessBatchReport([base, second, third], JSON.stringify(report), { version: 'fixture', minecraftVersion: '1.21.4' })
  assert.equal(evaluated.results.length, 3)
  assert.equal(evaluated.results[0].verdict, 'PASS')
  assert.equal(evaluated.results[1].verdict, 'FAIL')
  assert.equal(evaluated.results[2].verdict, 'INCONCLUSIVE')
  assert.equal(evaluated.verdict, 'FAIL')
  assert.equal(evaluated.passed, 1)
  assert.equal(evaluated.failed, 1)
  assert.equal(evaluated.inconclusive, 1)

  const missing = evaluateHeadlessBatchReport([base], undefined, { version: 'fixture', minecraftVersion: '1.21.4' })
  assert.equal(missing.verdict, 'INCONCLUSIVE')
  assert.equal(missing.results[0].code, 'ENVIRONMENT_UNAVAILABLE')
})

test('A headless report is evaluated with the same assertion semantics', () => {
  const spec: GameTestSpec = {
    ...base,
    assertions: [
      { type: 'block_equals', x: 0, y: 100, z: 0, blockId: 'minecraft:diamond_block' },
      { type: 'inventory_contains', itemId: 'minecraft:stone', countAtLeast: 3 },
      { type: 'entity_exists', entityType: 'minecraft:pig', tag: 'probe' }
    ]
  }
  const after = snapshot('after_1', 200, {
    inventory: { ok: true, selectedSlot: 0, hotbar: [], main: [{ empty: false, id: 'minecraft:stone', count: 3 }], armor: [], offhand: [] },
    blocks: [{ x: 0, y: 100, z: 0, blockId: 'minecraft:diamond_block' }]
  })
  const result = evaluateHeadlessReport(spec, JSON.stringify({ ok: true, code: 'OK', before: snapshot('before_1', 100), after, cleanup: { attempted: true, completed: 1, failed: false } }), { version: 'fixture', minecraftVersion: '1.21.4' })
  assert.equal(result.verdict, 'PASS')
  assert.equal(result.code, 'OK')
  assert.equal((result.acceptance as { execution: string }).execution, 'headless')
})

test('Headless reports without fresh evidence or with failed cleanup never pass', () => {
  const noReport = evaluateHeadlessReport(base, undefined, { version: 'fixture', minecraftVersion: '1.21.4' })
  assert.equal(noReport.verdict, 'INCONCLUSIVE')
  assert.equal(noReport.code, 'ENVIRONMENT_UNAVAILABLE')

  const actionFailed = evaluateHeadlessReport(base, JSON.stringify({ ok: false, code: 'ACTION_FAILED', error: 'command failed', before: snapshot('before', 100), cleanup: { attempted: true, completed: 0, failed: false } }), { version: 'fixture', minecraftVersion: '1.21.4' })
  assert.equal(actionFailed.verdict, 'INCONCLUSIVE')
  assert.equal(actionFailed.code, 'EVIDENCE_MISSING')

  const cleanupFailed = evaluateHeadlessReport(base, JSON.stringify({ ok: true, code: 'OK', before: snapshot('before', 100), after: snapshot('after', 200), cleanup: { attempted: true, completed: 0, failed: true } }), { version: 'fixture', minecraftVersion: '1.21.4' })
  assert.equal(cleanupFailed.verdict, 'INCONCLUSIVE')
  assert.equal(cleanupFailed.code, 'CLEANUP_FAILED')

  const stale = evaluateHeadlessReport(base, JSON.stringify({ ok: true, code: 'OK', before: snapshot('same', 100), after: snapshot('same', 100), cleanup: { attempted: true, completed: 1, failed: false } }), { version: 'fixture', minecraftVersion: '1.21.4' })
  assert.equal(stale.verdict, 'INCONCLUSIVE')
  assert.equal(stale.code, 'EVIDENCE_MISSING')
})

test('Harness installation is idempotent and refuses an existing GameTest setup', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'modcrafting-headless-'))
  t.after(async () => { const { rm } = await import('node:fs/promises'); await rm(root, { recursive: true, force: true }) })
  await writeFile(path.join(root, 'gradlew.bat'), '@echo off\r\n')
  await writeFile(path.join(root, 'gradle.properties'), 'minecraft_version=1.21.4\n')
  await writeFile(path.join(root, 'build.gradle'), "plugins { id 'fabric-loom' version '1.17.12' }\n")
  await mkdir(path.join(root, 'src', 'main', 'resources'), { recursive: true })
  await writeFile(path.join(root, 'src', 'main', 'resources', 'fabric.mod.json'), JSON.stringify({ schemaVersion: 1, id: 'fixture', version: '1.0.0', depends: { minecraft: '1.21.4' } }))

  const first = ensureHeadlessHarness(root)
  assert.equal(first.changed, true)
  assert.equal(first.modId, 'fixture-gametest')
  const build = await readFile(path.join(root, 'build.gradle'), 'utf8')
  assert.match(build, /modcrafting:headless-gametest:begin/)
  assert.match(build, /configureTests/)
  assert.match(build, /runGameTest/)
  assert.match(build, /modcrafting\.gametest\.report/)
  const java = await readFile(path.join(root, 'src/gametest/java/com/modcrafting/gametest/ModCraftingGameTest.java'), 'utf8')
  assert.match(java, /Generated by ModCrafting/)
  assert.match(java, /testReports/)
  assert.match(java, /runTest\(int index\)/)
  assert.match(java, /tickLimit = 24000/)
  const second = ensureHeadlessHarness(root)
  assert.equal(second.changed, false)
  assert.equal(await readFile(path.join(root, 'build.gradle'), 'utf8'), build)

  const conflict = await mkdtemp(path.join(os.tmpdir(), 'modcrafting-headless-conflict-'))
  t.after(async () => { const { rm } = await import('node:fs/promises'); await rm(conflict, { recursive: true, force: true }) })
  await writeFile(path.join(conflict, 'gradlew.bat'), '@echo off\r\n')
  await writeFile(path.join(conflict, 'gradle.properties'), 'minecraft_version=1.21.4\n')
  await writeFile(path.join(conflict, 'build.gradle'), "fabricApi { configureTests { createSourceSet = true } }\n")
  await mkdir(path.join(conflict, 'src', 'main', 'resources'), { recursive: true })
  await writeFile(path.join(conflict, 'src', 'main', 'resources', 'fabric.mod.json'), JSON.stringify({ schemaVersion: 1, id: 'fixture', version: '1.0.0' }))
  assert.throws(() => ensureHeadlessHarness(conflict), (error: unknown) => error instanceof HeadlessError && error.code === 'HEADLESS_HARNESS_CONFLICT')
  assert.equal(headlessHarnessModId('fixture'), 'fixture-gametest')
  assert.equal(headlessHarnessModId('fixture-gametest'), 'fixture-gametest')
})
