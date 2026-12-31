import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import {
  FabricRuntime, createRuntimePaths, buildWorkspace, buildSpecSchema, encodePng, buildRevealDurationMs,
  voxelRevealOrder, selectGameClipFrames, readGameCaptureSceneData, readFilmDocument, filmSummary, FABRIC_TARGET,
  proceduralBlockTexture, renderPreviewTile, resolvePalette, loadSourceAtlas, planAtlasFilmJourney, atlasFilmFrameAt, buildShowcaseSteps, buildPlacementBatches, estimateShowcaseMs
} from '../../packages/modcrafting-core/src/index.ts'
import { muxMp4 } from '../../packages/modcrafting-view/src/capture/mp4-mux.ts'
import { startBrowserView } from '../../plugins/modcrafting-fabric/src/browser-server.ts'

const assets = { html: '<!doctype html><title>film fixture</title>', js: '/* fixture */', css: 'body{}' }

async function fixture(t: { after: (work: () => Promise<void>) => void }) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'modcrafting-film-'))
  const project = path.join(root, 'project')
  await mkdir(path.join(project, 'src/main/java/com/example'), { recursive: true })
  await mkdir(path.join(project, 'src/main/resources'), { recursive: true })
  await writeFile(path.join(project, 'gradlew.bat'), '@echo off\r\n')
  await writeFile(path.join(project, 'gradle.properties'), 'minecraft_version=1.21.4\n')
  await writeFile(path.join(project, 'src/main/resources/fabric.mod.json'), JSON.stringify({ schemaVersion: 1, id: 'film_fixture', version: '1.0.0' }))
  const javaRelative = 'src/main/java/com/example/FilmFixture.java'
  await writeFile(path.join(project, javaRelative), [
    'package com.example;',
    '',
    'public final class FilmFixture {',
    '  public static int answer() {',
    '    return 42;',
    '  }',
    '}'
  ].join('\n'))
  const runtime = new FabricRuntime({
    paths: createRuntimePaths(path.join(root, 'data')),
    version: 'film-fixture',
    toolchain: {
      status: async () => ({ ok: true, platform: process.platform, node: process.version, java: { ok: true }, gradleWrapper: true, target: FABRIC_TARGET, remediation: [] }),
      startGradle: async () => { throw Error('unused in film fixture') }
    }
  })
  const sessionId = runtime.createSession({ name: 'film fixture', projectPath: project }).sessionId
  const view = await startBrowserView(runtime, assets)
  t.after(async () => { runtime.close(); await view.close() })
  const url = new URL(view.url)
  const token = new URLSearchParams(url.hash.slice(1)).get('token')!
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-modcrafting-session': sessionId, 'x-modcrafting-backend': runtime.backendId }
  const call = async (body: unknown) => (await fetch(url.origin + '/api/action', { method: 'POST', headers, body: JSON.stringify(body) })).json()
  const state = async () => (await fetch(url.origin + '/api/state', { headers })).json()
  return { root, project, runtime, sessionId, view, url, headers, call, state, javaRelative }
}

const pngOf = (r: number, g: number, b: number) => 'data:image/png;base64,' + Buffer.from(encodePng({ width: 2, height: 2, data: new Uint8ClampedArray(2 * 2 * 4).fill(0).map((_, index) => [r, g, b, 255][index % 4]) })).toString('base64')

test('build reveal duration scales to 3–6 seconds from structure size', () => {
  const tiny = buildRevealDurationMs(5, [2, 1, 2])
  const medium = buildRevealDurationMs(1200, [16, 12, 16])
  const huge = buildRevealDurationMs(40_000, [64, 40, 64])
  assert.equal(tiny, 3000)
  assert.ok(medium > 3000 && medium < 6000, `medium duration ${medium}`)
  assert.ok(huge >= 5500 && huge <= 6000, `huge duration ${huge}`)
  for (const blocks of [1, 10, 100, 1000, 10_000, 100_000, 1_000_000]) {
    const duration = buildRevealDurationMs(blocks)
    assert.ok(duration >= 3000 && duration <= 6000, `duration out of range for ${blocks}: ${duration}`)
  }
})

test('voxel reveal order grows bottom-up', () => {
  const size: [number, number, number] = [2, 3, 2]
  const grid = new Uint8Array(12)
  grid[(0 * 2 + 0) * 2 + 0] = 1 // y=0
  grid[(1 * 2 + 1) * 2 + 1] = 1 // y=1
  grid[(2 * 2 + 0) * 2 + 1] = 1 // y=2
  const order = voxelRevealOrder(grid, size)
  assert.deepEqual(order.map((index) => Math.floor(index / 4)), [0, 1, 2])
})

test('game clip selection drops startup and static frames, compresses idle gaps and caps length', () => {
  const frames = [
    { index: 0, file: 'a.png', path: 'a', tMs: 0, worldTick: 10, screen: 'TitleScreen' },
    { index: 1, file: 'b.png', path: 'b', tMs: 100, worldTick: 10, screen: 'LevelLoadingScreen' },
    { index: 2, file: 'c.png', path: 'c', tMs: 200, worldTick: 10, screen: 'GameMenuScreen', diff: 0 },
    { index: 3, file: 'd.png', path: 'd', tMs: 300, worldTick: 10, screen: null, diff: 0 },
    { index: 4, file: 'e.png', path: 'e', tMs: 400, worldTick: 10, screen: null, diff: 0.02 },
    { index: 5, file: 'f.png', path: 'f', tMs: 500, worldTick: 10, screen: null, diff: 2.4 },
    { index: 6, file: 'g.png', path: 'g', tMs: 600, worldTick: 10, screen: null, diff: 0.01 },
    { index: 7, file: 'h.png', path: 'h', tMs: 5000, worldTick: 11, screen: null, diff: 3.1 }
  ]
  const clip = selectGameClipFrames({ frames })
  assert.equal(clip.skippedStartup, 2)
  assert.equal(clip.skippedStatic, 3)
  assert.deepEqual(clip.frames.map((frame) => frame.sourceIndex), [2, 5, 7])
  assert.equal(clip.frames[0].atMs, 0)
  assert.equal(clip.frames[1].atMs, 220)
  assert.equal(clip.frames[2].atMs, 440)
  assert.ok(clip.skippedIdleMs > 4000, `idle compressed: ${clip.skippedIdleMs}`)
  assert.ok(clip.durationMs <= 800, `duration ${clip.durationMs}`)
  assert.match(clip.note, /启动\/加载画面 2 帧/)
  assert.match(clip.note, /静止画面 3 帧/)
  assert.match(clip.note, /挂机空档/)

  const long = Array.from({ length: 30 }, (_, index) => ({ index, file: `f${index}.png`, path: `f${index}.png`, tMs: index * 100, worldTick: 5, screen: null, diff: index === 0 ? 0 : 1.5 }))
  const capped = selectGameClipFrames({ frames: long, maxDurationMs: 1000, maxFrames: 90 })
  assert.ok(capped.truncated)
  assert.ok(capped.durationMs <= 1000)
  assert.ok(capped.frames.length >= 2 && capped.frames.length < 30)
})

test('capture directory reader uses metrics diffSeries and records startup/static skips', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'modcrafting-film-seq-'))
  for (const name of ['frame-00000.png', 'frame-00001.png', 'frame-00002.png']) await writeFile(path.join(dir, name), 'x')
  await writeFile(path.join(dir, 'frames.json'), JSON.stringify({
    ok: true, mode: 'frames',
    frames: [
      { index: 0, file: 'frame-00000.png', tMs: 0, worldTick: 5, screen: 'TitleScreen' },
      { index: 1, file: 'frame-00001.png', tMs: 100, worldTick: 5, screen: null },
      { index: 2, file: 'frame-00002.png', tMs: 200, worldTick: 5, screen: null }
    ]
  }))
  await writeFile(path.join(dir, 'metrics.json'), JSON.stringify({ ok: true, mode: 'frames', metrics: { diffSeries: [0, 4.2, 0.01] } }))
  await writeFile(path.join(dir, 'capture.json'), JSON.stringify({ ok: true, mode: 'frames', view: 'follow' }))
  const data = readGameCaptureSceneData(dir) as { frames: Array<{ path: string; atMs: number }>; skipped: { static: number; startup: number }; view: string; totalFrames: number }
  assert.ok(data)
  assert.equal(data.view, 'follow')
  assert.equal(data.totalFrames, 3)
  assert.equal(data.skipped.startup, 1)
  assert.equal(data.skipped.static, 1)
  assert.equal(data.frames.length, 1)
  assert.equal(data.frames[0].path, path.join(dir, 'frame-00001.png'))
})

test('process reel records real user prompts, atlas, batched textures, models, build, real test frames and report in chronological order', async (t) => {
  const f = await fixture(t)

  // 0. Real user prompts are their own scene type and drive the real round count.
  const firstPrompt = await f.call({ operation: 'user_prompt', prompt: '做一个红宝石物品，配上贴图和实机测试。' })
  assert.equal(firstPrompt.ok, true)
  assert.equal(firstPrompt.scene.kind, 'prompt')
  assert.equal(firstPrompt.scene.iteration, 1)
  assert.ok(firstPrompt.scene.durationMs >= 2200 && firstPrompt.scene.durationMs <= 2800)
  const duplicatePrompt = await f.call({ operation: 'user_prompt', prompt: '做一个红宝石物品，配上贴图和实机测试。' })
  assert.equal(duplicatePrompt.ok, true)
  assert.equal(duplicatePrompt.scene.id, firstPrompt.scene.id, 'duplicate hook/agent delivery of one prompt is ignored')
  assert.equal(f.runtime.readFilm(f.sessionId).scenes.length, 1)

  // 1. Code edits become source-atlas scenes (no code-editor scene); duplicate watcher events are suppressed
  f.runtime.recordFilmFileChanges(f.sessionId, [f.javaRelative])
  f.runtime.recordFilmFileChanges(f.sessionId, [f.javaRelative])
  // 2. Source reading
  f.runtime.recordSourceLook(f.sessionId, {
    via: 'tool',
    target: { kind: 'mod', path: f.javaRelative, lineStart: 3, lineEnd: 6, label: '入口类' },
    reason: '看看入口'
  })
  // 3. Texture save + history after overwrite
  const firstPng = Buffer.from(encodePng({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(120) })).toString('base64')
  const secondPng = Buffer.from(encodePng({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(220) })).toString('base64')
  const saved1 = await f.call({ operation: 'native_texture_save', projectPath: f.project, texturePath: 'item/film_gem', width: 2, height: 2, pngBase64: firstPng, expectedRevision: null })
  assert.equal(saved1.ok, true)
  const duplicate = await f.call({ operation: 'native_texture_save', projectPath: f.project, texturePath: 'item/film_gem', width: 2, height: 2, pngBase64: firstPng, expectedRevision: saved1.revision })
  assert.equal(duplicate.ok, true, 'saving identical bytes is allowed but must not add a scene')
  const saved2 = await f.call({ operation: 'native_texture_save', projectPath: f.project, texturePath: 'item/film_gem', width: 2, height: 2, pngBase64: secondPng, expectedRevision: saved1.revision })
  assert.equal(saved2.ok, true)
  const thirdPng = pngOf(255, 220, 0).replace(/^data:image\/png;base64,/, '')
  const savedSword = await f.call({ operation: 'native_texture_save', projectPath: f.project, texturePath: 'item/film_sword', width: 2, height: 2, pngBase64: thirdPng, expectedRevision: null })
  assert.equal(savedSword.ok, true)
  const history = await f.call({ operation: 'native_texture_history', projectPath: f.project, texturePath: 'item/film_gem' })
  assert.equal(history.ok, true)
  assert.equal(history.frames.length, 2, 'backup + current revision')
  assert.equal(history.frames[0].source, 'backup')
  assert.equal(history.frames[1].source, 'current')

  // 4. Native model save
  const modelSaved = await f.call({
    operation: 'native_model_save', projectPath: f.project, modelId: 'block/film_block', expectedRevision: null,
    json: {
      textures: { all: 'minecraft:block/stone' },
      elements: [
        { from: [0, 8, 0], to: [16, 16, 16], faces: { up: { texture: '#all' } } },
        { from: [0, 0, 0], to: [16, 8, 16], faces: { up: { texture: '#all' } } }
      ]
    }
  })
  assert.equal(modelSaved.ok, true)
  // 5. Voxel model
  f.runtime.recordFilmVoxel(f.sessionId, f.project, 'film_fixture:film_blade', {
    version: 1, size: [4, 4, 4], palette: { a: '#ffcc55', b: '#3a2a1a' },
    ops: [{ op: 'box', p: 'a', from: [0, 0, 0], to: [1, 1, 1] }, { op: 'box', p: 'b', from: [2, 2, 2], to: [3, 3, 3] }],
    texture: { mode: 'shaded', resolution: 16 },
    optimize: { merge: true, quantize: 0, downscale: 1, removeFloating: false, maxCuboids: 1500 }
  })
  // 6. Saved build via tool call hook
  const spec = buildSpecSchema.parse({
    version: 1, size: [5, 4, 5], palette: { a: 'stone', b: 'oak_planks' },
    ops: [
      { op: 'box', from: [0, 0, 0], to: [4, 0, 4], block: 'a' },
      { op: 'box', from: [0, 1, 0], to: [4, 2, 4], block: 'b', walls: true }
    ]
  })
  const saved = buildWorkspace(f.runtime.paths, { action: 'save', projectPath: f.project, buildId: 'cottage', spec, expectedRevision: null }) as { ok: boolean; revision?: string }
  assert.equal(saved.ok, true)
  f.runtime.recordFilmToolCall(f.sessionId, 'mc_build_workspace', 'save', { projectPath: f.project }, { ok: true, buildId: 'cottage', revision: saved.revision })
  // 7. Test report + real captured game frames during the test → test scene + quick report skim
  const reportDir = path.join(f.runtime.paths.reportsRoot, f.sessionId)
  await mkdir(reportDir, { recursive: true })
  const reportPath = path.join(reportDir, 'test-report.json')
  await writeFile(reportPath, JSON.stringify({
    verdict: 'PASS', scenarioId: 'film-fixture-test', code: 'OK', reason: 'All supported assertions have fresh observed evidence',
    evidence: [{ assertion: { type: 'snapshot_value' }, passed: true, detail: 'health 20' }]
  }))
  const seqDir = await mkdtemp(path.join(os.tmpdir(), 'modcrafting-film-seq-'))
  await writeFile(path.join(seqDir, 'frame-00000.png'), 'x')
  await writeFile(path.join(seqDir, 'frame-00001.png'), 'x')
  await writeFile(path.join(seqDir, 'frame-00002.png'), 'x')
  await writeFile(path.join(seqDir, 'frames.json'), JSON.stringify({
    ok: true, mode: 'frames',
    frames: [
      { index: 0, file: 'frame-00000.png', tMs: 0, worldTick: 1, screen: 'TitleScreen' },
      { index: 1, file: 'frame-00001.png', tMs: 100, worldTick: 1, screen: null },
      { index: 2, file: 'frame-00002.png', tMs: 500, worldTick: 2, screen: null }
    ]
  }))
  await writeFile(path.join(seqDir, 'metrics.json'), JSON.stringify({ ok: true, mode: 'frames', metrics: { diffSeries: [0, 3.2, 0.01] } }))
  f.runtime.recordFilmTestReport(f.sessionId, reportPath, undefined, seqDir)
  // The report scene is recorded only when the Agent actually inspects the report (mc_test result hook).
  f.runtime.recordFilmToolCall(f.sessionId, 'mc_test', 'start', { sessionId: f.sessionId }, { ok: true, reportPath })
  // 8. Game capture scene (explicit capture_sequence)
  f.runtime.recordFilmScene(f.sessionId, {
    kind: 'game', title: 'Minecraft 实机 · 全帧实机', module: 'game',
    data: readGameCaptureSceneData(seqDir) as Record<string, unknown>,
    dedupeKey: 'game:fixture', signature: 'game-fixture'
  })
  // 9. A second real user prompt starts round 2; verification alone never invents another round.
  const secondPrompt = await f.call({ operation: 'user_prompt', prompt: '测试通过了，再加一双红宝石靴子。' })
  assert.equal(secondPrompt.ok, true)
  assert.equal(secondPrompt.scene.iteration, 2)
  assert.equal(secondPrompt.scene.title, '用户 Prompt · 第 2 轮')
  f.runtime.recordFilmTexture(f.sessionId, f.project, { textureId: 'film_fixture:item/film_boots', image: pngOf(10, 200, 30), revision: 'boots-1' })
  // Agent state transitions update the session phase shown on scenes, but no intermediate interlude card is recorded.
  const beforePhaseUpdate = f.runtime.readFilm(f.sessionId).scenes.length
  f.runtime.recordFilmToolCall(f.sessionId, 'mod_session', 'update', { sessionId: f.sessionId, phase: '正在收尾' }, { ok: true })
  assert.equal(f.runtime.readFilm(f.sessionId).scenes.length, beforePhaseUpdate, 'Agent state updates do not add note scenes')

  const film = await f.call({ operation: 'film_read' })
  assert.equal(film.ok, true)
  const kinds = film.scenes.map((scene: { kind: string }) => scene.kind)
  assert.deepEqual(kinds, ['prompt', 'source', 'source', 'texture', 'model', 'model', 'build', 'test', 'report', 'game', 'prompt', 'texture'])
  assert.equal(kinds.includes('note'), false, 'intermediate interlude scenes are not part of the reel')
  assert.equal(film.summary.iterations, 2, 'rounds equal the two real user prompts')
  assert.equal(film.film.skipped.staticScenes >= 2, true, 'duplicate code + duplicate texture saves are counted as no-change scenes')
  assert.equal(film.film.skipped.startupFrames >= 1, true, 'startup frame from the auto test capture is counted')

  const [promptScene, writeScene, sourceScene, textureScene, nativeModel, voxelModel, buildScene, testScene, reportScene, gameScene, secondPromptScene, bootsScene] = film.scenes as Array<{ kind: string; title: string; data: Record<string, any>; durationMs: number; iteration: number; phase?: string }>
  assert.equal(promptScene.data.prompt, '做一个红宝石物品，配上贴图和实机测试。')
  assert.equal(promptScene.title, '用户 Prompt · 第 1 轮')
  assert.equal(promptScene.iteration, 1)
  assert.equal(secondPromptScene.data.round, 2)
  assert.equal(writeScene.data.target.path, f.javaRelative)
  assert.match(writeScene.title, /源码图谱 · 编写/)
  assert.equal('code' in writeScene.data, false, 'the reel never embeds source code; source scenes play on real atlas cards')
  assert.equal('code' in sourceScene.data, false, 'source reads also stay on the card map, with no code payload')
  // Same-batch saves of two textures share one scene and show simultaneously
  assert.equal(textureScene.data.items.length, 2)
  assert.deepEqual(textureScene.data.items.map((item: { textureId: string }) => item.textureId), ['film_fixture:item/film_gem', 'film_fixture:item/film_sword'])
  assert.equal(textureScene.data.items[0].history.length, 1, 'second version of the gem carries the first as history')
  assert.equal(textureScene.durationMs, 1800)
  assert.equal(nativeModel.data.modelType, 'native')
  assert.equal(nativeModel.data.elements.length, 2)
  assert.equal(nativeModel.data.elements[0].from[1], 0, 'native elements sorted bottom-up')
  assert.ok(nativeModel.data.model && nativeModel.data.model.elements.length === 2, 'real resolved model snapshot is embedded for the Three.js viewport')
  assert.ok(nativeModel.durationMs >= 900 && nativeModel.durationMs <= 2000, `fast native model duration ${nativeModel.durationMs}`)
  assert.equal(voxelModel.data.modelType, 'voxel')
  assert.equal(voxelModel.data.voxels.length, 16)
  assert.ok(voxelModel.data.voxel, 'real voxel DSL embedded for the VoxelCanvas stage')
  assert.ok(voxelModel.durationMs >= 900 && voxelModel.durationMs <= 2000, `fast voxel duration ${voxelModel.durationMs}`)
  assert.equal(buildScene.data.buildId, 'cottage')
  assert.ok(buildScene.durationMs >= 3000 && buildScene.durationMs <= 6000)
  assert.equal(buildScene.data.artifactData.blocks.length, buildScene.data.artifactData.blockCount)
  assert.ok(Object.keys(buildScene.data.artifactData.textures).length >= 2, 'build snapshot carries real material tiles even without a client texture cache')
  assert.equal(testScene.data.verdict, 'PASS')
  assert.equal(testScene.data.assertions[0].type, 'snapshot_value')
  assert.equal(testScene.data.frames.length, 1, 'real captured frame rides along with the test scene (startup + static filtered)')
  assert.equal(testScene.iteration, 1)
  assert.equal(reportScene.data.rows[0].verdict, 'PASS')
  assert.equal(reportScene.durationMs, 1500)
  assert.equal(reportScene.iteration, 1)
  assert.equal(gameScene.iteration, 1, 'explicit game capture after a test stays inside the same verification round')
  assert.equal(gameScene.data.frames.length, 1, 'startup + static frames filtered from the film clip')
  assert.equal(bootsScene.iteration, 2, 'authoring after the second real prompt stays in round 2')
  assert.equal(writeScene.phase, '准备开始', 'scenes snapshot the real Agent session phase')

  const atlasFocus = await f.call({ operation: 'atlas_focus', projectPath: f.project, target: { kind: 'mod', path: f.javaRelative, label: 'FilmFixture.java' }, reason: '编写代码' })
  assert.equal(atlasFocus.ok, true)
  assert.equal(atlasFocus.live.looks.length, 1)
  assert.match(atlasFocus.live.looks[0].label, /FilmFixture\.java/)

  // The source stage tours real card levels (root → 你的模组 → file → class) with prefetched real details.
  const tour = await f.call({ operation: 'atlas_tour', projectPath: f.project, target: { kind: 'mod', path: f.javaRelative, label: 'FilmFixture.java' }, reason: '编写代码' })
  assert.equal(tour.ok, true)
  const tourIds = tour.stops.map((stop: { id: string }) => stop.id)
  assert.ok(tourIds.includes('root') && tourIds.includes('d:mod'))
  assert.match(tour.stops.at(-1).name, /FilmFixture/)
  assert.ok(tourIds.length >= 3, 'tour climbs root → 你的模组 → file → class')
  assert.match(tourIds.at(-1), /^mc:/, 'the last stop is the real class card under the mod file')
  for (const stop of tour.stops) assert.ok(stop.detail && Array.isArray(stop.detail.children), 'each stop carries real node details')
  assert.equal(tour.live.looks.length, 1)

  // State carries the film summary for the workbench badge.
  const state = await f.state()
  assert.equal(state.film.sceneCount, 12)
  assert.equal(state.film.iterations, 2)

  // Session end finalizes and archives the reel, and it stays readable afterwards.
  const ended = f.runtime.endSession(f.sessionId)
  assert.equal(ended.status, 'ended')
  assert.equal(ended.film?.sceneCount, 12)
  assert.ok(ended.film?.finalizedAt)
  const archived = await f.call({ operation: 'film_read' })
  assert.equal(archived.ok, true)
  assert.equal(archived.summary.finalizedAt, ended.film?.finalizedAt)
  assert.equal(readFilmDocument(f.runtime.paths, f.sessionId).finalizedAt, ended.film?.finalizedAt)
  assert.equal(filmSummary(f.runtime.paths, f.sessionId)?.sceneCount, 12)
  assert.equal((await f.call({ operation: 'native_texture_save', projectPath: f.project, texturePath: 'item/film_gem', width: 2, height: 2, pngBase64: secondPng, expectedRevision: saved2.revision })).code, 'SESSION_ENDED')
})

test('process reel stays session-scoped and read-only viewer can read it', async (t) => {
  const f = await fixture(t)
  f.runtime.recordFilmScene(f.sessionId, {
    kind: 'texture', title: '制作贴图 · film_fixture:item/a', module: 'textures',
    data: { textureId: 'film_fixture:item/a', image: pngOf(255, 0, 0), width: 2, height: 2, history: [] },
    dedupeKey: 'texture:film_fixture:item/a', signature: 'rev-1'
  })
  const other = f.runtime.createSession({ name: 'other', projectPath: f.project }).sessionId
  const otherHeaders = { ...f.headers, 'x-modcrafting-session': other }
  const otherFilm = await (await fetch(f.url.origin + '/api/action', { method: 'POST', headers: otherHeaders, body: JSON.stringify({ operation: 'film_read' }) })).json()
  assert.equal(otherFilm.ok, true)
  assert.equal(otherFilm.scenes.length, 0, 'another session never sees this session film')
  const otherState = await (await fetch(f.url.origin + '/api/state', { headers: otherHeaders })).json()
  assert.equal(otherState.film, undefined)

  // Offline viewer: read-only film access allowed, writes rejected.
  const viewerRuntime = new FabricRuntime({ paths: f.runtime.paths, version: 'film-viewer' })
  const viewer = await startBrowserView(viewerRuntime, assets, 0, { viewer: true })
  t.after(async () => { viewerRuntime.close(); await viewer.close() })
  const url = new URL(viewer.url)
  const token = new URLSearchParams(url.hash.slice(1)).get('token')!
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-modcrafting-session': f.sessionId, 'x-modcrafting-backend': viewerRuntime.backendId }
  const read = await (await fetch(url.origin + '/api/action', { method: 'POST', headers, body: JSON.stringify({ operation: 'film_read' }) })).json()
  assert.equal(read.ok, true)
  assert.equal(read.scenes.length, 1)
  assert.equal(read.viewer, true)
  const write = await (await fetch(url.origin + '/api/action', { method: 'POST', headers, body: JSON.stringify({ operation: 'native_texture_save', projectPath: f.project, texturePath: 'item/x', width: 2, height: 2, pngBase64: 'x', expectedRevision: null }) })).json()
  assert.equal(write.code, 'VIEWER_READONLY')
})

test('film artifacts stay inside the session data root', async (t) => {
  const f = await fixture(t)
  f.runtime.recordFilmScene(f.sessionId, { kind: 'note', title: 'one', module: 'overview', data: { note: 'hi' } })
  const filmDir = path.join(f.runtime.paths.dataRoot, 'films', f.sessionId)
  assert.equal(existsSync(path.join(filmDir, 'film.json')), true)
})

test('procedural block materials and voxel tiles carry visible pixel texture', () => {
  const bricks = proceduralBlockTexture('stone_bricks')
  const planks = proceduralBlockTexture('oak_planks')
  assert.equal(bricks.width, 16)
  assert.equal(bricks.data.length, 16 * 16 * 4)
  const colors = new Set<number>()
  for (let index = 0; index < bricks.data.length; index += 4) colors.add((bricks.data[index] << 16) | (bricks.data[index + 1] << 8) | bricks.data[index + 2])
  assert.ok(colors.size > 8, `brick material has real pixel variation (${colors.size})`)
  assert.notDeepEqual(Array.from(bricks.data.slice(0, 64)), Array.from(planks.data.slice(0, 64)), 'different block families produce different materials')

  const [entry] = resolvePalette({ a: { color: '#f5b942', pattern: 'flat' } })
  const tile = renderPreviewTile(entry, 'side', 16)
  const tileColors = new Set<number>()
  for (let index = 0; index < tile.length; index += 4) tileColors.add((tile[index] << 16) | (tile[index + 1] << 8) | tile[index + 2])
  assert.ok(tileColors.size > 12, `voxel material tile has grain, bevel and pattern (${tileColors.size})`)
})

test('MP4 muxer writes a fast-start H.264 container with sync samples', () => {
  const frames = [
    { data: Uint8Array.from([0, 0, 0, 2, 0x65, 0x88]), timestampUs: 0, keyframe: true },
    { data: Uint8Array.from([0, 0, 0, 2, 0x41, 0x9a]), timestampUs: 16_667, keyframe: false },
    { data: Uint8Array.from([0, 0, 0, 2, 0x65, 0x77]), timestampUs: 33_333, keyframe: true }
  ]
  const avcC = Uint8Array.from([1, 77, 64, 40, 0xff, 0xe1, 0, 4, 0x67, 0x4d, 0x40, 0x28, 1, 0, 4, 0x68, 0xee, 0x3c, 0x80])
  const bytes = muxMp4(frames, { width: 1280, height: 720, fps: 60, avcC })
  const text = Buffer.from(bytes).toString('latin1')
  assert.equal(text.slice(4, 8), 'ftyp')
  const moovAt = text.indexOf('moov')
  const mdatAt = text.indexOf('mdat')
  assert.ok(moovAt > 0 && mdatAt > moovAt, 'moov precedes mdat for fast start')
  assert.ok(text.includes('avc1') && text.includes('avcC') && text.includes('stss') && text.includes('stco'))
  assert.ok(Buffer.from(bytes).includes(Buffer.from(frames[0].data)))
  assert.ok(Buffer.from(bytes).includes(Buffer.from(frames[2].data)))
})

test('UserPromptSubmit hook queues a prompt before the server and session create claims it', (t) => {
  const root = path.join(os.tmpdir(), `modcrafting-hook-${process.pid}-${Date.now()}`)
  const project = path.join(root, 'project')
  const dataRoot = path.join(root, 'data')
  mkdirSync(project, { recursive: true })
  mkdirSync(dataRoot, { recursive: true })
  const hook = path.resolve('plugins/modcrafting-claude/hooks/user-prompt-submit.mjs')
  const result = spawnSync(process.execPath, [hook], {
    input: JSON.stringify({ prompt: '给工程加一件红宝石物品', cwd: project, session_id: 'host-session' }),
    env: { ...process.env, MODCRAFTING_DATA: dataRoot, CLAUDE_PLUGIN_DATA: '', PLUGIN_DATA: '' },
    encoding: 'utf8', timeout: 10_000, windowsHide: true
  })
  assert.equal(result.status, 0)
  const inbox = path.join(dataRoot, 'prompt-inbox')
  assert.ok(existsSync(inbox))
  assert.equal(readdirSync(inbox).length, 1)
  const runtime = new FabricRuntime({ paths: createRuntimePaths(dataRoot), version: 'hook-fixture' })
  t.after(() => runtime.close())
  const sessionId = runtime.createSession({ name: 'hook', projectPath: project }).sessionId
  const film = runtime.readFilm(sessionId)
  assert.equal(film.scenes.length, 1)
  assert.equal(film.scenes[0].kind, 'prompt')
  assert.equal(film.scenes[0].iteration, 1)
  assert.equal((film.scenes[0].data as { prompt?: string }).prompt, '给工程加一件红宝石物品')
  assert.equal(readdirSync(inbox).length, 0, 'inbox prompt is claimed exactly once')
  runtime.recordUserPrompt(sessionId, '给工程加一件红宝石物品')
  assert.equal(runtime.readFilm(sessionId).scenes.length, 1, 'hook + agent forwarding the same prompt is deduped')
  runtime.recordUserPrompt(sessionId, '再做一个新物品')
  const second = runtime.readFilm(sessionId)
  assert.equal(second.scenes.length, 2)
  assert.equal(second.scenes[1].iteration, 2)
  assert.equal(second.summary.iterations, 2)
})

test('source change scenes keep mod files so the card tour opens the real changed file', async (t) => {
  const f = await fixture(t)
  f.runtime.createSourceChange(f.sessionId, {
    title: '改入口类', current: '入口类还没有标记', desired: '在入口类里加上新逻辑',
    modFiles: [f.javaRelative], status: 'editing'
  })
  const scene = f.runtime.readFilm(f.sessionId).scenes.find((row) => row.kind === 'source') as { data: { change: { modFiles: string[] } } }
  assert.deepEqual(scene.data.change.modFiles, [f.javaRelative])
  const tour = await f.call({ operation: 'atlas_tour', projectPath: f.project, change: scene.data.change })
  assert.equal(tour.ok, true)
  const ids = tour.stops.map((stop: { id: string }) => stop.id)
  assert.ok(ids.includes('d:mod') && ids.includes('root'))
  assert.match(tour.stops.at(-1).detail.node.path || tour.stops.at(-1).detail.node.name, /FilmFixture/)
  assert.equal(tour.live.looks.length, 1, 'the tour also marks the real file in the atlas side')
})

test('continuous source-atlas journey continues across scenes without A->B->A bounces or code text', async (t) => {
  const f = await fixture(t)
  const rel2 = 'src/main/java/com/example/filmfixture/FilmHelper.java'
  await mkdir(path.dirname(path.join(f.project, rel2)), { recursive: true })
  await writeFile(path.join(f.project, rel2), [
    'package com.example.filmfixture;',
    'import net.minecraft.item.Item;',
    'import net.minecraft.item.Items;',
    'public class FilmHelper {',
    '    public static Item pick() { return Items.STONE; }',
    '    public static Item use(Item input) { return input; }',
    '}',
    ''
  ].join('\n'))

  f.runtime.recordSourceLook(f.sessionId, { via: 'tool', target: { kind: 'mod', path: f.javaRelative, lineStart: 1, lineEnd: 30 }, reason: '查看注册入口' })
  f.runtime.createSourceChange(f.sessionId, { title: '新增物品注册', current: '只有基础物品', desired: '注册新物品并发放', modFiles: [f.javaRelative], status: 'editing' })
  f.runtime.recordSourceLook(f.sessionId, { via: 'tool', target: { kind: 'vanilla', className: 'net.minecraft.item.Item' }, reason: '查原版物品行为' })
  f.runtime.recordFilmFileChanges(f.sessionId, [rel2])

  const read = await f.call({ operation: 'film_read' })
  const sourceScenes = read.scenes.filter((scene: { kind: string }) => scene.kind === 'source')
  assert.ok(sourceScenes.length >= 3, `expected at least 3 source scenes, got ${sourceScenes.length}`)
  assert.ok(sourceScenes.every((scene: { durationMs: number }) => scene.durationMs <= 5000 && scene.durationMs >= 3600), 'source scenes stay <= 5s in film_read (no long, dizzying source clips)')

  const journey = await f.call({
    operation: 'atlas_tour',
    projectPath: f.project,
    journeyScenes: sourceScenes.map((scene: { id: string; title: string; durationMs: number; data: Record<string, unknown> }) => ({ id: scene.id, title: scene.title, durationMs: scene.durationMs, data: scene.data }))
  })
  assert.equal(journey.ok, true)
  assert.equal(journey.mode, 'journey')
  const plans = sourceScenes.map((scene: { id: string }) => journey.scenes[scene.id])
  for (let i = 0; i < plans.length; i += 1) {
    const plan = plans[i]
    const scene = sourceScenes[i] as { durationMs: number }
    assert.ok(plan.mode === 'parallel' ? plan.parallel && plan.parallel.lanes.length === 3 : plan.segments.length >= 1, 'scene has single beats or 3 parallel lanes')
    assert.ok(Math.abs(plan.durationMs - scene.durationMs) < 2, 'plan duration matches film timeline duration')
    // Every level + focus detail is prefetched so offline export never stalls.
    for (const segment of plan.segments) {
      assert.ok(journey.details[segment.frame.levelId], `missing prefetched detail for ${segment.frame.levelId}`)
    }
    if (plan.mode === 'parallel' && plan.parallel) {
      for (const lane of plan.parallel.lanes) {
        for (let k = 1; k < lane.frames.length; k += 1) {
          const a = lane.frames[k - 1], b = lane.frames[k]
          const same = a.levelId === b.levelId && a.focusId === b.focusId && a.linkId === b.linkId && a.stepIndex === b.stepIndex
          assert.equal(same, false, `lane ${lane.id} never repeats consecutive frames`)
        }
      }
    } else {
      assert.ok(plan.beats.length <= 4, `single source scene stays calm (<=4 beats, got ${plan.beats.length})`)
      for (let s = 1; s < plan.beats.length; s += 1) {
        const prevMid = atlasFilmFrameAt(plan, (plan.beats[s - 1].from + plan.beats[s - 1].to) / 2, scene.durationMs).frame
        const curMid = atlasFilmFrameAt(plan, (plan.beats[s].from + plan.beats[s].to) / 2, scene.durationMs).frame
        const same = prevMid.levelId === curMid.levelId && prevMid.focusId === curMid.focusId
          && prevMid.linkId === curMid.linkId && prevMid.stepIndex === curMid.stepIndex
        assert.equal(same, false, `scene ${i} beat ${s - 1} and ${s} show identical targets`)
      }
    }
    // Duration never exceeds 5s.
    assert.ok(plan.durationMs <= 5000, `source scene duration ${plan.durationMs} <= 5000`)
  }
  // Plan payload never embeds source code lines.
  const serialized = JSON.stringify(journey)
  assert.equal(serialized.includes('"code"'), false, 'journey payload has no code field')

  // Offline core planner also works directly and deterministically for equal inputs.
  const index = await loadSourceAtlas(f.project)
  const a = planAtlasFilmJourney(index, sourceScenes.map((s: { id: string; title: string; durationMs: number; data: Record<string, unknown> }) => ({ id: s.id, title: s.title, durationMs: s.durationMs, data: s.data })), { projectRoot: f.project })
  const b = planAtlasFilmJourney(index, sourceScenes.map((s: { id: string; title: string; durationMs: number; data: Record<string, unknown> }) => ({ id: s.id, title: s.title, durationMs: s.durationMs, data: s.data })), { projectRoot: f.project })
  assert.deepEqual(Object.keys(a.scenes), Object.keys(b.scenes))
  for (const scene of sourceScenes as Array<{ id: string }>) {
    assert.deepEqual(a.scenes[scene.id].beats, b.scenes[scene.id].beats)
  }
})


test('extended in-game showcase planner emits real item, inventory and build commands', () => {
  const pos = { x: 4.2, y: 101, z: -6.7 }
  const build = {
    buildId: 'starlight_shrine',
    size: [5, 4, 5] as [number, number, number],
    blockCount: 10,
    palette: [{ id: 'minecraft:stone_bricks', properties: {} }],
    blocks: Array.from({ length: 20 }, (_, i) => ({ x: i % 5, y: Math.floor(i / 5), z: i % 4, state: 0 }))
  }
  const batches = buildPlacementBatches(build, { x: 8, y: 100, z: -20 })
  assert.ok(batches.length >= 1 && batches.length <= 9, `batches ${batches.length} within 1..9`)
  // When BuildSpec ops are provided, compile directly to exact compact /fill batches.
  const specBatches = buildPlacementBatches({ ...build, ops: [{ op: 'box', from: [0, 0, 0], to: [4, 1, 4], block: 'a' }], symbols: { a: 'stone_bricks' } }, { x: 8, y: 100, z: -20 })
  assert.equal(specBatches.length, 1)
  assert.equal(specBatches[0].commands[0], 'fill 8 100 -20 12 101 -16 minecraft:stone_bricks replace')
  assert.ok(batches.every((b) => b.commands.every((c) => c.startsWith('fill ') || c.startsWith('setblock '))))
  assert.ok(batches.every((b) => b.commands.every((c) => !/NaN|undefined/.test(c) && /^[a-z ]+(-?\d+\s+){5}[^\s]+/.test(c))), 'every placement command has 5 integer coordinates and zero NaN: ' + JSON.stringify(batches[0]?.commands.slice(0, 2)))
  const steps = buildShowcaseSteps({ itemId: 'film_real_demo:starlight_dagger', builds: [build] }, pos)
  const tags = new Set(steps.map((s) => s.tag))
  for (const tag of ['手持交互', '背包详情', '场景搭建', '环绕实机']) assert.ok(tags.has(tag as never), `showcase covers ${tag}`)
  assert.ok(steps.some((s) => s.action === 'inventory'), 'showcase opens the real inventory UI')
  assert.ok(steps.some((s) => s.action === 'use' || s.action === 'attack'), 'showcase performs real use/attack input')
  assert.ok(steps.some((s) => s.command?.startsWith('setblock ') || s.command?.startsWith('fill ')), 'showcase places real structure blocks in game')
  assert.ok(steps.every((s) => !s.command || !/NaN|undefined/.test(s.command)), 'no showcase command contains NaN or undefined')
  assert.ok(steps.some((s) => s.command === 'gamerule sendCommandFeedback false'), 'showcase suppresses command feedback chat spam')
  assert.ok(steps.some((s) => s.command?.startsWith('tp ')), 'showcase positions the camera for orbit shots')
  const est = estimateShowcaseMs(steps)
  assert.ok(est >= 8_000 && est <= 26_000, `showcase capture duration ${est}ms`)
  // Item-only fallback without builds still produces a full showcase.
  const fallbackSteps = buildShowcaseSteps({ itemId: 'minecraft:stone' }, pos)
  assert.ok(fallbackSteps.some((s) => s.tag === '场景搭建'), 'item-only showcase also builds a physical plinth')
})

test('parallel lane clock moves smoothly and deterministically without rapid flicker', async () => {
  const { laneFrameAt } = await import('../../packages/modcrafting-view/src/panels/atlas/filmJourneyView.ts')
  const frames = [
    { levelId: 'a', focusId: 'f1', note: '1' },
    { levelId: 'a', focusId: 'f2', note: '2' },
    { levelId: 'b', focusId: 'm1', note: '3' }
  ]
  // At every frame timestamp within the same slot, the target frame id stays constant.
  for (let slot = 0; slot < 3; slot += 1) {
    const start = slot * 1000
    for (let ms = 0; ms < 1000; ms += 50) {
      const s = laneFrameAt(frames, start + ms, 3000)
      assert.equal(s.frame, frames[slot], `slot ${slot} target must remain frame[${slot}]`)
      // Hold window (second half of slot) never reports an active transition.
      if (ms >= 530) assert.equal(s.progress, null, 'hold window must not animate camera transition')
      else assert.ok(s.progress !== null && s.progress >= 0 && s.progress <= 1)
    }
  }
  // Determinism: same input -> identical output.
  assert.deepEqual(laneFrameAt(frames, 1234, 3000), laneFrameAt(frames, 1234, 3000))
})
