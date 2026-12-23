import assert from 'node:assert/strict'
import test from 'node:test'
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fixtureObserver } from './fixtures/observer.ts'
import { FabricRuntime, CoreError, createRuntimePaths, localAssetStatus, lookupMinecraftData, projectRuntimePaths, searchFabricDocs, FABRIC_TARGET, GAME_TEST_WORLD, DEFAULT_TEST_PROFILE, createPack, emptyWorkspaceDocument, writeWorkspace, type TestProfile, type GameTestSpec, type JobSnapshot } from '../../packages/modcrafting-core/src/index.ts'

async function fixture(t: { after: (work: () => Promise<void>) => void }, withMods = false, clientExit?: number, options: { manualTakeoverLimitMs?: number } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'modcrafting-core-runtime-'))
  const project = path.join(root, 'project with spaces'); await mkdir(project)
  await writeFabricProject(project, '1.21.4')
  const paths = createRuntimePaths(path.join(root, 'data'))
  if (withMods) { await mkdir(path.join(paths.assetsRoot, 'base-mods'), { recursive: true }); await writeFile(path.join(paths.assetsRoot, 'base-mods', 'modcrafting-observer-fixture.jar'), 'Fixture only, not a real mod') }
  const calls: Array<{ task: string; args: string[] }> = [], closed: Promise<void>[] = []
  const runtime = new FabricRuntime({ paths, version: 'fixture-runtime', observer: withMods ? fixtureObserver : undefined, manualTakeoverLimitMs: options.manualTakeoverLimitMs, toolchain: {
    status: async () => ({ ok: true, platform: process.platform, node: process.version, java: { ok: true }, gradleWrapper: true, target: FABRIC_TARGET, remediation: [] }),
    startGradle: async (_project, task, events, args = []) => {
      calls.push({ task, args })
      const child = spawn(process.execPath, ['-e', task === 'runClient' ? clientExit === undefined ? 'setInterval(()=>{},1000)' : `process.exit(${clientExit})` : `console.log('FIXTURE_BUILD');process.exit(${task === 'failed-build' ? 7 : 0})`], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      child.stdout.on('data', (value) => events?.onLog?.('fixture', String(value)))
      closed.push(new Promise((resolve) => child.once('close', () => resolve())))
      return child
    }
  } })
  t.after(async () => { runtime.close(); let timer: ReturnType<typeof setTimeout> | undefined; try { await Promise.race([Promise.all(closed), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Fixture processes did not stop')), 5000) })]) } finally { clearTimeout(timer) } })
  return { root, project, paths, runtime, calls }
}
async function writeFabricProject(project: string, minecraft: string) {
  await writeFile(path.join(project, 'gradle.properties'), `minecraft_version=${minecraft}\n`)
  await writeFile(path.join(project, 'gradlew.bat'), '@echo off\r\n')
  await mkdir(path.join(project, 'src', 'main', 'resources'), { recursive: true })
  await writeFile(path.join(project, 'src', 'main', 'resources', 'fabric.mod.json'), JSON.stringify({ schemaVersion: 1, id: 'fixture', version: '1.0.0', depends: { minecraft } }))
}
async function finished(runtime: FabricRuntime, id: string, sessionId?: string): Promise<JobSnapshot> {
  const limit = Date.now() + 5000
  while (Date.now() < limit) {
    const row = runtime.jobStatus(id, sessionId); assert.ok('status' in row)
    if (row.status !== 'running' && !(row.status === 'stopped' && !row.result && !row.error)) return row
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw Error('Fixture job timed out')
}
async function observer(t: { after: (work: () => Promise<void>) => void }, directory: string, label: string) {
  const requests: Array<{ api: string; body: Record<string, unknown> }> = []; let sequence = 0
  const guard: { mode: 'off' | 'ai' | 'manual'; since: number; refuseActivation: boolean } = { mode: 'off', since: 0, refuseActivation: false }
  const server = createServer(async (request, response) => {
    assert.equal(request.headers.authorization, 'Bearer fixture-private-token')
    let text = ''; for await (const part of request) text += String(part)
    const body = text ? JSON.parse(text) as Record<string, unknown> : {}
    requests.push({ api: request.url!, body })
    response.setHeader('content-type', 'application/json')
    if (request.url === '/v1/input-guard') {
      if (guard.refuseActivation && body.mode === 'ai') {
        response.statusCode = 503
        response.end(JSON.stringify({ ok: false, code: 'CONTROL_UNAVAILABLE', error: 'fixture refuses activation' }))
        return
      }
      const next = body.mode
      if (next === 'ai' || next === 'manual' || next === 'off') { guard.mode = next; guard.since = Date.now() }
      response.end(JSON.stringify({ ok: true, mode: guard.mode, active: guard.mode !== 'off', locked: guard.mode === 'ai', since: guard.since }))
      return
    }
    if (guard.mode === 'manual' && (request.url === '/v1/input' || request.url === '/v2/command')) {
      response.statusCode = 409
      response.end(JSON.stringify({ ok: false, code: 'MANUAL_TAKEOVER_ACTIVE', error: '用户已手动接管游戏控制' }))
      return
    }
    const data = request.url === '/v2/capabilities' ? { ok: true, protocolVersion: 2 }
      : request.url === '/v2/test-preparation' ? { ok: true, phase: 'test_ready', ready: true, failed: false, screen: { simpleName: 'TitleScreen' } }
      : request.url === '/v1/screenshot' ? { ok: true, path: path.join(directory, 'fixture-shot.png') }
      : request.url === '/v2/reload' ? { ok: true, reloaded: true, server: true, client: true, recipeCount: 1 }
      : request.url === '/v1/capture-sequence' ? { ok: true, mode: body.mode ?? 'live', directory: path.join(directory, 'modcrafting-shots', 'seq-fixture'), frameCount: Number(body.frames) || 0, frames: [], echo: body }
      : request.url === '/v1/capture-compare' ? { ok: true, scope: 'visual_baseline_compare', verdict: 'PASS', echo: body }
      : request.url === '/v2/snapshot' ? { ok: true, worldName: GAME_TEST_WORLD, requestId: `${label}_${++sequence}`, observedAt: Date.now(), inventory: { ok: true, hotbar: [], main: [{ id: 'minecraft:stone', count: 1 }], armor: [], offhand: [] }, player: { health: 20 } }
      : { ok: true, executed: true }
    response.end(JSON.stringify(data))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  const port = (server.address() as { port: number }).port
  await writeFile(path.join(directory, 'modcrafting-bridge.json'), JSON.stringify({ port, token: 'fixture-private-token' }))
  return { requests, guard }
}
async function waitFor(check: () => Promise<boolean>, label: string) {
  const limit = Date.now() + 5000
  while (Date.now() < limit) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw Error(`Fixture timed out waiting for ${label}`)
}
const spec: GameTestSpec = { version: 2, id: 'runtime-fixture', featureType: 'player_interaction', subject: {}, setup: [], actions: [{ type: 'wait', ms: 20 }, { type: 'command', command: 'fixture-action' }], assertions: [{ type: 'inventory_contains', itemId: 'minecraft:stone' }], cleanup: [{ type: 'command', command: 'fixture-cleanup' }] }

test('Core environment exposes cold resource diagnostics without implicit downloads or directories', async (t) => {
  const f = await fixture(t); const fetchBefore = globalThis.fetch
  globalThis.fetch = async () => { assert.fail('environment status must not download'); return new Response() }
  try {
    const environment = await f.runtime.environmentStatus()
    assert.equal(environment.contractVersion, 1)
    assert.equal(environment.assets.length, 5)
    assert.ok(environment.assets.every((row) => row.status === 'missing'))
    assert.equal(environment.capabilities.toolchain.automaticDownload, false)
    assert.equal(environment.capabilities.entityQuery.tagFilters, true)
    assert.equal(existsSync(f.paths.dataRoot), false)
  } finally { globalThis.fetch = fetchBefore }
})
test('Local resource diagnostics match existing lookup paths and reject incomplete layouts', async (t) => {
  const f = await fixture(t)
  const data = path.join(f.paths.knowledgeRoot, 'minecraft-data', FABRIC_TARGET.minecraft); await mkdir(data, { recursive: true })
  await writeFile(path.join(data, 'index.json'), JSON.stringify({ itemsById: { 'minecraft:stone': { id: 'minecraft:stone' } } }))
  const wiki = path.join(f.paths.knowledgeRoot, 'mc-wiki-zh-index'); await mkdir(wiki); await writeFile(path.join(wiki, 'chunks.json'), '{}')
  const mods = path.join(f.paths.assetsRoot, 'base-mods'); await mkdir(mods, { recursive: true })
  const rows = localAssetStatus(f.paths)
  assert.equal(rows.find((row) => row.name === 'minecraft-data')?.status, 'present')
  assert.equal(lookupMinecraftData(f.paths, 'item', 'stone').ok, true)
  for (const name of ['mc-wiki-zh-index', 'base-mods']) assert.equal(rows.find((row) => row.name === name)?.status, 'invalid')
})
test('Fabric docs search respects limits within and across directories in both resource layouts', async (t) => {
  const f = await fixture(t)
  for (const base of [f.paths.assetsRoot, f.paths.knowledgeRoot]) {
    const docs = path.join(base, 'agent-knowledge/fabric')
    for (const directory of ['a', 'b']) {
      await mkdir(path.join(docs, directory), { recursive: true })
      for (const name of ['one', 'two', 'three']) await writeFile(path.join(docs, directory, `${name}.md`), 'Fixture Fabric registration documentation')
    }
    for (const limit of [1, 2, 4]) {
      const result = searchFabricDocs(f.paths, 'registration', limit)
      assert.equal((result.hits as unknown[]).length, limit)
      assert.equal(result.assetReady, true)
    }
  }
})
test('Explicit asset preparation reports network failure in the configured new data root', async (t) => {
  const f = await fixture(t); const fetchBefore = globalThis.fetch; let calls = 0
  globalThis.fetch = async () => { calls++; throw Error('Fixture network unavailable') }
  try {
    const [result, concurrent] = await Promise.all([f.runtime.prepareAssets(), f.runtime.prepareAssets()])
    assert.equal(result.ok, false); assert.equal(calls, 2)
    assert.deepEqual(concurrent.assets, result.assets)
    assert.equal(result.dataRoot, f.paths.dataRoot)
    assert.ok(result.assets.every((row) => !row.ok && row.error?.includes('Fixture network unavailable')))
    assert.ok(result.localAssets.every((row) => row.status === 'missing'))
  } finally { globalThis.fetch = fetchBefore }
})
test('Cold asset preparation uses proxy fallback and the layouts consumed by Core tools', async (t) => {
  const f = await fixture(t); const fetchBefore = globalThis.fetch
  const archives = new Map<string, Uint8Array>(); let proxyAttempts = 0, directAttempts = 0
  const contents: Record<string, [string, string]> = {
    'minecraft-data': [`minecraft-data/${FABRIC_TARGET.minecraft}/index.json`, JSON.stringify({ itemsById: { 'minecraft:stone': { id: 'minecraft:stone' } } })],
    'mc-wiki-zh': ['mc-wiki-zh/vector.bin', 'Fixture only'],
    'mc-wiki-zh-index': ['mc-wiki-zh-index/chunks.json', '[]'],
    'base-mods': ['_base_mods/modcrafting-observer-fixture.jar', 'Fixture only, not a real mod'],
    'agent-knowledge': ['agent-knowledge/fabric/fixture.md', 'Fixture Fabric documentation']
  }
  for (const [name, [file, data]] of Object.entries(contents)) {
    const source = path.join(f.root, 'zip-source', name), target = path.join(source, file)
    await mkdir(path.dirname(target), { recursive: true }); await writeFile(target, data)
    const archive = path.join(f.root, `${name}.zip`)
    // Relative output avoids GNU tar treating the C: drive in -f as a remote host; Core extracts fixtures with the same tar.
    const zip = spawnSync('tar', ['-a', '-cf', `${name}.zip`, '-C', source, file.split('/')[0]], { cwd: f.root, encoding: 'utf8', windowsHide: true, timeout: 5000 })
    assert.equal(zip.status, 0, zip.stderr)
    archives.set(`${name}.zip`, new Uint8Array(await readFile(archive)))
  }
  globalThis.fetch = async (input) => {
    const url = String(input)
    if (url.startsWith('https://api.github.com/')) {
      const names = url.includes('knowledge-base') ? ['minecraft-data.zip', 'mc-wiki-zh.zip', 'mc-wiki-zh-index.zip'] : ['base-mods.zip', 'agent-knowledge.zip']
      return new Response(JSON.stringify([{ tag_name: `knowledge-${FABRIC_TARGET.minecraft}-fixture`, assets: names.map((name) => ({ name, browser_download_url: `https://github.com/fixture/${name}` })) }]))
    }
    if (url.startsWith('https://gh.xmly.dev/')) { proxyAttempts++; return new Response('', { status: 503 }) }
    assert.ok(url.startsWith('https://github.com/fixture/')); directAttempts++
    const body = archives.get(url.split('/').at(-1)!); assert.ok(body); return new Response(body)
  }
  try {
    const result = await f.runtime.prepareAssets()
    assert.equal(result.ok, true, JSON.stringify(result.assets)); assert.equal(proxyAttempts, 4); assert.equal(directAttempts, 4)
    assert.ok(result.localAssets.filter(row => row.name !== 'base-mods').every((row) => row.status === 'present'))
    assert.equal(result.localAssets.find(row => row.name === 'base-mods')?.status, 'missing')
    assert.equal(lookupMinecraftData(f.paths, 'item', 'stone').ok, true)
    assert.equal(existsSync(path.join(f.paths.assetsRoot, 'base-mods')), false)
  } finally { globalThis.fetch = fetchBefore }
})
test('Project-scoped preparation stores knowledge under the workspace and leaves the backend root untouched', async (t) => {
  const f = await fixture(t); const fetchBefore = globalThis.fetch
  const source = path.join(f.root, 'zip-source', 'minecraft-data'), member = `minecraft-data/${FABRIC_TARGET.minecraft}/index.json`
  await mkdir(path.dirname(path.join(source, member)), { recursive: true })
  await writeFile(path.join(source, member), JSON.stringify({ itemsById: { 'minecraft:stone': { id: 'minecraft:stone' } } }))
  // Use a relative output name: GNU tar interprets an absolute `C:\...` in -f
  // as a remote host on Windows, which made this fixture fail with status 128.
  const archive = 'minecraft-data.zip'
  const tar = spawnSync('tar', ['-a', '-cf', archive, '-C', source, 'minecraft-data'], { cwd: f.root, encoding: 'utf8', windowsHide: true, timeout: 5000 })
  assert.equal(tar.status, 0, tar.stderr)
  const body = new Uint8Array(await readFile(path.join(f.root, archive)))
  globalThis.fetch = async (input) => {
    const url = String(input)
    if (url.startsWith('https://api.github.com/')) return new Response(JSON.stringify([{ tag_name: `knowledge-${FABRIC_TARGET.minecraft}-fixture`, assets: [{ name: 'minecraft-data.zip', browser_download_url: 'https://github.com/fixture/minecraft-data.zip' }] }]))
    if (url.startsWith('https://gh.xmly.dev/')) return new Response('', { status: 503 })
    assert.ok(url.startsWith('https://github.com/fixture/')); return new Response(body)
  }
  try {
    const result = await f.runtime.prepareAssets(['minecraft-data'], f.project)
    assert.equal(result.ok, true)
    assert.equal(result.dataRoot, path.join(f.project, '.modcrafting'))
    const scoped = projectRuntimePaths(f.paths, f.project)
    assert.equal(lookupMinecraftData(scoped, 'item', 'stone').ok, true)
    assert.equal(lookupMinecraftData(f.paths, 'item', 'stone').ok, false)
    assert.ok(String(lookupMinecraftData(f.paths, 'item', 'stone').error).includes(f.paths.knowledgeRoot))
    assert.equal(existsSync(f.paths.knowledgeRoot), false, 'backend knowledge root stays untouched')
    const status = await f.runtime.environmentStatus(f.project)
    assert.equal(status.paths.dataRoot, path.join(f.project, '.modcrafting'))
    assert.equal(status.assets.find(row => row.name === 'minecraft-data')?.status, 'present')
  } finally { globalThis.fetch = fetchBefore }
})
test('Core build jobs expose logs, terminal errors and stable missing-job codes', async (t) => {
  const f = await fixture(t)
  const good = await finished(f.runtime, f.runtime.startBuild(f.project).jobId)
  assert.equal(good.status, 'completed'); assert.match(good.output.join(''), /FIXTURE_BUILD/)
  assert.equal(good.result?.ok, true)
  assert.equal(good.result?.task, 'build')
  assert.equal(good.result?.exitCode, 0)
  assert.ok(Array.isArray(good.result?.diagnostics))
  const bad = await finished(f.runtime, f.runtime.startBuild(f.project, 'failed-build').jobId)
  assert.equal(bad.status, 'failed'); assert.equal(bad.code, 'BUILD_FAILED')
  assert.equal((f.runtime.jobStatus('missing') as { code: string }).code, 'JOB_NOT_FOUND')
  assert.throws(() => f.runtime.startBuild(f.project, 'build & command'), (error) => error instanceof CoreError && error.code === 'INVALID_ARGUMENT')
  assert.throws(() => f.runtime.runClient(f.project), (error) => error instanceof CoreError && error.code === 'OBSERVER_UPDATE_REQUIRED')
})
test('Server-side waits return terminal jobs and runtime readiness without model polling', async (t) => {
  const f = await fixture(t, true)
  const build = f.runtime.startBuild(f.project)
  const completed = await f.runtime.waitForJob(build.jobId, undefined, 5000)
  assert.equal(completed.status, 'completed')
  assert.match(completed.output.join(''), /FIXTURE_BUILD/)

  const launched = f.runtime.runClient(f.project, path.join(f.root, 'wait game'))
  const startedAt = Date.now()
  const running = await f.runtime.waitForJob(launched.jobId, launched.sessionId, 100)
  assert.equal(running.status, 'running', 'the wait expires with the current status instead of hanging')
  assert.ok(Date.now() - startedAt >= 80, 'the wait uses the requested budget')

  // Readiness must be observed after the wait starts: the helper polls the
  // bridge file until the Observer handshake makes canRunTests true.
  const pending = f.runtime.waitForRuntime(launched.instanceId, launched.sessionId, 5000)
  await new Promise((resolve) => setTimeout(resolve, 100))
  const bridge = await observer(t, launched.gameDirectory, 'wait')
  const ready = await pending
  assert.equal(ready.canRunTests, true)
  assert.equal(ready.bridgeReady, true)
  assert.ok(bridge.requests.some((row) => row.api === '/v2/capabilities'))

  f.runtime.stopClient(launched.instanceId, launched.sessionId)
  const stopped = await f.runtime.waitForJob(launched.jobId, launched.sessionId, 5000)
  assert.equal(stopped.status, 'stopped')
  await finished(f.runtime, launched.jobId, launched.sessionId)
})
test('A target without an Observer runtime is refused before any game job starts', async (t) => {
  const f = await fixture(t)
  await writeFabricProject(f.project, '1.20.1')
  assert.throws(() => f.runtime.runClient(f.project), (error) => error instanceof CoreError && error.code === 'TARGET_RUNTIME_UNAVAILABLE')
  assert.equal(f.calls.length, 0)
})
test('A project without minecraft_version never falls back to the bundled 1.21.4 runtime', async (t) => {
  const f = await fixture(t)
  const project = path.join(f.root, 'unpinned project'); await mkdir(path.join(project, 'src', 'main', 'resources'), { recursive: true })
  await writeFile(path.join(project, 'gradlew.bat'), '@echo off\r\n')
  await writeFile(path.join(project, 'src', 'main', 'resources', 'fabric.mod.json'), JSON.stringify({ schemaVersion: 1, id: 'unpinned', version: '1.0.0' }))
  assert.throws(() => f.runtime.runClient(project), (error) => error instanceof CoreError && error.code === 'CAPABILITY_UNAVAILABLE' && /minecraft_version/.test(error.message))
  assert.equal(f.calls.length, 0)
})
test('runtime status reports the instance target and its runtime gate', async (t) => {
  const f = await fixture(t, true)
  const launched = f.runtime.runClient(f.project)
  await observer(t, launched.gameDirectory, 'status')
  const status = await f.runtime.runtimeStatus(launched.instanceId, launched.sessionId)
  assert.equal(status.target?.id, 'fabric@1.21.4')
  assert.equal(status.target?.runtimeTest.state, 'available')
  assert.equal(status.canRunTests, true)
  f.runtime.stopClient(launched.instanceId, launched.sessionId)
  await finished(f.runtime, launched.jobId, launched.sessionId)
})
test('A supported project records its catalog target on the launched instance', async (t) => {
  const f = await fixture(t, true)
  await writeFabricProject(f.project, '1.21.4')
  const launched = f.runtime.runClient(f.project)
  const instance = f.runtime.state(launched.sessionId).instances.find((row) => row.instanceId === launched.instanceId)
  assert.equal(instance?.targetId, 'fabric@1.21.4')
  f.runtime.stopClient(launched.instanceId, launched.sessionId)
  await finished(f.runtime, launched.jobId, launched.sessionId)
})
test('Session profile snapshots apply to a copied save without changing its source or a running options file', async (t) => {
  const f = await fixture(t, true)
  const session = f.runtime.createSession({ name: 'copy-save profile', projectPath: f.project })
  const source = path.join(f.root, 'source-save')
  await mkdir(path.join(source, 'region'), { recursive: true })
  await writeFile(path.join(source, 'level.dat'), 'source level data')
  await writeFile(path.join(source, 'region', 'r.0.0.mca'), 'source chunks')
  const profile: TestProfile = {
    ...structuredClone(DEFAULT_TEST_PROFILE), language: 'en_us', window: { width: 1600, height: 900 },
    renderDistance: 12, maxFps: 120, volumePercent: 80,
    map: { source: 'save_copy', terrain: 'normal', seed: '0', sourcePath: source },
    gameMode: 'adventure', difficulty: 'easy', allowCommands: false
  }
  f.runtime.setTestProfile(session.sessionId, profile, { projectPath: f.project })
  assert.equal(existsSync(path.join(f.project, '.modcrafting', 'test-profile.json')), false, 'project defaults require explicit opt-in')
  f.runtime.setTestProfile(session.sessionId, profile, { projectPath: f.project, saveAsProjectDefault: true })
  assert.deepEqual(JSON.parse(await readFile(path.join(f.project, '.modcrafting', 'test-profile.json'), 'utf8')), profile)

  const launched = f.runtime.runClient(f.project, undefined, session.sessionId)
  assert.equal(launched.profile.language, 'en_us')
  const world = path.join(launched.gameDirectory, 'saves', GAME_TEST_WORLD)
  assert.equal(await readFile(path.join(world, 'level.dat'), 'utf8'), 'source level data')
  assert.equal(await readFile(path.join(world, 'region', 'r.0.0.mca'), 'utf8'), 'source chunks')
  const owner = JSON.parse(await readFile(path.join(world, '.modcrafting-owner.json'), 'utf8'))
  assert.equal(owner.sessionId, session.sessionId); assert.equal(owner.copiedFrom, source)
  const optionsPath = path.join(launched.gameDirectory, 'options.txt'), before = await readFile(optionsPath, 'utf8')
  for (const setting of ['lang:en_us', 'overrideWidth:1600', 'overrideHeight:900', 'renderDistance:12', 'maxFps:120', 'soundCategory_master:0.8', 'narrator:0', 'inactivityFpsLimit:minimized']) assert.ok(before.includes(setting), setting)

  const changed = { ...profile, language: 'zh_cn' as const }
  f.runtime.setTestProfile(session.sessionId, changed, { projectPath: f.project })
  assert.equal(await readFile(optionsPath, 'utf8'), before, 'changing the next-launch profile must not touch the running game configuration')
  assert.equal(f.runtime.state(session.sessionId).instances[0].profile?.language, 'en_us', 'the launch record keeps the actual applied profile snapshot')
  f.runtime.stopClient(launched.instanceId, session.sessionId)
  await finished(f.runtime, launched.jobId, session.sessionId)
  assert.equal(await readFile(path.join(source, 'level.dat'), 'utf8'), 'source level data')
  assert.equal(await readFile(path.join(source, 'region', 'r.0.0.mca'), 'utf8'), 'source chunks')
})

test('Quick Play launches directly into an existing session test world', async (t) => {
  const f = await fixture(t, true)
  const session = f.runtime.createSession({ name: 'quick play', projectPath: f.project })
  const gameDir = path.join(f.project, 'run', 'modcrafting-fabric', 'sessions', session.sessionId)
  const world = path.join(gameDir, 'saves', GAME_TEST_WORLD)
  await mkdir(world, { recursive: true })
  await writeFile(path.join(world, 'level.dat'), 'fixture level')
  await writeFile(path.join(world, '.modcrafting-owner.json'), JSON.stringify({ sessionId: session.sessionId, worldName: GAME_TEST_WORLD }))
  const launched = f.runtime.runClient(f.project, gameDir, session.sessionId)
  assert.equal((launched as { quickPlay?: boolean }).quickPlay, true)
  const call = f.calls.find((row) => row.task === 'runClient')
  assert.ok(call?.args[0].includes('--quickPlaySingleplayer "ModCrafting Test World"'))
  const instance = f.runtime.state(session.sessionId).instances.find((row) => row.instanceId === launched.instanceId)
  assert.equal(instance?.quickPlay, true)
  f.runtime.stopClient(launched.instanceId, session.sessionId)
  await finished(f.runtime, launched.jobId, session.sessionId)
})
test('First launch keeps the world-creation flow without Quick Play', async (t) => {
  const f = await fixture(t, true)
  const launched = f.runtime.runClient(f.project)
  assert.equal((launched as { quickPlay?: boolean }).quickPlay, undefined)
  assert.equal(f.calls.find((row) => row.task === 'runClient')?.args[0].includes('--quickPlaySingleplayer'), false)
  f.runtime.stopClient(launched.instanceId)
  await finished(f.runtime, launched.jobId)
})
test('Safe reload runs in the test world and is refused during a test or manual control', async (t) => {
  const f = await fixture(t, true)
  const launched = f.runtime.runClient(f.project, path.join(f.root, 'reload game'))
  const bridge = await observer(t, launched.gameDirectory, 'reload')
  await waitFor(async () => (await f.runtime.runtimeStatus(launched.instanceId, launched.sessionId)).canRunTests, 'test world readiness')
  const reloaded = await f.runtime.reloadAssets(launched.instanceId, launched.sessionId)
  assert.equal(reloaded.ok, true)
  assert.equal(reloaded.data.reloaded, true)
  assert.ok(bridge.requests.some((row) => row.api === '/v2/reload'))

  const slow: GameTestSpec = { version: 2, id: 'reload-running', featureType: 'new_item', subject: {}, setup: [], actions: [{ type: 'wait', ms: 300 }], assertions: [{ type: 'inventory_contains', itemId: 'minecraft:stone' }], cleanup: [] }
  const job = f.runtime.startTest(slow, launched.instanceId, launched.sessionId)
  await assert.rejects(f.runtime.reloadAssets(launched.instanceId, launched.sessionId), (error: unknown) => error instanceof CoreError && error.code === 'TEST_IN_PROGRESS')
  await finished(f.runtime, job.jobId, launched.sessionId)

  await f.runtime.control('take', launched.instanceId, launched.sessionId)
  await assert.rejects(f.runtime.reloadAssets(launched.instanceId, launched.sessionId), (error: unknown) => error instanceof CoreError && error.code === 'MANUAL_TAKEOVER_ACTIVE')
  f.runtime.stopClient(launched.instanceId, launched.sessionId)
  await finished(f.runtime, launched.jobId, launched.sessionId)
})
test('Tick-stepped capture sends tick parameters and is refused during a test or manual control', async (t) => {
  const f = await fixture(t, true)
  const launched = f.runtime.runClient(f.project, path.join(f.root, 'ticks game'))
  const bridge = await observer(t, launched.gameDirectory, 'ticks')
  await waitFor(async () => (await f.runtime.runtimeStatus(launched.instanceId, launched.sessionId)).canRunTests, 'test world readiness')

  const ticks = await f.runtime.captureSequence({ mode: 'ticks', frames: 25.8, preRoll: 2, triggerCommands: ['/summon minecraft:arrow ~ ~2 ~', '  '], tickRate: 5, hideObserverHud: true, label: 'fx' }, launched.instanceId, launched.sessionId)
  assert.equal(ticks.ok, true)
  const tickRequest = bridge.requests.find((row) => row.api === '/v1/capture-sequence' && row.body.mode === 'ticks')
  assert.ok(tickRequest)
  assert.deepEqual(tickRequest.body, { mode: 'ticks', frames: 25, preRoll: 2, hideObserverHud: true, triggerCommands: ['/summon minecraft:arrow ~ ~2 ~'], tickRate: 5, label: 'fx' })

  const clamped = await f.runtime.captureSequence({ mode: 'ticks', frames: 999, preRoll: 9, triggerCommands: Array.from({ length: 12 }, (_, index) => `say ${index}`), tickRate: 99 }, launched.instanceId, launched.sessionId)
  assert.equal(clamped.ok, true)
  const clampedRequest = bridge.requests.filter((row) => row.api === '/v1/capture-sequence' && row.body.mode === 'ticks').at(-1)!
  assert.equal(clampedRequest.body.frames, 120)
  assert.equal(clampedRequest.body.preRoll, 3)
  assert.equal((clampedRequest.body.triggerCommands as string[]).length, 8)
  assert.equal(clampedRequest.body.tickRate, 20)

  const live = await f.runtime.captureSequence({ frames: 99, intervalMs: 5000, hideObserverHud: false, label: 'legacy' }, launched.instanceId, launched.sessionId)
  assert.equal(live.ok, true)
  const liveRequest = bridge.requests.filter((row) => row.api === '/v1/capture-sequence' && row.body.mode === 'live').at(-1)!
  assert.deepEqual(liveRequest.body, { mode: 'live', frames: 24, intervalMs: 3000, hideObserverHud: false, label: 'legacy' })

  const slow: GameTestSpec = { version: 2, id: 'ticks-running', featureType: 'new_item', subject: {}, setup: [], actions: [{ type: 'wait', ms: 300 }], assertions: [{ type: 'inventory_contains', itemId: 'minecraft:stone' }], cleanup: [] }
  const job = f.runtime.startTest(slow, launched.instanceId, launched.sessionId)
  await assert.rejects(f.runtime.captureSequence({ mode: 'ticks', frames: 4 }, launched.instanceId, launched.sessionId), (error: unknown) => error instanceof CoreError && error.code === 'TEST_IN_PROGRESS')
  await finished(f.runtime, job.jobId, launched.sessionId)

  await f.runtime.control('take', launched.instanceId, launched.sessionId)
  await assert.rejects(f.runtime.captureSequence({ mode: 'ticks', frames: 4 }, launched.instanceId, launched.sessionId), (error: unknown) => error instanceof CoreError && error.code === 'MANUAL_TAKEOVER_ACTIVE')
  f.runtime.stopClient(launched.instanceId, launched.sessionId)
  await finished(f.runtime, launched.jobId, launched.sessionId)
})
test('Full-frame recording sends capture window parameters and is refused during a test or manual control', async (t) => {
  const f = await fixture(t, true)
  const launched = f.runtime.runClient(f.project, path.join(f.root, 'frames game'))
  const bridge = await observer(t, launched.gameDirectory, 'frames')
  await waitFor(async () => (await f.runtime.runtimeStatus(launched.instanceId, launched.sessionId)).canRunTests, 'test world readiness')

  const frames = await f.runtime.captureSequence({ mode: 'frames', durationMs: 2500.9, maxFrames: 400.2, scale: 0.25, format: 'png', readback: 'pbo', triggerCommands: ['/say frames', '  '], hideObserverHud: false, label: 'all' }, launched.instanceId, launched.sessionId)
  assert.equal(frames.ok, true)
  const request = bridge.requests.find((row) => row.api === '/v1/capture-sequence' && row.body.mode === 'frames')
  assert.ok(request)
  assert.deepEqual(request.body, { mode: 'frames', durationMs: 2500, maxFrames: 400, scale: 0.25, format: 'png', readback: 'pbo', view: 'main', hideObserverHud: false, triggerCommands: ['/say frames'], label: 'all' })

  const clamped = await f.runtime.captureSequence({ mode: 'frames', durationMs: 5, maxFrames: 99999, scale: 9, format: 'bmp' as never, readback: 'weird' as never }, launched.instanceId, launched.sessionId)
  assert.equal(clamped.ok, true)
  const last = bridge.requests.filter((row) => row.api === '/v1/capture-sequence' && row.body.mode === 'frames').at(-1)!
  assert.equal(last.body.durationMs, 200)
  assert.equal(last.body.maxFrames, 1800)
  assert.equal(last.body.scale, 1)
  assert.equal(last.body.format, 'jpg')
  assert.equal(last.body.readback, 'auto')
  assert.equal(last.body.view, 'main')

  const witness = await f.runtime.captureSequence({ mode: 'frames', durationMs: 900, maxFrames: 120, view: 'follow', label: 'witness' }, launched.instanceId, launched.sessionId)
  assert.equal(witness.ok, true)
  const witnessRequest = bridge.requests.filter((row) => row.api === '/v1/capture-sequence' && row.body.mode === 'frames').at(-1)!
  assert.equal(witnessRequest.body.view, 'follow')
  assert.equal(witnessRequest.body.label, 'witness')

  const slow: GameTestSpec = { version: 2, id: 'frames-running', featureType: 'new_item', subject: {}, setup: [], actions: [{ type: 'wait', ms: 300 }], assertions: [{ type: 'inventory_contains', itemId: 'minecraft:stone' }], cleanup: [] }
  const job = f.runtime.startTest(slow, launched.instanceId, launched.sessionId)
  await assert.rejects(f.runtime.captureSequence({ mode: 'frames', durationMs: 500 }, launched.instanceId, launched.sessionId), (error: unknown) => error instanceof CoreError && error.code === 'TEST_IN_PROGRESS')
  await finished(f.runtime, job.jobId, launched.sessionId)

  await f.runtime.control('take', launched.instanceId, launched.sessionId)
  await assert.rejects(f.runtime.captureSequence({ mode: 'frames', durationMs: 500 }, launched.instanceId, launched.sessionId), (error: unknown) => error instanceof CoreError && error.code === 'MANUAL_TAKEOVER_ACTIVE')
  f.runtime.stopClient(launched.instanceId, launched.sessionId)
  await finished(f.runtime, launched.jobId, launched.sessionId)
})
test('Baseline capture comparison forwards normalized options through the bridge allowlist', async (t) => {
  const f = await fixture(t, true)
  const launched = f.runtime.runClient(f.project, path.join(f.root, 'compare game'))
  const bridge = await observer(t, launched.gameDirectory, 'compare')
  await waitFor(async () => (await f.runtime.runtimeStatus(launched.instanceId, launched.sessionId)).canRunTests, 'test world readiness')

  const compared = await f.runtime.compareCaptures({ baselineDirectory: 'modcrafting-shots/seq-base', candidateDirectory: ' seq-cand ', tolerance: 99 }, launched.instanceId, launched.sessionId)
  assert.equal(compared.ok, true)
  assert.equal(compared.data.verdict, 'PASS')
  const request = bridge.requests.find((row) => row.api === '/v1/capture-compare')
  assert.ok(request)
  assert.deepEqual(request.body, { baselineDirectory: 'modcrafting-shots/seq-base', candidateDirectory: 'seq-cand', tolerance: 64 })
  const defaults = await f.runtime.compareCaptures({ baselineDirectory: 'seq-a', candidateDirectory: 'seq-b' }, launched.instanceId, launched.sessionId)
  assert.equal(defaults.ok, true)
  const defaultRequest = bridge.requests.filter((row) => row.api === '/v1/capture-compare').at(-1)!
  assert.deepEqual(defaultRequest.body, { baselineDirectory: 'seq-a', candidateDirectory: 'seq-b' })
  await assert.rejects(f.runtime.compareCaptures({ baselineDirectory: '', candidateDirectory: 'seq-cand' }, launched.instanceId, launched.sessionId), (error: unknown) => error instanceof CoreError && error.code === 'INVALID_ARGUMENT')
  f.runtime.stopClient(launched.instanceId, launched.sessionId)
  await finished(f.runtime, launched.jobId, launched.sessionId)
})
test('A queued game test keeps its session-owned instance while another project runs in another session', async (t) => {
  const f = await fixture(t, true)
  const a = f.runtime.runClient(f.project, path.join(f.root, 'game A')); const observerA = await observer(t, a.gameDirectory, 'a')
  const testJob = f.runtime.startTest(spec)
  const otherProject = path.join(f.root, 'project B'); await mkdir(otherProject); await writeFabricProject(otherProject, '1.21.4')
  const otherSession = f.runtime.createSession({ name: '另一任务', projectPath: otherProject })
  const b = f.runtime.runClient(otherProject, undefined, otherSession.sessionId); const observerB = await observer(t, b.gameDirectory, 'b')
  assert.notEqual(a.instanceId, b.instanceId)
  const result = await finished(f.runtime, testJob.jobId)
  assert.equal(result.status, 'completed'); assert.equal(result.result?.verdict, 'PASS')
  assert.equal(observerA.requests.filter((row) => row.api === '/v2/command').length, 2)
  assert.equal(observerB.requests.filter((row) => ['/v2/command', '/v2/snapshot'].includes(row.api)).length, 0, 'the queued test must not drive the other session bridge')
  const saved = JSON.parse(await readFile(String(result.result?.reportPath), 'utf8'))
  assert.equal(saved.instanceId, a.instanceId); assert.equal(saved.gameDirectory, a.gameDirectory)
  assert.equal(JSON.stringify(saved).includes('fixture-private-token'), false)
  assert.ok(f.calls.filter((call) => call.task === 'runClient').every((call) => call.args[0].includes('--gameDir')))
})
test('Runtime readiness, controlled input and screenshot share state without exposing discovery secrets', async (t) => {
  const f = await fixture(t, true); const a = f.runtime.runClient(f.project, path.join(f.root, 'game'))
  assert.throws(() => f.runtime.runClient(f.project, a.gameDirectory), (error) => error instanceof CoreError && error.code === 'SESSION_GAME_BUSY')
  assert.equal((await f.runtime.runtimeStatus(a.instanceId)).bridgeReady, false)
  const bridge = await observer(t, a.gameDirectory, 'ready')
  const state = await f.runtime.runtimeStatus(a.instanceId)
  assert.equal(state.bridgeReady, true); assert.equal(state.canRunTests, true); assert.equal(state.instanceId, a.instanceId)
  assert.equal(JSON.stringify(state).includes('fixture-private-token'), false)
  await f.runtime.input('press_key', { action: 'unsafe-override' }, a.instanceId)
  assert.equal(bridge.requests.at(-1)?.body.action, 'press_key')
  assert.equal((await f.runtime.screenshot(a.instanceId)).data.path, path.join(a.gameDirectory, 'fixture-shot.png'))
  f.runtime.stopClient(a.instanceId)
  await finished(f.runtime, a.jobId)
  assert.throws(() => f.runtime.runClient(f.project, a.gameDirectory), (error) => error instanceof CoreError && error.code === 'INSTANCE_CONFLICT')
  assert.equal((await f.runtime.runtimeStatus(a.instanceId)).bridgeReady, false)
  await assert.rejects(f.runtime.command('fixture', a.instanceId), (error) => error instanceof CoreError && error.code === 'OBSERVER_UNAVAILABLE')
})
test('Headless tests use runGameTest without launching a client and keep the headless acceptance marker', async (t) => {
  const f = await fixture(t)
  await writeFile(path.join(f.project, 'build.gradle'), "plugins { id 'fabric-loom' version '1.17.12' }\n")
  const session = f.runtime.createSession({ name: 'headless task', projectPath: f.project })
  const started = f.runtime.startTest(spec, undefined, session.sessionId, { mode: 'headless' })
  assert.equal(started.mode, 'headless')
  assert.equal(f.calls.filter((call) => call.task === 'runClient').length, 0)
  assert.ok(f.calls.some((call) => call.task === 'runGameTest'))
  const result = await finished(f.runtime, started.jobId, session.sessionId)
  assert.equal(result.status, 'completed')
  assert.equal(result.result?.mode, 'headless')
  // The fixture Gradle command writes no harness report, so the honest result
  // is INCONCLUSIVE, never a fabricated PASS.
  assert.equal(result.result?.verdict, 'INCONCLUSIVE')
  assert.equal(result.result?.code, 'ENVIRONMENT_UNAVAILABLE')
  assert.ok(existsSync(path.join(f.project, 'src/gametest/java/com/modcrafting/gametest/ModCraftingGameTest.java')))
  assert.ok(existsSync(path.join(f.project, 'build/modcrafting/headless/plan.json')))
  const report = JSON.parse(await readFile(String(result.result?.reportPath), 'utf8'))
  assert.equal(report.acceptance.execution, 'headless')
  assert.equal(report.projectPath, f.project)
})
test('Headless mode rejects client-only specs before scheduling Gradle or starting a client', async (t) => {
  const f = await fixture(t)
  await writeFile(path.join(f.project, 'build.gradle'), "plugins { id 'fabric-loom' version '1.17.12' }\n")
  const session = f.runtime.createSession({ name: 'ineligible headless', projectPath: f.project })
  assert.throws(() => f.runtime.startTest({ ...spec, actions: [{ type: 'input', action: 'use' }] }, undefined, session.sessionId, { mode: 'headless' }), (error: unknown) => error instanceof CoreError && error.code === 'CAPABILITY_UNAVAILABLE' && /客户端输入/.test(error.message))
  assert.throws(() => f.runtime.startTestBatch([spec, { ...spec, id: 'client-only', actions: [{ type: 'input', action: 'use' }] }], undefined, session.sessionId, { mode: 'headless' }), (error: unknown) => error instanceof CoreError && error.code === 'CAPABILITY_UNAVAILABLE' && /client-only/.test(error.message))
  assert.equal(f.calls.length, 0)
})
test('Headless batch runs every spec in one runGameTest invocation', async (t) => {
  const f = await fixture(t)
  await writeFile(path.join(f.project, 'build.gradle'), "plugins { id 'fabric-loom' version '1.17.12' }\n")
  const session = f.runtime.createSession({ name: 'headless batch', projectPath: f.project })
  const second: GameTestSpec = { ...spec, id: 'runtime-fixture-2' }
  const started = f.runtime.startTestBatch([spec, second], undefined, session.sessionId, { mode: 'headless' })
  assert.equal(started.mode, 'headless')
  assert.equal(started.count, 2)
  assert.equal(f.calls.filter((call) => call.task === 'runGameTest').length, 1)
  const result = await finished(f.runtime, started.jobId, session.sessionId)
  assert.equal(result.status, 'completed')
  assert.equal(result.result?.mode, 'headless')
  // The fixture Gradle command writes no report: every spec must stay INCONCLUSIVE.
  assert.equal(result.result?.verdict, 'INCONCLUSIVE')
  assert.equal((result.result?.results as unknown[]).length, 2)
  const plan = JSON.parse(await readFile(path.join(f.project, 'build/modcrafting/headless/plan.json'), 'utf8'))
  assert.deepEqual(plan.tests.map((row: { id: string }) => row.id), ['runtime-fixture', 'runtime-fixture-2'])
  const report = JSON.parse(await readFile(String(result.result?.reportPath), 'utf8'))
  assert.equal(report.results.length, 2)
  assert.equal(report.results[1].spec.id, 'runtime-fixture-2')
  assert.equal(report.results[0].acceptance.execution, 'headless')
})
test('Live batch runs specs back-to-back in the same test world', async (t) => {
  const f = await fixture(t, true)
  const launched = f.runtime.runClient(f.project, path.join(f.root, 'batch game'))
  const bridge = await observer(t, launched.gameDirectory, 'batch')
  await waitFor(async () => (await f.runtime.runtimeStatus(launched.instanceId, launched.sessionId)).canRunTests, 'test world readiness')
  const second: GameTestSpec = { ...spec, id: 'runtime-fixture-2' }
  const started = f.runtime.startTestBatch([spec, second], launched.instanceId, launched.sessionId)
  assert.equal(started.mode, 'live')
  const result = await finished(f.runtime, started.jobId, launched.sessionId)
  assert.equal(result.status, 'completed')
  assert.equal(result.result?.verdict, 'PASS')
  assert.equal(result.result?.passed, 2)
  assert.deepEqual((result.result?.results as Array<{ scenarioId: string }>).map((row) => row.scenarioId), ['runtime-fixture', 'runtime-fixture-2'])
  assert.equal(bridge.requests.filter((row) => row.api === '/v2/command').length, 4)
  const report = JSON.parse(await readFile(String(result.result?.reportPath), 'utf8'))
  assert.equal(report.results.length, 2)
  assert.equal(report.results[1].spec.id, 'runtime-fixture-2')
  assert.equal(report.results[0].acceptance.execution, 'live')
  f.runtime.stopClient(launched.instanceId, launched.sessionId)
  await finished(f.runtime, launched.jobId, launched.sessionId)
})
test('Invalid scenarios fail before scheduling jobs or selecting a game instance', async (t) => {
  const f = await fixture(t)
  assert.throws(() => f.runtime.startTest({ ...spec, assertions: [] }), (error) => error instanceof CoreError && error.code === 'INVALID_SPEC')
  assert.throws(() => f.runtime.startTest(spec), (error) => error instanceof CoreError && error.code === 'INSTANCE_UNAVAILABLE')
  assert.throws(() => f.runtime.startTestBatch([], undefined, undefined, { mode: 'live' }), (error) => error instanceof CoreError && error.code === 'INVALID_SPEC')
  assert.throws(() => f.runtime.startTestBatch(Array.from({ length: 21 }, (_, index) => ({ ...spec, id: `batch-${index}` })), undefined, undefined, { mode: 'live' }), (error) => error instanceof CoreError && error.code === 'INVALID_SPEC')
  assert.equal(f.calls.length, 0)
})
test('Client exit failure and explicit cancellation have distinct terminal results', async (t) => {
  const broken = await fixture(t, true, 7)
  const client = broken.runtime.runClient(broken.project)
  const failed = await finished(broken.runtime, client.jobId)
  assert.equal(failed.status, 'failed'); assert.equal(failed.code, 'CLIENT_FAILED')
  const running = await fixture(t, true)
  const stopped = running.runtime.runClient(running.project)
  running.runtime.stopClient(stopped.instanceId)
  const limit = Date.now() + 5000; let state = running.runtime.jobStatus(stopped.jobId)
  while ('status' in state && !state.result && Date.now() < limit) { await new Promise((resolve) => setTimeout(resolve, 10)); state = running.runtime.jobStatus(stopped.jobId) }
  assert.ok('status' in state); assert.equal(state.status, 'stopped'); assert.equal(state.result?.code, 'CANCELLED')
})
test('Session events are capped, source-tagged, and mapped back from paths', async (t) => {
  const f = await fixture(t)
  const session = f.runtime.createSession({ name: 'event feed', projectPath: f.project })
  assert.deepEqual(f.runtime.events(session.sessionId), [])

  for (let index = 0; index < 105; index++) {
    f.runtime.recordEvent(session.sessionId, {
      source: index % 2 === 0 ? 'agent' : 'browser',
      kind: 'fixture',
      summary: `event ${index}`
    })
  }
  const events = f.runtime.events(session.sessionId)
  assert.equal(events.length, 100)
  assert.equal(events[0].summary, 'event 5')
  assert.equal(events.at(-1)!.summary, 'event 104')
  events[0].summary = 'mutated by caller'
  assert.equal(f.runtime.events(session.sessionId)[0].summary, 'event 5', 'callers get copies, not the stored list')
  assert.equal(f.runtime.state(session.sessionId).events?.length, 100, 'state carries the same feed')

  const pack = path.join(f.root, 'pack workspace'); await mkdir(pack)
  const packSession = f.runtime.createSession({ name: 'pack events', workspacePath: pack })
  assert.equal(f.runtime.sessionIdForPath(f.project), session.sessionId)
  assert.equal(f.runtime.sessionIdForPath(path.join(pack, 'members', 'example')), packSession.sessionId, 'a member path resolves to its pack session')
  assert.equal(f.runtime.sessionIdForPath(path.join(f.root, 'unrelated')), undefined)
})

test('A pack root binds the session as a modpack, including a pack created after the session', async (t) => {
  const f = await fixture(t)
  const packRoot = path.join(f.root, 'visibility-pack'); await mkdir(packRoot)
  createPack(packRoot, { name: 'Visibility Pack', targetId: 'fabric@1.21.4' })
  const created = f.runtime.createSession({ name: 'pack task', projectPath: packRoot })
  assert.equal(created.workspaceKind, 'modpack')
  assert.equal(created.workspacePath, packRoot)

  // The workbench may already be open on a folder that only becomes a pack
  // later. The next session update (the same path /api/state polls) must correct
  // the kind so the modpack panels appear without recreating the session.
  const earlyRoot = path.join(f.root, 'early-pack'); await mkdir(earlyRoot)
  const early = f.runtime.createSession({ name: 'early task', projectPath: earlyRoot })
  assert.equal(early.workspaceKind, 'mod')
  createPack(earlyRoot, { name: 'Early Pack', targetId: 'fabric@1.21.4' })
  assert.equal(f.runtime.updateSession(early.sessionId, { phase: '准备开始' }).workspaceKind, 'modpack')
})
test('A malformed pack.json still selects the modpack scope so the Pack panel can show the error', async (t) => {
  const f = await fixture(t)
  const packRoot = path.join(f.root, 'broken-pack'); await mkdir(packRoot)
  await writeFile(path.join(packRoot, 'pack.json'), '{"formatVersion":1}\n')
  const session = f.runtime.createSession({ name: 'broken pack', projectPath: packRoot })
  assert.equal(session.workspaceKind, 'modpack')
})
test('Opening a member project keeps the session on its pack and selects that member', async (t) => {
  const f = await fixture(t)
  const packRoot = path.join(f.root, 'member-pack'); await mkdir(packRoot)
  createPack(packRoot, { name: 'Member Pack', targetId: 'fabric@1.21.4' })
  const memberRoot = path.join(packRoot, 'bridge'); await mkdir(memberRoot)
  writeWorkspace({
    ...emptyWorkspaceDocument({
      kind: 'modpack',
      name: 'Member Pack',
      targetId: 'fabric@1.21.4',
      members: [{ memberId: 'bridge', path: 'bridge', role: 'bridge' }]
    }),
    workspacePath: packRoot
  })

  const session = f.runtime.createSession({ name: 'pack task', workspacePath: packRoot })
  assert.equal(session.workspaceKind, 'modpack')
  const opened = f.runtime.updateSession(session.sessionId, { projectPath: memberRoot })
  assert.equal(opened.workspaceKind, 'modpack')
  assert.equal(opened.projectPath, memberRoot)
  assert.equal(opened.activeMemberId, 'bridge')

  // Reading the member profile is a normal workbench path and must not downgrade
  // the pack session back to a single-mod workspace.
  f.runtime.getTestProfile(session.sessionId, memberRoot)
  assert.equal(f.runtime.readSession(session.sessionId).workspaceKind, 'modpack')
})
test('Selecting a pack member moves projectPath and keeps the pack workspace', async (t) => {
  const f = await fixture(t)
  const packRoot = path.join(f.root, 'switch-pack'); await mkdir(packRoot)
  createPack(packRoot, { name: 'Switch Pack', targetId: 'fabric@1.21.4' })
  for (const memberId of ['main', 'bridge', 'baseline']) await mkdir(path.join(packRoot, memberId))
  writeWorkspace({
    ...emptyWorkspaceDocument({
      kind: 'modpack',
      name: 'Switch Pack',
      targetId: 'fabric@1.21.4',
      members: [
        { memberId: 'main', path: 'main', role: 'owned' },
        { memberId: 'bridge', path: 'bridge', role: 'bridge' },
        { memberId: 'baseline', path: 'baseline', role: 'baseline' }
      ]
    }),
    workspacePath: packRoot
  })

  const session = f.runtime.createSession({ name: 'switch task', workspacePath: packRoot })
  assert.deepEqual(f.runtime.workspaceMembers(session.sessionId).map((member) => [member.memberId, member.role]), [
    ['main', 'owned'], ['bridge', 'bridge'], ['baseline', 'baseline']
  ])
  assert.equal(f.runtime.workspaceMembers(session.sessionId)[1].path, path.join(packRoot, 'bridge'))
  assert.deepEqual(f.runtime.state(session.sessionId).workspaceMembers?.map((member) => member.memberId), ['main', 'bridge', 'baseline'])

  const switched = f.runtime.selectMember(session.sessionId, 'bridge')
  assert.equal(switched.workspaceKind, 'modpack')
  assert.equal(switched.workspacePath, packRoot)
  assert.equal(switched.activeMemberId, 'bridge')
  assert.equal(switched.projectPath, path.join(packRoot, 'bridge'))

  // The Agent half of the same operation: a session update with activeMemberId.
  const viaUpdate = f.runtime.updateSession(session.sessionId, { activeMemberId: 'baseline' })
  assert.equal(viaUpdate.workspaceKind, 'modpack')
  assert.equal(viaUpdate.workspacePath, packRoot)
  assert.equal(viaUpdate.activeMemberId, 'baseline')
  assert.equal(viaUpdate.projectPath, path.join(packRoot, 'baseline'))

  assert.throws(() => f.runtime.selectMember(session.sessionId, 'missing'), (cause: unknown) => cause instanceof CoreError && cause.code === 'MEMBER_NOT_FOUND')
  assert.throws(() => f.runtime.updateSession(session.sessionId, { activeMemberId: 'missing' }), (cause: unknown) => (cause as { code?: string }).code === 'MEMBER_NOT_FOUND')

  const mod = f.runtime.createSession({ name: 'single mod', projectPath: f.project })
  assert.deepEqual(f.runtime.workspaceMembers(mod.sessionId), [], 'a single mod has no member list')
  assert.throws(() => f.runtime.selectMember(mod.sessionId, 'main'), (cause: unknown) => cause instanceof CoreError && cause.code === 'WORKSPACE_NOT_MODPACK')
})
test('A legacy pack without workspace.json still keeps pack panels when a member path is opened', async (t) => {
  const f = await fixture(t)
  const packRoot = path.join(f.root, 'legacy-pack'); await mkdir(packRoot)
  createPack(packRoot, { name: 'Legacy Pack', targetId: 'fabric@1.21.4' })
  const memberRoot = path.join(packRoot, 'bridge'); await mkdir(memberRoot)
  const session = f.runtime.createSession({ name: 'legacy task', projectPath: packRoot })
  assert.equal(session.workspaceKind, 'modpack')
  const opened = f.runtime.updateSession(session.sessionId, { projectPath: memberRoot })
  assert.equal(opened.workspaceKind, 'modpack')
  assert.equal(opened.workspacePath, packRoot)
  assert.equal(opened.projectPath, memberRoot)
})
test('AI control activates before world preparation and manual takeover refuses AI writes', async (t) => {
  const f = await fixture(t, true)
  const launched = f.runtime.runClient(f.project, path.join(f.root, 'control game'))
  const bridge = await observer(t, launched.gameDirectory, 'control')
  await waitFor(async () => (await f.runtime.runtimeStatus(launched.instanceId, launched.sessionId)).control.mode === 'ai', 'AI control activation')
  // The guard is activated before preparation starts, so observing mode 'ai'
  // does not by itself mean the preparation POST has been sent yet.
  await waitFor(async () => bridge.requests.some((row) => row.api === '/v2/test-preparation' && row.body.sessionId), 'test-world preparation')
  const activation = bridge.requests.findIndex((row) => row.api === '/v1/input-guard' && row.body.mode === 'ai')
  const preparation = bridge.requests.findIndex((row) => row.api === '/v2/test-preparation' && row.body.sessionId)
  assert.ok(activation >= 0, 'the guard is activated after the V2 handshake')
  assert.ok(preparation > activation, 'activation happens before test-world preparation')

  const taken = await f.runtime.control('take', launched.instanceId, launched.sessionId)
  assert.equal(taken.ok, true)
  assert.equal((taken.control as { mode: string }).mode, 'manual')
  await assert.rejects(f.runtime.input('press_key', { key: 'f' }, launched.instanceId, launched.sessionId), (error: unknown) => error instanceof CoreError && error.code === 'MANUAL_TAKEOVER_ACTIVE')
  await assert.rejects(f.runtime.command('say fixture', launched.instanceId, launched.sessionId), (error: unknown) => error instanceof CoreError && error.code === 'MANUAL_TAKEOVER_ACTIVE')
  assert.equal(bridge.requests.filter((row) => row.api === '/v1/input' || row.api === '/v2/command').length, 0, 'no AI write reaches the game during manual control')

  const released = await f.runtime.control('release', launched.instanceId, launched.sessionId)
  assert.equal(released.ok, true)
  assert.equal((released.control as { mode: string }).mode, 'ai')
  assert.equal((await f.runtime.input('press_key', { key: 'f' }, launched.instanceId, launched.sessionId)).ok, true)
  f.runtime.stopClient(launched.instanceId, launched.sessionId)
  await finished(f.runtime, launched.jobId, launched.sessionId)
})
test('An off guard is re-activated before AI writes, including GUI actions', async (t) => {
  const f = await fixture(t, true)
  const launched = f.runtime.runClient(f.project, path.join(f.root, 'off guard game'))
  const bridge = await observer(t, launched.gameDirectory, 'offguard')
  await waitFor(async () => (await f.runtime.runtimeStatus(launched.instanceId, launched.sessionId)).control.mode === 'ai', 'AI control activation')
  await waitFor(async () => bridge.requests.some((row) => row.api === '/v2/test-preparation' && row.body.sessionId), 'test-world preparation')

  // The reported failure: the guard is off while the AI is still driving, so
  // opening the inventory / a container or pressing ESC would reach the game
  // with no banner and with the player's input still active. Every AI write
  // path must switch the guard back to ai before the write is sent.
  const guiActions: Array<[string, Record<string, unknown> | undefined]> = [
    ['inventory', undefined],
    ['click_widget', { index: 0 }],
    ['key_press', { key: 'escape' }],
    ['click_slot', { slot: 0 }]
  ]
  for (const [action, args] of guiActions) {
    bridge.guard.mode = 'off'
    bridge.requests.length = 0
    const result = await f.runtime.input(action, args, launched.instanceId, launched.sessionId)
    assert.equal(result.ok, true, `${action} is accepted once the guard is active`)
    const activation = bridge.requests.findIndex((row) => row.api === '/v1/input-guard' && row.body.mode === 'ai')
    const write = bridge.requests.findIndex((row) => row.api === '/v1/input')
    assert.ok(activation >= 0, `${action}: the guard is activated instead of writing unprotected`)
    assert.ok(write > activation, `${action}: activation is sent before the AI write`)
    assert.equal(bridge.guard.mode, 'ai')
    assert.equal((await f.runtime.control('status', launched.instanceId, launched.sessionId)).control.mode, 'ai')
  }

  // World commands use the same protection.
  bridge.guard.mode = 'off'
  bridge.requests.length = 0
  assert.equal((await f.runtime.command('say guarded', launched.instanceId, launched.sessionId)).ok, true)
  assert.ok(bridge.requests.findIndex((row) => row.api === '/v1/input-guard' && row.body.mode === 'ai') < bridge.requests.findIndex((row) => row.api === '/v2/command'), 'activation is sent before the AI command')

  // Starting a long job re-activates an off guard during its preflight too.
  bridge.guard.mode = 'off'
  await f.runtime.assertNoManualTakeover(launched.instanceId, launched.sessionId)
  assert.equal(bridge.guard.mode, 'ai')

  // If activation is impossible, the write is refused instead of running
  // unprotected: no AI input reaches the game.
  bridge.guard.mode = 'off'
  bridge.guard.refuseActivation = true
  bridge.requests.length = 0
  await assert.rejects(f.runtime.input('inventory', undefined, launched.instanceId, launched.sessionId), (error: unknown) => error instanceof CoreError && error.code === 'AI_CONTROL_UNAVAILABLE')
  assert.equal(bridge.requests.some((row) => row.api === '/v1/input'), false, 'no AI write reaches the game without AI control')
  assert.equal(bridge.requests.filter((row) => row.api === '/v1/input-guard' && row.body.mode === 'ai').length >= 1, true, 'activation was attempted')
  bridge.guard.refuseActivation = false

  f.runtime.stopClient(launched.instanceId, launched.sessionId)
  await finished(f.runtime, launched.jobId, launched.sessionId)
})
test('An off guard during a live test is re-activated before the next action', async (t) => {
  const f = await fixture(t, true)
  const launched = f.runtime.runClient(f.project, path.join(f.root, 'off guard test game'))
  const bridge = await observer(t, launched.gameDirectory, 'offguardtest')
  await waitFor(async () => (await f.runtime.runtimeStatus(launched.instanceId, launched.sessionId)).control.mode === 'ai', 'AI control activation')
  await waitFor(async () => bridge.requests.some((row) => row.api === '/v2/test-preparation' && row.body.sessionId), 'test-world preparation')
  const offSpec: GameTestSpec = { version: 2, id: 'off-guard-fixture', featureType: 'player_interaction', subject: {}, setup: [], actions: [{ type: 'wait', ms: 20 }, { type: 'command', command: 'fixture-action' }], assertions: [{ type: 'inventory_contains', itemId: 'minecraft:stone' }], cleanup: [] }
  bridge.guard.mode = 'off'
  const job = f.runtime.startTest(offSpec, launched.instanceId, launched.sessionId)
  const result = await finished(f.runtime, job.jobId, launched.sessionId)
  assert.equal(result.status, 'completed')
  assert.equal(result.result?.verdict, 'PASS')
  assert.equal(bridge.guard.mode, 'ai', 'the live test moved the guard back to ai before its actions')
  f.runtime.stopClient(launched.instanceId, launched.sessionId)
  await finished(f.runtime, launched.jobId, launched.sessionId)
})
test('A game test pauses during manual takeover, resumes after release, and annotates the report', async (t) => {
  const f = await fixture(t, true)
  const launched = f.runtime.runClient(f.project, path.join(f.root, 'pause game'))
  const bridge = await observer(t, launched.gameDirectory, 'pause')
  await waitFor(async () => (await f.runtime.runtimeStatus(launched.instanceId, launched.sessionId)).control.mode === 'ai', 'AI control activation')
  const pauseSpec: GameTestSpec = { version: 2, id: 'pause-fixture', featureType: 'player_interaction', subject: {}, setup: [], actions: [{ type: 'wait', ms: 20 }], assertions: [{ type: 'inventory_contains', itemId: 'minecraft:stone' }], cleanup: [] }
  const job = f.runtime.startTest(pauseSpec, launched.instanceId, launched.sessionId)
  bridge.guard.mode = 'manual'
  await waitFor(async () => Boolean((await f.runtime.runtimeStatus(launched.instanceId, launched.sessionId)).control.pausedTest), 'paused test state')
  bridge.guard.mode = 'ai'
  const result = await finished(f.runtime, job.jobId, launched.sessionId)
  assert.equal(result.status, 'completed')
  assert.equal(result.result?.verdict, 'PASS')
  const pause = result.result?.manualTakeover as { pauses: number; pausedMs: number; timedOut: boolean }
  assert.ok(pause && pause.pauses >= 1)
  assert.ok(pause.pausedMs > 0)
  assert.equal(pause.timedOut, false)
  f.runtime.stopClient(launched.instanceId, launched.sessionId)
  await finished(f.runtime, launched.jobId, launched.sessionId)
})
test('Manual takeover beyond the pause limit ends the test without cleanup', async (t) => {
  const f = await fixture(t, true, undefined, { manualTakeoverLimitMs: 100 })
  const launched = f.runtime.runClient(f.project, path.join(f.root, 'timeout game'))
  const bridge = await observer(t, launched.gameDirectory, 'timeout')
  await waitFor(async () => (await f.runtime.runtimeStatus(launched.instanceId, launched.sessionId)).control.mode === 'ai', 'AI control activation')
  const timeoutSpec: GameTestSpec = { version: 2, id: 'timeout-fixture', featureType: 'player_interaction', subject: {}, setup: [], actions: [{ type: 'command', command: 'fixture-action' }], assertions: [{ type: 'inventory_contains', itemId: 'minecraft:stone' }], cleanup: [{ type: 'command', command: 'fixture-cleanup' }] }
  const job = f.runtime.startTest(timeoutSpec, launched.instanceId, launched.sessionId)
  bridge.guard.mode = 'manual'
  const result = await finished(f.runtime, job.jobId, launched.sessionId)
  const report = result.result as Record<string, unknown>
  assert.equal(report.code, 'MANUAL_TAKEOVER_TIMEOUT')
  assert.equal(report.verdict, 'INCONCLUSIVE')
  const cleanup = report.cleanup as { attempted: boolean; reason: string }
  assert.equal(cleanup.attempted, false)
  assert.match(cleanup.reason, /pause limit/)
  assert.equal((report.manualTakeover as { timedOut: boolean }).timedOut, true)
  assert.equal(bridge.requests.filter((row) => row.api === '/v2/command').length, 0, 'no action or cleanup command reaches the game')
  f.runtime.stopClient(launched.instanceId, launched.sessionId)
  await finished(f.runtime, launched.jobId, launched.sessionId)
})
