import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { FabricRuntime, createRuntimePaths } from '../../packages/modcrafting-core/src/index.ts'
import { startBrowserView } from '../../plugins/modcrafting-fabric/src/browser-server.ts'
import {
  acquireViewerLock, processAlive, runWorkbenchViewerStandby, spawnWorkbenchViewerStandby,
  viewerLockPath, waitForParentExit, windowsProcessCreateScript
} from '../../plugins/modcrafting-fabric/src/workbench-viewer.ts'

const assets = { html: '<!doctype html><title>viewer fixture</title>', js: '/* viewer */', css: 'body{}' }
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Seed a dataRoot whose session only exists on disk, as after the live MCP backend exited. */
async function seedArtifacts(t: { after: (work: () => Promise<void>) => void }) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'modcrafting-viewer-'))
  const dataDir = path.join(root, 'data')
  const project = path.join(root, 'project')
  await mkdir(project, { recursive: true })
  const runtime = new FabricRuntime({ paths: createRuntimePaths(dataDir), version: 'viewer-fixture-seed' })
  const session = runtime.createSession({ name: '离线回看', projectPath: project })
  const sessionId = session.sessionId
  const gameDir = path.join(project, 'run', 'modcrafting-fabric', 'sessions', sessionId)
  const seqDir = path.join(gameDir, 'modcrafting-shots', 'seq-first_join-20261217-000000-000')
  await mkdir(seqDir, { recursive: true })
  const contactSheet = path.join(seqDir, 'contact-sheet.png')
  await writeFile(contactSheet, png)
  await writeFile(path.join(seqDir, 'frame-01.png'), png)
  const framesSeqDir = path.join(gameDir, 'modcrafting-shots', 'seq-frames-20261218-000000-000')
  await mkdir(framesSeqDir, { recursive: true })
  const jpg = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#336699' } }).jpeg({ quality: 80 }).toBuffer()
  const frame0 = path.join(framesSeqDir, 'frame-00000.jpg')
  const frame1 = path.join(framesSeqDir, 'frame-00001.jpg')
  await writeFile(frame0, jpg)
  await writeFile(frame1, jpg)
  await writeFile(path.join(framesSeqDir, 'frames.json'), JSON.stringify({ ok: true, mode: 'frames', frames: [{ index: 0, file: 'frame-00000.jpg' }, { index: 1, file: 'frame-00001.jpg' }] }))
  await writeFile(path.join(framesSeqDir, 'metrics.json'), JSON.stringify({ ok: true, mode: 'frames', metrics: { frameCount: 2, duplicateFrames: 0, maxDiffFrame: 1, maxDiffValue: 1.5, keyFrames: [0, 1], diffSeries: [0, 1.5], brightnessSeries: [90, 91] }, gaps: [] }))
  await writeFile(path.join(framesSeqDir, 'capture.json'), JSON.stringify({
    ok: true, mode: 'frames', directory: framesSeqDir, relativeDirectory: 'modcrafting-shots/seq-frames-20261218-000000-000',
    frameCount: 2, durationMs: 500, view: 'follow', capture: { avgFps: 60, droppedFrames: 0, format: 'jpg', scale: 0.5, view: 'follow' },
    keyFrames: [{ index: 1, file: 'frame-00001.jpg', relativePath: 'modcrafting-shots/seq-frames-20261218-000000-000/frame-00001.jpg', tMs: 400, worldTick: 20 }]
  }))
  const reportPath = path.join(dataDir, 'reports', sessionId, 'job-report.json')
  await mkdir(path.dirname(reportPath), { recursive: true })
  const report = {
    verdict: 'PASS', scenarioId: 'first_join', snapshots: [{ label: 'after', player: { health: 20 } }],
    results: [{ scenarioId: 'first_join', verdict: 'PASS' }]
  }
  await writeFile(reportPath, JSON.stringify(report, null, 2))
  const now = new Date().toISOString()
  const sessionFile = path.join(dataDir, 'sessions', `${sessionId}.json`)
  const record = JSON.parse(await readFile(sessionFile, 'utf8'))
  record.instances = [{ instanceId: 'inst_fixture', sessionId, projectPath: project, gameDirectory: gameDir, jobId: 'job_mc' }]
  record.jobs = [
    { id: 'job_mc', kind: 'minecraft', sessionId, status: 'stopped', startedAt: now, finishedAt: now, output: [], result: { ok: true } },
    { id: 'job_test', kind: 'game_test', sessionId, status: 'completed', startedAt: now, finishedAt: now, output: ['done'], result: { verdict: 'PASS', reportPath } }
  ]
  await writeFile(sessionFile, JSON.stringify(record, null, 2))
  runtime.close()
  t.after(async () => {
    const { rm } = await import('node:fs/promises')
    await rm(root, { recursive: true, force: true }).catch(() => {})
  })
  return { root, dataDir, project, sessionId, gameDir, seqDir, contactSheet, framesSeqDir, frame0, frame1, reportPath, report }
}

async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return port
}

test('read-only viewer serves persisted reports, media and catalog without taking a session lease', async (t) => {
  const f = await seedArtifacts(t)
  const viewerRuntime = new FabricRuntime({ paths: createRuntimePaths(f.dataDir), version: 'viewer' })
  const view = await startBrowserView(viewerRuntime, assets, 0, { viewer: true, viewerIdleMs: 60_000 })
  t.after(async () => { await view.close(); viewerRuntime.close() })
  const token = new URLSearchParams(new URL(view.url).hash.slice(1)).get('token')!

  const boot = await (await fetch(`${view.origin}/api/bootstrap?sessionId=${encodeURIComponent(f.sessionId)}`, {
    headers: { authorization: `Bearer ${token}` }
  })).json() as { ok: boolean; backendId: string; sessionId: string; viewer?: boolean }
  assert.equal(boot.ok, true)
  assert.equal(boot.viewer, true)
  assert.equal(boot.backendId, viewerRuntime.backendId)
  assert.equal(boot.sessionId, f.sessionId)
  assert.equal(existsSync(path.join(f.dataDir, 'sessions', `${f.sessionId}.lock`)), false, 'viewer bootstrap must not acquire the session lease')
  assert.equal(readdirSync(path.join(f.dataDir, 'sessions')).filter((name) => name.endsWith('.json')).length, 1, 'viewer must not create sessions')

  // Another live backend can still resume the session; the viewer never held the lease.
  const live = new FabricRuntime({ paths: createRuntimePaths(f.dataDir), version: 'live' })
  assert.equal(live.resumeSession(f.sessionId).sessionId, f.sessionId)

  const headers = {
    authorization: `Bearer ${token}`, 'content-type': 'application/json',
    'x-modcrafting-session': f.sessionId, 'x-modcrafting-backend': boot.backendId
  }
  const call = async (body: unknown) => (await fetch(view.origin + '/api/action', { method: 'POST', headers, body: JSON.stringify(body) })).json() as Promise<Record<string, any>>

  const state = await (await fetch(`${view.origin}/api/state`, { headers })).json() as Record<string, any>
  assert.equal(state.viewer, true)
  assert.equal(state.sessionId, f.sessionId)
  assert.ok(state.jobs.some((job: { id: string }) => job.id === 'job_test'))
  assert.equal(state.instances[0].gameDirectory, f.gameDir)

  const report = await (await fetch(`${view.origin}/api/report/job_test`, { headers })).json() as Record<string, any>
  assert.equal(report.verdict, 'PASS')
  assert.deepEqual(report.snapshots, f.report.snapshots)

  const catalog = await call({ operation: 'reports_catalog', projectPath: f.project })
  assert.equal(catalog.ok, true)
  const sequence = catalog.screenshots.find((shot: { isSequence?: boolean; path?: string }) => shot.isSequence && shot.path === f.contactSheet)
  assert.ok(sequence, 'contact-sheet sequence is listed in the viewer catalog')
  assert.equal(sequence.path, f.contactSheet)
  assert.equal(sequence.frames.length, 1)
  assert.equal(sequence.view, undefined, 'sequences without capture.json carry no witness view')

  const framesSequence = catalog.screenshots.find((shot: { captureMode?: string }) => shot.captureMode === 'frames')
  assert.ok(framesSequence, 'frames sequence is listed in the viewer catalog')
  assert.equal(framesSequence.frames.length, 2)
  assert.equal(framesSequence.view, 'follow', 'frames sequence exposes the witness camera from capture.json')
  assert.equal(framesSequence.captureMeta.avgFps, 60)
  assert.equal(framesSequence.captureMeta.avgFps, 60)
  assert.equal(framesSequence.captureMeta.droppedFrames, 0)
  assert.deepEqual(framesSequence.keyFrames, [f.frame1])
  assert.ok(framesSequence.metricsPath.endsWith('metrics.json'))
  assert.ok(framesSequence.framesJsonPath.endsWith('frames.json'))

  const media = await fetch(`${view.origin}/api/media?path=${encodeURIComponent(f.contactSheet)}&token=${encodeURIComponent(token)}&backendId=${encodeURIComponent(boot.backendId)}&sessionId=${f.sessionId}`)
  assert.equal(media.status, 200)
  assert.equal(media.headers.get('content-type'), 'image/png')
  const jpgMedia = await fetch(`${view.origin}/api/media?path=${encodeURIComponent(f.frame0)}&token=${encodeURIComponent(token)}&backendId=${encodeURIComponent(boot.backendId)}&sessionId=${f.sessionId}`)
  assert.equal(jpgMedia.status, 200)
  assert.equal(jpgMedia.headers.get('content-type'), 'image/jpeg')

  const selected = await call({ operation: 'select_session', sessionId: f.sessionId })
  assert.equal(selected.ok, true)
  assert.equal(selected.readOnly, true)
  const profile = await call({ operation: 'profile_read' })
  assert.equal(profile.ok, true)
  assert.ok(profile.profile)

  const rejectedFeedback = await call({ operation: 'feedback_add', kind: 'issue_pin', panel: 'tests', summary: '写操作' })
  assert.equal(rejectedFeedback.code, 'VIEWER_READONLY')
  const rejectedBuild = await call({ operation: 'build', projectPath: f.project, task: 'compileJava' })
  assert.equal(rejectedBuild.code, 'VIEWER_READONLY')
  const rejectedStream = await fetch(view.origin + '/api/texture-source', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'x-modcrafting-backend': boot.backendId, 'x-modcrafting-session': f.sessionId, 'content-type': 'image/png' },
    body: png
  })
  assert.equal(rejectedStream.status, 403)
  assert.equal((await rejectedStream.json() as { code: string }).code, 'VIEWER_READONLY')

  const controller = new AbortController()
  const sse = await fetch(`${view.origin}/api/events?token=${encodeURIComponent(token)}&backendId=${encodeURIComponent(boot.backendId)}&sessionId=${f.sessionId}`, { signal: controller.signal })
  assert.equal(sse.status, 200)
  const reader = sse.body!.getReader()
  const decoder = new TextDecoder()
  let frame = ''
  const deadline = Date.now() + 3000
  while (!frame.includes('event: connected') && Date.now() < deadline) {
    const chunk = await Promise.race([reader.read(), delay(150).then(() => ({ done: true, value: undefined }))])
    if (chunk.value) frame += decoder.decode(chunk.value as Uint8Array, { stream: true })
  }
  controller.abort()
  assert.match(frame, /event: connected/)
  assert.match(frame, /"viewer":true/)

  live.close()
})

test('waitForParentExit and viewer lock primitives respect live owners', async () => {
  let checks = 0
  assert.equal(await waitForParentExit(4242, () => { checks += 1; return checks < 3 }, 1), true)
  assert.ok(checks >= 3)
  assert.equal(await waitForParentExit(process.pid, () => true, 1), false)
  assert.equal(await waitForParentExit(4242, () => true, 1, AbortSignal.abort()), false)

  const root = await mkdtemp(path.join(os.tmpdir(), 'modcrafting-viewer-lock-'))
  const release = acquireViewerLock(root, 19499, 1234, (pid) => pid === 1234)
  assert.ok(release)
  assert.equal(existsSync(viewerLockPath(root, 19499)), true)
  assert.equal(acquireViewerLock(root, 19499, 5678, (pid) => pid === 1234), undefined, 'a live viewer lock blocks a second owner')
  release!()
  assert.equal(existsSync(viewerLockPath(root, 19499)), false)
  const stale = acquireViewerLock(root, 19499, 9999, () => false)
  assert.ok(stale, 'stale locks from dead viewers are reclaimed')
  stale!()
})

test('standby waits for parent death, then binds the exact port and closes on idle', async (t) => {
  const f = await seedArtifacts(t)
  const port = await freePort()
  const ac = new AbortController()
  let createdWhileParentAlive = false
  const blocked = runWorkbenchViewerStandby({
    dataRoot: f.dataDir, port, parentPid: 999_999, isAlive: () => true, pollMs: 5, signal: ac.signal,
    runtimeFactory: () => { createdWhileParentAlive = true; return new FabricRuntime({ paths: createRuntimePaths(f.dataDir), version: 'standby' }) },
    startViewer: () => { throw Error('must not bind while the live parent is still alive') }
  })
  await delay(40)
  ac.abort()
  assert.equal(await blocked, 'aborted')
  assert.equal(createdWhileParentAlive, false)

  let runtimeCreated = false
  const outcome = runWorkbenchViewerStandby({
    dataRoot: f.dataDir, port, parentPid: 999_999, isAlive: () => false, pollMs: 5,
    bindRetryMs: 2000, bindRetryIntervalMs: 25, viewerIdleMs: 1000,
    runtimeFactory: () => { runtimeCreated = true; return new FabricRuntime({ paths: createRuntimePaths(f.dataDir), version: 'standby' }) },
    startViewer: (runtime, viewerPort, options) => startBrowserView(runtime, assets, viewerPort, {
      viewer: true, exactPort: true, viewerIdleMs: options.viewerIdleMs
    })
  })
  let served = false
  const deadline = Date.now() + 3000
  while (!served && Date.now() < deadline) {
    try { served = (await fetch(`http://127.0.0.1:${port}/`)).ok } catch { /* still binding */ }
    if (!served) await delay(50)
  }
  assert.equal(served, true, 'viewer took over the same port')
  assert.equal(runtimeCreated, true)
  assert.equal(existsSync(viewerLockPath(f.dataDir, port)), true)
  assert.equal(await outcome, 'closed')
  assert.equal(existsSync(viewerLockPath(f.dataDir, port)), false, 'lock released when idle viewer exits')
  assert.equal(processAlive(process.pid), true)
})

test('standby auto-opens the offline viewer once when no tab reconnects after takeover', async (t) => {
  const f = await seedArtifacts(t)
  const port = await freePort()
  const opened: string[] = []
  const outcome = runWorkbenchViewerStandby({
    dataRoot: f.dataDir, port, parentPid: 999_999, isAlive: () => false, pollMs: 5,
    bindRetryMs: 2000, bindRetryIntervalMs: 25, viewerIdleMs: 4000, autoReopenWaitMs: 150,
    openBrowser: async (url) => { opened.push(url) },
    runtimeFactory: () => new FabricRuntime({ paths: createRuntimePaths(f.dataDir), version: 'standby' }),
    startViewer: (runtime, viewerPort, options) => startBrowserView(runtime, assets, viewerPort, {
      viewer: true, exactPort: true, viewerIdleMs: options.viewerIdleMs
    })
  })
  let served = false
  const deadline = Date.now() + 3000
  while (!served && Date.now() < deadline) {
    try { served = (await fetch(`http://127.0.0.1:${port}/`)).ok } catch { /* still binding */ }
    if (!served) await delay(50)
  }
  assert.equal(served, true)
  await delay(400)
  assert.equal(opened.length, 1, 'viewer auto-opened the browser when nobody reconnected')
  assert.match(opened[0]!, new RegExp(`127\\.0\\.0\\.1:${port}/#token=`))
  assert.equal(await outcome, 'closed')
})

test('standby skips the auto-open when a tab reconnects', async (t) => {
  const f = await seedArtifacts(t)
  const port = await freePort()
  const opened: string[] = []
  const created: InstanceType<typeof FabricRuntime>[] = []
  const outcome = runWorkbenchViewerStandby({
    dataRoot: f.dataDir, port, parentPid: 999_999, isAlive: () => false, pollMs: 5,
    bindRetryMs: 2000, bindRetryIntervalMs: 25, viewerIdleMs: 4000, autoReopenWaitMs: 800,
    openBrowser: async (url) => { opened.push(url) },
    runtimeFactory: () => {
      const runtime = new FabricRuntime({ paths: createRuntimePaths(f.dataDir), version: 'standby' })
      created.push(runtime)
      return runtime
    },
    startViewer: (runtime, viewerPort, options) => startBrowserView(runtime, assets, viewerPort, {
      viewer: true, exactPort: true, viewerIdleMs: options.viewerIdleMs
    })
  })
  let served = false
  const deadline = Date.now() + 3000
  while (!served && Date.now() < deadline) {
    try { served = (await fetch(`http://127.0.0.1:${port}/`)).ok } catch { /* still binding */ }
    if (!served) await delay(50)
  }
  assert.equal(served, true)
  // A reconnecting tab (SSE retry, like the web client) cancels the pending launch.
  const token = (await readFile(path.join(f.dataDir, 'workbench-auth.key'), 'utf8')).trim()
  const backendId = created[0]!.backendId
  const controller = new AbortController()
  const sse = await fetch(`http://127.0.0.1:${port}/api/events?token=${encodeURIComponent(token)}&backendId=${encodeURIComponent(backendId)}&sessionId=${f.sessionId}`, { signal: controller.signal })
  assert.equal(sse.status, 200)
  await delay(1000)
  assert.equal(opened.length, 0, 'no auto-open while a tab is connected')
  controller.abort()
  assert.equal(await outcome, 'closed', 'viewer exits on idle; the auto-open never fired')
})

test('standby auto-open honours MODCRAFTING_WORKBENCH_AUTO_REOPEN=0', async (t) => {
  const f = await seedArtifacts(t)
  const port = await freePort()
  const opened: string[] = []
  const outcome = runWorkbenchViewerStandby({
    dataRoot: f.dataDir, port, parentPid: 999_999, isAlive: () => false, pollMs: 5,
    bindRetryMs: 2000, bindRetryIntervalMs: 25, viewerIdleMs: 2000, autoReopenWaitMs: 150,
    autoReopenEnv: '0',
    openBrowser: async (url) => { opened.push(url) },
    runtimeFactory: () => new FabricRuntime({ paths: createRuntimePaths(f.dataDir), version: 'standby' }),
    startViewer: (runtime, viewerPort, options) => startBrowserView(runtime, assets, viewerPort, {
      viewer: true, exactPort: true, viewerIdleMs: options.viewerIdleMs
    })
  })
  let served = false
  const deadline = Date.now() + 3000
  while (!served && Date.now() < deadline) {
    try { served = (await fetch(`http://127.0.0.1:${port}/`)).ok } catch { /* still binding */ }
    if (!served) await delay(50)
  }
  assert.equal(served, true)
  await delay(400)
  assert.equal(opened.length, 0, 'opt-out suppresses the standby auto-open')
  await outcome
})

test('standby exits when another backend already owns the port', async (t) => {
  const f = await seedArtifacts(t)
  const port = await freePort()
  const blocker = createServer()
  await new Promise<void>((resolve) => blocker.listen(port, '127.0.0.1', resolve))
  t.after(() => new Promise<void>((resolve) => blocker.close(() => resolve())))
  const outcome = await runWorkbenchViewerStandby({
    dataRoot: f.dataDir, port, parentPid: 999_999, isAlive: () => false, pollMs: 5,
    bindRetryMs: 150, bindRetryIntervalMs: 25,
    runtimeFactory: () => new FabricRuntime({ paths: createRuntimePaths(f.dataDir), version: 'standby' }),
    startViewer: (runtime, viewerPort, options) => startBrowserView(runtime, assets, viewerPort, {
      viewer: true, exactPort: true, viewerIdleMs: options.viewerIdleMs
    })
  })
  assert.equal(outcome, 'port-taken')
})

test('spawn helper passes viewer arguments and honours the standby opt-out', () => {
  const entryScript = fileURLToPath(import.meta.url)
  const base = { dataRoot: path.join(os.tmpdir(), 'viewer-spawn-data'), port: 19488, parentPid: 4321, entryScript, execPath: process.execPath }
  assert.equal(spawnWorkbenchViewerStandby({ ...base, env: { MODCRAFTING_WORKBENCH_STANDBY: '0' } }), false)

  const wmi: string[] = []
  const detached: string[][] = []
  const spawned = spawnWorkbenchViewerStandby({
    ...base, env: {},
    runWmi: (commandLine, _cwd, done) => { wmi.push(commandLine); done() },
    spawnDetached: (_execPath, args) => { detached.push(args); return { unref: () => {} } }
  })
  assert.equal(spawned, true)
  if (process.platform === 'win32') {
    assert.equal(wmi.length, 1)
    assert.match(wmi[0], /--workbench-viewer/)
    assert.match(wmi[0], /--viewer-port=19488/)
    assert.match(wmi[0], /--viewer-parent=4321/)
    assert.match(wmi[0], /--viewer-data-root=/)
    assert.equal(detached.length, 0)
    spawnWorkbenchViewerStandby({
      ...base, env: {},
      runWmi: (_commandLine, _cwd, done) => done(new Error('wmi unavailable')),
      spawnDetached: (_execPath, args) => { detached.push(args); return { unref: () => {} } }
    })
    assert.equal(detached.length, 1, 'falls back to a detached spawn when WMI launch fails')
  } else {
    assert.equal(detached.length, 1)
  }
  const args = detached[0]
  assert.ok(args.includes('--workbench-viewer'))
  assert.ok(args.includes('--viewer-port=19488'))
  assert.ok(args.includes('--viewer-parent=4321'))
  assert.ok(args.some((arg) => arg.startsWith('--viewer-data-root=')))
})

test('Windows WMI launch asks for a hidden window instead of a visible console', () => {
  const script = windowsProcessCreateScript(`"C:\\Program Files\\nodejs\\node.exe" "C:\\data\\it's\\mcp-server.js" --workbench-viewer`, `C:\\Users\\O'Brien\\data`)
  assert.match(script, /\$ErrorActionPreference = 'Stop'/)
  assert.match(script, /New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @\{ ShowWindow = \[uint16\]0 \}/)
  assert.match(script, /Invoke-CimMethod -ClassName Win32_Process -MethodName Create/)
  assert.match(script, /ProcessStartupInformation = \$startup/)
  assert.match(script, /CommandLine = '.*"C:\\data\\it''s\\mcp-server\.js".*'/)
  assert.match(script, /CurrentDirectory = 'C:\\Users\\O''Brien\\data'/)
  assert.match(script, /ReturnValue -ne 0/)
})
