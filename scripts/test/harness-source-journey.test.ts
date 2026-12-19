import assert from 'node:assert/strict'
import test from 'node:test'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {
  FabricRuntime,
  SOURCE_JOURNEYS,
  createRuntimePaths,
  createZip,
  inspectFabricProject,
  locateJavaTarget,
  outlineJava,
  readGuideStation,
  readModSource,
  readStationSource,
  scaffoldCodeFirstMod,
  searchSource,
  sourceStatus,
  spotFromSourceRead,
  type SourceStatus
} from '../../packages/modcrafting-core/src/index.ts'
import { startBrowserView } from '../../plugins/modcrafting-fabric/src/browser-server.ts'

const wrapper = {
  batch: '@echo off\r\n',
  properties: 'distributionUrl=https\\://services.gradle.org/distributions/gradle-9.5.0-bin.zip\n',
  jarBase64: Buffer.from('PK\x05\x06' + '\0'.repeat(18)).toString('base64')
}

const assets = { html: '<!doctype html><title>source fixture</title>', js: '/* fixture */', css: 'body{}' }

async function tmp(prefix: string) { return mkdtemp(path.join(os.tmpdir(), prefix)) }

/** Build tiny synthetic Java files for every selector a mapping uses in the atlas. */
function buildStubSources(mapping: 'mojmap' | 'yarn'): Map<string, string> {
  const classes = new Map<string, { methods: Map<string, { count: number; kind: 'method' | 'constructor' }> }>()
  const addClass = (className: string) => {
    if (!classes.has(className)) classes.set(className, { methods: new Map() })
    return classes.get(className) as { methods: Map<string, { count: number; kind: 'method' | 'constructor' }> }
  }
  for (const journey of SOURCE_JOURNEYS) {
    for (const station of journey.stations) {
      const selector = station.source?.[mapping]
      if (!selector) continue
      const spec = addClass(selector.className)
      if (selector.member) {
        const current = spec.methods.get(selector.member)
        spec.methods.set(selector.member, {
          count: Math.max(current?.count || 0, selector.occurrence || 1),
          kind: selector.memberKind || 'method'
        })
      }
    }
  }
  addClass('net.minecraft.DemoClass').methods.set('ping', { count: 1, kind: 'method' })
  const files = new Map<string, string>()
  for (const [className, spec] of classes) {
    const simple = className.split('.').at(-1) as string
    const packageName = className.slice(0, Math.max(0, className.length - simple.length - 1))
    const blocks: string[] = []
    for (const [name, info] of spec.methods) {
      for (let index = 0; index < info.count; index += 1) {
        blocks.push(info.kind === 'constructor'
          ? `    public ${simple}() {\n        // synthetic constructor\n    }`
          : `    public void ${name}() {\n        int value = ${index + 1};\n        // synthetic method body\n    }`)
      }
    }
    const source = `${packageName ? `package ${packageName};\n\n` : ''}public class ${simple} {\n${blocks.join('\n\n')}\n}\n`
    files.set(`${className.replaceAll('.', '/')}.java`, source)
  }
  return files
}

async function projectWithSources(mapping: 'mojmap' | 'yarn', root?: string) {
  const base = root || path.join(await tmp(`mc-source-${mapping}-`), 'mod')
  const created = await scaffoldCodeFirstMod({ projectPath: base, modId: 'source_demo', modName: 'Source Demo', mappings: mapping, wrapper })
  assert.equal(created.project.valid, true, created.project.errors.join('; '))
  const files = buildStubSources(mapping)
  const jarDir = path.join(base, '.gradle', 'loom-cache', 'source-fixture')
  mkdirSync(jarDir, { recursive: true })
  const jarPath = path.join(jarDir, `minecraft-project-1.21.4-${mapping}-sources.jar`)
  writeFileSync(jarPath, createZip([...files].map(([entryPath, data]) => ({ path: entryPath, data }))))
  return { project: base, jarPath, status: sourceStatus(base) as SourceStatus }
}

test('Java outline handles overloads, inner classes, annotations, comments and strings', () => {
  const source = `package demo.game;

import java.util.List;

public class Widget {
  private final String fake = "class NotReal { void phantom() {} }";
  // public void commentedOut() {}
  public Widget() { }

  @Deprecated
  public void act(int value) {
    if (value > 0) { String brace = "}"; }
  }

  public void act(String value) {
    Runnable runnable = new Runnable() {
      public void run() { }
    };
  }

  public static class Inner {
    public void act() { }
  }
}
`
  const outline = outlineJava(source)
  assert.equal(outline.packageName, 'demo.game')
  const widget = outline.types.find((type) => type.qualifiedName === 'Widget')
  assert.ok(widget)
  assert.deepEqual(widget!.methods.map((method) => [method.name, method.kind, method.occurrence]), [
    ['Widget', 'constructor', 1],
    ['act', 'method', 1],
    ['act', 'method', 2]
  ])
  assert.equal(widget!.methods[1].startLine, 11, 'the method span starts at its modifiers')
  assert.equal(widget!.methods[1].endLine, 13)
  assert.equal(widget!.methods[2].endLine, 19, 'braces inside the anonymous class stay inside the method')
  const located = locateJavaTarget(source, { className: 'demo.game.Widget', member: 'act', occurrence: 2 })
  assert.equal('target' in located, true)
  if ('target' in located) {
    assert.equal(located.target.method?.occurrence, 2)
    assert.match(located.target.method?.signature || '', /public void act\(String value\)/)
  }
  const inner = locateJavaTarget(source, { className: 'demo.game.Widget$Inner', member: 'act' })
  assert.equal('target' in inner, true)
  if ('target' in inner) assert.equal(inner.target.type.kind, 'class')
  const missing = locateJavaTarget(source, { className: 'demo.game.Widget', member: 'act', occurrence: 9 })
  assert.equal('target' in missing, false)
  const phantom = locateJavaTarget(source, { className: 'demo.game.Widget', member: 'phantom' })
  assert.equal('target' in phantom, false, 'identifiers inside strings and comments are never methods')

  const enumSource = `package demo;
public enum Color {
  RED(1),
  GREEN(2);
  private final int code;
  Color(int code) { this.code = code; }
  public int code() { return code; }
  public <A, B> java.util.Map<A, B> pair(A a, B b) { return null; }
}
`
  const enumOutline = outlineJava(enumSource)
  const color = enumOutline.types.find((type) => type.name === 'Color')
  assert.deepEqual(color!.methods.map((method) => method.name), ['Color', 'code', 'pair'], 'enum constants are never mistaken for methods')
  assert.equal('target' in locateJavaTarget(enumSource, { className: 'demo.Color', member: 'GREEN' }), false)
})

test('Every curated selector resolves in both Mojmap and Yarn fixture source jars', async () => {
  for (const mapping of ['mojmap', 'yarn'] as const) {
    const fixture = await projectWithSources(mapping)
    assert.equal(fixture.status.ready, true, fixture.status.message)
    assert.equal(fixture.status.atlasTargeted, true)
    assert.equal(fixture.status.mapping, mapping)
    const seen = new Set<string>()
    for (const journey of SOURCE_JOURNEYS) {
      for (const station of journey.stations) {
        const guide = readGuideStation(journey.id, station.id)
        assert.ok(guide, `${journey.id}/${station.id} has a readable guide`)
        assert.ok(station.summary.length >= 12)
        seen.add(station.visual)
        if (!station.source) {
          assert.ok(station.noSourceReason, `${journey.id}/${station.id} explains why there is no source target`)
          continue
        }
        assert.ok(station.source.mojmap, `${journey.id}/${station.id} has a Mojmap selector`)
        assert.ok(station.source.yarn, `${journey.id}/${station.id} has a Yarn selector`)
        const result = readStationSource(fixture.project, journey.id, station.id)
        assert.equal(result.ok, true, `${mapping} ${journey.id}/${station.id}: ${result.message}`)
        const read = result.value
        assert.ok(read, 'successful read carries a value')
        const selector = station.source[mapping]
        assert.equal(read!.className, selector?.className)
        if (selector?.member) assert.equal(read!.member, selector.member)
        assert.ok(read!.span.startLine <= read!.span.endLine)
        assert.ok(read!.visible.startLine <= read!.span.startLine)
        assert.ok(read!.visible.endLine >= read!.span.endLine)
        assert.ok(read!.code.includes(selector?.member || read!.className!.split('.').at(-1)!))
        if (selector?.member) assert.ok(read!.visible.startLine < read!.span.startLine, 'methods carry dimmed context above')
      }
    }
    assert.ok(seen.has('loop') && seen.has('packet') && seen.has('hook'))
    const guideSearch = searchSource(fixture.project, '右键方块')
    assert.ok(guideSearch.guides.length > 0)
    assert.equal(guideSearch.atlasTargeted, true)
    const classSearch = searchSource(fixture.project, 'DemoClass')
    assert.equal(classSearch.classes[0]?.className, 'net.minecraft.DemoClass')
    assert.equal(classSearch.sourceReady, true)
  }
})

test('Mod source reads stay inside the project and never enter journey persistence', async () => {
  const fixture = await projectWithSources('mojmap')
  const file = path.join(fixture.project, 'src', 'main', 'java', 'demo', 'Thing.java')
  await mkdir(path.dirname(file), { recursive: true })
  const lines = ['package demo;', 'public class Thing {', ...Array.from({ length: 16 }, (_, index) => `  int line${index + 3} = ${index + 3}; // SOURCE_BODY_SENTINEL`), '}']
  await writeFile(file, lines.join('\n'))
  const relative = 'src/main/java/demo/Thing.java'
  const read = readModSource(fixture.project, relative, { lineStart: 6, lineEnd: 8, mapping: 'mojmap' })
  assert.equal(read.ok, true, read.message)
  assert.deepEqual(read.value!.span, { startLine: 6, endLine: 8 })
  assert.ok(read.value!.visible.startLine < 6, 'requested range includes context above')
  assert.ok(read.value!.visible.endLine > 8, 'requested range includes context below')
  assert.match(read.value!.code, /line6 = 6/)
  assert.equal(read.value!.kind, 'mod')

  assert.equal(readModSource(fixture.project, '../outside.java').ok, false)
  assert.equal(readModSource(fixture.project, 'C:/Windows/System32/secret.java').ok, false)
  assert.equal(readModSource(fixture.project, 'src/main/resources/fabric.mod.json').ok, false)
  assert.equal(readModSource(fixture.project, 'src/main/java/demo/Missing.java').code, 'SOURCE_NOT_FOUND')

  const runtime = new FabricRuntime({ paths: createRuntimePaths(path.join(await tmp('mc-source-data-'), 'data')), version: 'source-test' })
  t: {
    const session = runtime.createSession({ name: 'source session', projectPath: fixture.project })
    const spot = spotFromSourceRead(read.value!, { label: 'Thing 的片段' })
    runtime.recordSourceLook(session.sessionId, { via: 'tool', target: spot, reason: '看看这一行怎么算' })
    const stored = readFileSync(path.join(runtime.paths.dataRoot, 'sessions', `${session.sessionId}.source.json`), 'utf8')
    assert.equal(stored.includes('SOURCE_BODY_SENTINEL'), false, 'source text must never be written to the journey file')
    assert.equal(stored.includes('line6 = 6'), false)
    runtime.close()
    break t
  }
})

test('Journey store deduplicates looks, keeps file evidence separate, persists across restarts and caps growth', async () => {
  const dataRoot = path.join(await tmp('mc-journey-data-'), 'data')
  const paths = createRuntimePaths(dataRoot)
  const runtime = new FabricRuntime({ paths, version: 'journey-test' })
  const project = path.join(await tmp('mc-journey-project-'), 'mod')
  await mkdir(project, { recursive: true })
  const session = runtime.createSession({ name: 'journey session', projectPath: project })
  const other = runtime.createSession({ name: 'other session', projectPath: project })
  const target = { kind: 'vanilla' as const, className: 'net.minecraft.world.level.Level', member: 'tick', mapping: 'mojmap' as const, lineStart: 10, lineEnd: 20, label: '世界推进' }
  runtime.recordSourceLook(session.sessionId, { via: 'tool', target, reason: '弄清楚世界怎么推进' })
  runtime.recordSourceLook(session.sessionId, { via: 'tool', target, reason: '弄清楚世界怎么推进' })
  let state = runtime.readSourceJourney(session.sessionId)
  assert.equal(state.looks.length, 1, 'an identical consecutive look refreshes instead of duplicating')
  assert.equal(state.revision, 2)
  runtime.recordSourceLook(session.sessionId, { via: 'tool', target, reason: '再看一眼服务端怎么推进' })
  state = runtime.readSourceJourney(session.sessionId)
  assert.equal(state.looks.length, 2, 'the same location for a different question is a new trail stop')
  assert.equal(state.looks[1].reason, '再看一眼服务端怎么推进')
  runtime.recordSourceLook(session.sessionId, { via: 'api', target: { kind: 'vanilla', className: 'net.minecraft.world.level.Level', mapping: 'mojmap', label: '查过类签名' } })
  state = runtime.readSourceJourney(session.sessionId)
  assert.equal(state.looks.length, 3)
  assert.equal(state.looks[2].via, 'api')
  assert.equal(runtime.readSourceJourney(other.sessionId).looks.length, 0, 'sessions never share a journey')

  const created = runtime.createSourceChange(session.sessionId, {
    title: '让方块右键时发出声音',
    current: '右键后什么都不会发生',
    desired: '右键方块后播放一声清脆的提示音',
    target,
    modFiles: ['src/main/java/demo/Thing.java']
  })
  assert.equal(created.change.status, 'planned')
  assert.deepEqual(created.change.observedFiles, [])
  runtime.recordSourceFileEvidence(session.sessionId, ['src/main/java/demo/Other.java'])
  assert.equal(runtime.readSourceJourney(session.sessionId).changes[0].observedFiles.length, 0, 'unrelated files do not count')
  runtime.recordSourceFileEvidence(session.sessionId, ['src\\main\\java\\demo\\Thing.java'])
  state = runtime.readSourceJourney(session.sessionId)
  assert.equal(state.changes[0].observedFiles.length, 1)
  assert.equal(state.changes[0].observedFiles[0].path, 'src/main/java/demo/Thing.java')
  assert.equal(state.changes[0].status, 'planned', 'observed file changes do not rewrite the Agent-declared status')
  const updated = runtime.updateSourceChange(session.sessionId, created.change.id, { status: 'verifying' })
  assert.equal(updated.change.status, 'verifying')
  assert.throws(() => runtime.updateSourceChange(session.sessionId, 'missing-change', { status: 'done' }), /找不到这张改动卡/)
  assert.throws(() => runtime.createSourceChange(session.sessionId, { title: 'x', current: 'x', desired: 'x', modFiles: ['../outside.java'] }), /相对路径/)

  // Restart: a new runtime reading the same data root sees the persisted journey.
  runtime.close()
  const reopened = new FabricRuntime({ paths, version: 'journey-test' })
  assert.equal(reopened.readSourceJourney(session.sessionId).changes[0].observedFiles.length, 1)
  assert.equal(reopened.readSourceJourney(session.sessionId).looks.length, 3)
  assert.throws(() => reopened.recordSourceLook(session.sessionId, { via: 'tool', target: { kind: 'vanilla', className: 'demo.Unclaimed', mapping: 'mojmap' } }), /恢复/)
  reopened.resumeSession(session.sessionId)

  for (let index = 0; index < 170; index += 1) {
    reopened.recordSourceLook(session.sessionId, { via: 'tool', target: { kind: 'vanilla', className: `demo.C${index}`, mapping: 'mojmap', lineStart: 1, lineEnd: 2 }, reason: `看第 ${index} 处` })
  }
  for (let index = 0; index < 44; index += 1) {
    reopened.createSourceChange(session.sessionId, { title: `改动 ${index}`, current: '现在', desired: '以后' })
  }
  const capped = reopened.readSourceJourney(session.sessionId)
  assert.equal(capped.looks.length, 160)
  assert.equal(capped.changes.length, 40)
  reopened.close()
  runtime.close()
})

test('Source preparation is an explicit Fabric genSources job that makes sources readable', async () => {
  const base = path.join(await tmp('mc-source-prepare-'), 'mod')
  const created = await scaffoldCodeFirstMod({ projectPath: base, modId: 'source_prepare_demo', modName: 'Source Prepare Demo', mappings: 'mojmap', wrapper })
  assert.equal(created.project.valid, true, created.project.errors.join('; '))
  assert.equal(sourceStatus(base).ready, false, 'fixture starts without a Minecraft source jar')
  const dataRoot = path.join(await tmp('mc-source-prepare-data-'), 'data')
  const gradleHome = path.join(dataRoot, 'gradle-home')
  let requestedTasks: string[] = []
  const runtime = new FabricRuntime({
    paths: createRuntimePaths(dataRoot),
    version: 'source-prepare-test',
    toolchain: {
      status: async () => ({
        ok: true, platform: process.platform, node: process.version, java: { ok: true, path: process.execPath },
        gradleWrapper: true, target: undefined, remediation: [], storage: { gradleUserHome: gradleHome }
      }),
      startGradle: async (projectPath: string, task: string, events?: { onLog?: (stream: string, line: string) => void }) => {
        requestedTasks.push(task)
        const files = buildStubSources('mojmap')
        const targetDir = path.join(projectPath, '.gradle', 'loom-cache', 'prepared')
        mkdirSync(targetDir, { recursive: true })
        writeFileSync(path.join(targetDir, 'minecraft-project-1.21.4-mojmap-sources.jar'), createZip([...files].map(([entryPath, data]) => ({ path: entryPath, data }))))
        events?.onLog?.('gradle', 'fixture genSources finished')
        return spawn(process.execPath, ['-e', 'setTimeout(() => process.exit(0), 20)'], { windowsHide: true, stdio: 'ignore' })
      }
    } as never
  })
  const session = runtime.createSession({ name: 'prepare source', projectPath: base })
  const started = await runtime.startSourcePrepare(base, session.sessionId)
  assert.equal(started.ok, true)
  assert.ok(started.jobId)
  const settled = await runtime.waitForJob(started.jobId!, session.sessionId, 5000)
  assert.equal('status' in settled && settled.status, 'completed', JSON.stringify(settled))
  assert.deepEqual(requestedTasks, ['genSources'])
  assert.equal(('status' in settled && settled.kind), 'source_prepare')
  assert.equal(sourceStatus(base).ready, true)
  const station = readStationSource(base, 'one-tick', 'wake')
  assert.equal(station.ok, true, station.message)
  // Once the job persisted a ready source package, asking again is a no-op.
  const again = await runtime.startSourcePrepare(base, session.sessionId)
  assert.equal(again.alreadyReady, true)
  runtime.close()
})

async function readSseUntil(reader: ReadableStreamDefaultReader<Uint8Array>, decoder: TextDecoder, received: Array<{ event: string; data: Record<string, unknown> }>, state: { buffer: string }, predicate: () => boolean, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (!predicate() && Date.now() < deadline) {
    const chunk = await Promise.race([
      reader.read(),
      new Promise<{ done: true; value: undefined }>((resolve) => setTimeout(() => resolve({ done: true, value: undefined }), 160))
    ])
    if (!chunk.value) continue
    state.buffer += decoder.decode(chunk.value, { stream: true })
    const frames = state.buffer.split('\n\n')
    state.buffer = frames.pop() ?? ''
    for (const frame of frames) {
      const eventMatch = /^event:\s*(.+)$/m.exec(frame)
      const dataMatch = /^data:\s*(.+)$/m.exec(frame)
      if (eventMatch && dataMatch) received.push({ event: eventMatch[1].trim(), data: JSON.parse(dataMatch[1]) as Record<string, unknown> })
    }
  }
}

test('Source browser APIs read, search and push; the offline viewer stays read-only', async (t) => {
  const fixture = await projectWithSources('mojmap')
  const runtime = new FabricRuntime({ paths: createRuntimePaths(path.join(await tmp('mc-source-view-'), 'data')), version: 'source-view-test' })
  const session = runtime.createSession({ name: 'source view', projectPath: fixture.project })
  runtime.recordSourceLook(session.sessionId, {
    via: 'tool',
    target: { kind: 'vanilla', className: 'net.minecraft.client.Minecraft', mapping: 'mojmap', lineStart: 3, lineEnd: 5 },
    reason: '看看客户端入口'
  })
  const view = await startBrowserView(runtime, assets)
  const viewer = await startBrowserView(runtime, assets, 0, { viewer: true })
  t.after(async () => { runtime.close(); await view.close(); await viewer.close() })
  const auth = (url: string) => {
    const parsed = new URL(url)
    const token = new URLSearchParams(parsed.hash.slice(1)).get('token')!
    return { origin: parsed.origin, token, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-modcrafting-session': session.sessionId, 'x-modcrafting-backend': runtime.backendId } }
  }
  const live = auth(view.url)
  const readOnly = auth(viewer.url)
  const call = async (body: unknown) => (await fetch(live.origin + '/api/action', { method: 'POST', headers: live.headers, body: JSON.stringify(body) })).json()
  const callViewer = async (body: unknown) => (await fetch(readOnly.origin + '/api/action', { method: 'POST', headers: readOnly.headers, body: JSON.stringify(body) })).json()

  const overview = await call({ operation: 'source_overview' })
  assert.equal(overview.ok, true)
  assert.equal(overview.source.ready, true)
  assert.equal(overview.journey.looks.length, 1)
  assert.equal(overview.journeys.length, SOURCE_JOURNEYS.length)

  const station = await call({ operation: 'source_station', journeyId: 'one-tick', stationId: 'advance' })
  assert.equal(station.ok, true)
  assert.equal(station.guide.station.title, '先让时间往前走')
  assert.ok(station.source?.code.includes('tick'))

  const search = await call({ operation: 'source_search', query: '登记物品' })
  assert.equal(search.ok, true)
  assert.ok(search.guides.length > 0)
  const direct = await call({ operation: 'source_read', kind: 'vanilla', className: 'net.minecraft.client.Minecraft' })
  assert.equal(direct.ok, true)
  assert.ok(direct.source.code.includes('class Minecraft'))

  const outsideRoot = path.join(await tmp('mc-source-outside-'), 'other')
  await mkdir(outsideRoot, { recursive: true })
  await writeFile(path.join(outsideRoot, 'Secret.java'), 'class Secret { String value = "PRIVATE_SENTINEL"; }\n')
  const forbidden = await call({ operation: 'source_read', kind: 'mod', projectPath: outsideRoot, path: 'Secret.java' })
  assert.equal(forbidden.ok, false)
  assert.equal(forbidden.code, 'SOURCE_PROJECT_FORBIDDEN')
  const forbiddenOverview = await call({ operation: 'source_overview', projectPath: outsideRoot })
  assert.equal(forbiddenOverview.code, 'SOURCE_PROJECT_FORBIDDEN')

  const sseUrl = `${live.origin}/api/events?token=${encodeURIComponent(live.token)}&backendId=${encodeURIComponent(runtime.backendId)}&sessionId=${encodeURIComponent(session.sessionId)}`
  const controller = new AbortController()
  const sse = await fetch(sseUrl, { signal: controller.signal })
  const reader = sse.body!.getReader()
  const received: Array<{ event: string; data: Record<string, unknown> }> = []
  const sseState = { buffer: '' }
  const sseDecoder = new TextDecoder()
  await readSseUntil(reader, sseDecoder, received, sseState, () => received.some((item) => item.event === 'connected'))
  runtime.createSourceChange(session.sessionId, { title: '右边会出现提示', current: '右键无反应', desired: '右键出现提示', status: 'planned' })
  await readSseUntil(reader, sseDecoder, received, sseState, () => received.some((item) => item.event === 'source_updated'))
  const sourceEvent = received.find((item) => item.event === 'source_updated')
  assert.ok(sourceEvent)
  assert.equal((sourceEvent!.data.journey as { changes: unknown[] }).changes.length, 1)
  controller.abort()

  const viewerOverview = await callViewer({ operation: 'source_overview' })
  assert.equal(viewerOverview.ok, true)
  assert.equal(viewerOverview.viewer, true)
  assert.equal(viewerOverview.journey.looks.length, 1)
  const rejected = await callViewer({ operation: 'source_prepare' })
  assert.equal(rejected.ok, false)
  assert.equal(rejected.code, 'VIEWER_READONLY')
  const viewerStation = await callViewer({ operation: 'source_station', journeyId: 'one-tick', stationId: 'advance' })
  assert.equal(viewerStation.ok, true)
})
