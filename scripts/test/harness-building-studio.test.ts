import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { assertBuildId, prepareStudioInbox, readStudioDiscovery, readStudioOutbox, resolveStudioApplySource, studioRequest, StudioError, validateStudioSize } from '../../packages/modcrafting-core/src/building-studio.ts'

test('Studio inbox copies a structure with a sha manifest and rejects unsafe ids/paths', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'modcrafting-studio-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const game = path.join(root, 'game')
  await mkdir(game)
  const source = path.join(root, 'source.nbt')
  await writeFile(source, 'fixture-nbt')
  const inbox = prepareStudioInbox(game, 'cottage_01', source)
  assert.equal(existsSync(inbox.structurePath), true)
  assert.equal(inbox.sha256, createHash('sha256').update('fixture-nbt').digest('hex'))
  const manifest = JSON.parse(readFileSync(inbox.manifestPath, 'utf8')) as Record<string, unknown>
  assert.equal(manifest.buildId, 'cottage_01')
  assert.equal(manifest.sha256, inbox.sha256)
  assert.throws(() => prepareStudioInbox(game, 'cottage_01', 'relative.nbt'), (error: unknown) => error instanceof StudioError && error.code === 'INVALID_STRUCTURE_PATH')
  assert.throws(() => prepareStudioInbox(game, 'Bad-ID', source), (error: unknown) => error instanceof StudioError && error.code === 'INVALID_BUILD_ID')
  assert.throws(() => assertBuildId('../escape'), (error: unknown) => error instanceof StudioError && error.code === 'INVALID_BUILD_ID')
})

test('Studio discovery and loopback requests enforce the token and route allowlist', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'modcrafting-studio-http-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const seen: string[] = []
  const server = createServer(async (request, response) => {
    seen.push(`${request.method} ${request.url}`)
    assert.equal(request.headers.authorization, 'Bearer fixture-token')
    let text = ''
    for await (const part of request) text += String(part)
    response.setHeader('content-type', 'application/json')
    if (request.url === '/v1/studio/status') response.end(JSON.stringify({ ok: true, protocol: 1, ready: true }))
    else response.end(JSON.stringify({ ok: true, echoed: text ? JSON.parse(text) : {} }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  const port = (server.address() as { port: number }).port
  await writeFile(path.join(root, 'modcrafting-builder.json'), JSON.stringify({ port, token: 'fixture-token', protocol: 1, modVersion: '0.1.0' }))
  const discovery = readStudioDiscovery(root)
  assert.ok(discovery)
  const status = await studioRequest(discovery, 'GET', '/v1/studio/status', undefined, 2000)
  assert.equal(status.ok, true)
  assert.equal(status.data.ready, true)
  const opened = await studioRequest(discovery, 'POST', '/v1/studio/open', { buildId: 'cottage_01', force: false }, 2000)
  assert.equal(opened.ok, true)
  assert.deepEqual(opened.data.echoed, { buildId: 'cottage_01', force: false })
  const blocked = await studioRequest(discovery, 'GET', '/v1/other', undefined, 2000)
  assert.equal(blocked.ok, false)
  assert.match(blocked.error || '', /not allowed/)
  assert.deepEqual(seen, ['GET /v1/studio/status', 'POST /v1/studio/open'])
})

function writeStudioOutbox(game: string, buildId: string, bytes: string, options: { manifest?: boolean; createdAt?: string; sha256?: string } = {}): string {
  const directory = path.join(game, 'modcrafting-studio', 'outbox', buildId)
  mkdirSync(directory, { recursive: true })
  const structurePath = path.join(directory, 'structure.nbt')
  writeFileSync(structurePath, bytes)
  if (options.manifest !== false) {
    writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({
      version: 1,
      buildId,
      sha256: options.sha256 ?? createHash('sha256').update(bytes).digest('hex'),
      createdAt: options.createdAt ?? new Date(Date.now() + 60_000).toISOString()
    }))
  }
  return structurePath
}

test('Studio apply uses the latest commit unless an explicit structure is supplied', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-studio-apply-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const game = path.join(root, 'game')
  await mkdir(game)
  const source = path.join(root, 'source.nbt')
  writeFileSync(source, 'fixture-inbox')
  prepareStudioInbox(game, 'cottage_01', source)

  const beforeCommit = resolveStudioApplySource(game, 'cottage_01')
  assert.deepEqual(beforeCommit, { source: 'latest', fromCommit: false })

  const outbox = writeStudioOutbox(game, 'cottage_01', 'fixture-outbox')
  const afterCommit = resolveStudioApplySource(game, 'cottage_01')
  assert.equal(afterCommit.source, 'inbox')
  assert.equal(afterCommit.fromCommit, true)
  assert.equal(afterCommit.structurePath, outbox)

  const explicit = resolveStudioApplySource(game, 'cottage_01', source)
  assert.deepEqual(explicit, { source: 'inbox', structurePath: source, fromCommit: false })

  assert.throws(() => resolveStudioApplySource(game, 'Bad-ID'), (error: unknown) => error instanceof StudioError && error.code === 'INVALID_BUILD_ID')
})

test('Studio apply keeps a newer import over an older commit', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-studio-fresh-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const game = path.join(root, 'game')
  await mkdir(game)
  const source = path.join(root, 'source.nbt')
  writeFileSync(source, 'fixture-import-v2')
  prepareStudioInbox(game, 'cottage_01', source)
  const outbox = writeStudioOutbox(game, 'cottage_01', 'fixture-commit-v1', { createdAt: '2000-01-01T00:00:00.000Z' })

  const stale = resolveStudioApplySource(game, 'cottage_01')
  assert.deepEqual(stale, { source: 'inbox', fromCommit: false })
  assert.equal(readFileSync(path.join(game, 'modcrafting-studio', 'inbox', 'cottage_01', 'structure.nbt'), 'utf8'), 'fixture-import-v2')

  writeStudioOutbox(game, 'cottage_01', 'fixture-commit-v2')
  const fresh = resolveStudioApplySource(game, 'cottage_01')
  assert.equal(fresh.fromCommit, true)
  assert.equal(fresh.structurePath, outbox)

  const explicit = resolveStudioApplySource(game, 'cottage_01', source)
  assert.deepEqual(explicit, { source: 'inbox', structurePath: source, fromCommit: false })
})

test('Studio apply refuses a tampered latest commit and ignores a stale one', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-studio-tamper-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const game = path.join(root, 'game')
  await mkdir(game)
  const source = path.join(root, 'source.nbt')
  writeFileSync(source, 'fixture-inbox')
  prepareStudioInbox(game, 'cottage_01', source)
  const originalSha = createHash('sha256').update('original-commit').digest('hex')

  writeStudioOutbox(game, 'cottage_01', 'tampered-commit', { sha256: originalSha })
  assert.throws(() => resolveStudioApplySource(game, 'cottage_01'), (error: unknown) => error instanceof StudioError && error.code === 'HASH_MISMATCH')

  writeStudioOutbox(game, 'cottage_01', 'tampered-commit', { sha256: originalSha, createdAt: '2000-01-01T00:00:00.000Z' })
  assert.deepEqual(resolveStudioApplySource(game, 'cottage_01'), { source: 'inbox', fromCommit: false })
})

test('Studio apply ignores an outbox without a manifest', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-studio-structure-only-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const game = path.join(root, 'game')
  await mkdir(game)
  const source = path.join(root, 'source.nbt')
  writeFileSync(source, 'fixture-inbox')
  prepareStudioInbox(game, 'cottage_01', source)

  writeStudioOutbox(game, 'cottage_01', 'structure-only', { manifest: false })
  assert.equal(readStudioOutbox(game, 'cottage_01'), null)
  assert.deepEqual(resolveStudioApplySource(game, 'cottage_01'), { source: 'latest', fromCommit: false })
})

test('Studio Java resolver prefers the latest commit only when it is current', async (t) => {
  const javac = spawnSync('javac', ['-version'], { encoding: 'utf8', windowsHide: true })
  if (javac.error) {
    t.skip('javac is not available')
    return
  }
  const root = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-studio-source-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const classes = path.join(root, 'classes')
  const source = path.resolve('builder-mod/src/main/java/com/modcrafting/builder/StudioSource.java')
  const probe = path.resolve('scripts/test/fixtures/java/com/modcrafting/builder/StudioSourceProbe.java')
  const compile = spawnSync('javac', ['-d', classes, source, probe], { encoding: 'utf8', windowsHide: true })
  assert.equal(compile.status, 0, compile.stderr)

  const inboxDirectory = path.join(root, 'inbox')
  const outboxDirectory = path.join(root, 'outbox')
  mkdirSync(inboxDirectory)
  mkdirSync(outboxDirectory)
  const inbox = path.join(inboxDirectory, 'inbox.nbt')
  const outbox = path.join(outboxDirectory, 'outbox.nbt')
  writeFileSync(inbox, 'inbox')
  writeFileSync(outbox, 'outbox')
  const stamp = (directory: string, createdAt: string) => writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({ createdAt }))
  const run = (mode: string) => spawnSync('java', ['-cp', classes, 'com.modcrafting.builder.StudioSourceProbe', inbox, outbox, mode], { encoding: 'utf8', windowsHide: true })

  stamp(inboxDirectory, '2026-11-29T10:00:00Z')
  stamp(outboxDirectory, '2026-11-29T11:00:00Z')
  const latest = run('latest')
  assert.equal(latest.status, 0, latest.stderr)
  assert.equal(latest.stdout.trim(), 'outbox|outbox.nbt')

  stamp(inboxDirectory, '2026-11-29T12:00:00Z')
  assert.equal(run('latest').stdout.trim(), 'inbox|inbox.nbt')

  unlinkSync(path.join(outboxDirectory, 'manifest.json'))
  assert.equal(run('latest').stdout.trim(), 'inbox|inbox.nbt')

  stamp(outboxDirectory, '2026-11-29T11:00:00Z')
  assert.equal(run('inbox').stdout.trim(), 'inbox|inbox.nbt')
  assert.equal(run('bogus').stdout.trim(), 'inbox|inbox.nbt')

  unlinkSync(outbox)
  assert.equal(run('latest').stdout.trim(), 'inbox|inbox.nbt')
})

test('Blank studio plots accept only sizes the builder will also accept', async (t) => {
  assert.deepEqual(validateStudioSize({ x: 16, y: 8, z: 16 }), { x: 16, y: 8, z: 16 })
  assert.throws(() => validateStudioSize({ x: 0, y: 8, z: 16 }), /1–192/)
  assert.throws(() => validateStudioSize({ x: 193, y: 8, z: 16 }), /1–192/)
  assert.throws(() => validateStudioSize({ x: 1.5, y: 8, z: 16 }), /1–192/)
  assert.throws(() => validateStudioSize({ x: 192, y: 192, z: 192 }), /体积/)

  const javac = spawnSync('javac', ['-version'], { encoding: 'utf8', windowsHide: true })
  if (javac.error) {
    t.skip('javac is not available')
    return
  }
  const root = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-studio-size-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const classes = path.join(root, 'classes')
  const source = path.resolve('builder-mod/src/main/java/com/modcrafting/builder/StudioSize.java')
  const probe = path.resolve('scripts/test/fixtures/java/com/modcrafting/builder/StudioSizeProbe.java')
  const compile = spawnSync('javac', ['-d', classes, source, probe], { encoding: 'utf8', windowsHide: true })
  assert.equal(compile.status, 0, compile.stderr)
  const run = (x: string, y: string, z: string) => spawnSync('java', ['-cp', classes, 'com.modcrafting.builder.StudioSizeProbe', x, y, z], { encoding: 'utf8', windowsHide: true })

  assert.equal(run('16', '8', '16').stdout.trim(), 'ok|16x8x16')
  assert.equal(run('0', '8', '16').stdout.trim().startsWith('reject|'), true)
  assert.equal(run('193', '8', '16').stdout.trim().startsWith('reject|'), true)
  assert.equal(run('192', '192', '192').stdout.trim().startsWith('reject|'), true)
})

test('Studio reveal follows the compiler order and falls back when it is stale', async (t) => {
  const javac = spawnSync('javac', ['-version'], { encoding: 'utf8', windowsHide: true })
  if (javac.error) {
    t.skip('javac is not available')
    return
  }
  const root = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-studio-reveal-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const classes = path.join(root, 'classes')
  const source = path.resolve('builder-mod/src/main/java/com/modcrafting/builder/StudioReveal.java')
  const probe = path.resolve('scripts/test/fixtures/java/com/modcrafting/builder/StudioRevealProbe.java')
  const compile = spawnSync('javac', ['-d', classes, source, probe], { encoding: 'utf8', windowsHide: true })
  assert.equal(compile.status, 0, compile.stderr)
  const run = (positions: string, explicit: string) => spawnSync('java', ['-cp', classes, 'com.modcrafting.builder.StudioRevealProbe', positions, explicit], { encoding: 'utf8', windowsHide: true }).stdout.trim()

  // File order is irrelevant: an explicit order wins, whatever the positions were listed as.
  assert.equal(run('0,0,0;0,1,0;0,2,0', '0,2,0;0,0,0;0,1,0'), 'compiler|0,2,0;0,0,0;0,1,0')
  // Bottom-up, then back-to-front, then west-to-east.
  assert.equal(run('2,0,1;0,1,0;1,0,0;0,0,1', '-'), 'geometric|1,0,0;0,0,1;2,0,1;0,1,0')
  // A stale file (different positions) falls back instead of placing phantom blocks.
  assert.equal(run('0,0,0;0,1,0', '5,5,5;6,6,6'), 'geometric|0,0,0;0,1,0')
  // A short file is stale too.
  assert.equal(run('0,0,0;0,1,0', '0,1,0'), 'geometric|0,0,0;0,1,0')
  // Duplicates in the explicit order are rejected as malformed.
  assert.equal(run('0,0,0;0,1,0', '0,1,0;0,1,0'), 'geometric|0,0,0;0,1,0')
})

test('Studio outbox is read only from the session game directory', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-studio-outbox-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const missing = readStudioOutbox(root, 'missing_build')
  assert.equal(missing, null)
  const directory = path.join(root, 'modcrafting-studio', 'outbox', 'cottage_01')
  await mkdir(directory, { recursive: true })
  writeFileSync(path.join(directory, 'structure.nbt'), 'fixture-outbox')
  writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({ buildId: 'cottage_01', blockCount: 1 }))
  const outbox = readStudioOutbox(root, 'cottage_01')
  assert.ok(outbox)
  assert.equal(outbox.structurePath, path.join(directory, 'structure.nbt'))
  assert.equal(outbox.manifest.blockCount, 1)
})
