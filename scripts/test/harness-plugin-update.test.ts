import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  PLUGIN_UPDATE_ERRORS,
  comparePluginVersions,
  isNewerPluginVersion,
  parsePluginReleasePayload,
  parsePluginVersion,
  pluginReleaseApiBase,
  pluginVersionFromTag,
  trimPluginReleaseNotes,
  type PluginUpdateStatus
} from '../../packages/modcrafting-core/src/plugin-update.ts'
import { FabricRuntime, createRuntimePaths } from '../../packages/modcrafting-core/src/index.ts'
import { PluginUpdateService, type PluginUpdateController } from '../../plugins/modcrafting-fabric/src/plugin-update-service.ts'
import { startBrowserView } from '../../plugins/modcrafting-fabric/src/browser-server.ts'

const ASSETS = { html: '<!doctype html><title>update fixture</title>', js: '/* fixture */', css: '' }

function payload(version: string) {
  return {
    tag_name: `v${version}`,
    name: `ModCrafting v${version}`,
    draft: false,
    prerelease: false,
    published_at: '2026-12-19T00:00:00Z',
    html_url: `https://github.com/newstarbar/ModCrafting/releases/tag/v${version}`,
    body: `## 更新\n- 新版本 ${version}\n`
  }
}

function response(body: unknown, { status = 200, etag = '"etag-1"' }: { status?: number; etag?: string | null } = {}): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name: string) => name.toLowerCase() === 'etag' ? etag : null },
    json: async () => body
  } as unknown as Response
}

function cliSource(kind: 'success' | 'fail' | 'slow', stateFile: string): string {
  const header = `import { readFileSync, writeFileSync } from 'node:fs'\n`
  if (kind === 'fail') {
    return `${header}process.stderr.write('(node:123) Warning: noisy prefix\\n' + JSON.stringify({ ok: false, code: 'BUNDLE_INVALID', message: 'SHA-256 与发布清单不符' }, null, 2) + '\\n')\nprocess.exit(4)\n`
  }
  const delay = kind === 'slow' ? `await new Promise((resolve) => setTimeout(resolve, 350))\n` : ''
  return `${header}${delay}const stateFile = ${JSON.stringify(stateFile)}
const version = process.argv[process.argv.indexOf('--bundle-version') + 1]
if (!version) { process.stderr.write('missing version\\n'); process.exit(1) }
const state = JSON.parse(readFileSync(stateFile, 'utf8'))
for (const id of Object.keys(state.installs)) state.installs[id].bundleVersion = version
writeFileSync(stateFile, JSON.stringify(state, null, 2))
process.stdout.write(JSON.stringify({ ok: true, command: 'install', bundle: { version }, hosts: Object.keys(state.installs).map((host) => ({ host, label: host === 'cursor' ? 'Cursor' : host, restartHint: '请重启 ' + host })) }, null, 2) + '\\n')
`
}

function makeFixture(t: { after: (work: () => void) => void }, options: { version?: string; cli?: 'success' | 'fail' | 'slow' } = {}) {
  const version = options.version ?? '0.4.1'
  const root = mkdtempSync(path.join(os.tmpdir(), 'mc-update-'))
  t.after(() => { try { rmSync(root, { recursive: true, force: true }) } catch { /* Windows file locks */ } })
  const installerHome = path.join(root, 'installer')
  const dataRoot = path.join(root, 'data')
  const bundleDir = path.join(installerHome, 'versions', version)
  const entryScript = path.join(bundleDir, 'dist', 'mcp-server.js')
  const stateFile = path.join(installerHome, 'state.json')
  mkdirSync(path.dirname(entryScript), { recursive: true })
  mkdirSync(path.join(bundleDir, 'cli', 'bin'), { recursive: true })
  writeFileSync(entryScript, '// fixture bundle\n')
  writeFileSync(path.join(bundleDir, 'cli', 'bin', 'modcrafting.mjs'), cliSource(options.cli ?? 'success', stateFile))
  writeFileSync(stateFile, JSON.stringify({
    stateVersion: 1,
    installs: {
      cursor: { bundleVersion: version, configFile: path.join(root, 'cursor-mcp.json'), entry: { command: 'node', args: [] }, skills: [], rules: [], commands: [], hooks: [] }
    }
  }, null, 2))
  return { root, installerHome, dataRoot, bundleDir, entryScript, stateFile, version }
}

function waitFor<T>(check: () => T | undefined, timeout = 6000): Promise<T> {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const tick = () => {
      const value = check()
      if (value) return resolve(value)
      if (Date.now() - started > timeout) return reject(new Error('timed out waiting for update state'))
      setTimeout(tick, 25)
    }
    tick()
  })
}

test('plugin update contract: versions, release payload and URL policy', () => {
  assert.deepEqual(parsePluginVersion('v1.2.3+meta'), [1, 2, 3])
  assert.equal(parsePluginVersion('browser-fixture'), undefined)
  assert.equal(comparePluginVersions('0.10.0', '0.9.9'), 1)
  assert.equal(comparePluginVersions('1.0.0', '1.0.0'), 0)
  assert.equal(isNewerPluginVersion('0.4.1', '0.5.0'), true)
  assert.equal(isNewerPluginVersion('0.5.0', '0.4.1'), false)
  assert.equal(pluginVersionFromTag('v2.0.0'), '2.0.0')
  assert.equal(pluginVersionFromTag('v2.0.0-rc.1'), undefined)
  const release = parsePluginReleasePayload(payload('0.5.0'))
  assert.equal(release.version, '0.5.0')
  assert.equal(release.tag, 'v0.5.0')
  assert.equal(release.url, 'https://github.com/newstarbar/ModCrafting/releases/tag/v0.5.0')
  assert.equal(parsePluginReleasePayload({ ...payload('0.5.0'), html_url: 'https://evil.example/x' }).url, undefined)
  assert.throws(() => parsePluginReleasePayload({ ...payload('0.5.0'), draft: true }), /预发布/)
  assert.throws(() => parsePluginReleasePayload({ ...payload('0.5.0'), tag_name: 'nightly' }), /稳定版本号/)
  assert.equal(trimPluginReleaseNotes('x'.repeat(5000)).length, 4001)
  assert.equal(pluginReleaseApiBase('https://mirror.example/'), 'https://mirror.example')
  assert.equal(pluginReleaseApiBase('http://127.0.0.1:1234/'), 'http://127.0.0.1:1234')
  assert.throws(() => pluginReleaseApiBase('http://example.com'), /https/)
})

test('check caches with TTL + ETag, then install updates installer-managed hosts and awaits restart', async (t) => {
  const f = makeFixture(t, { cli: 'slow' })
  let now = Date.parse('2026-12-19T00:00:00Z')
  const calls: Array<{ url: string; headers: Record<string, string> }> = []
  const changes: PluginUpdateStatus[] = []
  const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> })
    if (calls.length === 1) return response(payload('0.5.0'))
    return response({}, { status: 304, etag: '"etag-2"' })
  }) as typeof fetch
  const env = { USERPROFILE: f.root, HOME: f.root, MODCRAFTING_RELEASE_API: 'https://api.fixture' }
  const service = new PluginUpdateService({
    currentVersion: '0.4.1', installerHome: f.installerHome, dataRoot: f.dataRoot, entryScript: f.entryScript, env,
    fetchImpl: fakeFetch, now: () => now, onChange: (status) => changes.push(status)
  })
  const initial = service.status()
  assert.equal(initial.phase, 'idle')
  assert.equal(initial.installMode, 'installer')
  assert.equal(initial.autoUpdateSupported, true)
  assert.deepEqual(initial.installerHostIds, ['cursor'])

  const checked = await service.check({ manual: true })
  assert.equal(checked.phase, 'available')
  assert.equal(checked.latestVersion, '0.5.0')
  assert.equal(checked.updateAvailable, true)
  assert.equal(checked.release?.notes, '## 更新\n- 新版本 0.5.0')
  assert.equal(calls[0].url, 'https://api.fixture/repos/newstarbar/ModCrafting/releases/latest')
  assert.equal(calls[0].headers['user-agent'], 'modcrafting/0.4.1')
  assert.equal(existsSync(path.join(f.installerHome, 'update-check.json')), true)
  assert.ok(changes.some((item) => item.checking))

  // Fresh cache is reused without a network call.
  await service.check({ manual: false })
  assert.equal(calls.length, 1)
  now += 7 * 60 * 60 * 1000
  const refreshed = await service.check({ manual: false })
  assert.equal(calls.length, 2)
  assert.equal(calls[1].headers['if-none-match'], '"etag-1"')
  assert.equal(refreshed.phase, 'available')
  assert.notEqual(refreshed.checkedAt, checked.checkedAt)
  const cache = JSON.parse(readFileSync(path.join(f.installerHome, 'update-check.json'), 'utf8'))
  assert.equal(cache.etag, '"etag-2"')

  await assert.rejects(service.install('0.5.0', false), (error: { code?: string }) => error.code === PLUGIN_UPDATE_ERRORS.confirmRequired)
  await assert.rejects(service.install('0.5.1', true), (error: { code?: string }) => error.code === PLUGIN_UPDATE_ERRORS.targetMismatch)
  await assert.rejects(service.install('0.4.1', true), (error: { code?: string }) => error.code === PLUGIN_UPDATE_ERRORS.targetMismatch)

  const started = await service.install('0.5.0', true)
  assert.equal(started.phase, 'installing')
  assert.equal(started.installing?.targetVersion, '0.5.0')
  await assert.rejects(service.install('0.5.0', true), (error: { code?: string }) => error.code === PLUGIN_UPDATE_ERRORS.inProgress)

  const done = await waitFor(() => service.status().phase === 'awaiting-restart' ? service.status() : undefined)
  assert.equal(done.installing, undefined)
  assert.equal(done.pendingRestart?.version, '0.5.0')
  assert.deepEqual(done.pendingRestart?.hosts.map((host) => [host.id, host.label, host.restartHint]), [['cursor', 'Cursor', '请重启 cursor']])
  assert.equal(existsSync(path.join(f.installerHome, 'update.lock')), false)
  assert.equal(existsSync(path.join(f.installerHome, 'update-pending.json')), true)
  const state = JSON.parse(readFileSync(f.stateFile, 'utf8'))
  assert.equal(state.installs.cursor.bundleVersion, '0.5.0')

  // Repeated install while awaiting restart is a no-op instead of spawning again.
  const repeat = await service.install('0.5.0', true)
  assert.equal(repeat.phase, 'awaiting-restart')

  // After a real restart the new process runs 0.5.0 and sees itself as up to date.
  const nextBundle = path.join(f.installerHome, 'versions', '0.5.0')
  mkdirSync(path.join(nextBundle, 'dist'), { recursive: true })
  mkdirSync(path.join(nextBundle, 'cli', 'bin'), { recursive: true })
  writeFileSync(path.join(nextBundle, 'dist', 'mcp-server.js'), '// next\n')
  writeFileSync(path.join(nextBundle, 'cli', 'bin', 'modcrafting.mjs'), cliSource('success', f.stateFile))
  const restarted = new PluginUpdateService({
    currentVersion: '0.5.0', installerHome: f.installerHome, dataRoot: f.dataRoot, entryScript: path.join(nextBundle, 'dist', 'mcp-server.js'), env,
    fetchImpl: fakeFetch, now: () => now
  })
  assert.equal(restarted.status().phase, 'up-to-date')
  assert.equal(restarted.status().latestVersion, '0.5.0')
  assert.equal(restarted.status().pendingRestart, undefined)
  service.dispose()
  restarted.dispose()
})

test('installs under a custom home are recognized and updated without MODCRAFTING_HOME in the host entry', async (t) => {
  const f = makeFixture(t)
  const env = { USERPROFILE: f.root, HOME: f.root, MODCRAFTING_RELEASE_API: 'https://api.fixture' }
  // No installerHome and no MODCRAFTING_HOME: the running entry path identifies the installer home.
  const service = new PluginUpdateService({
    currentVersion: '0.4.1', dataRoot: f.dataRoot, entryScript: f.entryScript, env,
    fetchImpl: (async () => response(payload('0.5.0'))) as typeof fetch
  })
  assert.equal(service.status().installMode, 'installer')
  assert.deepEqual(service.status().installerHostIds, ['cursor'])
  await service.check({ manual: true })
  await service.install('0.5.0', true)
  const done = await waitFor(() => service.status().phase === 'awaiting-restart' ? service.status() : undefined)
  assert.equal(done.pendingRestart?.version, '0.5.0')
  assert.equal(JSON.parse(readFileSync(f.stateFile, 'utf8')).installs.cursor.bundleVersion, '0.5.0')
  service.dispose()
})

test('failed installer keeps the old install usable and reports a friendly error', async (t) => {
  const f = makeFixture(t, { cli: 'fail' })
  const env = { USERPROFILE: f.root, HOME: f.root, MODCRAFTING_RELEASE_API: 'https://api.fixture' }
  const service = new PluginUpdateService({
    currentVersion: '0.4.1', installerHome: f.installerHome, dataRoot: f.dataRoot, entryScript: f.entryScript, env,
    fetchImpl: (async () => response(payload('0.5.0'))) as typeof fetch
  })
  await service.check({ manual: true })
  await service.install('0.5.0', true)
  const failed = await waitFor(() => service.status().installing === undefined && service.status().error ? service.status() : undefined)
  assert.equal(failed.phase, 'available')
  assert.equal(failed.error?.code, PLUGIN_UPDATE_ERRORS.failed)
  assert.match(failed.error!.message, /SHA-256 与发布清单不符/)
  assert.doesNotMatch(failed.error!.message, /Warning: noisy/)
  assert.match(failed.error!.message, /npx -y modcrafting@latest update/)
  assert.equal(existsSync(path.join(f.installerHome, 'update.lock')), false)
  assert.equal(existsSync(path.join(f.installerHome, 'update-pending.json')), false)
  assert.equal(JSON.parse(readFileSync(f.stateFile, 'utf8')).installs.cursor.bundleVersion, '0.4.1')
  service.dispose()
})

test('a fresh cross-process lock blocks a second updater; a stale lock is reclaimed', async (t) => {
  const f = makeFixture(t, { cli: 'slow' })
  const env = { USERPROFILE: f.root, HOME: f.root, MODCRAFTING_RELEASE_API: 'https://api.fixture' }
  const service = new PluginUpdateService({
    currentVersion: '0.4.1', installerHome: f.installerHome, dataRoot: f.dataRoot, entryScript: f.entryScript, env,
    fetchImpl: (async () => response(payload('0.5.0'))) as typeof fetch
  })
  await service.check({ manual: true })
  const lock = path.join(f.installerHome, 'update.lock')
  writeFileSync(lock, JSON.stringify({ pid: 999999, startedAt: new Date().toISOString() }))
  await assert.rejects(service.install('0.5.0', true), (error: { code?: string }) => error.code === PLUGIN_UPDATE_ERRORS.inProgress)
  utimesSync(lock, new Date(0), new Date(0))
  await service.install('0.5.0', true)
  const done = await waitFor(() => service.status().phase === 'awaiting-restart' ? service.status() : undefined)
  assert.equal(done.phase, 'awaiting-restart')
  assert.equal(existsSync(lock), false)
  service.dispose()
})

test('auto check failures stay silent; manual failures surface; offline mode is respected', async (t) => {
  const f = makeFixture(t)
  const baseEnv = { USERPROFILE: f.root, HOME: f.root, MODCRAFTING_RELEASE_API: 'https://api.fixture' }
  let fail = true
  const fakeFetch = (async () => {
    if (fail) throw new Error('connect ECONNREFUSED')
    return response(payload('0.5.0'))
  }) as typeof fetch
  const service = new PluginUpdateService({ currentVersion: '0.4.1', installerHome: f.installerHome, dataRoot: f.dataRoot, entryScript: f.entryScript, env: baseEnv, fetchImpl: fakeFetch })
  const auto = await service.check({ manual: false })
  assert.equal(auto.error, undefined)
  assert.equal(auto.phase, 'idle')
  const manual = await service.check({ manual: true })
  assert.equal(manual.phase, 'error')
  assert.equal(manual.error?.code, PLUGIN_UPDATE_ERRORS.checkFailed)
  assert.match(manual.error!.message, /ECONNREFUSED/)

  fail = false
  const recovered = await service.check({ manual: true })
  assert.equal(recovered.phase, 'available')
  assert.equal(recovered.error, undefined)

  // A later manual failure keeps the known release visible alongside the error.
  fail = true
  const stale = await service.check({ manual: true })
  assert.equal(stale.phase, 'available')
  assert.equal(stale.latestVersion, '0.5.0')
  assert.ok(stale.error)

  const offline = new PluginUpdateService({
    currentVersion: '0.4.1', installerHome: f.installerHome, dataRoot: f.dataRoot, entryScript: f.entryScript,
    env: { ...baseEnv, MODCRAFTING_NO_NETWORK: '1' }, fetchImpl: fakeFetch
  })
  const offlineStatus = await offline.check({ manual: true })
  assert.match(offlineStatus.error?.message ?? '', /离线模式/)
  service.dispose()
  offline.dispose()
})

test('external, viewer and env-disabled installs never attempt an automatic update', async (t) => {
  const f = makeFixture(t)
  const looseRoot = path.join(f.root, 'loose')
  mkdirSync(path.join(looseRoot, 'dist'), { recursive: true })
  writeFileSync(path.join(looseRoot, 'dist', 'mcp-server.js'), '// loose\n')
  const external = new PluginUpdateService({
    currentVersion: '0.4.1', installerHome: f.installerHome, dataRoot: f.dataRoot, entryScript: path.join(looseRoot, 'dist', 'mcp-server.js'),
    env: { USERPROFILE: f.root, HOME: f.root }, fetchImpl: (async () => response(payload('0.5.0'))) as typeof fetch
  })
  const externalStatus = external.status()
  assert.equal(externalStatus.installMode, 'external')
  assert.equal(externalStatus.externalKind, 'other')
  assert.equal(externalStatus.autoUpdateSupported, false)
  assert.match(externalStatus.reason ?? '', /不在安装器管理的 versions 目录/)
  assert.match(externalStatus.entryPath ?? '', /loose[\\/]dist[\\/]mcp-server\.js$/)
  await external.check({ manual: true })
  await assert.rejects(external.install('0.5.0', true), (error: { code?: string }) => error.code === PLUGIN_UPDATE_ERRORS.notSupported)

  // A repo-local build (the usual `pnpm dev` / local dist setup) is explained as development.
  const repo = path.join(f.root, 'repo')
  mkdirSync(path.join(repo, 'packages', 'modcrafting-cli', 'bin'), { recursive: true })
  mkdirSync(path.join(repo, 'packages', 'modcrafting-core', 'src'), { recursive: true })
  mkdirSync(path.join(repo, 'plugins', 'modcrafting-fabric', 'dist'), { recursive: true })
  writeFileSync(path.join(repo, 'packages', 'modcrafting-cli', 'bin', 'modcrafting.mjs'), '')
  writeFileSync(path.join(repo, 'packages', 'modcrafting-core', 'src', 'index.ts'), '')
  const devEntry = path.join(repo, 'plugins', 'modcrafting-fabric', 'dist', 'mcp-server.js')
  writeFileSync(devEntry, '// dev\n')
  const development = new PluginUpdateService({
    currentVersion: '0.5.0', installerHome: f.installerHome, dataRoot: f.dataRoot, entryScript: devEntry,
    env: { USERPROFILE: f.root, HOME: f.root }, fetchImpl: (async () => response(payload('0.6.0'))) as typeof fetch
  })
  assert.equal(development.status().installMode, 'external')
  assert.equal(development.status().externalKind, 'development')
  assert.match(development.status().reason ?? '', /仓库本地构建/)
  assert.equal(development.status().entryPath, path.resolve(devEntry))
  development.dispose()

  // npx / package-cache entry points are labelled separately from unknown manual configs.
  const npxEntry = path.join(f.root, '_npx', 'abc123', 'node_modules', 'modcrafting-mcp', 'dist', 'mcp-server.js')
  mkdirSync(path.dirname(npxEntry), { recursive: true })
  writeFileSync(npxEntry, '// npx\n')
  const fromNpx = new PluginUpdateService({
    currentVersion: '0.5.0', installerHome: f.installerHome, dataRoot: f.dataRoot, entryScript: npxEntry,
    env: { USERPROFILE: f.root, HOME: f.root }, fetchImpl: (async () => response(payload('0.6.0'))) as typeof fetch
  })
  assert.equal(fromNpx.status().externalKind, 'npx')
  assert.match(fromNpx.status().reason ?? '', /npx/)
  fromNpx.dispose()

  const viewer = new PluginUpdateService({
    currentVersion: '0.4.1', installerHome: f.installerHome, dataRoot: f.dataRoot, entryScript: f.entryScript, readOnly: true,
    env: { USERPROFILE: f.root, HOME: f.root }, fetchImpl: (async () => response(payload('0.5.0'))) as typeof fetch
  })
  assert.equal(viewer.status().installMode, 'viewer')
  await viewer.check({ manual: true })
  assert.equal(viewer.status().autoUpdateSupported, false)
  await assert.rejects(viewer.install('0.5.0', true), (error: { code?: string }) => error.code === PLUGIN_UPDATE_ERRORS.notSupported)

  const disabled = new PluginUpdateService({
    currentVersion: '0.4.1', installerHome: f.installerHome, dataRoot: f.dataRoot, entryScript: f.entryScript,
    env: { USERPROFILE: f.root, HOME: f.root, MODCRAFTING_UPDATE_CHECK: '0' }, fetchImpl: (async () => response(payload('0.5.0'))) as typeof fetch
  })
  assert.equal(disabled.status().autoCheck, false)
  assert.equal(disabled.status().autoCheckConfigurable, false)
  const stillOff = await disabled.setAutoCheck(true)
  assert.equal(stillOff.autoCheck, false)
  disabled.startAutoCheck()
  // No timer is armed when auto checking is disabled: nothing changes without an explicit action.
  assert.equal(disabled.status().checking, false)
  external.dispose(); viewer.dispose(); disabled.dispose(); viewer.dispose()
})

test('browser server exposes plugin update status/actions and keeps the viewer read-only', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'mc-update-api-'))
  t.after(() => { try { rmSync(root, { recursive: true, force: true }) } catch { /* Windows locks */ } })
  const runtime = new FabricRuntime({ paths: createRuntimePaths(path.join(root, 'data')), version: '0.4.1' })
  const sessionId = runtime.createSession({ name: 'update api fixture' }).sessionId
  const calls: string[] = []
  let stub: PluginUpdateStatus = {
    currentVersion: '0.4.1', latestVersion: '0.5.0', phase: 'available', checking: false, updateAvailable: true,
    release: { version: '0.5.0', tag: 'v0.5.0', name: 'v0.5.0', notes: 'notes', url: 'https://github.com/newstarbar/ModCrafting/releases/tag/v0.5.0' },
    checkedAt: '2026-12-19T00:00:00.000Z', autoCheck: true, autoCheckConfigurable: true,
    installMode: 'installer', autoUpdateSupported: true, installerHostIds: ['cursor'], manualCommand: 'npx -y modcrafting@latest update'
  }
  const controller: PluginUpdateController = {
    status: () => stub,
    check: async ({ manual } = {}) => { calls.push(`check:${manual}`); stub = { ...stub, checkedAt: '2026-12-19T01:00:00.000Z' }; return stub },
    install: async (version, confirm) => { calls.push(`install:${version}:${confirm}`); stub = { ...stub, phase: 'installing', installing: { targetVersion: version, startedAt: '2026-12-19T01:00:00.000Z' } }; return stub },
    setAutoCheck: async (enabled) => { calls.push(`prefs:${enabled}`); stub = { ...stub, autoCheck: enabled }; return stub },
    startAutoCheck: () => { calls.push('start') },
    dispose: () => { calls.push('dispose') }
  }
  const view = await startBrowserView(runtime, ASSETS, 0, { updates: controller })
  const url = new URL(view.url), token = new URLSearchParams(url.hash.slice(1)).get('token')!
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-modcrafting-session': sessionId, 'x-modcrafting-backend': runtime.backendId }
  const get = async (route: string) => (await fetch(url.origin + route, { headers })).json()
  const post = async (body: unknown) => (await fetch(url.origin + '/api/action', { method: 'POST', headers, body: JSON.stringify(body) })).json()

  const initial = await get('/api/plugin-update')
  assert.equal(initial.latestVersion, '0.5.0')
  assert.equal(initial.phase, 'available')
  assert.equal(calls.includes('start'), true)
  const checked = await post({ operation: 'plugin_update_check' })
  assert.equal(calls.includes('check:true'), true)
  assert.equal(checked.checkedAt, '2026-12-19T01:00:00.000Z')
  const installing = await post({ operation: 'plugin_update_install', version: '0.5.0', confirm: true })
  assert.equal(installing.phase, 'installing')
  assert.equal(calls.includes('install:0.5.0:true'), true)
  const prefs = await post({ operation: 'plugin_update_preferences', autoCheck: false })
  assert.equal(prefs.autoCheck, false)
  const invalid = await post({ operation: 'plugin_update_install', version: '../0.5.0', confirm: true })
  assert.equal(invalid.code, 'INVALID_ARGUMENT')
  await view.close()
  assert.equal(calls.includes('dispose'), true)

  const viewerRuntime = new FabricRuntime({ paths: createRuntimePaths(path.join(root, 'viewer-data')), version: '0.4.1' })
  const viewerSession = viewerRuntime.createSession({ name: 'viewer fixture' }).sessionId
  const viewerCalls: string[] = []
  const viewerController: PluginUpdateController = { ...controller, status: () => ({ ...stub, installMode: 'viewer', autoUpdateSupported: false }), check: async () => { viewerCalls.push('check'); return stub }, install: async () => { viewerCalls.push('install'); return stub }, setAutoCheck: async () => { viewerCalls.push('prefs'); return stub }, startAutoCheck: () => {}, dispose: () => {} }
  const viewer = await startBrowserView(viewerRuntime, ASSETS, 0, { viewer: true, viewerIdleMs: 60_000, updates: viewerController })
  const vUrl = new URL(viewer.url), vToken = new URLSearchParams(vUrl.hash.slice(1)).get('token')!
  const vHeaders = { authorization: `Bearer ${vToken}`, 'content-type': 'application/json', 'x-modcrafting-session': viewerSession, 'x-modcrafting-backend': viewerRuntime.backendId }
  const viewerStatus = await (await fetch(vUrl.origin + '/api/plugin-update', { headers: vHeaders })).json()
  assert.equal(viewerStatus.installMode, 'viewer')
  const rejected = await (await fetch(vUrl.origin + '/api/action', { method: 'POST', headers: vHeaders, body: JSON.stringify({ operation: 'plugin_update_check' }) })).json()
  assert.equal(rejected.code, 'VIEWER_READONLY')
  assert.deepEqual(viewerCalls, [])
  await viewer.close()
  runtime.close(); viewerRuntime.close()
})
