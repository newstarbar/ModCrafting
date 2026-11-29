import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  inspectFabricProject,
  mavenRangeContains,
  parseTomlMetadata,
  validateFabricProject
} from '../../packages/modcrafting-core/src/node.ts'

function project(metadata: string, options: { minecraft?: string; forge?: boolean } = {}): string {
  mkdirSync('temp', { recursive: true })
  const root = mkdtempSync(path.resolve('temp/platform-metadata-'))
  mkdirSync(path.join(root, 'src', 'main', 'resources', 'META-INF'), { recursive: true })
  writeFileSync(path.join(root, 'gradlew.bat'), '@echo off\r\n')
  writeFileSync(path.join(root, 'gradle.properties'), `minecraft_version=${options.minecraft ?? '1.20.1'}\nforge_version=47.4.28\n`)
  writeFileSync(path.join(root, 'src', 'main', 'resources', 'META-INF', 'mods.toml'), metadata)
  return root
}

const valid = `modLoader = "javafml"
loaderVersion = "[47,)"
license = "MIT"

[[mods]]
modId = "meta_test"
version = "1.0.0"
displayName = "Meta Test"

[[dependencies.meta_test]]
modId = "forge"
mandatory = true
versionRange = "[47,)"

[[dependencies.meta_test]]
modId = "minecraft"
mandatory = true
versionRange = "[1.20.1,1.21)"
`

test('the TOML reader scopes scalars to their table instead of taking the first match', () => {
  const parsed = parseTomlMetadata(`modLoader = "javafml"
loaderVersion = "[47,)"

[[dependencies.meta_test]]
modId = "forge"
versionRange = "[47,)"

[[mods]]
modId = "meta_test"
`)
  assert.equal(parsed.root.loaderVersion, '[47,)')
  assert.deepEqual(parsed.errors, [])
  assert.deepEqual(parsed.tables.map((table) => table.header), ['dependencies.meta_test', 'mods'])
  assert.equal(parsed.tables[1].values.modId, 'meta_test', '[[mods]] 的 modId 不能被依赖表抢先')
})

test('inspect reads the modId from [[mods]] even when dependencies are declared first', () => {
  const inspected = inspectFabricProject(project(valid))
  assert.equal(inspected.loader, 'forge')
  assert.equal(inspected.modId, 'meta_test')
  assert.deepEqual(inspected.errors, [])
})

test('two platform metadata files are an explicit ambiguity, not a silent Fabric project', () => {
  const root = project(valid)
  writeFileSync(path.join(root, 'src', 'main', 'resources', 'fabric.mod.json'), JSON.stringify({ id: 'meta_test' }))
  const inspected = inspectFabricProject(root)
  assert.equal(inspected.loader, undefined)
  assert.ok(inspected.errors.some((error) => error.includes('AMBIGUOUS_PLATFORM_METADATA')), inspected.errors.join('\n'))
  const validation = validateFabricProject(root)
  assert.equal(validation.ok, false)
  assert.ok(validation.diagnostics.some((entry) => entry.code === 'AMBIGUOUS_PLATFORM_METADATA'), JSON.stringify(validation.diagnostics))
})

test('Forge metadata validation names the real defect for each broken contract', async (t) => {
  await t.test('modId mismatch', () => {
    const diagnostics = validateFabricProject(project(valid.replace('modId = "meta_test"\nversion', 'modId = "other_mod"\nversion'))).diagnostics
    assert.ok(diagnostics.some((entry) => entry.code === 'MOD_ID_MISMATCH'), JSON.stringify(diagnostics))
  })
  await t.test('missing loader dependency', () => {
    const text = valid.replace('[[dependencies.meta_test]]\nmodId = "forge"\nmandatory = true\nversionRange = "[47,)"\n\n', '')
    const diagnostics = validateFabricProject(project(text)).diagnostics
    assert.ok(diagnostics.some((entry) => entry.code === 'MISSING_LOADER_DEPENDENCY'), JSON.stringify(diagnostics))
  })
  await t.test('missing minecraft dependency', () => {
    const text = valid.replace('[[dependencies.meta_test]]\nmodId = "minecraft"\nmandatory = true\nversionRange = "[1.20.1,1.21)"\n', '')
    const diagnostics = validateFabricProject(project(text)).diagnostics
    assert.ok(diagnostics.some((entry) => entry.code === 'MISSING_MINECRAFT_DEPENDENCY'), JSON.stringify(diagnostics))
  })
  await t.test('unparsable minecraft range', () => {
    const text = valid.replace('versionRange = "[1.20.1,1.21)"', 'versionRange = "not-a-range"')
    const diagnostics = validateFabricProject(project(text)).diagnostics
    assert.ok(diagnostics.some((entry) => entry.code === 'INVALID_VERSION_RANGE'), JSON.stringify(diagnostics))
  })
  await t.test('minecraft range that excludes the target', () => {
    const text = valid.replace('versionRange = "[1.20.1,1.21)"', 'versionRange = "[1.21,1.22)"')
    const diagnostics = validateFabricProject(project(text)).diagnostics
    assert.ok(diagnostics.some((entry) => entry.code === 'MINECRAFT_DEPENDENCY_MISMATCH'), JSON.stringify(diagnostics))
  })
})

test('Maven ranges are inclusive or exclusive exactly as bracketed', () => {
  assert.equal(mavenRangeContains('[1.20.1,1.21)', '1.20.1'), true)
  assert.equal(mavenRangeContains('[1.20.1,1.21)', '1.21'), false)
  assert.equal(mavenRangeContains('(1.20.1,1.21]', '1.20.1'), false)
  assert.equal(mavenRangeContains('(1.20.1,1.21]', '1.21'), true)
  assert.equal(mavenRangeContains('[1.20.1]', '1.20.1'), true, '单值范围是精确匹配')
  assert.equal(mavenRangeContains('[1.20.1]', '1.20.2'), false, '单值范围不能匹配其它版本')
  assert.equal(mavenRangeContains('1.20.1', '1.20.1'), undefined)
})
