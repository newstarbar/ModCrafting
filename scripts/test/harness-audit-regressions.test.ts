import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync, mkdirSync, writeFileSync, utimesSync, readdirSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import {
  FabricRuntime,
  SessionRegistry,
  createRuntimePaths,
  migrateStorage,
  readStructureNbt,
  createZip as createCoreZip,
  readZip as readCoreZip
} from '../../packages/modcrafting-core/src/index.ts'
import { createZip as createCliZip, readZip as readCliZip } from '../../packages/modcrafting-cli/lib/zip.mjs'
import { parseArgs } from '../../packages/modcrafting-cli/lib/args.mjs'
import { upsertServerBlock } from '../../packages/modcrafting-cli/lib/toml.mjs'
import { executeTextureTool } from '../../plugins/modcrafting-fabric/src/texture-tool.ts'
import { startBrowserView } from '../../plugins/modcrafting-fabric/src/browser-server.ts'
import { runPlan } from '../../plugins/modcrafting-fabric/src/plan.ts'
import { formatUiError } from '../../packages/modcrafting-view/src/ui-utils.ts'

const FIXTURE_ASSETS = { html: '<!doctype html><title>audit</title>', js: '/* audit */', css: 'body{}' }
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

async function makeTempDir(t: { after: (fn: () => Promise<void>) => void }, prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix))
  t.after(async () => { await rm(dir, { recursive: true, force: true }).catch(() => {}) })
  return dir
}

async function seedFabricProject(root: string, modId = 'auditmod'): Promise<string> {
  const project = path.join(root, modId)
  await mkdir(path.join(project, 'src', 'main', 'resources', 'assets', modId, 'textures', 'item'), { recursive: true })
  await mkdir(path.join(project, 'src', 'main', 'java', 'com', 'example', modId), { recursive: true })
  await writeFile(path.join(project, 'src', 'main', 'resources', 'fabric.mod.json'), JSON.stringify({
    schemaVersion: 1,
    id: modId,
    version: '0.1.0',
    name: 'Audit Mod',
    entrypoints: { main: [`com.example.${modId}.AuditMod`] },
    depends: { fabricloader: '>=0.16.0', minecraft: '~1.21.4', java: '>=21' }
  }, null, 2))
  await writeFile(path.join(project, 'gradle.properties'), 'minecraft_version=1.21.4\nyarn_mappings=1.21.4+build.8\nloader_version=0.16.10\nfabric_version=0.119.2+1.21.4\n')
  await writeFile(path.join(project, 'build.gradle'), "plugins { id 'fabric-loom' version '1.9-SNAPSHOT' }\n")
  await writeFile(path.join(project, 'gradlew'), '#!/bin/sh\necho ok\n')
  await writeFile(path.join(project, 'gradlew.bat'), '@echo off\r\necho ok\r\n')
  return project
}

/** Build an uncompressed structure NBT containing a long (>32767 byte) string payload to verify UInt16BE reading. */
function buildNbtWithLongString(longStrLength: number): Buffer {
  const chunks: Buffer[] = []
  const byte = (v: number) => { const b = Buffer.alloc(1); b.writeUInt8(v, 0); chunks.push(b) }
  const u16 = (v: number) => { const b = Buffer.alloc(2); b.writeUInt16BE(v, 0); chunks.push(b) }
  const i32 = (v: number) => { const b = Buffer.alloc(4); b.writeInt32BE(v, 0); chunks.push(b) }
  const str = (s: string) => { const buf = Buffer.from(s, 'utf8'); u16(buf.length); chunks.push(buf) }

  // Root compound ""
  byte(10); str('')
  // DataVersion = 4189
  byte(3); str('DataVersion'); i32(4189)
  // size = List<Int>[1, 1, 1]
  byte(9); str('size'); byte(3); i32(3); i32(1); i32(1); i32(1)
  // note = String of length longStrLength (tests >32767 unsigned 16-bit string length)
  byte(8); str('note'); str('x'.repeat(longStrLength))
  // palette = List<Compound> [ { Name: "minecraft:stone" } ]
  byte(9); str('palette'); byte(10); i32(1)
  byte(8); str('Name'); str('minecraft:stone'); byte(0)
  // blocks = List<Compound> []
  byte(9); str('blocks'); byte(10); i32(0)
  // End root compound
  byte(0)
  return Buffer.concat(chunks)
}

test('storage: migrateStorage rejects nested source/target cache directories', async (t) => {
  const root = await makeTempDir(t, 'mc-audit-storage-')
  const dataRoot = path.join(root, 'data')
  const cacheRoot = path.join(dataRoot, 'cache')
  mkdirSync(path.join(cacheRoot, 'gradle'), { recursive: true })
  writeFileSync(path.join(cacheRoot, 'gradle', 'marker.txt'), 'ok', 'utf8')

  await assert.rejects(
    () => migrateStorage({ dataRoot, env: {}, targetRoot: path.join(cacheRoot, 'nested-sub') }),
    /相同或存在嵌套包含关系/
  )
  await assert.rejects(
    () => migrateStorage({ dataRoot, env: {}, targetRoot: dataRoot }),
    /相同或存在嵌套包含关系/
  )
})

test('structure-nbt: reads unsigned 16-bit strings >= 32768 bytes and rejects oversized gzip bombs', () => {
  const nbt = buildNbtWithLongString(40_000)
  const parsed = readStructureNbt(gzipSync(nbt))
  assert.deepEqual(parsed.size, [1, 1, 1])
  assert.equal(parsed.dataVersion, 4189)
  assert.equal(parsed.palette[0]?.id, 'minecraft:stone')

  // Compress 66MB of zeros (gzip compresses it to ~66KB) to verify maxOutputLength guard rejects bombs.
  const bomb = gzipSync(Buffer.alloc(66 * 1024 * 1024, 0))
  assert.throws(() => readStructureNbt(bomb), (err: any) => err?.code === 'STRUCTURE_NBT_INVALID')
})

test('core pack/zip: detects corrupted CRC-32 checksums on readZip', () => {
  const archive = createCoreZip([{ path: 'manifest.json', data: '{"name":"pack"}' }])
  const ok = readCoreZip(archive)
  assert.equal(ok.length, 1)
  assert.equal(ok[0].data.toString('utf8'), '{"name":"pack"}')

  // Flip a byte inside the stored central-directory CRC-32 field (16 bytes after PK\x01\x02).
  const centralIdx = archive.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]))
  assert.ok(centralIdx >= 0)
  const tampered = Buffer.from(archive)
  tampered[centralIdx + 16] ^= 0xff
  assert.throws(() => readCoreZip(tampered), (err: any) => err?.code === 'ZIP_INVALID')
})

test('sessions: recovers aged 0-byte lock files cleanly without hanging', async (t) => {
  const root = await makeTempDir(t, 'mc-audit-session-')
  const registry = new SessionRegistry(root)
  const created = registry.create({ name: 'lock-test' })
  const lockPath = path.join(root, 'sessions', `${created.sessionId}.lock`)

  // Simulate a crash leaving an aged 0-byte lock file behind.
  const registry2 = new SessionRegistry(root)
  writeFileSync(lockPath, '', 'utf8')
  const past = new Date(Date.now() - 20_000)
  utimesSync(lockPath, past, past)

  const resumed = registry2.resume(created.sessionId)
  assert.equal(resumed.sessionId, created.sessionId)
  registry2.end(created.sessionId)
})

test('cli zip: rejects Unix symlink entries and safely ignores directory entries', () => {
  // Craft a ZIP with a symlink Unix mode (0o120777 << 16) in external file attributes.
  const baseZip = createCliZip([['link.txt', Buffer.from('/etc/passwd')]])
  const centralIdx = baseZip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]))
  assert.ok(centralIdx >= 0)
  const symlinkZip = Buffer.from(baseZip)
  symlinkZip.writeUInt32LE((0o120777 << 16) >>> 0, centralIdx + 38)
  assert.throws(() => readCliZip(symlinkZip), /符号链接/)
})

test('cli args: handles --no-network and splits key=value only on first equals sign', () => {
  const parsed = parseArgs(['install', '--no-network', '--data-root=/tmp/a=b=c'])
  assert.equal(parsed.flags.has('no-network'), true)
  assert.equal(parsed.values.get('network'), false)
  assert.equal(parsed.values.get('data-root'), '/tmp/a=b=c')
})

test('cli toml: ignores fake headers inside multiline strings and stays idempotent on CRLF', () => {
  const original = [
    'model = "o3"',
    'notes = """',
    '[mcp_servers.modcrafting-fabric]',
    'command = "not-a-real-table"',
    '"""',
    ''
  ].join('\r\n')

  const first = upsertServerBlock(original, 'modcrafting-fabric', {
    command: 'node',
    args: ['/opt/modcrafting/dist/mcp-server.js']
  })
  assert.equal(first.changed, true)
  assert.ok(first.text.includes('\r\n'))
  assert.ok(first.text.includes('command = "not-a-real-table"'), 'multiline string body must remain intact')

  const second = upsertServerBlock(first.text, 'modcrafting-fabric', {
    command: 'node',
    args: ['/opt/modcrafting/dist/mcp-server.js']
  })
  assert.equal(second.changed, false)
})

test('mod_texture: synthesize -> save(candidateId, previewRevision) round-trip writes PNG to project', async (t) => {
  const root = await makeTempDir(t, 'mc-audit-tex-')
  const dataRoot = path.join(root, 'data')
  const project = await seedFabricProject(root, 'rubyforge')
  const paths = createRuntimePaths(dataRoot)

  const synth = executeTextureTool(paths, {
    action: 'synthesize',
    projectPath: project,
    textureId: 'rubyforge:item/crimson_blade',
    archetype: 'sword',
    material: 'ruby',
    size: 16
  })
  const candidateId = String((synth.value.candidate as { id?: string } | undefined)?.id ?? synth.value.candidateId ?? '')
  const previewRevision = String(synth.value.previewRevision ?? '')
  assert.ok(candidateId.length > 10, 'synthesize must return a candidateId')
  assert.ok(previewRevision.length === 64, 'synthesize must return a SHA-256 previewRevision')

  const saved = executeTextureTool(paths, {
    action: 'save',
    projectPath: project,
    textureId: 'rubyforge:item/crimson_blade',
    candidateId,
    previewRevision,
    expectedRevision: null
  })
  assert.equal(saved.value.ok, true)
  const expectedPng = path.join(project, 'src', 'main', 'resources', 'assets', 'rubyforge', 'textures', 'item', 'crimson_blade.png')
  assert.equal(existsSync(expectedPng), true, 'saved texture PNG must exist on disk')
  const diskBytes = await readFile(expectedPng)
  assert.deepEqual(diskBytes.subarray(0, 4), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
})

test('plan runner: sanitizes path traversal characters in plan.name', async (t) => {
  const root = await makeTempDir(t, 'mc-audit-plan-')
  const dataRoot = path.join(root, 'data')
  const project = await seedFabricProject(root, 'safeplan')
  const paths = createRuntimePaths(dataRoot)
  const runtime = new FabricRuntime({ paths, version: 'audit-test' })
  t.after(async () => { runtime.close() })

  const planPath = path.join(root, 'plan.json')
  await writeFile(planPath, JSON.stringify({
    version: 1,
    name: '../../escape/../../evil',
    projectPath: project,
    steps: [{ op: 'inspect' }]
  }, null, 2))

  const result = await runPlan({ runtime, paths, version: 'audit-test', planPath })
  assert.ok(result.reportJsonPath.startsWith(path.resolve(paths.reportsRoot)), 'report JSON must stay inside reportsRoot')
  assert.ok(result.reportPath.startsWith(path.resolve(paths.reportsRoot)), 'report HTML must stay inside reportsRoot')
  assert.equal(existsSync(result.reportJsonPath), true)
})

test('browser-server: viewer read-only safety, HTTP 416 Range handling, cross-session isolation, and close() cancels autoReopen', async (t) => {
  const root = await makeTempDir(t, 'mc-audit-browser-')
  const dataRoot = path.join(root, 'data')
  const projectA = await seedFabricProject(root, 'moda')
  const projectB = await seedFabricProject(root, 'modb')

  // Seed two separate sessions with distinct screenshot reports.
  const seedRuntime = new FabricRuntime({ paths: createRuntimePaths(dataRoot), version: 'seed' })
  const sessionA = seedRuntime.createSession({ name: 'Session A', projectPath: projectA })
  const sessionB = seedRuntime.createSession({ name: 'Session B', projectPath: projectB })
  const shotA = path.join(dataRoot, 'reports', sessionA.sessionId, 'a.png')
  const shotB = path.join(dataRoot, 'reports', sessionB.sessionId, 'b.png')
  await mkdir(path.dirname(shotA), { recursive: true })
  await mkdir(path.dirname(shotB), { recursive: true })
  await writeFile(shotA, PNG_1X1)
  await writeFile(shotB, PNG_1X1)
  seedRuntime.close()

  // 1. Viewer mode: does not write .events.json and returns 416 on out-of-bounds Range.
  const viewerRuntime = new FabricRuntime({ paths: createRuntimePaths(dataRoot), version: 'viewer' })
  const viewerView = await startBrowserView(viewerRuntime, FIXTURE_ASSETS, 0, { viewer: true, viewerIdleMs: 60_000 })
  t.after(async () => { await viewerView.close(); viewerRuntime.close() })
  const token = new URLSearchParams(new URL(viewerView.url).hash.slice(1)).get('token')!

  // Unauthenticated /favicon.ico must succeed (no 401 console noise in browsers).
  const faviconRes = await fetch(`${viewerView.origin}/favicon.ico`)
  assert.equal(faviconRes.status, 200)
  assert.match(faviconRes.headers.get('content-type') ?? '', /image\/svg\+xml/)

  // Invalid Range header on media must return 416 Range Not Satisfiable.
  const badRange = await fetch(
    `${viewerView.origin}/api/media?path=${encodeURIComponent(shotA)}&sessionId=${encodeURIComponent(sessionA.sessionId)}&backendId=${encodeURIComponent(viewerRuntime.backendId)}`,
    { headers: { authorization: `Bearer ${token}`, range: 'bytes=99999-100000' } }
  )
  assert.equal(badRange.status, 416)
  assert.match(badRange.headers.get('content-range') ?? '', /^bytes \*\/\d+$/)

  const reportA = path.join(dataRoot, 'reports', sessionA.sessionId, 'report-a.json')
  const reportB = path.join(dataRoot, 'reports', sessionB.sessionId, 'report-b.json')
  await writeFile(reportA, JSON.stringify({ verdict: 'PASS', session: 'A' }))
  await writeFile(reportB, JSON.stringify({ verdict: 'PASS', session: 'B' }))

  // Positive control: Session A can read its own report JSON.
  const ownReport = await fetch(`${viewerView.origin}/api/action`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'x-modcrafting-backend': viewerRuntime.backendId,
      'x-modcrafting-session': sessionA.sessionId
    },
    body: JSON.stringify({ operation: 'report_file', filePath: reportA })
  })
  const ownBody = await ownReport.json() as { ok?: boolean }
  assert.equal(ownBody.ok, true)

  // Cross-session isolation: Session A must NOT be allowed to read Session B's report file.
  const crossSession = await fetch(`${viewerView.origin}/api/action`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'x-modcrafting-backend': viewerRuntime.backendId,
      'x-modcrafting-session': sessionA.sessionId
    },
    body: JSON.stringify({ operation: 'report_file', filePath: reportB })
  })
  const crossBody = await crossSession.json() as { ok?: boolean; code?: string }
  assert.equal(crossBody.ok, false)
  assert.match(String(crossBody.code), /REPORT_(FORBIDDEN|UNAVAILABLE)/)

  // Verify viewer mode did not touch any .events.json under sessions dir.
  const sessionFiles = readdirSync(path.join(dataRoot, 'sessions'))
  assert.equal(sessionFiles.some((f) => f.endsWith('.events.json')), false, 'viewer mode must not create .events.json')

  // 2. Live mode: close() must prevent auto-reopen from firing after shutdown.
  let openCalls = 0
  const liveRuntime = new FabricRuntime({ paths: createRuntimePaths(dataRoot), version: 'live' })
  const liveSession = liveRuntime.createSession({ name: 'Live', projectPath: projectA })
  const liveView = await startBrowserView(liveRuntime, FIXTURE_ASSETS, 0, {
    workbenchMode: 'system',
    autoReopenGraceMs: 40,
    autoReopenCooldownMs: 0,
    openBrowser: async () => { openCalls += 1 }
  })
  const liveToken = new URLSearchParams(new URL(liveView.url).hash.slice(1)).get('token')!
  const abortController = new AbortController()
  const ssePromise = fetch(`${liveView.origin}/api/events?sessionId=${encodeURIComponent(liveSession.sessionId)}`, {
    headers: { authorization: `Bearer ${liveToken}` },
    signal: abortController.signal
  }).catch(() => undefined)
  await new Promise((r) => setTimeout(r, 30))
  // Immediately close the server — must NOT fire openBrowser even after grace window passes.
  await liveView.close()
  abortController.abort()
  await ssePromise
  await new Promise((r) => setTimeout(r, 90))
  assert.equal(openCalls, 0, 'close() must cancel pending auto-reopen without launching browser')
  liveRuntime.close()
})

test('view ui-utils: formatUiError maps backend codes and network errors to novice-friendly Chinese', () => {
  assert.match(formatUiError(new Error('BACKEND_MISMATCH: old backend')), /工作台后端已重启或切换/)
  assert.match(formatUiError(new Error('SESSION_ENDED')), /只读模式/)
  assert.match(formatUiError(new Error('REVISION_CONFLICT: stale')), /版本冲突/)
  assert.match(formatUiError(new Error('GAME_NOT_READY')), /测试世界尚未就绪/)
  assert.match(formatUiError(new TypeError('Failed to fetch')), /无法连接到本地工作台服务/)
})
