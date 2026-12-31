import assert from 'node:assert/strict'
import test from 'node:test'
import { spawn } from 'node:child_process'
import { createServer, request as httpRequest } from 'node:http'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fixtureObserver } from './fixtures/observer.ts'
import { FabricRuntime, createRuntimePaths, createPack, emptyWorkspaceDocument, writeWorkspace, encodePng, buildWorkspace, buildSpecSchema, FABRIC_TARGET, GAME_TEST_WORLD, DEFAULT_TEST_PROFILE, validateGameTestSpec, type GameTestSpec, type JobSnapshot } from '../../packages/modcrafting-core/src/index.ts'
import { startBrowserView } from '../../plugins/modcrafting-fabric/src/browser-server.ts'
import { shouldIgnore } from '../../plugins/modcrafting-fabric/src/project-watcher.ts'

const assets = { html: '<!doctype html><title>fixture view</title>', js: '/* fixture */', css: 'body{color:white}' }
async function fixture(t: { after: (work: () => Promise<void>) => void }) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'modcrafting-view-'))
  const project = path.join(root, 'project'); await mkdir(project)
  await mkdir(path.join(project, 'src', 'main', 'resources'), { recursive: true })
  await writeFile(path.join(project, 'gradlew.bat'), '@echo off\r\n')
  await writeFile(path.join(project, 'gradle.properties'), 'minecraft_version=1.21.4\n')
  await writeFile(path.join(project, 'src', 'main', 'resources', 'fabric.mod.json'), JSON.stringify({ schemaVersion: 1, id: 'view_fixture', version: '1.0.0' }))
  const children: Promise<void>[] = []
  const runtime = new FabricRuntime({ paths: createRuntimePaths(path.join(root, 'data')), version: 'browser-fixture', observer: fixtureObserver, toolchain: {
    status: async () => ({ ok: true, platform: process.platform, node: process.version, java: { ok: true }, gradleWrapper: true, target: FABRIC_TARGET, remediation: [] }),
    startGradle: async (_, task, events) => {
      const child = spawn(process.execPath, ['-e', task === 'runClient' ? 'setInterval(()=>{},1000)' : "console.log('VIEW_FIXTURE_BUILD');setTimeout(()=>process.exit(0),300)"], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      child.stdout.on('data', (part) => events?.onLog?.('fixture', String(part)))
      children.push(new Promise((resolve) => child.once('close', () => resolve())))
      return child
    }
  } })
  const sessionId = runtime.createSession({ name: 'browser fixture', projectPath: project }).sessionId
  const view = await startBrowserView(runtime, assets)
  t.after(async () => { runtime.close(); await Promise.all(children); await view.close() })
  const url = new URL(view.url), token = new URLSearchParams(url.hash.slice(1)).get('token')!
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-modcrafting-session': sessionId, 'x-modcrafting-backend': runtime.backendId }
  const call = async (body: unknown) => (await fetch(url.origin + '/api/action', { method: 'POST', headers, body: JSON.stringify(body) })).json()
  const state = async () => (await fetch(url.origin + '/api/state', { headers })).json()
  return { root, project, runtime, sessionId, url, headers, view, call, state }
}
async function settled(runtime: FabricRuntime, id: string, sessionId: string): Promise<JobSnapshot> {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) { const job = runtime.jobStatus(id, sessionId); assert.ok('status' in job); if (job.result || job.error) return job; await new Promise((resolve) => setTimeout(resolve, 15)) }
  throw Error('Fixture job did not settle')
}
test('Browser view uses loopback, authenticates APIs and rejects cross-site/rebinding requests', async (t) => {
  const f = await fixture(t)
  const page = await fetch(f.url.origin)
  assert.equal(page.status, 200); assert.match(page.headers.get('content-security-policy')!, /frame-ancestors 'none'/)
  assert.equal(page.headers.get('cache-control'), 'no-store')
  assert.equal((await fetch(f.url.origin + '/api/state')).status, 401)
  assert.equal((await fetch(f.url.origin + '/api/state', { headers: { ...f.headers, origin: 'https://outside.example' } })).status, 403)
  assert.equal((await fetch(f.url.origin + '/api/state', { headers: { ...f.headers, 'sec-fetch-site': 'cross-site' } })).status, 403)
  const rebinding = await new Promise<number>((resolve, reject) => { const request = httpRequest(f.url.origin + '/api/state', { headers: { ...f.headers, host: 'outside.example' } }, (reply) => { reply.resume(); resolve(reply.statusCode!) }); request.once('error', reject); request.end() })
  assert.equal(rebinding, 403)
  assert.equal((await fetch(f.url.origin + '/api/action', { method: 'POST', headers: f.headers, body: '{' })).status, 400)
  assert.equal((await fetch(f.url.origin + '/api/action', { method: 'POST', headers: f.headers, body: 'x'.repeat(4 * 1024 * 1024 + 1) })).status, 413)
  assert.equal((await f.call({ operation: 'command', command: 'unsafe' })).code, 'INVALID_ARGUMENT')
  assert.equal((await f.call({ operation: 'build', projectPath: f.project, task: 'build & anything' })).code, 'INVALID_ARGUMENT')
  assert.equal((await f.call({ operation: 'project', projectPath: path.join(f.root, 'missing') })).code, 'PROJECT_UNAVAILABLE')
  assert.equal((await f.state()).jobs.length, 0)
})
test('Browser state carries workspace fingerprints so panels can refresh after an Agent write', async (t) => {
  const f = await fixture(t)
  const before = await f.state()
  assert.match(before.revisions.project, /^[0-9a-f]{64}$/)
  assert.match(before.revisions.pack, /^[0-9a-f]{64}$/)
  assert.match(before.revisions.quest, /^[0-9a-f]{64}$/)
  assert.match(before.revisions.workspace, /^[0-9a-f]{64}$/)
  await mkdir(path.join(f.project, 'src/main/resources'), { recursive: true })
  await writeFile(path.join(f.project, 'src/main/resources/agent-write.txt'), 'Agent wrote this file')
  const after = await f.state()
  assert.notEqual(after.revisions.project, before.revisions.project)
  assert.equal(after.revisions.quest, before.revisions.quest)
  assert.equal(after.revisions.workspace, before.revisions.workspace)
})

test('Browser and Agent writes share one collaboration feed; reads stay silent', async (t) => {
  const f = await fixture(t)
  assert.deepEqual((await f.state()).events, [])
  f.runtime.recordEvent(f.sessionId, { source: 'agent', kind: 'fabric_content_workspace', operation: 'save', summary: 'Agent 保存了内容' })
  const saved = await f.call({ operation: 'profile_write', profile: structuredClone(DEFAULT_TEST_PROFILE), saveAsProjectDefault: false })
  assert.equal(saved.ok, true)
  const events = (await f.state()).events
  assert.equal(events.length, 2)
  assert.deepEqual(events.map((event: { source: string }) => event.source), ['agent', 'browser'])
  assert.match(events[1].summary, /游戏设置/)
  await f.call({ operation: 'profile_read' })
  await f.call({ operation: 'environment' })
  assert.equal((await f.state()).events.length, 2, 'reads do not create collaboration events')
})

test('Browser lists pack members and switches the active one without leaving the pack', async (t) => {
  const f = await fixture(t)
  const packRoot = path.join(f.root, 'browser-pack'); await mkdir(packRoot)
  createPack(packRoot, { name: 'Browser Pack', targetId: 'fabric@1.21.4' })
  for (const memberId of ['main', 'bridge']) await mkdir(path.join(packRoot, memberId))
  writeWorkspace({
    ...emptyWorkspaceDocument({
      kind: 'modpack',
      name: 'Browser Pack',
      targetId: 'fabric@1.21.4',
      members: [
        { memberId: 'main', path: 'main', role: 'owned' },
        { memberId: 'bridge', path: 'bridge', role: 'bridge' }
      ]
    }),
    workspacePath: packRoot
  })
  const packSession = f.runtime.createSession({ name: 'browser pack', workspacePath: packRoot })
  const headers = { ...f.headers, 'x-modcrafting-session': packSession.sessionId }
  const state = async () => (await fetch(f.url.origin + '/api/state', { headers })).json()
  const call = async (body: unknown) => (await fetch(f.url.origin + '/api/action', { method: 'POST', headers, body: JSON.stringify(body) })).json()

  const before = await state()
  assert.deepEqual(before.workspaceMembers.map((member: { memberId: string }) => member.memberId), ['main', 'bridge'])
  assert.equal(before.workspaceMembers[1].path, path.join(packRoot, 'bridge'))
  assert.deepEqual(before.events, [])

  const switched = await call({ operation: 'select_member', memberId: 'bridge' })
  assert.equal(switched.ok, true)
  assert.equal(switched.session.projectPath, path.join(packRoot, 'bridge'))
  assert.equal(switched.session.workspaceKind, 'modpack')
  assert.equal(switched.session.workspacePath, packRoot)

  const after = await state()
  assert.equal(after.sessions.find((row: { sessionId: string }) => row.sessionId === packSession.sessionId).activeMemberId, 'bridge')
  assert.equal(after.events.length, 1, 'a successful switch is one collaboration event')
  assert.equal(after.events[0].source, 'browser')
  assert.match(after.events[0].summary, /成员工程/)
  assert.match(after.events[0].summary, /bridge/)

  const rejected = await call({ operation: 'select_member', memberId: 'missing' })
  assert.equal(rejected.ok, false)
  assert.equal(rejected.code, 'MEMBER_NOT_FOUND')
  assert.equal((await state()).events.length, 1, 'a rejected switch stays out of the feed')
})

test('Browser and Core share jobs in both directions; closing view leaves a running build intact', async (t) => {
  const f = await fixture(t), first = f.runtime.startBuild(f.project, 'build', f.sessionId)
  assert.equal((await f.state()).jobs[0].id, first.jobId)
  assert.equal((await f.call({ operation: 'stop', jobId: first.jobId })).ok, true)
  assert.equal((await settled(f.runtime, first.jobId, f.sessionId)).status, 'stopped')
  const second = await f.call({ operation: 'build', projectPath: f.project })
  assert.equal(f.runtime.state(f.sessionId).jobs.at(-1)?.id, second.jobId)
  await f.view.close()
  assert.equal((await settled(f.runtime, second.jobId, f.sessionId)).status, 'completed')
  assert.equal((f.runtime.jobStatus(second.jobId, f.sessionId) as JobSnapshot).result?.exitCode, 0)
})
test('Task sessions keep builds and job controls separate even when they share one project', async (t) => {
  const f = await fixture(t)
  const other = f.runtime.createSession({ name: 'second task', projectPath: f.project })
  const first = f.runtime.startBuild(f.project, 'build', f.sessionId)
  const second = f.runtime.startBuild(f.project, 'build', other.sessionId)
  assert.equal((await settled(f.runtime, first.jobId, f.sessionId)).status, 'completed')
  assert.equal((await settled(f.runtime, second.jobId, other.sessionId)).status, 'completed')
  assert.ok(f.runtime.state(f.sessionId).jobs.some((job) => job.id === first.jobId))
  assert.ok(!f.runtime.state(f.sessionId).jobs.some((job) => job.id === second.jobId))
  assert.equal((f.runtime.jobStatus(first.jobId, other.sessionId) as { code: string }).code, 'JOB_NOT_OWNED')
  assert.throws(() => f.runtime.stopJob(first.jobId, other.sessionId), { code: 'JOB_NOT_OWNED' })
  assert.ok(f.runtime.state(other.sessionId).jobs.some((job) => job.id === second.jobId))
  f.runtime.endSession(other.sessionId)
  assert.ok(f.runtime.state(other.sessionId).jobs.some((job) => job.id === second.jobId), 'ended sessions remain readable for history')
  assert.equal((f.runtime.jobStatus(second.jobId, other.sessionId) as JobSnapshot).status, 'completed')
  assert.throws(() => f.runtime.startBuild(f.project, 'build', other.sessionId), { code: 'SESSION_ENDED' })
  const selected = await f.call({ operation: 'select_session', sessionId: other.sessionId })
  assert.equal(selected.readOnly, true)
  const archivedHeaders = { ...f.headers, 'x-modcrafting-session': other.sessionId }
  const archivedState = await (await fetch(f.url.origin + '/api/state', { headers: archivedHeaders })).json()
  assert.ok(archivedState.jobs.some((job: JobSnapshot) => job.id === second.jobId))
})
test('Browser exposes real Core verdicts/reports and bridge images; no arbitrary report/file read', async (t) => {
  const f = await fixture(t)
  await mkdir(path.join(f.runtime.paths.assetsRoot, 'base-mods'), { recursive: true })
  await writeFile(path.join(f.runtime.paths.assetsRoot, 'base-mods/modcrafting-observer.jar'), 'Fixture only')
  const client = f.runtime.runClient(f.project, undefined, f.sessionId)
  const gameDir = client.gameDirectory
  let sequence = 0
  let guardMode: 'off' | 'ai' | 'manual' = 'off'
  let captureBody: Record<string, unknown> | undefined
  const observer = createServer((req, res) => {
    let text = ''
    req.on('data', (part) => { text += String(part) })
    req.on('end', () => {
      res.setHeader('content-type', 'application/json')
      const body = text ? JSON.parse(text) as Record<string, unknown> : {}
      if (req.url === '/v1/input-guard') {
        const next = body.mode
        if (next === 'ai' || next === 'manual' || next === 'off') guardMode = next
        res.end(JSON.stringify({ ok: true, mode: guardMode, active: guardMode !== 'off', locked: guardMode === 'ai', since: Date.now() }))
        return
      }
      if (req.url === '/v1/capture-sequence') {
        captureBody = body
        res.end(JSON.stringify({
          ok: true,
          mode: body.mode ?? 'live',
          directory: path.join(gameDir, 'modcrafting-shots', 'seq-fixture'),
          frameCount: 2,
          frames: [{ index: 0, worldTick: 10 }],
          contactSheetBase64: 'aGVsbG8=',
          ...(body.mode === 'ticks' ? { ticks: { frozen: true, restored: true, startWorldTick: 10, endWorldTick: 12, stepped: 2 } } : {})
        }))
        return
      }
      res.end(JSON.stringify(req.url === '/v2/capabilities' ? { ok: true, protocolVersion: 2 }
        : req.url === '/v2/test-preparation' ? { ok: true, phase: 'test_ready', ready: true, failed: false, screen: { simpleName: 'TitleScreen' } }
        : req.url === '/v1/screenshot' ? { ok: true, base64: 'aGVsbG8=', path: 'do-not-read-this-file' }
        : { ok: true, worldName: GAME_TEST_WORLD, requestId: `fixture_${++sequence}`, observedAt: Date.now(), player: { health: 20 } }))
    })
  })
  await new Promise<void>((resolve) => observer.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise<void>((resolve) => observer.close(() => resolve())))
  await writeFile(path.join(gameDir, 'modcrafting-bridge.json'), JSON.stringify({ port: (observer.address() as { port: number }).port, token: 'fixture-token' }))
  const instanceId = client.instanceId
  assert.equal((await f.call({ operation: 'runtime', instanceId })).bridgeReady, true)
  // Preparation activates AI control; wait for that before exercising takeover.
  let controlMode = ''
  for (let attempt = 0; attempt < 100; attempt++) {
    controlMode = (await f.call({ operation: 'runtime', instanceId })).control?.mode
    if (controlMode === 'ai') break
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.equal(controlMode, 'ai')
  const takeoverSpec: GameTestSpec = { version: 2, id: 'takeover-fixture', featureType: 'player_interaction', subject: {}, setup: [], actions: [{ type: 'wait', ms: 10 }], assertions: [{ type: 'snapshot_value', source: 'player', pointer: '/health', equals: 20 }], cleanup: [] }
  assert.equal((await f.call({ operation: 'takeover', action: 'status', instanceId })).control.mode, 'ai')
  assert.equal((await f.call({ operation: 'takeover', action: 'take', instanceId })).control.mode, 'manual')
  assert.equal((await f.call({ operation: 'test', instanceId, spec: takeoverSpec })).code, 'MANUAL_TAKEOVER_ACTIVE')
  assert.equal((await f.call({ operation: 'takeover', action: 'release', instanceId })).control.mode, 'ai')
  const takeoverEvents = (await f.state()).events.filter((event: { kind: string }) => event.kind === 'takeover')
  assert.deepEqual(takeoverEvents.map((event: { operation: string }) => event.operation), ['take', 'release'], 'status reads stay out of the collaboration feed')
  assert.equal((await f.call({ operation: 'snapshot', instanceId })).data.worldName, GAME_TEST_WORLD)
  assert.equal((await f.call({ operation: 'screenshot', instanceId })).image, 'data:image/png;base64,aGVsbG8=')
  for (let attempt = 0; attempt < 100; attempt++) {
    if ((await f.call({ operation: 'runtime', instanceId })).canRunTests) break
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  const captured = await f.call({ operation: 'capture_sequence', instanceId, mode: 'ticks', frames: 12, preRoll: 1, triggerCommands: ['/summon minecraft:arrow ~ ~2 ~'], tickRate: 5, hideObserverHud: true, label: 'view' })
  assert.equal(captured.ok, true)
  assert.equal(captured.mode, 'ticks')
  assert.equal(captured.contactSheetImage, 'data:image/png;base64,aGVsbG8=')
  assert.deepEqual(captureBody, { mode: 'ticks', frames: 12, preRoll: 1, hideObserverHud: true, triggerCommands: ['/summon minecraft:arrow ~ ~2 ~'], tickRate: 5, label: 'view' })
  assert.equal((await f.call({ operation: 'capture_sequence', instanceId, mode: 'bad' })).code, 'INVALID_ARGUMENT')
  assert.equal((await f.call({ operation: 'capture_sequence', instanceId, triggerCommands: Array.from({ length: 9 }, () => 'say x') })).code, 'INVALID_ARGUMENT')
  const framesCapture = await f.call({ operation: 'capture_sequence', instanceId, mode: 'frames', durationMs: 2000, maxFrames: 500, scale: 0.5, format: 'jpg', readback: 'auto', hideObserverHud: true, label: 'all' })
  assert.equal(framesCapture.ok, true)
  assert.equal(framesCapture.mode, 'frames')
  assert.deepEqual(captureBody, { mode: 'frames', durationMs: 2000, maxFrames: 500, scale: 0.5, format: 'jpg', readback: 'auto', view: 'main', hideObserverHud: true, label: 'all' })
  assert.equal((await f.call({ operation: 'capture_sequence', instanceId, format: 'bmp' })).code, 'INVALID_ARGUMENT')
  assert.equal((await f.call({ operation: 'capture_sequence', instanceId, scale: 2 })).code, 'INVALID_ARGUMENT')
  const witnessCapture = await f.call({ operation: 'capture_sequence', instanceId, mode: 'frames', durationMs: 1200, maxFrames: 200, view: 'topdown', label: 'witness' })
  assert.equal(witnessCapture.ok, true)
  assert.equal(captureBody.view, 'topdown')
  assert.equal(captureBody.label, 'witness')
  assert.equal((await f.call({ operation: 'capture_sequence', instanceId, mode: 'frames', view: 'orbit' })).code, 'INVALID_ARGUMENT')
  let successfulJobId = ''
  for (const [id, assertion, verdict] of [
    ['view-pass', { type: 'snapshot_value', source: 'player', pointer: '/health', equals: 20 }, 'PASS'],
    ['view-fail', { type: 'snapshot_value', source: 'player', pointer: '/health', equals: -1 }, 'FAIL'],
    ['view-unsupported', { type: 'hud_text', text: 'unknown' }, 'INCONCLUSIVE']
  ] as const) {
    const spec: GameTestSpec = { version: 2, id, featureType: 'player_interaction', subject: {}, setup: [], actions: [{ type: 'wait', ms: 10 }], assertions: [assertion], cleanup: [] }
    assert.equal(validateGameTestSpec(spec).ok, true)
    const started = await f.call({ operation: 'test', instanceId, spec })
    const job = await settled(f.runtime, started.jobId, f.sessionId)
    assert.equal(job.result?.verdict, verdict)
    if (verdict === 'PASS') successfulJobId = started.jobId
    const report = await (await fetch(f.url.origin + '/api/report/' + started.jobId, { headers: f.headers })).json()
    assert.equal(report.verdict, verdict); assert.equal(report.instanceId, instanceId)
    assert.equal((await f.state()).jobs.find((value: JobSnapshot) => value.id === job.id).result.verdict, verdict)
    job.result!.reportPath = path.join(f.root, 'private.json'); await writeFile(job.result!.reportPath as string, '{}')
    const protectedReport = await (await fetch(f.url.origin + '/api/report/' + started.jobId, { headers: f.headers })).json()
    assert.equal(protectedReport.verdict, verdict, 'mutating a returned job snapshot cannot redirect report reads')
  }
  assert.equal((await f.call({ operation: 'test', instanceId, spec: {} })).code, 'INVALID_ARGUMENT')
  assert.equal((await f.call({ operation: 'stop', jobId: 'not-owned' })).code, 'JOB_NOT_FOUND')
  await f.call({ operation: 'stop', jobId: client.jobId }); await settled(f.runtime, client.jobId, f.sessionId)
  f.runtime.endSession(f.sessionId)
  const archived = await (await fetch(f.url.origin + '/api/report/' + successfulJobId, { headers: f.headers })).json()
  assert.equal(archived.verdict, 'PASS', `historical reports remain readable after a session ends: ${JSON.stringify(archived)}`)
  assert.equal((await f.state()).sessionId, f.sessionId)
  assert.equal((await f.state()).sessions.find((value: { sessionId: string }) => value.sessionId === f.sessionId).status, 'ended')
  assert.equal((await f.call({ operation: 'build', projectPath: f.project, task: 'build' })).code, 'SESSION_ENDED')
})


test('Browser texture batches require authentication, a supported project, and bounded IDs', async (t) => {
  const f = await fixture(t)
  await mkdir(path.join(f.project, 'src/main/resources'), { recursive: true })
  await writeFile(path.join(f.project, 'src/main/resources/fabric.mod.json'), JSON.stringify({ schemaVersion: 1, id: 'visual_test', version: '1' }))
  await writeFile(path.join(f.project, 'gradle.properties'), 'minecraft_version=1.21.4\n')
  await writeFile(path.join(f.project, 'gradlew.bat'), '@echo fixture')
  const cache = path.join(f.runtime.paths.assetsRoot, 'minecraft-textures/1.21.4')
  await mkdir(path.join(cache, 'assets/minecraft/textures/item'), { recursive: true })
  await writeFile(path.join(cache, '.visuals-ready.json'), JSON.stringify({ version: '1.21.4' }))
  await writeFile(path.join(cache, 'assets/minecraft/textures/item/apple.png'), Buffer.from('89504e470d0a1a0a00000000', 'hex'))
  const batch = { operation: 'visuals', projectPath: f.project, itemIds: ['minecraft:apple'], textureIds: ['minecraft:item/apple', 'minecraft:../secret'] }
  const result = await f.call(batch)
  assert.equal(result.ok, true); assert.equal(result.ready, true); assert.ok(result.items['minecraft:apple'].startsWith('data:image/png;base64,')); assert.equal(result.textures['minecraft:../secret'], null)
  assert.equal((await f.call({ ...batch, itemIds: Array(81).fill('minecraft:apple') })).code, 'INVALID_ARGUMENT')
  assert.equal((await fetch(f.url.origin + '/api/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(batch) })).status, 401)
})

test('Browser texture upload, import, preview and save share authentication and revision checks', async (t) => {
  const f = await fixture(t)
  await mkdir(path.join(f.project, 'src/main/resources'), { recursive: true })
  await writeFile(path.join(f.project, 'src/main/resources/fabric.mod.json'), JSON.stringify({ schemaVersion: 1, id: 'texture_view', version: '1', depends: { minecraft: '1.21.4' }, entrypoints: { main: [] } }))
  await writeFile(path.join(f.project, 'gradlew.bat'), '@echo fixture'); await writeFile(path.join(f.project, 'gradle.properties'), 'minecraft_version=1.21.4\n')
  const source = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) }
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const index = (y * 64 + x) * 4, inside = Math.abs(x - 32) + Math.abs(y - 32) < 22
    source.data[index] = inside ? 120 : 255; source.data[index + 1] = inside ? 70 : 0; source.data[index + 2] = inside ? 180 : 255; source.data[index + 3] = 255
  }
  const png = Buffer.from(encodePng(source))
  const unauthenticated = await fetch(f.url.origin + '/api/texture-source', { method: 'POST', headers: { 'content-type': 'image/png' }, body: png })
  assert.equal(unauthenticated.status, 401)
  const upload = await fetch(f.url.origin + '/api/texture-source', { method: 'POST', headers: { ...f.headers, 'content-type': 'image/png' }, body: png })
  const uploaded = await upload.json() as { sourceToken: string }
  assert.equal(upload.status, 200); assert.match(uploaded.sourceToken, /^[a-f0-9-]{36}\.png$/i)
  const invalid = await fetch(f.url.origin + '/api/texture-source', { method: 'POST', headers: { ...f.headers, 'content-type': 'image/png' }, body: 'not png' })
  assert.equal(invalid.status, 400)
  const tooLarge = await fetch(f.url.origin + '/api/texture-source', { method: 'POST', headers: { ...f.headers, 'content-type': 'image/png' }, body: 'x'.repeat(8 * 1024 * 1024 + 1) })
  assert.equal(tooLarge.status, 413)
  const imported = await f.call({ operation: 'texture', request: { action: 'import', projectPath: f.project, textureId: 'texture_view:item/test', sourceToken: uploaded.sourceToken, options: { size: 16, background: 'auto', trim: true, pixelize: true, paletteSize: 12, outline: 1 } } })
  assert.equal(imported.ok, true); assert.ok(imported.image.startsWith('data:image/png;base64,')); assert.ok(imported.candidateId)
  const preview = await f.call({ operation: 'texture', request: { action: 'preview', projectPath: f.project, textureId: 'texture_view:item/test', pixelsBase64: imported.pixels.base64, width: 16, height: 16, analyzeOnly: true } })
  assert.equal(preview.ok, true); assert.match(preview.previewRevision, /^[a-f0-9]{64}$/)
  const saved = await f.call({ operation: 'texture', request: { action: 'save', projectPath: f.project, textureId: 'texture_view:item/test', pixelsBase64: imported.pixels.base64, width: 16, height: 16, expectedRevision: null, previewRevision: preview.previewRevision } })
  assert.equal(saved.ok, true); assert.match(saved.revision, /^[a-f0-9]{64}$/)
  assert.equal(existsSync(path.join(f.project, 'src/main/resources/assets/texture_view/textures/item/test.png')), true)
})

test('Browser replay lists saved builds and returns the op order with local textures', async (t) => {
  const f = await fixture(t)
  const spec = buildSpecSchema.parse({
    version: 1, size: [5, 4, 5],
    palette: { a: 'stone', b: 'oak_planks' },
    ops: [
      { op: 'box', from: [0, 0, 0], to: [4, 0, 4], block: 'a' },
      { op: 'box', from: [0, 1, 0], to: [4, 2, 4], block: 'b', walls: true }
    ]
  })
  // One texture in the client cache is enough to prove the response inlines the
  // real tile; the other palette entry falls back to a deterministic procedural material tile.
  const cache = path.join(f.runtime.paths.assetsRoot, 'minecraft-textures/1.21.4/assets/minecraft/textures/block')
  await mkdir(cache, { recursive: true })
  await writeFile(path.join(cache, 'stone.png'), Buffer.from(encodePng({ width: 2, height: 2, data: new Uint8ClampedArray(2 * 2 * 4).fill(200) })))
  const saved = buildWorkspace(f.runtime.paths, { action: 'save', projectPath: f.project, buildId: 'cottage', spec, expectedRevision: null }) as { ok: boolean }
  assert.equal(saved.ok, true)

  const listed = await f.call({ operation: 'builds', projectPath: f.project })
  assert.equal(listed.ok, true)
  assert.deepEqual(listed.builds.map((build: { buildId: string }) => build.buildId), ['cottage'])
  assert.equal(listed.builds[0].blockCount, 5 * 5 + 4 * 8)

  const replay = await f.call({ operation: 'build_replay', projectPath: f.project, buildId: 'cottage' })
  assert.equal(replay.ok, true)
  assert.equal(replay.blockCount, listed.builds[0].blockCount)
  assert.equal(replay.blocks.length, replay.blockCount)
  // The plinth op is first, so the floor's cells are the first revealed.
  assert.equal(replay.steps[0].op, 'box')
  assert.equal(replay.steps[0].count, 25)
  assert.deepEqual(replay.blocks.slice(0, 25).every((block: { y: number }) => block.y === 0), true)
  assert.match(replay.note, /编译顺序/)
  assert.equal(replay.textured, true)
  // The palette is sorted by block id, so look the entries up by name instead of
  // assuming which one the cache happens to cover.
  const stone = replay.palette.findIndex((state: { id: string }) => state.id === 'minecraft:stone')
  const planks = replay.palette.findIndex((state: { id: string }) => state.id === 'minecraft:oak_planks')
  assert.ok(stone >= 0 && planks >= 0)
  assert.match(replay.textures[stone], /^data:image\/png;base64,/)
  assert.match(replay.textures[planks], /^data:image\/png;base64,/, 'a missing client texture still gets a real material tile')
  assert.notEqual(replay.textures[planks], replay.textures[stone], 'different materials produce different tiles')
  assert.equal(replay.colors.length, replay.palette.length)
  assert.equal(replay.colors[planks].length, 3)

  // Unknown ids and unsafe paths never reach the filesystem.
  assert.equal((await f.call({ operation: 'build_replay', projectPath: f.project, buildId: 'missing' })).code, 'BUILD_NOT_FOUND')
  assert.equal((await f.call({ operation: 'build_replay', projectPath: f.project, buildId: '../escape' })).code, 'INVALID_ARGUMENT')
  assert.equal((await f.call({ operation: 'builds', projectPath: path.join(f.root, 'missing') })).code, 'PROJECT_UNAVAILABLE')
})

test('Project watcher ignores workbench-owned runtime state but still watches plan and project files', () => {
  for (const ignored of [
    '.modcrafting/runtime/sessions/abc.json',
    '.modcrafting\\runtime\\sessions\\abc.events.json',
    '.modcrafting/runtime/reports/abc.json',
    '.modcrafting/runtime/workbench-state.json',
    '.',
    ''
  ]) assert.equal(shouldIgnore(ignored), true, `runtime path must be ignored: ${ignored}`)
  for (const watched of ['.modcrafting/plan.md', '.modcrafting/plan-meta.json', 'src/main/java/Example.java', 'gradle.properties']) {
    assert.equal(shouldIgnore(watched), false, `project file must stay watched: ${watched}`)
  }
})
