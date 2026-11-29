import test from 'node:test'
import assert from 'node:assert/strict'
import { buildProofTuple, toolchainForCell } from '../../scripts/versions-sync.mjs'
import { materializeVersions } from '../../packages/modcrafting-core/src/node.ts'
import { getRegistry } from '../../packages/modcrafting-core/src/version/registry.ts'
import { resolveTarget } from '../../packages/modcrafting-core/src/version/targets.ts'

const registry = getRegistry()

test('a probed toolchain tuple survives a catalog sync unchanged', () => {
  const proof = {
    gradle: '9.8.0',
    pluginId: 'fabric-loom',
    pluginVersion: '1.19.4',
    evidence: 'probed',
    probedAt: '2026-11-16T00:00:00.000Z',
    javaMajor: 25
  }
  assert.deepEqual(toolchainForCell('fabric', 25, proof), proof)
})

test('an unprobed cell gets the toolchain its loader actually needs', () => {
  assert.deepEqual(toolchainForCell('fabric', 17, undefined), { gradle: '9.5.0', pluginId: 'fabric-loom', pluginVersion: '1.17.12' })
  assert.deepEqual(toolchainForCell('fabric', 25, undefined), { gradle: '9.8.0', pluginId: 'fabric-loom', pluginVersion: '1.19.4' })
  assert.deepEqual(toolchainForCell('neoforge', 25, undefined), { gradle: '9.5.0', pluginId: 'net.neoforged.moddev', pluginVersion: '2.0.148' })
  assert.deepEqual(toolchainForCell('forge', 17, undefined), { gradle: '8.10.2', pluginId: 'net.minecraftforge.gradle', pluginVersion: '6.0.54' })
})

test('every catalog build tuple is the one materializeVersions uses', () => {
  const mismatches: string[] = []
  for (const cell of registry.cells()) {
    if (!cell.release?.build) continue
    const actual = materializeVersions(resolveTarget(cell.loader, cell.minecraft))
    if (actual.gradle !== cell.release.build.gradle) mismatches.push(`${cell.key}: catalog Gradle ${cell.release.build.gradle}，物化使用 ${actual.gradle}`)
    if (cell.loader === 'fabric' && actual.loom !== cell.release.build.pluginVersion) mismatches.push(`${cell.key}: catalog Loom ${cell.release.build.pluginVersion}，物化使用 ${actual.loom}`)
  }
  assert.deepEqual(mismatches, [], '证据必须绑定到真正运行过的工具链元组：\n' + mismatches.join('\n'))
})

test('recording a probe stores the toolchain it actually used', () => {
  const at = '2026-11-29T00:00:00.000Z'
  assert.deepEqual(
    buildProofTuple('fabric', { pluginId: 'fabric-loom', pluginVersion: '1.19.4' }, { gradle: '9.8.0', loom: '1.19.4' }, 25, at),
    { gradle: '9.8.0', pluginId: 'fabric-loom', pluginVersion: '1.19.4', evidence: 'probed', probedAt: at, javaMajor: 25 }
  )
  const forge = buildProofTuple('forge', { pluginId: 'net.minecraftforge.gradle', pluginVersion: '6.0.54' }, { gradle: '8.10.2', loom: '1.17.12' }, 17, at)
  assert.equal(forge.gradle, '8.10.2')
  assert.equal(forge.pluginVersion, '6.0.54')
  assert.equal(forge.loom, undefined)
  assert.equal(forge.javaMajor, 17)
})

test('a probed cell records its proof on the build tuple itself', () => {
  for (const cell of registry.cells().filter((entry) => entry.release?.evidence === 'probed')) {
    assert.equal(cell.release?.build?.evidence, 'probed', `${cell.key}: release 说 probed，build 元组却没有证据`)
    assert.ok(cell.release?.build?.probedAt, `${cell.key}: probed 元组缺少 probedAt`)
    assert.equal(typeof cell.release?.build?.javaMajor, 'number', `${cell.key}: probed 元组缺少 javaMajor`)
  }
})
