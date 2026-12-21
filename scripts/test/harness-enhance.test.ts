import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createZip } from '../../packages/modcrafting-core/src/pack/zip.ts'
import {
  checkEnhancement,
  readEnhancement,
  resolveVariant,
  satisfiesVersionPredicate,
  saveEnhancementRecord,
  stageEnhancement,
  feedbackEnhancement,
  type EnhancementDocument
} from '../../packages/modcrafting-core/src/enhance/index.ts'

function withRoot(run: (root: string) => void | Promise<void>): Promise<void> {
  const root = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-enhance-'))
  return Promise.resolve().then(() => run(root)).finally(() => rmSync(root, { recursive: true, force: true }))
}

function write(root: string, relative: string, data: string | Buffer): string {
  const file = path.join(root, ...relative.split('/'))
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, data)
  return file
}

function jar(entries: Array<{ path: string; data: string | Buffer }>): Buffer {
  return createZip(entries)
}

function u2(value: number): Buffer {
  const buffer = Buffer.alloc(2)
  buffer.writeUInt16BE(value)
  return buffer
}

function u4(value: number): Buffer {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32BE(value)
  return buffer
}

/** A minimal class file with a class-level @Mixin annotation, using class values and/or string targets. */
function mixinClass(name: string, targets: string[], stringTargets: string[] = []): Buffer {
  const pool: Array<{ index: number; bytes: Buffer }> = []
  let next = 1
  const utf8 = (text: string): number => {
    const data = Buffer.from(text, 'utf8')
    const index = next++
    pool.push({ index, bytes: Buffer.concat([Buffer.from([1]), u2(data.length), data]) })
    return index
  }
  const classEntry = (nameIndex: number): number => {
    const index = next++
    pool.push({ index, bytes: Buffer.concat([Buffer.from([7]), u2(nameIndex)]) })
    return index
  }
  const selfName = utf8(name)
  const selfClass = classEntry(selfName)
  const objectName = utf8('java/lang/Object')
  const objectClass = classEntry(objectName)
  const mixinDescriptor = utf8('Lorg/spongepowered/asm/mixin/Mixin;')
  const valueName = utf8('value')
  const targetIndexes = targets.map((target) => utf8(`L${target};`))
  const targetsName = utf8('targets')
  const stringIndexes = stringTargets.map((target) => utf8(target))
  const attributeName = utf8('RuntimeVisibleAnnotations')

  const seenTargets = stringTargets.length === 0 ? [] : [
    u2(targetsName),
    Buffer.from('['),
    u2(stringIndexes.length),
    ...stringIndexes.map((index) => Buffer.concat([Buffer.from('s'), u2(index)]))
  ]
  const annotation = Buffer.concat([
    u2(1), // one annotation
    u2(mixinDescriptor),
    u2((targetIndexes.length === 0 ? 0 : 1) + (stringTargets.length === 0 ? 0 : 1)),
    ...(targetIndexes.length === 0 ? [] : [
      u2(valueName),
      Buffer.from('['),
      u2(targetIndexes.length),
      ...targetIndexes.map((index) => Buffer.concat([Buffer.from('c'), u2(index)]))
    ]),
    ...seenTargets
  ])
  const attribute = Buffer.concat([u2(attributeName), u4(annotation.length), annotation])
  return Buffer.concat([
    u4(0xcafebabe), u2(0), u2(52),
    u2(next), ...pool.sort((a, b) => a.index - b.index).map((item) => item.bytes),
    u2(0x0021), u2(selfClass), u2(objectClass),
    u2(0), u2(0), u2(0), u2(1), attribute
  ])
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function fabricMeta(input: Record<string, unknown>): string {
  return JSON.stringify({
    schemaVersion: 1,
    version: '1.0.0',
    license: 'MIT',
    ...input
  })
}

test('version predicates cover the common metadata forms and leave unknown syntax to the caller', () => {
  assert.equal(satisfiesVersionPredicate('~1.21.4', '1.21.4'), true)
  assert.equal(satisfiesVersionPredicate('~1.21.4', '1.21.9'), true)
  assert.equal(satisfiesVersionPredicate('~1.21.4', '1.22.0'), false)
  assert.equal(satisfiesVersionPredicate('>=1.21.4 <1.22', '1.21.4'), true)
  assert.equal(satisfiesVersionPredicate('>=1.21.4 <1.22', '1.22.0'), false)
  assert.equal(satisfiesVersionPredicate('1.21.4 || 1.21.5', '1.21.5'), true)
  assert.equal(satisfiesVersionPredicate('>=1.21.4- <1.21.5-', '1.21.4'), true)
  assert.equal(satisfiesVersionPredicate('1.21.x', '1.21.4'), true)
  assert.equal(satisfiesVersionPredicate('1.21.x', '1.22.0'), false)
  assert.equal(satisfiesVersionPredicate('[1.21.4,1.22)', '1.21.4'), undefined)
})

test('saving pins the anchor and local hashes, checks revisions and keeps open fields', async () => {
  await withRoot(async (root) => {
    write(root, 'build/libs/anchor-1.0.0.jar', jar([
      { path: 'fabric.mod.json', data: fabricMeta({ id: 'anchor', environment: 'client', depends: { minecraft: '~1.21.4' } }) }
    ]))
    const pack = write(root, 'packs/style.zip', jar([
      { path: 'pack.mcmeta', data: JSON.stringify({ pack: { pack_format: 46, description: 'style' } }) }
    ]))
    const document = {
      schemaVersion: 1,
      title: '风格试装',
      intent: '让开场更显眼，但别盖住字幕',
      anchor: { artifact: 'build/libs/anchor-1.0.0.jar' },
      components: [{
        id: 'style',
        kind: 'resourcepack',
        source: { type: 'local', path: 'packs/style.zip', license: 'MIT' },
        roles: ['呈现', '任意自定义作用'],
        note: '作者自由填写'
      }],
      variants: [{ id: 'with_style', title: '加材质', components: ['style'], playtest: ['看首屏标题'] }],
      extra: { somethingOpen: true }
    }
    const saved = saveEnhancementRecord({ projectRoot: root, id: 'look', document, expectedRevision: 'none' })
    assert.equal(saved.document.anchor.sha256?.length, 64)
    assert.equal(saved.document.components[0].source.type, 'local')
    assert.equal(saved.document.components[0].source.sha256?.length, 64)
    assert.equal((saved.document as EnhancementDocument & { extra?: { somethingOpen?: boolean } }).extra?.somethingOpen, true)

    assert.throws(
      () => saveEnhancementRecord({ projectRoot: root, id: 'look', document, expectedRevision: 'wrong' }),
      (error: { code?: string }) => error.code === 'ENHANCE_REVISION_CONFLICT'
    )
    const read = readEnhancement(root, 'look')
    assert.equal(read.revision, saved.revision)
    assert.equal(read.feedback.length, 0)
  })
})

test('checks prove file facts and list shared render hooks without declaring compatibility', async () => {
  await withRoot(async (root) => {
    const anchor = jar([
      { path: 'fabric.mod.json', data: fabricMeta({ id: 'anchor', environment: 'client', icon: 'anchor-icon.png', depends: { minecraft: '~1.21.4' }, mixins: [{ config: 'anchor.client.mixins.json', environment: 'client' }] }) },
      { path: 'anchor-icon.png', data: PNG },
      { path: 'anchor.client.mixins.json', data: JSON.stringify({ required: true, package: 'test.mixin', client: ['CameraMixin'] }) },
      { path: 'test/mixin/CameraMixin.class', data: mixinClass('test/mixin/CameraMixin', ['net/minecraft/client/Camera']) },
      { path: 'assets/anchor/icon.png', data: PNG },
      { path: 'assets/anchor/models/item/magic_item.json', data: JSON.stringify({ parent: 'minecraft:item/generated', textures: { layer0: 'anchor:item/magic_item' } }) },
      { path: 'assets/anchor/textures/item/magic_item.png', data: PNG },
      { path: 'assets/anchor/sounds.json', data: JSON.stringify({ magic: { sounds: [{ name: 'anchor:magic' }] } }) },
      { path: 'assets/anchor/sounds/magic.ogg', data: Buffer.from('ogg') },
      { path: 'assets/anchor/lang/en_us.json', data: JSON.stringify({ 'item.anchor.magic_item': 'Magic' }) },
      { path: 'defaultconfigs/anchor.json', data: JSON.stringify({ enabled: true, tuning: { grain: 10 } }) },
      { path: 'data/anchor/tags/item/shared.json', data: JSON.stringify({ values: ['anchor:magic_item'] }) },
      { path: 'data/anchor/recipe/base.json', data: JSON.stringify({ type: 'minecraft:crafting_shapeless', result: { id: 'anchor:magic_item' }, ingredients: [{ item: 'anchor:magic_item' }] }) },
      { path: 'data/anchor/recipe/dup.json', data: JSON.stringify({ type: 'minecraft:crafting_shapeless', result: 'anchor:magic_item', ingredients: [{ item: 'anchor:magic_item' }] }) }
    ])
    write(root, 'build/libs/anchor.jar', anchor)

    const companion = jar([
      { path: 'fabric.mod.json', data: fabricMeta({ id: 'companion', environment: 'client', provides: ['companion-api'], depends: { minecraft: '>=1.21.4 <1.22', anchor: '*' }, mixins: [{ config: 'companion.mixins.json', environment: 'client' }] }) },
      { path: 'META-INF/jars/bundled.jar', data: jar([{ path: 'fabric.mod.json', data: JSON.stringify({ schemaVersion: 1, id: 'bundled-api', version: '1.0.0' }) }]) },
      { path: 'companion.mixins.json', data: JSON.stringify({ required: true, package: 'test.mixin', client: ['CameraMixin'] }) },
      { path: 'test/mixin/CameraMixin.class', data: mixinClass('test/mixin/CameraMixin', [], ['net.minecraft.client.Camera']) },
      { path: 'data/anchor/recipe/dup.json', data: JSON.stringify({ type: 'minecraft:crafting_shapeless', result: 'anchor:magic_item', ingredients: [{ item: 'anchor:magic_item' }] }) },
      { path: 'data/anchor/tags/item/shared.json', data: JSON.stringify({ values: ['anchor:magic_item'] }) },
      { path: 'assets/anchor/lang/en_us.json', data: JSON.stringify({ 'item.anchor.magic_item': 'Magic!' }) },
      { path: 'data/companion/recipe/bad.json', data: JSON.stringify({ type: 'minecraft:crafting_shapeless', result: { id: 'anchor:ghost_item' }, ingredients: [{ tag: 'anchor:missing_tag' }] }) },
      { path: 'assets/companion/models/item/thing.json', data: JSON.stringify({ parent: 'minecraft:item/generated', textures: { layer0: 'companion:item/thing' } }) }
    ])
    write(root, 'mods/companion.jar', companion)
    const other = jar([
      { path: 'fabric.mod.json', data: fabricMeta({ id: 'other', environment: 'client', depends: { minecraft: '[1.21.4,1.22)', missinglib: '>=1', 'companion-api': '*', 'bundled-api': '*' } }) }
    ])
    write(root, 'mods/other.jar', other)
    write(root, 'packs/style.zip', jar([
      { path: 'pack.mcmeta', data: JSON.stringify({ pack: { pack_format: 46, description: 'style' } }) },
      { path: 'assets/anchor/lang/en_us.json', data: JSON.stringify({ 'item.anchor.magic_item': 'Styled' }) }
    ]))
    write(root, 'packs/glow.zip', jar([
      { path: 'shaders/final.fsh', data: '// shader' },
      { path: 'shaders/gbuffers_basic.vsh', data: '// shader' }
    ]))
    const configFile = write(root, 'glue/config.json', JSON.stringify({ enabled: true, tuning: { grain: 5, unknown: 1 }, brandNew: true }))
    assert.ok(existsSync(configFile))

    const saved = saveEnhancementRecord({
      projectRoot: root,
      id: 'look',
      expectedRevision: 'none',
      document: {
        schemaVersion: 1,
        intent: '更醒目的开场',
        anchor: { artifact: 'build/libs/anchor.jar' },
        components: [
          { id: 'companion', kind: 'mod', source: { type: 'local', path: 'mods/companion.jar' }, roles: ['联动'], note: '同屏插件' },
          { id: 'other', kind: 'mod', source: { type: 'local', path: 'mods/other.jar' } },
          { id: 'style', kind: 'resourcepack', source: { type: 'local', path: 'packs/style.zip' } },
          { id: 'glow', kind: 'shaderpack', source: { type: 'local', path: 'packs/glow.zip' } },
          { id: 'tuning', kind: 'glue', source: { type: 'local', path: 'glue/config.json' }, placement: 'config/anchor.json' }
        ],
        variants: [{ id: 'all', components: ['companion', 'other', 'style', 'glow', 'tuning'] }]
      }
    })
    assert.equal(saved.document.anchor.sha256?.length, 64)

    const report = await checkEnhancement({ projectRoot: root, id: 'look', variantId: 'all' })
    const problems = report.findings.filter((item) => item.status === 'problem')
    const unchecked = report.findings.filter((item) => item.status === 'unchecked')

    // Shared mixin target: observation, never a problem.
    assert.ok(report.observations.some((item) => item.title.includes('net/minecraft/client/Camera') && item.evidence.length === 2))
    assert.equal(problems.some((item) => item.id.startsWith('hooks.')), false)

    // File-proven reference problems exist, and mergeable files are not called duplicates.
    assert.ok(problems.some((item) => item.id.includes('anchor:ghost_item')))
    assert.ok(problems.some((item) => item.id.includes('anchor:missing_tag')))
    assert.ok(problems.some((item) => item.id === 'data.duplicate.data/anchor/recipe/dup.json'))
    assert.equal(problems.some((item) => item.id.includes('tags/item/shared.json')), false)
    assert.equal(problems.some((item) => item.id.includes('lang/en_us.json')), false)
    assert.ok(problems.some((item) => item.id.includes('asset.ref.texture:assets/companion/textures/item/thing.png')))
    assert.ok(problems.some((item) => item.id === 'metadata.dep.other.missinglib'))
    assert.equal(problems.some((item) => item.id === 'metadata.dep.other.companion-api' || item.id === 'metadata.dep.other.bundled-api'), false)
    assert.equal(problems.some((item) => item.id.includes('asset.ref.icon')), false)
    assert.ok(problems.some((item) => item.id === 'config.tuning'))
    assert.ok(problems.some((item) => item.detail.includes('tuning.unknown')))

    // Unsupported syntax/structures are reported as unchecked, not passed.
    assert.ok(unchecked.some((item) => item.id === 'metadata.mc.other'))
    assert.ok(report.findings.some((item) => item.id === 'asset.packmeta.style' && item.status === 'checked'))
    assert.ok(report.findings.some((item) => item.id === 'asset.shader.glow' && item.status === 'checked'))
    assert.ok(report.unverified.some((item) => item.includes('画面叠加')))

    const text = JSON.stringify(report)
    assert.equal(/兼容/.test(text.replace(/不兼容/g, '')), false)
    assert.equal(report.artifacts.find((item) => item.id === 'anchor')?.redistributable, true)
    assert.equal(report.artifacts.find((item) => item.id === 'glow')?.redistributable, false)
  })
})

test('staging is repeatable, places files by kind, flags non-redistributable content and records user feedback', async () => {
  await withRoot(async (root) => {
    write(root, 'build/libs/anchor.jar', jar([
      { path: 'fabric.mod.json', data: fabricMeta({ id: 'anchor', environment: 'client', depends: { minecraft: '~1.21.4' } }) },
      { path: 'assets/anchor/icon.png', data: PNG }
    ]))
    write(root, 'packs/style.zip', jar([
      { path: 'pack.mcmeta', data: JSON.stringify({ pack: { pack_format: 46, description: 'style' } }) }
    ]))
    write(root, 'packs/glow.zip', jar([{ path: 'shaders/final.fsh', data: '// shader' }]))
    write(root, 'glue/note.txt', 'extra data pack file')
    const before = {
      anchor: createHash('sha256').update(readFileSync(path.join(root, 'build/libs/anchor.jar'))).digest('hex'),
      style: createHash('sha256').update(readFileSync(path.join(root, 'packs/style.zip'))).digest('hex')
    }
    const document: EnhancementDocument = {
      schemaVersion: 1,
      intent: '同屏画面更突出',
      anchor: { artifact: 'build/libs/anchor.jar' },
      components: [
        { id: 'style', kind: 'resourcepack', source: { type: 'local', path: 'packs/style.zip', license: 'MIT' } },
        { id: 'glow', kind: 'shaderpack', source: { type: 'local', path: 'packs/glow.zip' } },
        { id: 'extra', kind: 'file', source: { type: 'local', path: 'glue/note.txt', license: 'MIT' }, placement: 'datapacks/note.txt' }
      ],
      variants: [{ id: 'styled', title: '加光影', components: ['style', 'glow', 'extra'], playtest: ['看暂停界面和首屏标题'] }]
    }
    saveEnhancementRecord({ projectRoot: root, id: 'look', document, expectedRevision: 'none' })

    const first = await stageEnhancement({ projectRoot: root, id: 'look', variantId: 'styled' })
    const manifestFirst = readFileSync(first.manifestFile)
    const sheetFirst = readFileSync(first.playtestFile)
    const second = await stageEnhancement({ projectRoot: root, id: 'look', variantId: 'styled' })
    assert.deepEqual(readFileSync(second.manifestFile), manifestFirst)
    assert.deepEqual(readFileSync(second.playtestFile), sheetFirst)

    assert.ok(existsSync(path.join(first.stageDir, 'mods', 'anchor.jar')))
    assert.ok(existsSync(path.join(first.stageDir, 'resourcepacks', 'style.zip')))
    assert.ok(existsSync(path.join(first.stageDir, 'shaderpacks', 'glow.zip')))
    assert.ok(existsSync(path.join(first.stageDir, 'datapacks', 'note.txt')))
    assert.equal(first.redistributable, false)
    assert.ok(first.warnings.some((warning) => warning.includes('glow')))
    const manifest = JSON.parse(manifestFirst.toString('utf8'))
    assert.equal(manifest.items.find((item: { id: string }) => item.id === 'glow').redistributable, false)
    assert.equal(manifest.items.find((item: { id: string }) => item.id === 'style').redistributable, true)
    assert.equal(manifest.items.find((item: { id: string }) => item.id === 'anchor').sha256, before.anchor)

    assert.equal(createHash('sha256').update(readFileSync(path.join(root, 'build/libs/anchor.jar'))).digest('hex'), before.anchor)
    assert.equal(createHash('sha256').update(readFileSync(path.join(root, 'packs/style.zip'))).digest('hex'), before.style)

    const sheet = sheetFirst.toString('utf8')
    assert.ok(sheet.includes('怎么试'))
    assert.ok(sheet.includes('看暂停界面和首屏标题'))
    assert.ok(sheet.includes('画面叠加'))
    assert.ok(!sheet.includes('通过了'))

    const feedback = feedbackEnhancement({ projectRoot: root, id: 'look', variantId: 'styled', outcome: 'improved', note: '字幕仍然清楚，暂停界面更暗', now: '2026-12-20T00:00:00.000Z' })
    assert.equal(feedback.length, 1)
    assert.equal(feedback[0].source, 'user')
    assert.equal(feedback[0].anchorSha256, manifest.anchor.sha256)
    assert.throws(
      () => feedbackEnhancement({ projectRoot: root, id: 'look', variantId: 'missing', outcome: 'note', note: 'x' }),
      (error: { code?: string }) => error.code === 'ENHANCE_VARIANT_NOT_FOUND'
    )

    // Changing a pinned artifact is drift: checks report it and staging refuses.
    write(root, 'packs/style.zip', jar([{ path: 'pack.mcmeta', data: JSON.stringify({ pack: { pack_format: 47, description: 'changed' } }) }]))
    const driftReport = await checkEnhancement({ projectRoot: root, id: 'look', variantId: 'styled' })
    assert.ok(driftReport.findings.some((item) => item.id === 'resolve.component-drift.style' && item.status === 'problem'))
    await assert.rejects(
      () => stageEnhancement({ projectRoot: root, id: 'look', variantId: 'styled' }),
      (error: { code?: string }) => error.code === 'ENHANCE_RESOLVE_FAILED'
    )
  })
})

test('Modrinth asset sources are selected by kind and target, verified and staged in the right folder', async () => {
  await withRoot(async (root) => {
    write(root, 'build/libs/anchor.jar', jar([
      { path: 'fabric.mod.json', data: fabricMeta({ id: 'anchor', environment: 'client', depends: { minecraft: '~1.21.4' } }) }
    ]))
    const packBytes = jar([{ path: 'pack.mcmeta', data: JSON.stringify({ pack: { pack_format: 46, description: 'remote' } }) }])
    const sha1 = createHash('sha1').update(packBytes).digest('hex')
    const project = {
      id: 'packproj',
      slug: 'packproj',
      title: 'Pack Project',
      projectType: 'resourcepack',
      license: { id: 'MIT' }
    }
    const version = {
      id: 'v1',
      projectId: 'packproj',
      name: '1.0',
      versionNumber: '1.0',
      versionType: 'release' as const,
      datePublished: '2026-01-01T00:00:00Z',
      gameVersions: ['1.21.4'],
      loaders: ['minecraft'],
      files: [{ url: 'https://example.invalid/pack.zip', filename: 'pack.zip', primary: true, size: packBytes.length, hashes: { sha1 } }]
    }
    const env = {
      modrinth: {
        project: async () => project,
        versions: async () => [version]
      },
      downloader: {
        async download(input: { fileName: string }) {
          const file = path.join(root, 'cache', input.fileName)
          write(root, `cache/${input.fileName}`, packBytes)
          return { path: file, sha256: createHash('sha256').update(packBytes).digest('hex') }
        }
      }
    }
    saveEnhancementRecord({
      projectRoot: root,
      id: 'remote',
      expectedRevision: 'none',
      document: {
        schemaVersion: 1,
        anchor: { artifact: 'build/libs/anchor.jar' },
        components: [{ id: 'remote_pack', kind: 'resourcepack', source: { type: 'modrinth', projectId: 'packproj' } }],
        variants: [{ id: 'one', components: ['remote_pack'] }]
      }
    })
    const staged = await stageEnhancement({ projectRoot: root, id: 'remote', variantId: 'one', env })
    assert.ok(existsSync(path.join(staged.stageDir, 'resourcepacks', 'pack.zip')))
    const manifest = JSON.parse(readFileSync(staged.manifestFile, 'utf8'))
    assert.equal(manifest.items.find((item: { id: string }) => item.id === 'remote_pack').license, 'MIT')
    assert.equal(staged.redistributable, true)

    const resolved = await resolveVariant({
      projectRoot: root,
      document: readEnhancement(root, 'remote').document,
      variant: readEnhancement(root, 'remote').document.variants[0],
      env: { ...env, modrinth: { ...env.modrinth, project: async () => ({ ...project, projectType: 'shader' }) } }
    })
    assert.ok(resolved.issues.some((item) => item.code === 'project-type'))
  })
})
