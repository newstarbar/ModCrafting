import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { capabilitiesFor } from '../../packages/modcrafting-core/src/version/capabilities.ts'
import { contentKinds, newContentObject } from '../../packages/modcrafting-core/src/content-model.ts'
import { generateContent } from '../../packages/modcrafting-core/src/content-codegen.ts'
import { materializeProject } from '../../packages/modcrafting-core/src/node.ts'
import { deriveResourceLayout } from '../../packages/modcrafting-core/src/resources/layout.ts'
import { getRegistry } from '../../packages/modcrafting-core/src/version/registry.ts'
import { matrix, resolveTarget } from '../../packages/modcrafting-core/src/version/targets.ts'
import type { ContentObject } from '../../packages/modcrafting-core/src/content-model.ts'

const registry = getRegistry()

const sample = (kind: typeof contentKinds[number], minecraft = '1.21.4'): ContentObject => {
  const value = newContentObject(kind, 'cap_test')
  value.id = `cap_test:probe_${kind}`
  value.displayName = 'Probe'
  void minecraft
  return value
}

test('every content capability matches what the generator actually does, across the whole matrix', () => {
  const mismatches: string[] = []
  for (const cell of registry.cells().filter((entry) => entry.loader === 'fabric')) {
    const layout = deriveResourceLayout(cell.minecraft, registry)
    const capabilities = capabilitiesFor({ loader: 'fabric', minecraft: cell.minecraft, release: cell.release, runtimeObserver: cell.runtimeObserver })
    for (const kind of contentKinds) {
      let threw = false
      try { generateContent(sample(kind, cell.minecraft), { layout }) } catch { threw = true }
      const said = capabilities.content[kind]
      if (said.state === 'blocked' && !threw) mismatches.push(`${cell.key} ${kind}: 能力表说 blocked 但生成成功`)
      if (said.state === 'available' && threw) mismatches.push(`${cell.key} ${kind}: 能力表说 available 但生成抛错`)
    }
  }
  assert.deepEqual(mismatches, [], '能力表必须与生成器行为一致，否则 Agent 会信错边界：\n' + mismatches.join('\n'))
})

test('createProject capability matches materialize for all 30 cells', async () => {
  const mismatches: string[] = []
  // A fresh checkout has no temp/ directory; mkdtemp does not create parents.
  mkdirSync(path.resolve('temp'), { recursive: true })
  const root = path.join(mkdtempSync(path.resolve('temp/capabilities-unit-')), 'projects')
  for (const cell of registry.cells()) {
    const capabilities = capabilitiesFor(resolveTarget(cell.loader, cell.minecraft))
    const destination = path.join(root, `${cell.loader}-${cell.minecraft}`)
    mkdirSync(destination, { recursive: true })
    let threw = false
    try { await materializeProject({ projectPath: destination, modId: 'cap_probe', modName: 'Cap Probe', target: resolveTarget(cell.loader, cell.minecraft) }) } catch { threw = true }
    if (capabilities.createProject.state === 'blocked' && !threw) mismatches.push(`${cell.key}: 能力表说 blocked 但物化成功`)
    if (capabilities.createProject.state === 'available' && !threw && !existsSync(path.join(destination, 'gradle.properties'))) mismatches.push(`${cell.key}: 物化未产出工程文件`)
  }
  assert.deepEqual(mismatches, [], '能力表必须与物化行为一致：\n' + mismatches.join('\n'))
})

test('build capability reflects probe evidence and names the missing toolchain', () => {
  for (const cell of registry.cells().filter((entry) => entry.loader === 'fabric')) {
    const capabilities = capabilitiesFor(resolveTarget(cell.loader, cell.minecraft))
    if (cell.release.build.evidence === 'probed') {
      assert.equal(capabilities.build.state, 'available', cell.key)
      assert.equal(capabilities.build.evidence, 'probed')
    }
    if (cell.release.javaTarget > 21) {
      assert.equal(capabilities.build.state, 'blocked', cell.key)
      assert.ok(capabilities.build.requires.some((requirement) => requirement.includes(`JDK ${cell.release.javaTarget}`)), cell.key)
    }
  }
})

test('build capability never calls a target buildable before a real probe', () => {
  for (const cell of registry.cells()) {
    const capabilities = capabilitiesFor(resolveTarget(cell.loader, cell.minecraft))
    if (cell.release.build.evidence === 'probed') continue
    assert.equal(capabilities.build.state, 'blocked', `${cell.key}: 未编译验证的目标不能被说成可构建`)
    assert.equal(capabilities.build.evidence, 'declared', cell.key)
    assert.match(capabilities.build.requirement ?? '', /probe/, `${cell.key}: 必须告诉 Agent 用 probe 取得证据`)
  }
})

test('a release-level probe is evidence only when the build tuple has no newer verdict', () => {
  const release = {
    evidence: 'probed',
    javaTarget: 21,
    mappings: { kind: 'yarn' },
    build: { pluginVersion: '1.17.12' }
  }
  const inherited = capabilitiesFor({ loader: 'fabric', minecraft: '1.21.4', release })
  assert.equal(inherited.build.state, 'available')
  assert.equal(inherited.build.evidence, 'probed')

  const reset = capabilitiesFor({
    loader: 'fabric',
    minecraft: '1.21.4',
    release: { ...release, build: { evidence: 'declared', pluginVersion: '1.17.12' } }
  })
  assert.equal(reset.build.state, 'blocked', 'build 元组明确 declared 时不能被 release.evidence 覆盖')
  assert.equal(reset.build.evidence, 'declared')
})

test('build requirements separate concrete blockers from the probe invitation', () => {
  for (const cell of registry.cells()) {
    const capabilities = capabilitiesFor(resolveTarget(cell.loader, cell.minecraft))
    assert.ok(!capabilities.build.requires.some((requirement) => /probe/.test(requirement)), `${cell.key}: requires 只放具体前置`)
    if (capabilities.build.evidence === 'declared') assert.match(capabilities.build.requirement ?? '', /probe/, cell.key)
  }
  assert.deepEqual(capabilitiesFor(resolveTarget('neoforge', '1.21.4')).build.requires, [], '只缺证据的格没有具体阻塞项')
  const fabric = capabilitiesFor(resolveTarget('fabric', '26.3')).build.requires
  assert.ok(fabric.some((requirement) => /映射/.test(requirement)))
  assert.ok(!fabric.some((requirement) => /Loom/.test(requirement)), '已实现的第二套工具链不是缺失前置')
  const forge = capabilitiesFor(resolveTarget('forge', '26.1')).build.requires
  assert.ok(forge.some((requirement) => /ForgeGradle/.test(requirement)), '26.x Forge 不能建议 Loom')
  assert.ok(!forge.some((requirement) => /Loom/.test(requirement)), 'Loom 只属于 Fabric')
  const neoforge = capabilitiesFor(resolveTarget('neoforge', '26.1')).build.requires
  assert.ok(neoforge.some((requirement) => /JDK 25/.test(requirement)))
  assert.ok(!neoforge.some((requirement) => /ModDevGradle|Loom/.test(requirement)), 'NeoForge 的 ModDevGradle 工具链已实现，不是缺失前置')
  assert.equal(capabilitiesFor(resolveTarget('neoforge', '26.1')).build.probeRequired, true)
})

test('NeoForge 1.20.1 is refused in favour of the Forge-compatible target', () => {
  const legacy = capabilitiesFor(resolveTarget('neoforge', '1.20.1'))
  assert.equal(legacy.createProject.state, 'blocked')
  assert.match(legacy.createProject.reason ?? '', /Forge/)
  assert.equal(legacy.content.item.state, 'blocked')
  assert.match(legacy.content.food.reason ?? '', /forge@1\.20\.1/)
})

test('runtime capability only exists where an observer runtime ships', () => {
  for (const summary of matrix()) {
    const capabilities = capabilitiesFor(resolveTarget(summary.loader, summary.minecraft))
    assert.equal(capabilities.runtimeTest.state, summary.runtimeObserver ? 'available' : 'blocked', summary.id)
  }
})

test('runtime gate names the loader and the only bundled Observer target', () => {
  for (const summary of matrix()) {
    if (summary.runtimeObserver) continue
    const runtime = capabilitiesFor(resolveTarget(summary.loader, summary.minecraft)).runtimeTest
    assert.match(runtime.reason ?? '', new RegExp(summary.loaderLabel), `${summary.id}: 拒绝原因必须点名加载器`)
    assert.match(runtime.requirement ?? '', /fabric@1\.21\.4/, `${summary.id}: 必须告诉 Agent 唯一可用的 Observer 目标`)
    assert.match(runtime.requirement ?? '', /Observer/, summary.id)
    assert.doesNotMatch(runtime.requirement ?? '', /probe/, `${summary.id}: 运行时门禁不能把构建证据混进来`)
  }
})

test('a bare capability lookup resolves the same target as resolveTarget', () => {
  for (const cell of registry.cells()) {
    const bare = capabilitiesFor({ loader: cell.loader, minecraft: cell.minecraft })
    const resolved = capabilitiesFor(resolveTarget(cell.loader, cell.minecraft))
    assert.deepEqual(bare.build, resolved.build, `${cell.key}: build`)
    assert.deepEqual(bare.runtimeTest, resolved.runtimeTest, `${cell.key}: runtimeTest`)
    assert.deepEqual(bare.gui, resolved.gui, `${cell.key}: gui`)
  }
})

test('gui capability follows the mapping emitter, not the loader label', () => {
  // Compile-proven on 1.20.1 (legacy drawTexture) and 1.21.4 (RenderLayer fn).
  // The same draw-call emitter cannot serve 26.x: it is written against Yarn and
  // 26.x has no Yarn builds, so the capability must stay blocked there.
  for (const cell of registry.cells().filter((entry) => entry.loader === 'fabric')) {
    const capabilities = capabilitiesFor(resolveTarget(cell.loader, cell.minecraft))
    assert.equal(capabilities.gui.state, cell.release.mappings.kind === 'yarn' ? 'available' : 'blocked', cell.key)
  }
})
