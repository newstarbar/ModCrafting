import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  buildSpecSchema, evaluateBuild, formatBlockState, lintBuild, parseBlockState, stateAtCell, validateBlockStates, validateBuild,
  type BuildSpec
} from '../../packages/modcrafting-core/src/build-spec.ts'
import { blockTableFromIndex, buildToStructureNbt, readStructureNbt, structureToBuild } from '../../packages/modcrafting-core/src/structure-nbt.ts'
import { buildWorkspace } from '../../packages/modcrafting-core/src/build-workspace.ts'
import { GENERATOR_NAMES } from '../../packages/modcrafting-core/src/build-generators.ts'
import { createRuntimePaths, ensureRuntimePaths } from '../../packages/modcrafting-core/src/node.ts'

/** `generate`/`template` need runtime paths only for the texture cache, so one throwaway root is enough. */
const workspacePaths = createRuntimePaths(path.join(os.tmpdir(), 'modcrafting-build-generate'))

function spec(overrides: Partial<Record<string, unknown>> = {}): BuildSpec {
  const parsed = buildSpecSchema.parse({
    version: 1,
    size: [9, 8, 9],
    palette: { a: 'stone', b: 'oak_planks' },
    ops: [{ op: 'box', from: [0, 0, 0], to: [8, 7, 8], block: 'b', walls: true }],
    ...overrides
  })
  return parsed
}

function cellAt(build: ReturnType<typeof evaluateBuild>, x: number, y: number, z: number) {
  return stateAtCell(build, x, y, z)
}

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

test('Spec schema is strict and reports the offending path', () => {
  const extra = validateBuild({ version: 1, size: [4, 4, 4], palette: { a: 'stone' }, ops: [], bogus: true })
  assert.equal(extra.ok, false)
  assert.equal(extra.ok === false && extra.errors.some(issue => /Unrecognized key/.test(issue.message)), true)

  const badSymbol = validateBuild({ version: 1, size: [4, 4, 4], palette: { A: 'stone' }, ops: [] })
  assert.equal(badSymbol.ok, false)
  assert.equal(badSymbol.ok === false && badSymbol.errors[0].path, 'palette.A')

  const badPoint = validateBuild({ version: 1, size: [4, 4, 4], palette: { a: 'stone' }, ops: [{ op: 'box', from: [0, 0, 0], to: [9, 0, 0], block: 'a' }] })
  assert.equal(badPoint.ok, false)
  assert.equal(badPoint.ok === false && badPoint.errors[0].path, 'ops.0.to.0')

  const missingSymbol = validateBuild({ version: 1, size: [4, 4, 4], palette: { a: 'stone' }, ops: [{ op: 'box', from: [0, 0, 0], to: [1, 1, 1], block: 'z' }] })
  assert.equal(missingSymbol.ok, false)
  assert.equal(missingSymbol.ok === false && missingSymbol.errors[0].path, 'ops.0.block')
})

test('Block states parse and format canonically', () => {
  const state = parseBlockState('oak_stairs[half=top,facing=north]')
  assert.ok(state)
  assert.equal(state!.id, 'minecraft:oak_stairs')
  assert.equal(formatBlockState(state!), 'minecraft:oak_stairs[facing=north,half=top]')
  assert.equal(parseBlockState('oak_stairs[facing=north,facing=south]'), null)
})

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

test('Gable roof closes its ends and gives stairs the right facing', () => {
  const definition: Record<string, unknown> = {
    size: [9, 12, 9],
    palette: { a: 'stone', r: 'oak_stairs' },
    ops: [
      { op: 'box', from: [0, 0, 0], to: [8, 4, 8], block: 'a' },
      { op: 'roof', from: [0, 4, 0], to: [8, 4, 8], style: 'gable', ridge: 'x', block: 'r', overhang: 0 }
    ]
  }
  const build = evaluateBuild(spec(definition))
  // Ridge runs along X at the top; both slopes step in toward it.
  assert.equal(cellAt(build, 4, 9, 4)?.id, 'minecraft:oak_stairs')
  // `facing` names the side the tall half sits on, i.e. the way the stair rises.
  assert.equal(cellAt(build, 4, 5, 0)?.properties.facing, 'south')
  assert.equal(cellAt(build, 4, 5, 8)?.properties.facing, 'north')
  // A closed gable fills the triangular end wall; an open one does not.
  assert.ok(cellAt(build, 0, 5, 4), 'gable end wall should be filled')
  const open = evaluateBuild(spec({ ...definition, ops: [definition.ops[0], { op: 'roof', from: [0, 4, 0], to: [8, 4, 8], style: 'gable', ridge: 'x', block: 'r', overhang: 0, ends: 'open' }] }))
  assert.equal(cellAt(open, 0, 5, 4), null)
  // A stair roof is a stepped shell, so the lint must not call it floating.
  assert.equal(lintBuild(spec(definition), build).some(warning => warning.code === 'FLOATING'), false)
})

test('Hip roof shrinks on all four sides', () => {
  const build = evaluateBuild(spec({
    size: [9, 9, 9],
    palette: { a: 'stone', r: 'stone_bricks' },
    ops: [
      { op: 'box', from: [0, 0, 0], to: [8, 2, 8], block: 'a' },
      { op: 'roof', from: [0, 3, 0], to: [8, 3, 8], style: 'hip', block: 'r', overhang: 0 }
    ]
  }))
  // The first level is the full perimeter (`y = baseY + 1 = 4`), the second has
  // already lost its corners, which is what makes it a hip rather than a gable.
  assert.ok(cellAt(build, 0, 4, 0))
  assert.ok(cellAt(build, 4, 4, 0))
  assert.equal(cellAt(build, 0, 5, 0), null)
  assert.ok(cellAt(build, 4, 5, 1))
})

test('A door placed as one half is completed from the same palette symbol', () => {
  const build = evaluateBuild(spec({
    size: [5, 6, 5],
    palette: { a: 'stone', d: 'oak_door[facing=south,half=lower,hinge=left]' },
    ops: [
      { op: 'box', from: [0, 0, 0], to: [4, 3, 4], block: 'a', walls: true },
      { op: 'box', from: [2, 0, 4], to: [2, 1, 4], block: 'd' }
    ]
  }))
  assert.equal(cellAt(build, 2, 0, 4)?.properties.half, 'lower')
  assert.equal(cellAt(build, 2, 1, 4)?.properties.half, 'upper')
})

test('Block-state validation catches unknown ids, properties and enum values', () => {
  const table = blockTableFromIndex({
    blocksById: {
      'minecraft:oak_stairs': { states: [
        { name: 'facing', type: 'enum', values: ['north', 'south', 'east', 'west'] },
        { name: 'half', type: 'enum', values: ['top', 'bottom'] }
      ] },
      'minecraft:oak_planks': { states: [] }
    }
  })
  const ok = spec({ palette: { a: 'oak_stairs[facing=north,half=top]', b: 'oak_planks' }, ops: [{ op: 'box', from: [0, 0, 0], to: [1, 1, 1], block: 'a' }] })
  assert.deepEqual(validateBlockStates(ok, table), [])

  const badEnum = spec({ palette: { a: 'oak_stairs[facing=up]' }, ops: [] })
  assert.equal(validateBlockStates(badEnum, table)[0].path, 'palette.a')

  const badProperty = spec({ palette: { a: 'oak_stairs[axis=y]' }, ops: [] })
  assert.match(validateBlockStates(badProperty, table)[0].message, /没有属性 axis/)

  const unknown = spec({ palette: { a: 'crying_obsidian_2' }, ops: [] })
  assert.match(validateBlockStates(unknown, table)[0].message, /没有方块/)
})

test('Mirror and replace are deterministic', () => {
  const definition: Record<string, unknown> = {
    size: [9, 4, 9],
    palette: { a: 'stone', b: 'oak_planks' },
    ops: [
      { op: 'box', from: [0, 0, 0], to: [1, 3, 8], block: 'a' },
      { op: 'mirror', axis: 'x' },
      { op: 'replace', from: [0, 0, 0], to: [8, 3, 8], match: ['b'], block: 'a' }
    ]
  }
  const first = evaluateBuild(spec(definition)), second = evaluateBuild(spec(definition))
  assert.deepEqual(Array.from(first.cells), Array.from(second.cells))
  assert.ok(cellAt(first, 8, 1, 4), 'mirror should copy the pillar to the far side')
  // `replace` is a no-op here because the mirrored region contains only `a`.
  assert.equal(cellAt(first, 8, 1, 4)?.id, 'minecraft:stone')
})

// ---------------------------------------------------------------------------
// Lint
// ---------------------------------------------------------------------------

test('Lint flags the amateur failures and stays quiet on a roofed cottage', () => {
  const cube = evaluateBuild(spec({ size: [6, 4, 6], ops: [{ op: 'box', from: [0, 0, 0], to: [5, 3, 5], block: 'a', walls: true }] }))
  const cubeCodes = lintBuild(spec({ size: [6, 4, 6], ops: [{ op: 'box', from: [0, 0, 0], to: [5, 3, 5], block: 'a', walls: true }] }), cube).map(warning => warning.code)
  assert.ok(cubeCodes.includes('NO_ROOF'))

  const floatingSpec = spec({
    size: [7, 7, 7],
    ops: [
      { op: 'box', from: [0, 0, 0], to: [6, 0, 6], block: 'a' },
      { op: 'blocks', blocks: [{ pos: [3, 5, 3], block: 'b' }] }
    ]
  })
  const floating = lintBuild(floatingSpec, evaluateBuild(floatingSpec)).map(warning => warning.code)
  assert.ok(floating.includes('FLOATING'))

  const cottage = spec({
    size: [9, 12, 9],
    palette: { a: 'cobblestone', b: 'oak_planks', r: 'oak_stairs' },
    ops: [
      { op: 'box', from: [0, 0, 0], to: [8, 1, 8], block: 'a' },
      { op: 'box', from: [1, 2, 1], to: [7, 5, 7], block: 'b', walls: true },
      // A stepped roof needs a plate at the wall top: without it every eave row
      // touches the wall only along an edge and the roof really is floating.
      { op: 'box', from: [0, 5, 0], to: [8, 5, 8], block: 'b' },
      { op: 'roof', from: [0, 5, 0], to: [8, 5, 8], style: 'gable', block: 'r', overhang: 1 }
    ]
  })
  const cottageCodes = lintBuild(cottage, evaluateBuild(cottage)).map(warning => warning.code)
  assert.equal(cottageCodes.includes('NO_ROOF'), false)
  assert.equal(cottageCodes.includes('FLOATING'), false)
})

// ---------------------------------------------------------------------------
// NBT
// ---------------------------------------------------------------------------

test('Structure NBT round-trips and compiles deterministically', () => {
  const definition: Record<string, unknown> = {
    size: [7, 6, 7],
    palette: { a: 'cobblestone', b: 'oak_planks', r: 'oak_stairs' },
    ops: [
      { op: 'box', from: [0, 0, 0], to: [6, 1, 6], block: 'a' },
      { op: 'box', from: [1, 2, 1], to: [5, 4, 5], block: 'b', walls: true },
      { op: 'roof', from: [0, 5, 0], to: [6, 5, 6], style: 'gable', block: 'r', overhang: 1 }
    ]
  }
  const build = evaluateBuild(spec(definition))
  const first = buildToStructureNbt(build), second = buildToStructureNbt(evaluateBuild(spec(definition)))
  assert.equal(first.sha256, second.sha256)
  assert.deepEqual(first.compressed, second.compressed)
  assert.equal(first.bytes.subarray(0, 2).toString('hex') === '1f8b', false, 'uncompressed payload is raw NBT')
  assert.equal(first.compressed.subarray(0, 2).toString('hex'), '1f8b', 'structure.nbt is gzipped')

  const read = readStructureNbt(first.compressed)
  assert.deepEqual(read.size, [7, 6, 7])
  assert.equal(read.dataVersion, 4189)
  assert.equal(read.blocks.length, first.blockCount)
  const rebuilt = structureToBuild(read)
  assert.equal(rebuilt.blockCount, build.blockCount)
  assert.deepEqual(Array.from(rebuilt.cells), Array.from(build.cells))
})

// ---------------------------------------------------------------------------
// Workspace
// ---------------------------------------------------------------------------

function workspaceFixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-build-'))
  const project = path.join(root, 'project'), paths = createRuntimePaths(path.join(root, 'data'))
  ensureRuntimePaths(paths)
  mkdirSync(path.join(project, 'src/main/resources'), { recursive: true })
  writeFileSync(path.join(project, 'src/main/resources/fabric.mod.json'), JSON.stringify({ schemaVersion: 1, id: 'build_test', version: '1', depends: { minecraft: '1.21.4' } }))
  writeFileSync(path.join(project, 'gradlew.bat'), '@echo fixture')
  writeFileSync(path.join(project, 'gradle.properties'), 'minecraft_version=1.21.4\n')
  return { root, project, paths, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}

test('Template needs no project and exposes the example spec', () => {
  const f = workspaceFixture()
  try {
    const value = buildWorkspace(f.paths, { action: 'template' }) as Record<string, unknown>
    assert.equal(value.ok, true)
    assert.equal(buildSpecSchema.safeParse(value.example).success, true)
    assert.equal((value.limits as { maxAxis: number }).maxAxis, 192)
  } finally { f.cleanup() }
})

test('Validate, compile and preview report the same geometry', () => {
  const f = workspaceFixture()
  try {
    const example = (buildWorkspace(f.paths, { action: 'template' }) as { example: unknown }).example
    const validated = buildWorkspace(f.paths, { action: 'validate', spec: example }) as Record<string, unknown>
    assert.equal(validated.ok, true)
    const compiled = buildWorkspace(f.paths, { action: 'compile', spec: example }) as Record<string, unknown>
    assert.equal(compiled.blockCount, validated.blockCount)
    assert.equal(typeof compiled.sha256, 'string')
    assert.equal(typeof compiled.structureNbtBase64, 'string')
    const preview = buildWorkspace(f.paths, { action: 'preview', spec: example, view: 'iso', scale: 4 }) as Record<string, unknown>
    assert.match(String(preview.image), /^data:image\/png;base64,/)
    const meta = preview.preview as { width: number; height: number; view: string }
    assert.equal(meta.view, 'iso')
    assert.ok(meta.width > 0 && meta.height > 0)
  } finally { f.cleanup() }
})

test('Invalid specs come back as issues, not thrown errors', () => {
  const f = workspaceFixture()
  try {
    const value = buildWorkspace(f.paths, { action: 'validate', spec: { version: 1 } }) as Record<string, unknown>
    assert.equal(value.ok, false)
    assert.equal(value.code, 'BUILD_SPEC_INVALID')
    assert.ok(Array.isArray(value.errors) && (value.errors as unknown[]).length > 0)
  } finally { f.cleanup() }
})

test('Save is revision-checked and writes spec plus structure', () => {
  const f = workspaceFixture()
  try {
    const example = (buildWorkspace(f.paths, { action: 'template' }) as { example: BuildSpec }).example
    const saved = buildWorkspace(f.paths, { action: 'save', projectPath: f.project, buildId: 'cottage', spec: example, expectedRevision: null }) as Record<string, unknown>
    assert.equal(saved.ok, true)
    const structurePath = String(saved.structurePath)
    assert.equal(structurePath.endsWith(path.join('.modcrafting', 'builds', 'cottage', 'structure.nbt')), true)
    assert.equal(readStructureNbt(readFileSync(structurePath)).dataVersion, 4189)

    const listed = buildWorkspace(f.paths, { action: 'list', projectPath: f.project }) as { builds: Array<{ buildId: string; revision: string }> }
    assert.equal(listed.builds.length, 1)
    assert.equal(listed.builds[0].buildId, 'cottage')

    const read = buildWorkspace(f.paths, { action: 'read', projectPath: f.project, buildId: 'cottage' }) as Record<string, unknown>
    assert.equal(read.revision, saved.revision)

    // A stale revision is rejected and leaves the file untouched.
    assert.throws(
      () => buildWorkspace(f.paths, { action: 'save', projectPath: f.project, buildId: 'cottage', spec: example, expectedRevision: 'f'.repeat(64) }),
      (error: unknown) => (error as { code?: string }).code === 'BUILD_CONFLICT'
    )
    // A new build must pass null, not a revision.
    assert.throws(
      () => buildWorkspace(f.paths, { action: 'save', projectPath: f.project, buildId: 'fresh', spec: example, expectedRevision: 'a'.repeat(64) }),
      (error: unknown) => (error as { code?: string }).code === 'BUILD_CONFLICT'
    )
    // A build id cannot escape the builds directory: the request schema rejects
    // `..` and `../escape` before `safe()` is ever consulted.
    for (const buildId of ['..', '../escape', 'Cottage', 'a/b']) {
      assert.throws(
        () => buildWorkspace(f.paths, { action: 'save', projectPath: f.project, buildId, spec: example, expectedRevision: null }),
        (error: unknown) => (error as { name?: string }).name === 'ZodError',
        buildId
      )
    }
    assert.equal(readdirSync(path.join(f.project, '.modcrafting', 'builds')).length, 1)
  } finally { f.cleanup() }
})

test('Saving with the current revision succeeds and bumps it', () => {
  const f = workspaceFixture()
  try {
    const example = (buildWorkspace(f.paths, { action: 'template' }) as { example: BuildSpec }).example
    const first = buildWorkspace(f.paths, { action: 'save', projectPath: f.project, buildId: 'cottage', spec: example, expectedRevision: null }) as Record<string, unknown>
    const changed = { ...example, description: '调整描述' }
    const second = buildWorkspace(f.paths, { action: 'save', projectPath: f.project, buildId: 'cottage', spec: changed, expectedRevision: first.revision }) as Record<string, unknown>
    assert.equal(second.ok, true)
    assert.notEqual(second.revision, first.revision)
  } finally { f.cleanup() }
})

test('Preview an existing structure file on disk', () => {
  const f = workspaceFixture()
  try {
    const example = (buildWorkspace(f.paths, { action: 'template' }) as { example: BuildSpec }).example
    const saved = buildWorkspace(f.paths, { action: 'save', projectPath: f.project, buildId: 'cottage', spec: example, expectedRevision: null }) as Record<string, unknown>
    const value = buildWorkspace(f.paths, { action: 'preview_structure', projectPath: f.project, structurePath: String(saved.structurePath), view: 'front' }) as Record<string, unknown>
    assert.equal(value.ok, true)
    assert.equal((value.preview as { view: string }).view, 'front')
    assert.match(String(value.image), /^data:image\/png;base64,/)
  } finally { f.cleanup() }
})

// ---------------------------------------------------------------------------
// Generators and the design guide
// ---------------------------------------------------------------------------

test('Every generator produces a valid, clean, deterministic spec', () => {
  for (const generator of GENERATOR_NAMES) {
    const first = buildWorkspace(workspacePaths, { action: 'generate', generator: { generator } as never }) as { ok: boolean; spec: unknown }
    assert.equal(first.ok, true, generator)
    const parsed = buildSpecSchema.parse(first.spec)
    const build = evaluateBuild(parsed)
    assert.ok(build.blockCount > 0, `${generator} should place blocks`)
    // A generated build is the reference for "acceptable": if a generator trips a
    // design warning, the warning is wrong or the generator is.
    assert.deepEqual(lintBuild(parsed, build).map(warning => warning.code), [], `${generator} must lint clean`)
    const second = buildWorkspace(workspacePaths, { action: 'generate', generator: { generator } as never }) as { spec: unknown }
    assert.deepEqual(second.spec, first.spec, `${generator} must be deterministic`)
  }
})

test('Generators accept parameters and reject values outside their range', () => {
  const cottage = buildWorkspace(workspacePaths, { action: 'generate', generator: { generator: 'cottage', width: 15, depth: 11, storeys: 2, style: 'classic', roof: 'hip' } }) as { spec: { size: number[]; palette: Record<string, string> } }
  assert.ok(cottage.spec.size[0] > 11)
  assert.equal(cottage.spec.palette.a, 'stone_bricks')
  assert.throws(() => buildWorkspace(workspacePaths, { action: 'generate', generator: { generator: 'cottage', width: 2 } }), (error: unknown) => (error as { name?: string }).name === 'ZodError')
  assert.throws(() => buildWorkspace(workspacePaths, { action: 'generate', generator: { generator: 'tower', storeys: 99 } }), (error: unknown) => (error as { name?: string }).name === 'ZodError')
})

test('Template advertises the generators and the design guide', () => {
  const value = buildWorkspace(workspacePaths, { action: 'template' }) as { generators: Array<{ generator: string }>; guide: { order: string[]; rules: string[] } }
  assert.deepEqual(value.generators.map(entry => entry.generator).sort(), [...GENERATOR_NAMES].sort())
  assert.ok(value.guide.order.length >= 5)
  assert.ok(value.guide.rules.length >= 5)
})

test('Design lint catches proportions but leaves fragments alone', () => {
  // Walls with no plinth and a shallow roof: two of the new proportion rules.
  const bad = spec({
    size: [9, 12, 9],
    palette: { b: 'oak_planks', r: 'oak_stairs' },
    ops: [
      { op: 'box', from: [0, 0, 0], to: [8, 5, 8], block: 'b', hollow: true },
      { op: 'box', from: [0, 5, 0], to: [8, 5, 8], block: 'b' },
      { op: 'roof', from: [0, 5, 0], to: [8, 5, 8], style: 'gable', block: 'r', overhang: 0 }
    ]
  })
  const codes = lintBuild(bad, evaluateBuild(bad)).map(warning => warning.code)
  assert.ok(codes.includes('NO_PLINTH'), codes.join(','))
  // A roof fragment that sits above y=0 is not "floating": it is waiting to be merged.
  const fragment = spec({
    size: [9, 12, 9],
    palette: { e: 'oak_planks', r: 'oak_stairs' },
    ops: [
      { op: 'box', from: [0, 6, 0], to: [8, 6, 8], block: 'e' },
      { op: 'roof', from: [0, 6, 0], to: [8, 6, 8], style: 'gable', block: 'r', overhang: 0 }
    ]
  })
  assert.equal(lintBuild(fragment, evaluateBuild(fragment)).some(warning => warning.code === 'FLOATING'), false)
})

test('A pilaster breaks the flat-wall rectangle', () => {
  const bare = spec({
    size: [11, 6, 11],
    palette: { a: 'stone_bricks' },
    ops: [{ op: 'box', from: [1, 0, 1], to: [9, 5, 9], block: 'a', hollow: true }]
  })
  assert.ok(lintBuild(bare, evaluateBuild(bare)).some(warning => warning.code === 'FLAT_WALL'))
  // The lint reports the largest bare face, so the fix has to break every face —
  // that is exactly what "四面加柱" means. Before the block-type check in the width
  // scan, a pilaster did not count as relief and the warning was unfixable.
  const braced = spec({
    size: [11, 6, 11],
    palette: { a: 'stone_bricks', c: 'oak_log[axis=y]' },
    ops: [
      { op: 'box', from: [1, 0, 1], to: [9, 5, 9], block: 'a', hollow: true },
      // Two bays per face, protruding one block: each remaining bare panel is
      // 2–3 wide, below the 24-block threshold.
      ...[[0, 3], [0, 6], [10, 3], [10, 6]].map(([x, z]) => ({ op: 'box', from: [x, 0, z], to: [x, 5, z], block: 'c' })),
      ...[[3, 0], [6, 0], [3, 10], [6, 10]].map(([x, z]) => ({ op: 'box', from: [x, 0, z], to: [x, 5, z], block: 'c' }))
    ]
  })
  assert.equal(lintBuild(braced, evaluateBuild(braced)).some(warning => warning.code === 'FLAT_WALL'), false)
})

test('Reveal order follows the ops, not the geometry', () => {
  // A plinth, then a wall on top of it, then a roof cap: the op order and the
  // bottom-up geometric order agree here, so the test also checks the stamp is
  // 1-based and contiguous.
  const build = evaluateBuild(spec({
    size: [3, 4, 3],
    palette: { a: 'cobblestone', b: 'oak_planks', c: 'dark_oak_planks' },
    ops: [
      { op: 'box', from: [0, 0, 0], to: [2, 0, 2], block: 'a' },
      { op: 'box', from: [0, 1, 0], to: [2, 2, 2], block: 'b', walls: true },
      { op: 'box', from: [0, 3, 0], to: [2, 3, 2], block: 'c' }
    ]
  }))
  assert.equal(build.order.length, build.cells.length)
  const stamps = Array.from(build.order).filter(value => value > 0)
  assert.equal(stamps.length, build.blockCount)
  assert.deepEqual([...stamps].sort((left, right) => left - right), Array.from({ length: build.blockCount }, (_, index) => index + 1))
  // The plinth is stamped before the wall before the cap.
  assert.ok(build.order[0] < build.order[(1 * 3 + 0) * 3 + 0])
  assert.ok(build.order[(2 * 3 + 0) * 3 + 0] < build.order[(3 * 3 + 0) * 3 + 0])
  // Steps count what each op contributed to the finished build.
  // 3×3 plinth = 9; two wall layers, 8 perimeter cells each = 16; 3×3 cap = 9.
  assert.deepEqual(build.steps.map(step => [step.op, step.count]), [['box', 9], ['box', 16], ['box', 9]])
  assert.equal(build.steps[0].first, 1)
})

test('A later op that overwrites or carves does not move blocks back in the replay', () => {
  const build = evaluateBuild(spec({
    size: [3, 2, 3],
    palette: { a: 'stone', b: 'oak_planks' },
    ops: [
      { op: 'box', from: [0, 0, 0], to: [2, 1, 2], block: 'a' },
      { op: 'replace', from: [1, 1, 1], to: [1, 1, 1], block: 'b', chance: 1 },
      { op: 'carve', from: [0, 0, 0], to: [0, 0, 0], mask: 'solid' }
    ]
  }))
  const replaced = (1 * 3 + 1) * 3 + 1
  // The replaced block keeps the stamp from the op that first built it.
  assert.ok(build.order[replaced] <= 18)
  // The carved block is gone and its stamp with it.
  assert.equal(build.cells[0], 0)
  assert.equal(build.order[0], 0)
  assert.equal(build.steps.reduce((sum, step) => sum + step.count, 0), build.blockCount)
})

test('Save writes reveal.json and the replay reads it in op order', () => {
  const f = workspaceFixture()
  try {
    const cottage = (buildWorkspace(f.paths, { action: 'generate', generator: { generator: 'cottage', width: 9, depth: 7 } }) as { spec: unknown }).spec
    const saved = buildWorkspace(f.paths, { action: 'save', projectPath: f.project, buildId: 'cottage', spec: cottage, expectedRevision: null }) as Record<string, unknown>
    assert.equal(saved.ok, true)
    const revealPath = String(saved.revealPath)
    assert.equal(revealPath.endsWith(path.join('.modcrafting', 'builds', 'cottage', 'reveal.json')), true)
    const reveal = JSON.parse(readFileSync(revealPath, 'utf8')) as { version: number; size: number[]; order: number[][]; steps: Array<{ op: string; count: number }> }
    assert.equal(reveal.version, 1)
    assert.equal(reveal.size.length, 3)
    assert.ok(reveal.order.length > 0)
    // Every reveal position is unique and in bounds.
    const seen = new Set(reveal.order.map(position => position.join(',')))
    assert.equal(seen.size, reveal.order.length)
    for (const [x, y, z] of reveal.order) {
      assert.ok(x >= 0 && x < reveal.size[0] && y >= 0 && y < reveal.size[1] && z >= 0 && z < reveal.size[2])
    }
    // The plinth (first op) comes before the roof (last structural op).
    assert.equal(reveal.steps[0].op, 'box')
    assert.ok(reveal.steps.length > 1)

    const replay = buildWorkspace(f.paths, { action: 'read', projectPath: f.project, buildId: 'cottage' }) as Record<string, unknown>
    assert.equal(replay.revealPath, revealPath)
  } finally { f.cleanup() }
})

test('A build without reveal.json still replays bottom-up', () => {
  const f = workspaceFixture()
  try {
    const cottage = (buildWorkspace(f.paths, { action: 'generate', generator: { generator: 'cottage' } }) as { spec: unknown }).spec
    buildWorkspace(f.paths, { action: 'save', projectPath: f.project, buildId: 'cottage', spec: cottage, expectedRevision: null })
    rmSync(path.join(f.project, '.modcrafting', 'builds', 'cottage', 'reveal.json'))
    const replay = buildWorkspace(f.paths, { action: 'read', projectPath: f.project, buildId: 'cottage' }) as Record<string, unknown>
    assert.equal(replay.revealPath, undefined)
  } finally { f.cleanup() }
})
