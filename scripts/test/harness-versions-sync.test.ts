import test from 'node:test'
import assert from 'node:assert/strict'
import { applyProbeRecord, buildCell, buildProofTuple, toolchainForCell } from '../../scripts/versions-sync.mjs'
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

test('every non-supported catalog cell explains why it is not supported', () => {
  const missing = registry.cells()
    .filter((cell) => cell.status !== 'supported' && !cell.reason)
    .map((cell) => cell.key)
  assert.deepEqual(missing, [], 'status 不是 supported 的单元格必须带 reason')
})

test('recording a compile probe keeps the cell build-only and explains why', () => {
  const at = '2026-11-29T00:00:00.000Z'
  const base = {
    key: 'fabric@1.21.4',
    loader: 'fabric',
    minecraft: '1.21.4',
    status: 'declared',
    release: {
      loader: 'fabric',
      minecraft: '1.21.4',
      loaderVersion: '0.20.1',
      channel: 'stable',
      mappings: { kind: 'yarn', version: '1.21.4+build.8', channel: 'v2' },
      apiVersion: '0.119.4+1.21.4',
      build: { gradle: '9.5.0', pluginId: 'fabric-loom', pluginVersion: '1.17.12' },
      javaTarget: 21,
      recommended: true,
      sources: ['https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'],
      fetchedAt: at,
      evidence: 'unverified'
    },
    runtimeObserver: true
  }
  const recorded = applyProbeRecord(base, { loader: 'fabric', used: { gradle: '9.5.0', loom: '1.17.12' }, javaMajor: 21, at })
  assert.equal(recorded.status, 'build-only')
  assert.equal(recorded.probedAt, at)
  assert.equal(recorded.release.evidence, 'probed')
  assert.equal(recorded.release.build.evidence, 'probed')
  assert.ok(recorded.reason, '编译探针只能证明 build-only，必须留下 reason')
  assert.match(recorded.reason, /游戏内验收/)
  assert.equal(base.status, 'declared', '记录探针不能修改传入的单元格')

  const nonObserver = applyProbeRecord(
    { ...base, key: 'fabric@1.20.1', minecraft: '1.20.1', runtimeObserver: false },
    { loader: 'fabric', used: { gradle: '9.5.0', loom: '1.17.12' }, javaMajor: 21, at }
  )
  assert.match(nonObserver.reason, /Observer/)
  assert.match(nonObserver.remediation, /Observer/)
})

test('a version sync never promotes a compile-probed cell to supported', () => {
  const at = '2026-11-29T00:00:00.000Z'
  const previous = {
    cells: [{
      key: 'fabric@1.21.4',
      status: 'build-only',
      probedAt: at,
      runtimeObserver: true,
      release: {
        loader: 'fabric',
        minecraft: '1.21.4',
        evidence: 'probed',
        build: { gradle: '9.5.0', pluginId: 'fabric-loom', pluginVersion: '1.17.12', evidence: 'probed', probedAt: at, javaMajor: 21 }
      }
    }]
  }
  const cell = buildCell({
    loader: 'fabric',
    mc: '1.21.4',
    row: {
      fabric: {
        loaderVersion: '0.20.1',
        channel: 'stable',
        mappings: { kind: 'yarn', version: '1.21.4+build.8', channel: 'v2' },
        apiVersion: '0.119.4+1.21.4',
        recommended: true,
        sources: ['https://piston-meta.mojang.com/mc/game/version_manifest_v2.json']
      }
    },
    javaTarget: 21,
    previous,
    generatedAt: at,
    coverage: { fabric: new Set(['1.21.4']), neoforge: true, forge: true }
  })
  assert.equal(cell.status, 'build-only', '同步只能沿用 compile 证据，不能替玩家完成实机验收')
  assert.ok(cell.reason, 'build-only 单元格必须保留 reason')
})
