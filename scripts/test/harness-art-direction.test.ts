import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  analyzeTexture, buildTextureBrief, createRuntimePaths, encodePng, ensureRuntimePaths, newContentObject, contentWorkspace,
  textureWorkspace, contentObjectSchema, evaluateBuild, buildSpecSchema, lintBuild, stateAtCell, generateBuild,
  synthesizeItemTexture, synthesizeHeldVoxel, inferItemArchetype, inferItemMaterial, ITEM_ARCHETYPES, HELD_ITEM_DISPLAY, validateVoxel,
  entityAppearanceSchema, entityRigPreset, entityRigPresets, entityAnimationPresets, sampleEntityAnimationTrack,
  sampleEntityAnimationPose, poseEntityBoxesWithAnimations, paintEntityAppearanceSkin, paintRigPreset, ENTITY_COLOR_THEMES,
  buildWorkspace, BUILD_REFERENCES, layoutEntityBoxes, type ContentObject, type EntityAnimationClip, type TextureRequest, type EntityVector
} from '../../packages/modcrafting-core/src/index.ts'
import { generateContent } from '../../packages/modcrafting-core/src/content-codegen.ts'

const near = (actual: number, expected: number, epsilon = 1e-6) => assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`)

test('Deterministic item icon synthesis covers every archetype with native binary-alpha pixel art', () => {
  const signatures = new Set<string>()
  for (const archetype of ITEM_ARCHETYPES) {
    const first = synthesizeItemTexture({ archetype, material: 'diamond', size: 16 })
    const second = synthesizeItemTexture({ archetype, material: 'diamond', size: 16 })
    assert.deepEqual([...first.image.data], [...second.image.data], `${archetype} must be deterministic`)
    assert.deepEqual(first.rows, second.rows)
    assert.equal(first.rows.length, 16)
    assert.ok(first.rows.every(row => row.length === 16))
    const analysis = analyzeTexture(first.image, { size: 16, paletteSize: 32 })
    assert.equal(analysis.ok, true, `${archetype}: ${JSON.stringify(analysis.failures)}`)
    assert.equal(analysis.metrics.partialAlphaPixels, 0)
    assert.equal(analysis.metrics.borderVisibleRatio, 0, `${archetype} must keep a transparent 1 px margin`)
    assert.ok(analysis.metrics.visiblePixels >= 30, archetype)
    assert.ok(analysis.metrics.occupancy >= 0.1 && analysis.metrics.occupancy <= 0.75, `${archetype} occupancy ${analysis.metrics.occupancy}`)
    // A dark outline should make the rim darker than the interior, not lighter.
    assert.ok((analysis.metrics.edgeMinusInteriorLuminance ?? 0) <= 0.05, archetype)
    signatures.add(first.rows.join('\n'))
  }
  assert.equal(signatures.size, ITEM_ARCHETYPES.length, 'each archetype must produce a distinct silhouette')
  for (const size of [32, 64] as const) {
    const icon = synthesizeItemTexture({ archetype: 'sword', material: 'diamond', size })
    const analysis = analyzeTexture(icon.image, { size, paletteSize: 32 })
    assert.equal(analysis.ok, true, `${size}: ${JSON.stringify(analysis.failures)}`)
    assert.equal(analysis.failures.some(value => value.code === 'TEXTURE_FAKE_DETAIL'), false)
    assert.ok(analysis.metrics.uniqueColors > 6, 'higher tiers add restrained material grain instead of a uniform upscale')
  }
})

test('Item description inference and the texture brief agree on composition, material and fallback', () => {
  assert.equal(inferItemArchetype('紫水晶长剑'), 'sword')
  assert.equal(inferItemMaterial('紫水晶长剑', 'sword'), 'amethyst')
  assert.equal(inferItemArchetype('翡翠法杖'), 'staff')
  assert.equal(inferItemMaterial('翡翠法杖', 'staff'), 'jade')
  assert.equal(inferItemArchetype('黑曜石战锤'), 'hammer')
  assert.equal(inferItemMaterial('黑曜石战锤', 'hammer'), 'obsidian')
  assert.equal(inferItemArchetype('diamond pickaxe'), 'pickaxe')
  assert.equal(inferItemMaterial('diamond pickaxe', 'pickaxe'), 'diamond')
  const brief = buildTextureBrief({ description: '紫水晶法杖', itemId: 'demo:amethyst_staff', modId: 'demo', size: 16, background: 'magenta' })
  assert.equal(brief.standard, 'staff')
  assert.equal(brief.archetype, 'staff')
  assert.equal(brief.material, 'amethyst')
  assert.match(brief.composition, /左下→右上|法杖/)
  assert.match(brief.prompt, /Hand-held icon layout/)
  assert.match(brief.negativePrompt, /missing handle/)
  assert.deepEqual(brief.synthesis, { action: 'synthesize', textureId: 'demo:item/amethyst_staff', archetype: 'staff', material: 'amethyst', description: '紫水晶法杖', size: 16 })
  assert.ok(brief.instructions.some(line => line.includes('synthesize') && line.includes('held')))
})

function textureFixture() {
  mkdirSync('temp', { recursive: true })
  const root = mkdtempSync(path.resolve('temp/art-texture-')), project = path.join(root, 'project'), paths = createRuntimePaths(path.join(root, 'data'))
  ensureRuntimePaths(paths)
  mkdirSync(path.join(project, 'src/main/resources'), { recursive: true })
  writeFileSync(path.join(project, 'src/main/resources/fabric.mod.json'), JSON.stringify({ schemaVersion: 1, id: 'texture_test', version: '1', depends: { minecraft: '1.21.4' }, entrypoints: { main: [] } }))
  writeFileSync(path.join(project, 'gradlew.bat'), '@echo fixture'); writeFileSync(path.join(project, 'gradle.properties'), 'minecraft_version=1.21.4\n')
  return { root, project, paths, call: (args: Record<string, unknown>) => textureWorkspace(paths, { projectPath: project, ...args } as TextureRequest) }
}

test('mod_texture synthesize produces a candidate that previews and saves through the normal revision flow', () => {
  const f = textureFixture()
  const textureId = 'texture_test:item/amethyst_staff'
  const synthesized = f.call({ action: 'synthesize', textureId, description: '紫水晶法杖', size: 16 }) as Record<string, any>
  assert.equal(synthesized.ok, true)
  assert.equal(synthesized.archetype, 'staff')
  assert.equal(synthesized.material, 'amethyst')
  assert.equal(synthesized.qualityOk, true, JSON.stringify(synthesized.failures))
  assert.ok(synthesized.candidateId)
  assert.match(synthesized.image, /^data:image\/png;base64,/)
  assert.deepEqual(synthesized.heldModel, { archetype: 'staff', material: 'amethyst', display: 'vanilla item/handheld' })
  assert.equal(existsSync(path.join(f.project, 'src/main/resources/assets/texture_test/textures/item/amethyst_staff.png')), false)
  const preview = f.call({ action: 'preview', textureId, candidateId: synthesized.candidateId }) as Record<string, any>
  assert.equal(preview.qualityOk, true)
  const saved = f.call({ action: 'save', textureId, candidateId: synthesized.candidateId, expectedRevision: null, previewRevision: preview.previewRevision }) as Record<string, any>
  assert.equal(saved.qualityOk, true)
  assert.match(saved.revision, /^[a-f0-9]{64}$/)
  const file = path.join(f.project, 'src/main/resources/assets/texture_test/textures/item/amethyst_staff.png')
  assert.ok(existsSync(file))
  assert.ok(readFileSync(file).length > 100)
  assert.ok((f.call({ action: 'list', textureId }) as { textures: Array<{ textureId: string }> }).textures.some(value => value.textureId === textureId))
})

test('Held model synthesis extrudes the icon grid into a valid centered shallow voxel slab', () => {
  const first = synthesizeHeldVoxel({ archetype: 'sword', material: 'diamond' }), second = synthesizeHeldVoxel({ archetype: 'sword', material: 'diamond' })
  assert.deepEqual(first.voxel, second.voxel, 'held model must be deterministic')
  assert.equal(first.archetype, 'sword'); assert.equal(first.material, 'diamond')
  assert.equal(first.stats.depth, 3)
  assert.ok(first.stats.cells >= 40)
  assert.equal(validateVoxel(first.voxel).ok, true)
  assert.equal(HELD_ITEM_DISPLAY.firstperson_righthand.rotation.join(','), '0,-90,25')
  assert.equal(HELD_ITEM_DISPLAY.thirdperson_lefthand.rotation.join(','), '0,90,-55')
  assert.equal(HELD_ITEM_DISPLAY.firstperson_lefthand.translation.join(','), '1.13,3.2,1.13')
  const axe = synthesizeHeldVoxel({ archetype: 'axe', material: 'netherite' })
  assert.notDeepEqual(first.voxel, axe.voxel)
  assert.notDeepEqual(first.voxel.palette, axe.voxel.palette)
})

test('held content saves a 3D item model with vanilla hand transforms and a matching atlas for items and tools', () => {
  const value: ContentObject = { ...newContentObject('item', 'held_test'), id: 'held_test:ruby_sword', displayName: 'Ruby Sword', texture: 'held_test:item/placeholder', held: { archetype: 'sword', material: 'ruby' } }
  assert.equal(contentObjectSchema.safeParse(value).success, true)
  assert.equal(contentObjectSchema.safeParse({ ...value, voxel: synthesizeHeldVoxel({ archetype: 'sword' }).voxel }).success, false, 'voxel and held are mutually exclusive')
  assert.equal(contentObjectSchema.safeParse({ ...newContentObject('block', 'held_test'), held: { archetype: 'sword' } }).success, false, 'blocks cannot use held item models')
  const generated = generateContent(value)
  const modelFile = generated.files.find(file => file.path.endsWith('/models/item/ruby_sword.json'))
  assert.ok(modelFile, 'model JSON should replace the flat handheld parent')
  const model = JSON.parse(modelFile!.content) as { display: typeof HELD_ITEM_DISPLAY; elements: Array<{ from: number[]; to: number[] }>; parent?: string }
  assert.deepEqual(model.display.firstperson_righthand, HELD_ITEM_DISPLAY.firstperson_righthand)
  assert.deepEqual(model.display.thirdperson_righthand, HELD_ITEM_DISPLAY.thirdperson_righthand)
  assert.equal(model.parent, undefined)
  assert.ok(model.elements.length > 20)
  const minZ = Math.min(...model.elements.map(element => element.from[2])), maxZ = Math.max(...model.elements.map(element => element.to[2]))
  assert.ok(minZ >= 6.5 - 1e-4 && maxZ <= 9.5 + 1e-4, `extruded slab must be centred around z=8, got ${minZ}..${maxZ}`)
  assert.ok(generated.assets.some(asset => asset.path.endsWith('/textures/item/ruby_sword_atlas.png')))
  assert.ok(generated.files.some(file => file.path.endsWith('/items/ruby_sword.json')), '1.21.4 item definition must remain present')

  const tool: ContentObject = { ...newContentObject('tool', 'held_test'), id: 'held_test:ruby_axe', displayName: 'Ruby Axe', texture: 'held_test:item/placeholder', held: { archetype: 'axe', material: 'ruby' } }
  const toolGenerated = generateContent(tool)
  const toolModel = JSON.parse(toolGenerated.files.find(file => file.path.endsWith('/models/item/ruby_axe.json'))!.content)
  assert.ok(toolModel.elements.length > 20)
  assert.deepEqual(toolModel.display.firstperson_righthand, HELD_ITEM_DISPLAY.firstperson_righthand)
})

test('Held content round-trips through the content workspace and records its generated atlas as the texture', () => {
  const f = textureFixture()
  mkdirSync(path.join(f.project, '.modcrafting/knowledge/minecraft-data/1.21.4'), { recursive: true })
  writeFileSync(path.join(f.project, '.modcrafting/knowledge/minecraft-data/1.21.4/index.json'), JSON.stringify({
    itemsById: Object.fromEntries(['iron_ingot', 'apple', 'iron_pickaxe', 'iron_chestplate', 'diamond_sword'].map(id => ['minecraft:' + id, { id: 'minecraft:' + id, name: id }])),
    blocksById: { 'minecraft:stone': { id: 'minecraft:stone', hardness: 1.5 } }, entitiesById: { 'minecraft:pig': { id: 'minecraft:pig' }, 'minecraft:zombie': { id: 'minecraft:zombie' } }
  }))
  const value: ContentObject = { ...newContentObject('item', 'texture_test'), id: 'texture_test:ruby_sword', displayName: 'Ruby Sword', held: { archetype: 'sword', material: 'ruby' } }
  const preview = contentWorkspace(f.paths, { action: 'preview', projectPath: f.project, value, expectedRevision: null }) as Record<string, any>
  assert.equal(preview.ok, true)
  assert.match(preview.image, /^data:image\/png;base64,/)
  assert.equal(preview.value.texture, 'texture_test:item/ruby_sword_atlas')
  assert.ok(preview.files.some((file: { path: string; after: string }) => file.path.endsWith('/models/item/ruby_sword.json') && file.after.includes('"firstperson_righthand"')))
  assert.ok(preview.files.some((file: { path: string; binary?: boolean }) => file.path.endsWith('/textures/item/ruby_sword_atlas.png') && file.binary))
  const saved = contentWorkspace(f.paths, { action: 'save', projectPath: f.project, value, expectedRevision: null, previewRevision: preview.previewRevision }) as Record<string, any>
  assert.equal(saved.document.editable, true, saved.document.reason)
  assert.equal(saved.document.value.texture, 'texture_test:item/ruby_sword_atlas')
  assert.ok(saved.document.image?.startsWith('data:image/png;base64,'))
  assert.ok(existsSync(path.join(f.project, 'src/main/resources/assets/texture_test/textures/item/ruby_sword_atlas.png')))
  const changed = { ...saved.document.value, displayName: 'Ruby Greatsword' }
  const next = contentWorkspace(f.paths, { action: 'preview', projectPath: f.project, value: changed, expectedRevision: saved.document.revision }) as Record<string, any>
  assert.equal(next.ok, true)
  const resaved = contentWorkspace(f.paths, { action: 'save', projectPath: f.project, value: changed, expectedRevision: saved.document.revision, previewRevision: next.previewRevision }) as Record<string, any>
  assert.equal(resaved.document.editable, true, resaved.document.reason)
})

function animatedAppearance(rig: 'humanoid' | 'quadruped' | 'bird' | 'golem') {
  const boxes = entityRigPreset(rig), animations = entityAnimationPresets(rig)
  const layout = layoutEntityBoxes(boxes)
  const appearance = { version: 1 as const, mode: 'custom' as const, textureSize: layout.textureSize, boxes, animations }
  return { boxes, animations, layout, appearance }
}

test('All rig presets and action presets validate, keep joints, and sample deterministic keyframes', () => {
  assert.deepEqual(entityRigPresets().map(preset => preset.id), ['humanoid', 'quadruped', 'bird', 'golem'])
  for (const preset of entityRigPresets()) {
    const { boxes, animations, layout, appearance } = animatedAppearance(preset.id as 'humanoid' | 'quadruped' | 'bird' | 'golem')
    assert.equal(entityAppearanceSchema.safeParse(appearance).success, true, preset.id)
    assert.equal(layout.regions.length, boxes.length)
    assert.ok(animations.some(clip => clip.trigger === 'idle'))
    assert.ok(animations.some(clip => clip.trigger === 'attack'))
    const ids = new Set(boxes.map(box => box.id))
    for (const clip of animations) for (const track of clip.tracks) assert.ok(ids.has(track.bone), `${preset.id}/${clip.name}/${track.bone}`)
  }
  const { boxes, animations, appearance } = animatedAppearance('humanoid')
  const before = JSON.stringify(boxes)
  const idle = animations.find(clip => clip.name === 'idle')!, attack = animations.find(clip => clip.name === 'attack')!
  const start = sampleEntityAnimationPose([idle], { age: 0 }).get('torso')!.rotation[0]
  const half = sampleEntityAnimationPose([idle], { age: idle.duration / 2 }).get('torso')!.rotation[0]
  assert.ok(Math.abs(start - half) > 0.5, 'idle must breathe')
  assert.deepEqual(sampleEntityAnimationPose([idle], { age: 0.7 }).get('torso'), sampleEntityAnimationPose([idle], { age: 0.7 + idle.duration }).get('torso'), 'loop must wrap')
  const rest = sampleEntityAnimationPose([attack], { active: 'attack', activeTime: 0 }).get('arm_right_upper')!.rotation
  const hit = sampleEntityAnimationPose([attack], { active: 'attack', activeTime: attack.duration * 0.68 }).get('arm_right_upper')!.rotation
  assert.ok(hit[0] < -90 && Math.abs(rest[0]) < 1e-6)
  const posed = poseEntityBoxesWithAnimations(boxes, animations, { active: 'attack', activeTime: attack.duration * 0.68, age: 0, gait: 0 })
  assert.ok(posed.find(box => box.id === 'arm_right_upper')!.rotation[0] < -90)
  assert.equal(JSON.stringify(boxes), before, 'posing must not mutate authored boxes')
  // Scale and translation tracks are additive and clamp for one-shots.
  const custom: EntityAnimationClip = { name: 'squash', duration: 0.4, loop: false, trigger: 'manual', tracks: [
    { bone: 'pelvis', type: 'scale', keys: [{ time: 0, value: [1, 1, 1] }, { time: 0.2, value: [1.2, 0.8, 1.2], easing: 'linear' }, { time: 0.4, value: [1, 1, 1] }] },
    { bone: 'pelvis', type: 'translation', keys: [{ time: 0, value: [0, 0, 0] }, { time: 0.4, value: [0, -2, 0] }] }
  ] }
  const mid = sampleEntityAnimationPose([custom], { active: 'squash', activeTime: 0.2 }).get('pelvis')
  assert.ok(mid && mid.scale[0] > 1.19 && mid.scale[1] < 0.81)
  near(mid!.translation[1], -1)
  assert.equal(sampleEntityAnimationTrack(custom, custom.tracks[1], 2).valueOf()[1], -2, 'non-loop clips hold their last keyframe')
  for (const bad of [
    { ...appearance, animations: [{ ...idle, name: 'idle', tracks: [{ ...idle.tracks[0], keys: idle.tracks[0].keys.map(key => ({ ...key, time: key.time + 0.1 })) }] }] },
    { ...appearance, animations: [{ ...idle, tracks: [{ ...idle.tracks[0], bone: 'missing' }] }] },
    { ...appearance, animations: [idle, idle] },
    { ...appearance, animations: [{ ...idle, tracks: [{ bone: 'torso', type: 'scale' as const, keys: [{ time: 0, value: [0, 1, 1] as EntityVector }, { time: idle.duration, value: [1, 1, 1] as EntityVector }] }] }] }
  ]) assert.equal(entityAppearanceSchema.safeParse(bad).success, false)
})

test('Animated entity codegen emits playback state, trigger wiring and keyframe evaluator; legacy rigs stay untouched', () => {
  const { layout, appearance, animations } = animatedAppearance('quadruped')
  const value: ContentObject = { ...newContentObject('entity', 'rig_test'), id: 'rig_test:fox', displayName: 'Fox', texture: 'rig_test:entity/fox', appearance }
  assert.equal(entityAppearanceSchema.safeParse(appearance).success, true)
  const split = generateContent(value, { splitClient: true })
  const paths = split.files.map(file => file.path)
  for (const name of ['ContentEntity.java', 'ContentEntityModel.java', 'ContentEntityRenderer.java', 'ContentEntityRenderState.java', 'ContentAnimations.java'])
    assert.ok(paths.some(file => file.endsWith('/' + name)), name)
  assert.ok(paths.some(file => file.startsWith('src/client/java/') && file.endsWith('/ContentAnimations.java')), 'split client source set is respected')
  const entity = split.files.find(file => file.path.endsWith('/ContentEntity.java'))!.content
  assert.match(entity, /TrackedData<String> ANIMATION = DataTracker\.registerData/)
  assert.match(entity, /public void playAnimation\(String name\)/)
  assert.match(entity, /public void stopAnimation\(\)/)
  assert.match(entity, /case "attack": return "attack"/)
  assert.match(entity, /if \(this\.hurtTime == this\.maxHurtTime && this\.hurtTime > 0\)/)
  const animationsJava = split.files.find(file => file.path.endsWith('/ContentAnimations.java'))!.content
  assert.match(animationsJava, /apply_idle\(model, age, 1\.0f\);/)
  assert.match(animationsJava, /rotate\(model\.part\("leg_front_left"\)/)
  assert.match(animationsJava, /if \(smooth\[i \+ 1\]\) f = f \* f \* \(3\.0f - 2\.0f \* f\);/)
  assert.match(animationsJava, /private static float sample\(/)
  for (const clip of animations) {
    if (clip.trigger === 'idle' || clip.trigger === 'walk') assert.ok(animationsJava.includes(`private static void apply_${clip.name}(`), clip.name)
    else assert.ok(animationsJava.includes(`case "${clip.name}":`), clip.name)
  }
  const model = split.files.find(file => file.path.endsWith('/ContentEntityModel.java'))!.content
  assert.match(model, /extends EntityModel<ContentEntityRenderState>/)
  assert.match(model, /public ModelPart part\(String id\)/)
  assert.match(model, /ContentAnimations\.apply\(this, state\);/)
  assert.match(model, /return this\.part_head;/)
  assert.doesNotMatch(model, /part_leg_front_left\.pitch \+= \(wave \* 0\.7f\)/, 'walk-trigger clips replace the legacy gait for their bones')
  const renderer = split.files.find(file => file.path.endsWith('/ContentEntityRenderer.java'))!.content
  assert.match(renderer, /state\.animation = entity\.getAnimation\(\);/)
  assert.match(renderer, /state\.animationTicks = entity\.getAnimationTicks\(\) \+ tickDelta;/)
  assert.match(split.files.find(file => file.path.endsWith('/ContentEntityRenderState.java'))!.content, /public float animationTicks;/)

  const legacy: ContentObject = { ...value, appearance: { ...appearance, animations: undefined } }
  const legacyFiles = generateContent(legacy, { splitClient: true }).files.map(file => file.path)
  assert.equal(legacyFiles.some(file => file.endsWith('/ContentAnimations.java')), false)
  assert.equal(legacyFiles.some(file => file.endsWith('/ContentEntityRenderState.java')), false)
  const legacyModel = generateContent(legacy, { splitClient: true }).files.find(file => file.path.endsWith('/ContentEntityModel.java'))!.content
  assert.match(legacyModel, /extends EntityModel<LivingEntityRenderState>/)
  assert.doesNotMatch(legacyModel, /ContentAnimations/)
  assert.ok(layout.regions.length > 5)
})

test('Deterministic creature skin painter fills every UV face and varies by theme and rig', () => {
  const boxes = entityRigPreset('quadruped'), layout = layoutEntityBoxes(boxes)
  const first = paintRigPreset(boxes, 'frost', layout.textureSize), second = paintRigPreset(boxes, 'frost', layout.textureSize)
  assert.deepEqual([...first.image.data], [...second.image.data])
  assert.equal(first.image.width, layout.textureSize[0]); assert.equal(first.image.height, layout.textureSize[1])
  const alphaAt = (x: number, y: number) => first.image.data[(y * first.image.width + x) * 4 + 3]
  const pixels = (boxId: string, x: number, y: number) => first.regions.find(region => region.boxId === boxId)!
  for (const box of boxes) {
    const region = pixels(box.id, 0, 0), w = Math.floor(box.size[0]), h = Math.floor(box.size[1]), d = Math.floor(box.size[2]), u = region.x, v = region.y
    const faces = [[u + d, v, w, d], [u + d + w, v, w, d], [u, v + d, d, h], [u + d, v + d, w, h], [u + d + w, v + d, d, h], [u + 2 * d + w, v + d, w, h]]
    for (const [fx, fy, fw, fh] of faces) {
      assert.equal(alphaAt(fx, fy), 255, `${box.id} face top-left must be painted`)
      assert.equal(alphaAt(fx + fw - 1, fy + fh - 1), 255, `${box.id} face bottom-right must be painted`)
    }
  }
  assert.equal(alphaAt(0, 0), 0, 'cells outside UV faces stay transparent')
  const shadow = paintRigPreset(boxes, 'shadow', layout.textureSize)
  assert.notDeepEqual(first.image.data, shadow.image.data)
  assert.notEqual(first.theme.id, shadow.theme.id)
  assert.ok(ENTITY_COLOR_THEMES.length >= 8)
  const humanoid = entityRigPreset('humanoid')
  const human = paintEntityAppearanceSkin({ mode: 'custom', boxes: humanoid, textureSize: layoutEntityBoxes(humanoid).textureSize }, 'ember')
  assert.equal(human.image.data.some(value => value === 0), true)
  assert.equal(human.image.data.some(value => value === 255), true)
  assert.throws(() => paintEntityAppearanceSkin({ mode: 'base', boxes: [], textureSize: [64, 64] }, 'forest'), /自定义/)
})

function buildingSpec(overrides: Record<string, unknown> = {}) {
  return buildSpecSchema.parse({
    version: 1, size: [9, 12, 9],
    palette: { a: 'cobblestone', b: 'oak_planks', r: 'dark_oak_stairs', e: 'spruce_stairs', g: 'glass_pane', t: 'spruce_planks' },
    ops: [
      { op: 'box', from: [0, 0, 0], to: [8, 1, 8], block: 'a' },
      { op: 'box', from: [1, 2, 1], to: [7, 5, 7], block: 'b', walls: true },
      { op: 'box', from: [1, 2, 1], to: [7, 2, 7], block: 't', walls: true },
      { op: 'box', from: [0, 5, 0], to: [8, 5, 8], block: 't' },
      { op: 'roof', from: [0, 5, 0], to: [8, 5, 8], style: 'gable', block: 'r', ridgeBlock: 't', eaveBlock: 'e', endBlock: 't', overhang: 1 },
      { op: 'box', from: [3, 3, 7], to: [4, 4, 7], block: 'g', mask: 'solid' }
    ],
    ...overrides
  })
}

test('Roof eaveBlock band, hip connectivity and new architectural lint rules behave as documented', () => {
  const spec = buildingSpec()
  const build = evaluateBuild(spec)
  assert.equal(stateAtCell(build, 4, 6, 0)?.id, 'minecraft:spruce_stairs', 'eave course uses eaveBlock')
  assert.equal(stateAtCell(build, 4, 7, 1)?.id, 'minecraft:dark_oak_stairs', 'upper courses use roof block')
  assert.equal(stateAtCell(build, 4, 10, 4)?.id, 'minecraft:spruce_planks', 'ridge cap uses ridgeBlock')
  assert.deepEqual(lintBuild(spec, build).map(warning => warning.code), [])

  const hip = buildingSpec({ ops: [
    { op: 'box', from: [0, 0, 0], to: [8, 1, 8], block: 'a' },
    { op: 'box', from: [1, 2, 1], to: [7, 5, 7], block: 'b', walls: true },
    { op: 'box', from: [0, 5, 0], to: [8, 5, 8], block: 't' },
    { op: 'roof', from: [0, 5, 0], to: [8, 5, 8], style: 'hip', block: 'r', ridgeBlock: 't', eaveBlock: 'e', overhang: 1 }
  ] })
  const hipCodes = lintBuild(hip, evaluateBuild(hip)).map(warning => warning.code)
  assert.equal(hipCodes.includes('FLOATING'), false, 'stair courses that meet edge-to-edge must not be reported as floating')
  assert.equal(lintBuild(buildingSpec({ ops: [
    { op: 'box', from: [0, 0, 0], to: [8, 1, 8], block: 'a' },
    { op: 'box', from: [1, 2, 1], to: [7, 5, 7], block: 'b', walls: true },
    { op: 'box', from: [0, 5, 0], to: [8, 5, 8], block: 't' },
    { op: 'roof', from: [0, 5, 0], to: [8, 5, 8], style: 'gable', block: 'r', overhang: 0 }
  ] }), evaluateBuild(buildingSpec({ ops: [
    { op: 'box', from: [0, 0, 0], to: [8, 1, 8], block: 'a' },
    { op: 'box', from: [1, 2, 1], to: [7, 5, 7], block: 'b', walls: true },
    { op: 'box', from: [0, 5, 0], to: [8, 5, 8], block: 't' },
    { op: 'roof', from: [0, 5, 0], to: [8, 5, 8], style: 'gable', block: 'r', overhang: 0 }
  ] }))).some(warning => warning.code === 'ROOF_FLUSH'), true)
  const blends = buildingSpec({ palette: { a: 'cobblestone', b: 'oak_planks', r: 'oak_planks', t: 'oak_planks' }, ops: [
    { op: 'box', from: [0, 0, 0], to: [8, 1, 8], block: 'a' },
    { op: 'box', from: [1, 2, 1], to: [7, 5, 7], block: 'b', walls: true },
    { op: 'box', from: [0, 5, 0], to: [8, 5, 8], block: 't' },
    { op: 'roof', from: [0, 5, 0], to: [8, 5, 8], style: 'gable', block: 'r', overhang: 1 }
  ] })
  assert.ok(lintBuild(blends, evaluateBuild(blends)).some(warning => warning.code === 'ROOF_BLENDS'))
})

test('Building presets stay lint-clean, include roof bands, and the template exposes the design method and licensed references', () => {
  const f = textureFixture()
  for (const generator of ['cottage', 'lodge', 'pagoda', 'bridge', 'manor', 'tower', 'cone', 'wall', 'arch', 'roof', 'terrain']) {
    const generated = generateBuild({ generator })
    const spec = buildSpecSchema.parse({ version: 1, size: generated.size, palette: generated.palette, ops: generated.ops })
    assert.deepEqual(lintBuild(spec, evaluateBuild(spec)).map(warning => warning.code), [], generator)
  }
  for (const [generator, params] of [
    ['cottage', { width: 15, depth: 11, style: 'classic', roof: 'hip' }],
    ['lodge', { width: 28, depth: 20, style: 'eastern' }],
    ['pagoda', { width: 9, tiers: 5, style: 'eastern' }],
    ['pagoda', { width: 17, tiers: 4, style: 'classic' }],
    ['bridge', { length: 64, width: 14, style: 'modern', lamps: false }],
    ['tower', { width: 24, storeys: 8, style: 'modern' }],
    ['wall', { length: 96, height: 16, style: 'nordic' }]
  ] as const) {
    const generated = generateBuild({ generator, ...params })
    const spec = buildSpecSchema.parse({ version: 1, size: generated.size, palette: generated.palette, ops: generated.ops })
    assert.deepEqual(lintBuild(spec, evaluateBuild(spec)).map(warning => warning.code), [], `${generator} ${JSON.stringify(params)}`)
  }
  const cottage = generateBuild({ generator: 'cottage' })
  const roofs = cottage.ops.filter(op => op.op === 'roof')
  assert.ok(roofs.length > 0 && roofs.every(op => op.op === 'roof' && op.eaveBlock === 'eave' && op.ridgeBlock === 'ridge' && op.endBlock === 'gable'))
  assert.ok(cottage.palette.ridge && cottage.palette.eave && cottage.palette.gable && cottage.palette.trim && cottage.palette.shutter)
  const bridge = generateBuild({ generator: 'bridge' })
  const bridgeSpec = buildSpecSchema.parse({ version: 1, size: bridge.size, palette: bridge.palette, ops: bridge.ops })
  const bridgeBuild = evaluateBuild(bridgeSpec)
  assert.equal(stateAtCell(bridgeBuild, 10, 2, 3), null, 'bridge centre has a real arched opening under the deck')
  assert.ok(stateAtCell(bridgeBuild, 10, 4, 3), 'deck spans the opening')
  assert.ok(stateAtCell(bridgeBuild, 0, 2, 3), 'abutment reaches the ground')
  const pagoda = generateBuild({ generator: 'pagoda' })
  assert.ok(pagoda.ops.filter(op => op.op === 'roof').length >= 2, 'pagoda stacks one hip roof per storey')
  const template = buildWorkspace(f.paths, { action: 'template' }) as { guide: { order: string[]; rules: string[] }; references: Array<{ name: string; license: string; url: string }>; generators: Array<{ generator: string }> }
  assert.ok(template.guide.order.length >= 7 && template.guide.rules.length >= 8)
  assert.equal(template.references.length, BUILD_REFERENCES.length)
  assert.ok(template.references.some(ref => ref.name.includes('GDPC') && ref.license === 'MIT'))
  assert.ok(template.references.some(ref => ref.name.includes('Procedural Structures') && ref.license === 'CC0-1.0'))
  assert.ok(template.generators.some(entry => entry.generator === 'lodge') && template.generators.some(entry => entry.generator === 'pagoda'))
})
