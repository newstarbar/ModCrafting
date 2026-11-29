import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { contentWorkspace, createRuntimePaths, ensureRuntimePaths, gateFabricProject, inspectFabricProject, newContentObject, validateFabricProject, type ContentDocument, type ContentRequest } from '../../packages/modcrafting-core/src/index.ts'
import { materializeProject } from '../../packages/modcrafting-core/src/node.ts'
import { resolveTarget } from '../../packages/modcrafting-core/src/version/targets.ts'

async function fixture(minecraft = '1.20.1') {
  mkdirSync('temp', { recursive: true })
  const root = mkdtempSync(path.resolve('temp/forge-content-')), project = path.join(root, 'project'), paths = createRuntimePaths(path.join(root, 'data'))
  ensureRuntimePaths(paths)
  const wrapper = { batch: '@echo off\r\n', properties: 'distributionUrl=gradle-8.10.2-bin.zip\n', jarBase64: Buffer.from('jar').toString('base64') }
  await materializeProject({ projectPath: project, modId: 'forge_test', modName: 'Forge Test', target: resolveTarget('forge', minecraft), wrapper })
  mkdirSync(path.join(project, `.modcrafting/knowledge/minecraft-data/${minecraft}`), { recursive: true })
  writeFileSync(path.join(project, `.modcrafting/knowledge/minecraft-data/${minecraft}/index.json`), JSON.stringify({
    itemsById: Object.fromEntries(['iron_ingot', 'apple', 'iron_pickaxe', 'iron_chestplate', 'diamond_pickaxe', 'diamond_chestplate', 'diamond_sword'].map((id) => [`minecraft:${id}`, { id: `minecraft:${id}`, name: id }])),
    blocksById: { 'minecraft:stone': { id: 'minecraft:stone', hardness: 1.5 } },
    entitiesById: { 'minecraft:pig': { id: 'minecraft:pig' } }
  }))
  const call = (args: Record<string, unknown>) => contentWorkspace(paths, { projectPath: project, ...args } as ContentRequest)
  const save = (value: ReturnType<typeof newContentObject>) => {
    const preview = call({ action: 'preview', value, expectedRevision: null })
    return call({ action: 'save', value, expectedRevision: null, previewRevision: preview.previewRevision }).document as ContentDocument
  }
  return { project, call, save }
}

test('the project gate reports the loader the project declares', async () => {
  const f = await fixture()
  const gate = gateFabricProject(inspectFabricProject(f.project))
  assert.equal(gate.ok, true, gate.message)
  assert.equal(gate.target?.loader, 'forge')
})

test('validation checks Forge metadata instead of skipping it', async () => {
  const f = await fixture()
  const metadata = path.join(f.project, 'src/main/resources/META-INF/mods.toml')
  writeFileSync(metadata, readFileSync(metadata, 'utf8').replace(/^loaderVersion\s*=.*\n/m, ''))
  const result = validateFabricProject(f.project)
  assert.equal(result.ok, false)
  assert.ok(result.diagnostics.some((entry) => entry.code === 'MISSING_LOADER_VERSION'), JSON.stringify(result.diagnostics))
})

test('an external edit to shared Forge metadata changes the revision and rejects stale writes', async () => {
  const f = await fixture(), value = newContentObject('item', 'forge_test')
  value.id = 'forge_test:metadata_guard'
  const saved = f.save(value), metadata = path.join(f.project, 'src/main/resources/META-INF/mods.toml')
  writeFileSync(metadata, readFileSync(metadata, 'utf8') + '\n# hand edit\n')
  const read = f.call({ action: 'read', id: value.id }).document as ContentDocument
  assert.equal(read.editable, true, read.reason)
  assert.notEqual(read.revision, saved.revision, '共享元数据必须进入 revision')
  assert.throws(() => f.call({ action: 'preview', value, expectedRevision: saved.revision }), { code: 'CONTENT_CONFLICT' })
  const planned = f.call({ action: 'preview', value, expectedRevision: read.revision })
  assert.throws(() => f.call({ action: 'save', value, expectedRevision: saved.revision, previewRevision: planned.previewRevision }), { code: 'CONTENT_CONFLICT' })
})

test('a Forge item uses ForgeRegistries + RegistryObject and lands in ContentIndex', async () => {
  const f = await fixture()
  const value = newContentObject('item', 'forge_test')
  value.id = 'forge_test:forge_item'
  value.displayName = 'Forge 物品'
  value.parameters = { ...value.parameters, maxStackSize: 32 }
  assert.equal(f.save(value).editable, true)

  const java = readFileSync(path.join(f.project, 'src/main/java/modcrafting/generated/forge_test/o_forge_item/content/ModItems.java'), 'utf8')
  assert.match(java, /DeferredRegister\.create\(ForgeRegistries\.ITEMS, Main\.MOD_ID\)/)
  assert.match(java, /RegistryObject<Item> FORGE_ITEM = ITEMS\.register\("forge_item"/)
  assert.match(java, /\.stacksTo\(32\)/)

  const index = readFileSync(path.join(f.project, 'src/main/java/modcrafting/generated/forge_test/ContentIndex.java'), 'utf8')
  assert.match(index, /import net\.minecraftforge\.eventbus\.api\.IEventBus;/, 'Forge 的 ContentIndex 必须用 Forge 总线类型')
  assert.doesNotMatch(index, /net\.neoforged/, '不能把 NeoForge 的总线类型写进 Forge 工程')
  assert.match(index, /o_forge_item\.content\.ModItems\.register\(modEventBus\);/)
  assert.equal(existsSync(path.join(f.project, 'src/main/resources/fabric.mod.json')), false)
})

test('migrating an object keeps the Forge loader in the new manifest', async () => {
  const f = await fixture()
  const value = newContentObject('item', 'forge_test')
  value.id = 'forge_test:forge_item'
  f.save(value)
  writeFileSync(path.join(f.project, 'gradle.properties'), 'minecraft_version=1.21.1\n')
  const before = (f.call({ action: 'read', id: 'forge_test:forge_item' }) as { document: ContentDocument }).document
  const result = f.call({ action: 'migrate', id: 'forge_test:forge_item', expectedRevision: before.revision, confirm: true }) as { document: ContentDocument }
  assert.equal(result.document.target?.loader, 'forge')
  assert.equal(result.document.editable, true, result.document.reason)
})

test('a Forge block registers block and BlockItem separately', async () => {
  const f = await fixture()
  const value = newContentObject('block', 'forge_test')
  value.id = 'forge_test:forge_block'
  value.parameters = { ...value.parameters, hardness: 2, resistance: 4, luminance: 5 }
  assert.equal(f.save(value).editable, true)

  const java = readFileSync(path.join(f.project, 'src/main/java/modcrafting/generated/forge_test/o_forge_block/content/ModBlocks.java'), 'utf8')
  assert.match(java, /DeferredRegister\.create\(ForgeRegistries\.BLOCKS, Main\.MOD_ID\)/)
  assert.match(java, /RegistryObject<Block> FORGE_BLOCK = BLOCKS\.register\("forge_block"/)
  assert.match(java, /RegistryObject<BlockItem> FORGE_BLOCK_ITEM = ITEMS\.register\("forge_block",\n?\s*\(\) -> new BlockItem\(FORGE_BLOCK\.get\(\), new Item\.Properties\(\)\)\)/)
  assert.match(java, /\.lightLevel\(state -> 5\)/)
  assert.ok(existsSync(path.join(f.project, 'src/main/resources/assets/forge_test/blockstates/forge_block.json')))
})

test('a Forge food carries FoodProperties and tool/armor/entity stay refused', async () => {
  const f = await fixture()
  const value = newContentObject('food', 'forge_test')
  value.id = 'forge_test:forge_food'
  value.parameters = { ...value.parameters, hunger: 5, saturation: 0.7 }
  assert.equal(f.save(value).editable, true)
  const java = readFileSync(path.join(f.project, 'src/main/java/modcrafting/generated/forge_test/o_forge_food/content/ModItems.java'), 'utf8')
  // Mojang official 1.20.1 names the builder methods nutrition(int) + saturationMod(float).
  assert.match(java, /FoodProperties\.Builder\(\)\.nutrition\(5\)\.saturationMod\(0\.7f\)/)

  for (const kind of ['tool', 'armor', 'entity'] as const) {
    const other = newContentObject(kind, 'forge_test')
    other.id = `forge_test:probe_${kind}`
    assert.throws(() => f.save(other), (error: unknown) => {
      assert.match(String((error as Error).message), /Forge 发射器尚未实现/)
      return true
    }, kind)
  }
})

test('Forge 1.20.4 keeps the pre-1.20.5 Mojmap food methods', async () => {
  const f = await fixture('1.20.4')
  const value = newContentObject('food', 'forge_test')
  value.id = 'forge_test:forge_food_204'
  value.parameters = { ...value.parameters, hunger: 6, saturation: 0.4 }
  assert.equal(f.save(value).editable, true)
  const java = readFileSync(path.join(f.project, 'src/main/java/modcrafting/generated/forge_test/o_forge_food_204/content/ModItems.java'), 'utf8')
  assert.match(java, /FoodProperties\.Builder\(\)\.nutrition\(6\)\.saturationMod\(0\.4f\)/)
})
