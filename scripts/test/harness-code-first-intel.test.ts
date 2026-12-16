import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import {
  scaffoldCodeFirstMod,
  scanModProject,
  validateFabricProject,
  listNativeTextures,
  readNativeTexture,
  saveNativeTexture,
  listNativeModels,
  resolveNativeModel,
  saveNativeModelJson,
  readNativeLang,
  saveNativeLang,
  searchClasspathSymbols,
  inspectClasspathClass,
  parseBuildDiagnostics,
  searchFabricDocs,
  searchWiki,
  recipeWorkspace,
  createRuntimePaths,
  encodePng,
  createZip
} from '../../packages/modcrafting-core/src/index.ts'

const wrapper = {
  batch: '@echo off\r\n',
  properties: 'distributionUrl=https\\://services.gradle.org/distributions/gradle-9.5.0-bin.zip\ndistributionSha256Sum=553c78f50dafcd54d65b9a444649057857469edf836431389695608536d6b746\n',
  jarBase64: Buffer.from('PK\x05\x06' + '\0'.repeat(18)).toString('base64')
}

async function tmpDir(prefix: string) {
  return mkdtemp(path.join(os.tmpdir(), prefix))
}

test('Code-First Fabric 1.21.4 scaffold defaults to Mojmap with shared registries, creative tab, client & mixins', async () => {
  const root = path.join(await tmpDir('mc-cf-fabric-'), 'mod')
  const res = await scaffoldCodeFirstMod({ projectPath: root, modId: 'star_forge', modName: 'Star Forge', wrapper })
  assert.equal(res.mapping, 'mojmap')
  assert.equal(res.project.valid, true, res.project.errors.join('; '))
  assert.equal(res.project.mapping, 'mojmap')
  assert.match(readFileSync(path.join(root, 'build.gradle'), 'utf8'), /loom\.officialMojangMappings\(\)/)
  assert.match(readFileSync(path.join(root, 'build.gradle'), 'utf8'), /splitEnvironmentSourceSets\(\)/)
  assert.match(readFileSync(path.join(root, 'gradle.properties'), 'utf8'), /org\.gradle\.jvmargs=-Xmx2G/)
  assert.ok(existsSync(path.join(root, 'gradlew')))
  assert.ok(existsSync(path.join(root, 'src/main/java/com/example/star_forge/StarForgeMod.java')))
  assert.ok(existsSync(path.join(root, 'src/client/java/com/example/star_forge/StarForgeClient.java')))
  assert.ok(existsSync(path.join(root, 'src/main/java/com/example/star_forge/registry/ModCreativeTabs.java')))

  const val = validateFabricProject(root)
  assert.equal(val.ok, true, JSON.stringify(val.diagnostics))

  // Corrupting a mixin class declaration must be caught by deep validation
  const mixinPath = path.join(root, 'src/main/resources/star_forge.mixins.json')
  const mixin = JSON.parse(readFileSync(mixinPath, 'utf8'))
  mixin.mixins = ['MissingTargetMixin']
  writeFileSync(mixinPath, JSON.stringify(mixin, null, 2))
  const broken = validateFabricProject(root)
  assert.equal(broken.ok, false)
  assert.ok(broken.diagnostics.some((d) => d.code === 'MISSING_MIXIN_CLASS'))
})

test('Code-First Fabric Yarn option and NeoForge 1.21.4 scaffold work cleanly', async () => {
  const yarnRoot = path.join(await tmpDir('mc-cf-yarn-'), 'mod')
  const yarn = await scaffoldCodeFirstMod({ projectPath: yarnRoot, modId: 'yarn_demo', modName: 'Yarn Demo', mappings: 'yarn', wrapper })
  assert.equal(yarn.mapping, 'yarn')
  assert.equal(yarn.project.mapping, 'yarn')
  assert.match(readFileSync(path.join(yarnRoot, 'build.gradle'), 'utf8'), /net\.fabricmc:yarn:/)
  assert.equal(validateFabricProject(yarnRoot).ok, true)

  const neoRoot = path.join(await tmpDir('mc-cf-neo-'), 'mod')
  const neo = await scaffoldCodeFirstMod({ projectPath: neoRoot, modId: 'neo_forge_demo', modName: 'Neo Demo', loader: 'neoforge', wrapper })
  assert.equal(neo.mapping, 'mojmap')
  assert.equal(neo.project.loader, 'neoforge')
  assert.equal(neo.project.valid, true)
  assert.match(readFileSync(path.join(neoRoot, 'build.gradle'), 'utf8'), /gameTestServer/)
  const neoVal = validateFabricProject(neoRoot)
  assert.equal(neoVal.ok, true, JSON.stringify(neoVal.diagnostics))
})

test('scanModProject discovers handwritten Java items/blocks and native assets work bidirectionally with ZERO read-only lock', async () => {
  const root = path.join(await tmpDir('mc-scan-'), 'mod')
  await scaffoldCodeFirstMod({ projectPath: root, modId: 'arcane_craft', modName: 'Arcane Craft', wrapper })

  // Agent freely edits ModItems.java and ModBlocks.java with custom mechanics
  const modItemsPath = path.join(root, 'src/main/java/com/example/arcane_craft/registry/ModItems.java')
  writeFileSync(modItemsPath, readFileSync(modItemsPath, 'utf8').replace(
    'private static final List<Item> ALL_ITEMS = new ArrayList<>();',
    `private static final List<Item> ALL_ITEMS = new ArrayList<>();
    public static final Item ASTRAL_WAND = registerItem("astral_wand", Item::new, new Item.Properties().stacksTo(1));`
  ))
  const modBlocksPath = path.join(root, 'src/main/java/com/example/arcane_craft/registry/ModBlocks.java')
  writeFileSync(modBlocksPath, readFileSync(modBlocksPath, 'utf8').replace(
    'private ModBlocks() {}',
    `public static final Block RUNESTONE = registerBlock("runestone", Block::new, BlockBehaviour.Properties.of().strength(3.0f), true);
    private ModBlocks() {}`
  ))

  // Save native textures across multiple categories (item + block + gui)
  const solidPng = Buffer.from(encodePng({ width: 16, height: 16, data: new Uint8ClampedArray(16 * 16 * 4).fill(200) }))
  const savedItemTex = saveNativeTexture({ projectPath: root, texturePath: 'item/astral_wand', width: 16, height: 16, pngBase64: solidPng.toString('base64'), expectedRevision: null })
  assert.equal(savedItemTex.saved, true)
  const savedBlockTex = saveNativeTexture({ projectPath: root, texturePath: 'block/runestone', width: 16, height: 16, pngBase64: solidPng.toString('base64'), expectedRevision: null })
  assert.equal(savedBlockTex.saved, true)
  const savedGuiTex = saveNativeTexture({ projectPath: root, texturePath: 'gui/mana_bar', width: 16, height: 16, pngBase64: solidPng.toString('base64'), expectedRevision: null })
  assert.equal(savedGuiTex.saved, true)

  const listedTex = listNativeTextures(root)
  assert.equal(listedTex.textures.length, 3)
  assert.deepEqual(listedTex.textures.map((t) => t.category).sort(), ['block', 'gui', 'item'])
  assert.equal(readNativeTexture(root, 'block/runestone').exists, true)

  // Save native block model inheriting minecraft:block/cube_all and resolve for Three.js
  saveNativeModelJson({
    projectPath: root,
    modelId: 'block/runestone',
    json: { parent: 'minecraft:block/cube_all', textures: { all: 'arcane_craft:block/runestone' } },
    expectedRevision: null
  })
  const listedModels = listNativeModels(root)
  assert.equal(listedModels.models.length, 1)
  const resolved = resolveNativeModel(root, 'arcane_craft:block/runestone')
  assert.equal(resolved.elements.length, 1)
  assert.equal(resolved.elements[0].faces.north.texture, 'arcane_craft:block/runestone')
  assert.ok(resolved.textureImages['arcane_craft:block/runestone']?.startsWith('data:image/png;base64,'))

  // Scan discovers handwritten Java items/blocks & missing translations
  const scanned = scanModProject(root)
  assert.ok(scanned.registrations.some((r) => r.kind === 'item' && r.name === 'astral_wand'))
  assert.ok(scanned.registrations.some((r) => r.kind === 'block' && r.name === 'runestone'))
  assert.ok(scanned.langCoverage.missingZhCnKeys.includes('item.arcane_craft.astral_wand'))
  assert.ok(scanned.langCoverage.missingZhCnKeys.includes('block.arcane_craft.runestone'))

  // Save native lang entries and verify coverage updates
  const langBefore = readNativeLang(root)
  const zhObj = Object.fromEntries(langBefore.keys.map((k) => [k.key, k.zh_cn || k.key]))
  zhObj['item.arcane_craft.astral_wand'] = '星界魔杖'
  zhObj['block.arcane_craft.runestone'] = '符文石'
  saveNativeLang({ projectPath: root, zh_cn: zhObj, expectedRevisions: { zh_cn: langBefore.revisions.zh_cn } })
  const scannedAfter = scanModProject(root)
  assert.equal(scannedAfter.langCoverage.missingZhCnKeys.length, 0)

  // Recipe catalog works gracefully even WITHOUT minecraft-data downloaded
  const dataPaths = createRuntimePaths(path.join(root, '.modcrafting'))
  const cat = recipeWorkspace(dataPaths, { action: 'catalog', projectPath: root }) as { ok: boolean; items: unknown[]; warning?: string }
  assert.equal(cat.ok, true)
  assert.ok(cat.items.length >= 25)
  assert.match(cat.warning || '', /内置常用原版物品/)
})

test('ClasspathSymbolIndex searches real JARs and extracts exact signatures & sources', async () => {
  const root = path.join(await tmpDir('mc-cp-'), 'mod')
  await scaffoldCodeFirstMod({ projectPath: root, modId: 'cp_demo', modName: 'CP Demo', wrapper })

  // Create a synthetic Minecraft-like JAR + sources JAR inside project .gradle/loom-cache
  const loomDir = path.join(root, '.gradle', 'loom-cache', 'minecraftMaven')
  mkdirSync(loomDir, { recursive: true })
  const jarBytes = createZip([
    { path: 'net/minecraft/world/level/block/entity/BlockEntity.class', data: Buffer.from('CAFEBABE') },
    { path: 'net/minecraft/resources/ResourceLocation.class', data: Buffer.from('CAFEBABE') },
    { path: 'net/minecraft/world/item/Item.class', data: Buffer.from('CAFEBABE') }
  ])
  const sourcesBytes = createZip([
    { path: 'net/minecraft/world/level/block/entity/BlockEntity.java', data: Buffer.from('package net.minecraft.world.level.block.entity;\npublic abstract class BlockEntity { public void setChanged() {} }\n') }
  ])
  writeFileSync(path.join(loomDir, 'minecraft-merged-1.21.4-mojmap.jar'), jarBytes)
  writeFileSync(path.join(loomDir, 'minecraft-merged-1.21.4-mojmap-sources.jar'), sourcesBytes)

  const hits = searchClasspathSymbols({ projectPath: root, query: 'BlockEntity' })
  assert.equal(hits.ok, true)
  assert.equal(hits.mapping, 'mojmap')
  assert.equal(hits.hits[0]?.className, 'net.minecraft.world.level.block.entity.BlockEntity')

  // If javac/javap are present on PATH or JAVA_HOME, compile a tiny real class and verify javap -p -s + source excerpt!
  const javacCheck = spawnSync(process.platform === 'win32' ? 'javac.exe' : 'javac', ['-version'], { encoding: 'utf8', windowsHide: true })
  if (javacCheck.status === 0) {
    const srcDir = path.join(root, '_tmp_java')
    const outDir = path.join(root, '_tmp_classes')
    mkdirSync(path.join(srcDir, 'net/minecraft/world/item'), { recursive: true })
    mkdirSync(outDir, { recursive: true })
    const javaFile = path.join(srcDir, 'net/minecraft/world/item/CustomTestItem.java')
    writeFileSync(javaFile, 'package net.minecraft.world.item;\npublic class CustomTestItem {\n  public final int power;\n  public CustomTestItem(int power) { this.power = power; }\n  public String describe(int level) { return "p=" + (power + level); }\n}\n')
    const compiled = spawnSync(process.platform === 'win32' ? 'javac.exe' : 'javac', ['-d', outDir, javaFile], { encoding: 'utf8', windowsHide: true })
    assert.equal(compiled.status, 0, compiled.stderr)
    const classBytes = readFileSync(path.join(outDir, 'net/minecraft/world/item/CustomTestItem.class'))
    writeFileSync(path.join(loomDir, 'minecraft-merged-1.21.4-mojmap.jar'), createZip([
      { path: 'net/minecraft/world/item/CustomTestItem.class', data: classBytes }
    ]))
    writeFileSync(path.join(loomDir, 'minecraft-merged-1.21.4-mojmap-sources.jar'), createZip([
      { path: 'net/minecraft/world/item/CustomTestItem.java', data: readFileSync(javaFile) }
    ]))
    const inspected = inspectClasspathClass({ projectPath: root, className: 'CustomTestItem', includeDescriptors: true, includeSource: true })
    assert.equal(inspected.ok, true)
    if (inspected.ok) {
      assert.equal(inspected.className, 'net.minecraft.world.item.CustomTestItem')
      assert.ok(inspected.methods.some((m) => m.includes('describe(int)') && m.includes('descriptor: (I)Ljava/lang/String;')))
      assert.ok(inspected.fields.some((f) => f.includes('power')))
      assert.match(inspected.sourceExcerpt || '', /public String describe/)
    }
  }
})

test('parseBuildDiagnostics extracts javac/Mixin errors and automatically detects Yarn/Mojmap mismatch', () => {
  const sampleOutput = [
    '> Task :compileJava FAILED',
    'D:\\mods\\demo\\src\\main\\java\\com\\example\\DemoMod.java:14: error: cannot find symbol',
    '    private static final Identifier ID = Identifier.of("demo", "wand");',
    '                         ^',
    '  symbol:   class Identifier',
    '  location: class com.example.DemoMod',
    'Caused by: org.spongepowered.asm.mixin.transformer.throwables.MixinApplyError: Critical injection failure in DemoMixin'
  ]
  const parsed = parseBuildDiagnostics(sampleOutput, { mapping: 'mojmap', projectRoot: 'D:\\mods\\demo' })
  assert.equal(parsed.errorCount, 2)
  assert.equal(parsed.diagnostics[0].category, 'javac')
  assert.equal(parsed.diagnostics[0].file, 'src/main/java/com/example/DemoMod.java')
  assert.equal(parsed.diagnostics[0].line, 14)
  assert.match(parsed.diagnostics[0].hint || '', /ResourceLocation/)
  assert.equal(parsed.diagnostics[1].category, 'mixin')
  assert.match(parsed.diagnostics[1].hint || '', /includeDescriptors=true/)
})

test('searchFabricDocs tags mapping & preserves code fences; searchWiki scores multi-term queries', async () => {
  const root = await tmpDir('mc-docs-test-')
  const paths = createRuntimePaths(root)
  const docsDir = path.join(paths.knowledgeRoot, 'agent-knowledge', 'fabric', 'develop')
  mkdirSync(docsDir, { recursive: true })
  writeFileSync(path.join(docsDir, 'mojmap-item.md'), '# Items\n```java\nResourceLocation id = ResourceLocation.fromNamespaceAndPath("mod", "sword");\nItem item = new Item(new Item.Properties());\n```\n')
  writeFileSync(path.join(docsDir, 'yarn-item.md'), '# Items\n```java\nIdentifier id = Identifier.of("mod", "sword");\nItem item = new Item(new Item.Settings());\n```\n')

  const mojSearch = searchFabricDocs(paths, 'sword', 5, { mapping: 'mojmap' }) as { hits: Array<{ path: string; mapping: string; warning?: string }> }
  assert.equal(mojSearch.hits[0].mapping, 'mojmap')
  assert.ok(mojSearch.hits.find((h) => h.mapping === 'yarn')?.warning?.includes('当前工程使用 mojmap'))

  const wikiDir = path.join(paths.knowledgeRoot, 'mc-wiki-zh-index')
  mkdirSync(wikiDir, { recursive: true })
  writeFileSync(path.join(wikiDir, 'chunks.json'), JSON.stringify([
    { title: '红石比较器', category: '红石', standardId: 'minecraft:comparator', text: '红石比较器可以检测容器装满度并输出红石信号。' },
    { title: '钻石剑', category: '武器', standardId: 'minecraft:diamond_sword', text: '近战武器。' }
  ]))
  const wiki = searchWiki(paths, '红石 容器 信号', 5) as { hits: Array<{ title: string }> }
  assert.equal(wiki.hits.length, 1)
  assert.equal(wiki.hits[0].title, '红石比较器')
})
