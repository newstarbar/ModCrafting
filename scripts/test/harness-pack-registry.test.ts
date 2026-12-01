import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { curseforgeFile, curseforgeSearch } from '../../packages/modcrafting-core/src/pack/adapters/curseforge.ts'
import { modrinthSearch, modrinthVersions } from '../../packages/modcrafting-core/src/pack/adapters/modrinth.ts'
import { licenseFor } from '../../packages/modcrafting-core/src/pack/license-policy.ts'
import { RegistryError, createRegistryClient, type RegistryReader } from '../../packages/modcrafting-core/src/pack/registry-client.ts'

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'registry')
const fixture = (name: string): unknown => JSON.parse(readFileSync(path.join(fixtures, name), 'utf8'))

test('permissive licenses are redistributable; unknown and reserved ones are not', () => {
  assert.deepEqual(licenseFor('MIT'), { id: 'MIT', redistributable: true })
  assert.deepEqual(licenseFor('LGPL-3.0-only'), { id: 'LGPL-3.0-only', redistributable: true })
  assert.deepEqual(licenseFor('Apache-2.0'), { id: 'Apache-2.0', redistributable: true })
  assert.deepEqual(licenseFor('All-Rights-Reserved'), { id: 'All-Rights-Reserved', redistributable: false })
  assert.deepEqual(licenseFor('Custom-EULA'), { id: 'Custom-EULA', redistributable: false })
  assert.deepEqual(licenseFor(''), { id: 'Unknown', redistributable: false })
})

test('Modrinth search hits normalize environment, loaders, versions and license', () => {
  const [sodium, quests] = modrinthSearch(fixture('modrinth-search.json'))
  assert.equal(sodium.registry, 'modrinth')
  assert.equal(sodium.projectId, 'AANobbMI')
  assert.equal(sodium.slug, 'sodium')
  assert.equal(sodium.environment, 'client_only')
  assert.deepEqual(sodium.loaders, ['fabric'])
  assert.deepEqual(sodium.gameVersions, ['1.21.4'])
  assert.deepEqual(sodium.categories, ['optimization'], 'loader tags are not gameplay categories')
  assert.deepEqual(sodium.license, { id: 'LGPL-3.0-only', redistributable: true })
  assert.equal(sodium.url, 'https://modrinth.com/mod/sodium')

  assert.equal(quests.environment, 'client_and_server')
  assert.deepEqual(quests.license, { id: 'All-Rights-Reserved', redistributable: false })
})

test('Modrinth versions normalize dependencies, files and channel', () => {
  const [sodium] = modrinthSearch(fixture('modrinth-search.json'))
  const [version] = modrinthVersions(fixture('modrinth-versions.json'), sodium)
  assert.equal(version.versionId, 'ver-sodium-060')
  assert.equal(version.versionNumber, '0.6.0')
  assert.deepEqual(version.loaders, ['fabric'])
  assert.deepEqual(version.gameVersions, ['1.21.4'])
  assert.equal(version.channel, 'release')
  assert.deepEqual(version.dependencies, [{ projectId: 'P7dR8mSH', versionId: 'ver-fabric-api', kind: 'required' }])
  assert.equal(version.files.length, 1)
  assert.equal(version.files[0].primary, true)
  assert.equal(version.files[0].fileName, 'sodium-0.6.0.jar')
  assert.match(version.files[0].hashes.sha1 ?? '', /^a{40}$/)
  assert.match(version.files[0].hashes.sha512 ?? '', /^b{128}$/)
  assert.equal(version.license.redistributable, true, 'the version inherits the project license')
})

test('CurseForge search hits normalize loaders, versions and distribution permission', () => {
  const [jei, closed] = curseforgeSearch(fixture('curseforge-search.json'))
  assert.equal(jei.registry, 'curseforge')
  assert.equal(jei.projectId, '238222')
  assert.deepEqual(jei.loaders, ['fabric'])
  assert.deepEqual(jei.gameVersions, ['1.21.4'])
  assert.deepEqual(jei.license, { id: 'CurseForge-Author-Allowed', redistributable: true })
  assert.equal(jei.environment, 'unknown', 'CurseForge does not declare a side')
  assert.equal(closed.license.redistributable, false)
  assert.deepEqual(closed.loaders, ['neoforge'])
})

test('CurseForge files map relations and keep a null download URL as local-only', () => {
  const [jei, closed] = curseforgeSearch(fixture('curseforge-search.json'))
  const files = fixture('curseforge-files.json') as { data: unknown[] }
  const jeiVersion = curseforgeFile(files.data[0], jei)
  assert.equal(jeiVersion.versionId, '7001')
  assert.deepEqual(jeiVersion.dependencies, [
    { projectId: '123456', kind: 'required' },
    { projectId: '654321', kind: 'optional' }
  ], 'relation type 4 is a tool, not a player-facing dependency')
  assert.equal(jeiVersion.files[0].url, 'https://edge.forgecdn.net/files/7001/jei-1.21.4.jar')
  assert.deepEqual(jeiVersion.loaders, ['fabric'])
  assert.deepEqual(jeiVersion.gameVersions, ['1.21.4'])

  const closedVersion = curseforgeFile(files.data[1], closed)
  assert.equal(closedVersion.files[0].url, null, 'the file may be installed locally but never exported by URL')
  assert.equal(closedVersion.license.redistributable, false)
})

test('the registry client caches a response and replays it offline', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let calls = 0
    const fetchImpl = (async () => {
      calls++
      return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const options = { cacheRoot, fetchImpl, minIntervalMs: 0, now: () => 1_700_000_000_000 }
    const client = createRegistryClient(options)
    const first = await client.search({ registry: 'modrinth', query: 'optimization', loader: 'fabric', gameVersion: '1.21.4' })
    const second = await client.search({ registry: 'modrinth', query: 'optimization', loader: 'fabric', gameVersion: '1.21.4' })
    assert.equal(calls, 1, 'the second identical search must come from cache')
    assert.deepEqual(second, first)

    const offline = createRegistryClient({ ...options, offline: true, fetchImpl: (async () => { throw new Error('network disabled') }) as typeof fetch })
    const replay = await offline.search({ registry: 'modrinth', query: 'optimization', loader: 'fabric', gameVersion: '1.21.4' })
    assert.deepEqual(replay, first, 'offline mode must replay the cached response')
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('CurseForge without a key fails with an actionable error', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const client = createRegistryClient({ cacheRoot, minIntervalMs: 0, fetchImpl: (async () => new Response('{}')) as typeof fetch })
    await assert.rejects(
      client.search({ registry: 'curseforge', query: 'jei' }),
      (error: unknown) => error instanceof RegistryError && error.code === 'REGISTRY_MISSING_KEY' && /MODCRAFTING_CURSEFORGE_API_KEY/.test(error.remediation)
    )
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a 429 from a registry becomes a rate-limit error, not a silent empty result', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const now = 1_700_000_000_000
    const warm = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      curseforgeApiKey: 'test-key',
      now: () => now,
      fetchImpl: (async () => new Response(JSON.stringify(fixture('curseforge-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch
    })
    const initial = await warm.search({ registry: 'curseforge', query: 'jei' })
    assert.ok(initial.length > 0, 'the cache must be seeded before the failing request')

    let calls = 0
    const client = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      ttlMs: 0,
      curseforgeApiKey: 'test-key',
      retry: { attempts: 1 },
      now: () => now,
      fetchImpl: (async () => { calls++; return new Response(JSON.stringify({ error: 'slow down' }), { status: 429 }) }) as typeof fetch
    })
    await assert.rejects(
      client.search({ registry: 'curseforge', query: 'jei' }),
      (error: unknown) => error instanceof RegistryError && error.code === 'REGISTRY_RATE_LIMITED'
    )
    assert.equal(calls, 1, 'a 429 must not replay the cache')
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('the reader interface is what discovery consumes, not the HTTP client', () => {
  const reader: RegistryReader = {
    search: async () => [],
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  }
  assert.equal(typeof reader.search, 'function')
})

test('an endpoint override changes the request URL and keeps caches apart', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const urls: string[] = []
    const fetchImpl = (async (input: unknown) => {
      urls.push(String(input))
      return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const now = () => 1_700_000_000_000
    const mirrored = createRegistryClient({ cacheRoot, fetchImpl, minIntervalMs: 0, now, endpoints: { modrinth: 'https://mirror.example/modrinth/' } })
    await mirrored.search({ registry: 'modrinth', query: 'optimization' })
    assert.ok(urls[0].startsWith('https://mirror.example/modrinth/search?'), urls[0])

    const official = createRegistryClient({ cacheRoot, fetchImpl, minIntervalMs: 0, now })
    await official.search({ registry: 'modrinth', query: 'optimization' })
    assert.equal(urls.length, 2, 'a different endpoint must not reuse the mirror cache')
    assert.ok(urls[1].startsWith('https://api.modrinth.com/v2/search?'), urls[1])
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('http endpoints are accepted only for loopback hosts', () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const local = createRegistryClient({ cacheRoot, endpoints: { modrinth: 'http://127.0.0.1:8080/modrinth' } })
    assert.equal(local.capabilities?.().modrinth.ready, true)
    const remote = createRegistryClient({ cacheRoot, endpoints: { modrinth: 'http://mirror.example/modrinth' } })
    assert.equal(remote.capabilities?.().modrinth.ready, false)
    assert.equal(remote.capabilities?.().modrinth.code, 'REGISTRY_ENDPOINT_INVALID')
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('endpoint validation accepts https and loopback http, rejects everything else', () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const accepted = [
      'https://mirror.example/modrinth',
      'https://mirror.example/modrinth/',
      'http://localhost:8080/modrinth',
      'http://127.0.0.1:8080/modrinth',
      'http://[::1]:8080/modrinth'
    ]
    for (const endpoint of accepted) {
      const client = createRegistryClient({ cacheRoot, endpoints: { modrinth: endpoint } })
      assert.equal(client.capabilities?.().modrinth.ready, true, endpoint)
    }

    const rejected = [
      'http://mirror.example/modrinth',
      'https://user:pass@mirror.example/modrinth',
      'https://mirror.example/modrinth?token=1',
      'https://mirror.example/modrinth#fragment',
      'ftp://mirror.example/modrinth',
      'not a url'
    ]
    for (const endpoint of rejected) {
      const client = createRegistryClient({ cacheRoot, endpoints: { modrinth: endpoint } })
      assert.equal(client.capabilities?.().modrinth.ready, false, endpoint)
      assert.equal(client.capabilities?.().modrinth.code, 'REGISTRY_ENDPOINT_INVALID', endpoint)
    }
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a CurseForge endpoint override keeps the official route shape', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const urls: string[] = []
    const client = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      curseforgeApiKey: 'test-key',
      fetchImpl: (async (input: unknown) => {
        urls.push(String(input))
        return new Response(JSON.stringify(fixture('curseforge-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
      }) as typeof fetch,
      endpoints: { curseforge: 'https://mirror.example/curseforge/' }
    })
    await client.search({ registry: 'curseforge', query: 'jei', loader: 'fabric', gameVersion: '1.21.4' })
    assert.ok(urls[0].startsWith('https://mirror.example/curseforge/mods/search?'), urls[0])
    const parameters = new URL(urls[0]).searchParams
    assert.equal(parameters.get('gameId'), '432')
    assert.equal(parameters.get('classId'), '6')
    assert.equal(parameters.get('modLoaderType'), '4')
    assert.equal(parameters.get('searchFilter'), 'jei')
    assert.equal(parameters.get('gameVersion'), '1.21.4')
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('invalid API endpoints disable only that registry', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const client = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      curseforgeApiKey: 'test-key',
      fetchImpl: (async () => { throw new Error('network disabled') }) as typeof fetch,
      endpoints: { modrinth: 'ftp://mirror.example/modrinth' }
    })
    assert.equal(client.capabilities?.().modrinth.ready, false)
    assert.equal(client.capabilities?.().modrinth.code, 'REGISTRY_ENDPOINT_INVALID')
    assert.equal(client.capabilities?.().curseforge.ready, true, 'a bad Modrinth endpoint must not disable CurseForge')
    await assert.rejects(
      client.search({ registry: 'modrinth', query: 'jei' }),
      (error: unknown) => error instanceof RegistryError && error.code === 'REGISTRY_ENDPOINT_INVALID'
    )
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('missing CurseForge credentials report only replayable caches as ready', () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const now = 1_700_000_000_000
    const client = createRegistryClient({ cacheRoot, minIntervalMs: 0, now: () => now })
    const empty = client.capabilities?.().curseforge
    assert.equal(empty?.ready, false)
    assert.equal(empty?.cached, false)
    assert.equal(empty?.code, 'REGISTRY_MISSING_KEY')

    const directory = path.join(cacheRoot, 'curseforge')
    mkdirSync(directory, { recursive: true })
    const file = path.join(directory, 'cached.json')
    writeFileSync(file, '{}')
    assert.equal(client.capabilities?.().curseforge?.cached, false, 'a corrupt cache is not replayable')

    writeFileSync(file, JSON.stringify({ fetchedAt: 0, endpoint: 'https://api.curseforge.com/v1', value: {} }))
    assert.equal(client.capabilities?.().curseforge?.cached, false, 'a stale cache cannot answer a keyless online request')

    writeFileSync(file, JSON.stringify({ fetchedAt: now, endpoint: 'https://mirror.example/curseforge', value: {} }))
    assert.equal(client.capabilities?.().curseforge?.cached, false, 'a cache from another endpoint is not replayable')

    writeFileSync(file, JSON.stringify({ fetchedAt: now, endpoint: 'https://api.curseforge.com/v1', value: {} }))
    const replayable = client.capabilities?.().curseforge
    assert.equal(replayable?.cached, true)
    assert.equal(replayable?.ready, true)
    assert.equal(replayable?.code, 'REGISTRY_MISSING_KEY')
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('concurrent identical searches share one network request', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let calls = 0
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const fetchImpl = (async () => {
      calls++
      await gate
      return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const client = createRegistryClient({ cacheRoot, fetchImpl, minIntervalMs: 0 })
    const first = client.search({ registry: 'modrinth', query: 'optimization' })
    const second = client.search({ registry: 'modrinth', query: 'optimization' })
    release()
    const [a, b] = await Promise.all([first, second])
    assert.equal(calls, 1, 'identical in-flight routes must share one fetch')
    assert.deepEqual(a, b)
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('requests to one registry respect the minimum interval', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let current = 1_700_000_000_000
    const times: number[] = []
    const sleeps: number[] = []
    const fetchImpl = (async () => {
      times.push(current)
      return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const client = createRegistryClient({
      cacheRoot,
      fetchImpl,
      minIntervalMs: 250,
      now: () => current,
      sleep: async (ms) => { sleeps.push(ms); current += ms }
    })
    await Promise.all([
      client.search({ registry: 'modrinth', query: 'optimization' }),
      client.search({ registry: 'modrinth', query: 'quests' })
    ])
    assert.equal(times.length, 2)
    assert.ok(times[1] - times[0] >= 250, `expected >= 250ms spacing, got ${times[1] - times[0]}`)
    assert.ok(sleeps.includes(250))
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a cached CurseForge response is replayed without a key', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const now = 1_700_000_000_000
    const warm = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      curseforgeApiKey: 'test-key',
      now: () => now,
      fetchImpl: (async () => new Response(JSON.stringify(fixture('curseforge-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch
    })
    const initial = await warm.search({ registry: 'curseforge', query: 'jei', loader: 'fabric', gameVersion: '1.21.4' })

    let calls = 0
    const keyless = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      now: () => now,
      fetchImpl: (async () => { calls++; throw new Error('network disabled') }) as typeof fetch
    })
    const replay = await keyless.search({ registry: 'curseforge', query: 'jei', loader: 'fabric', gameVersion: '1.21.4' })
    assert.deepEqual(replay, initial)
    assert.equal(calls, 0, 'a fresh cache hit must answer before the missing-key check')
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a failed request does not stall the registry queue', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let calls = 0
    const fetchImpl = (async () => {
      calls++
      if (calls === 1) throw new Error('connection reset')
      return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const client = createRegistryClient({ cacheRoot, fetchImpl, minIntervalMs: 0, retry: { attempts: 1 } })
    await assert.rejects(
      client.search({ registry: 'modrinth', query: 'optimization' }),
      (error: unknown) => error instanceof RegistryError && error.code === 'REGISTRY_OFFLINE'
    )
    const result = await client.search({ registry: 'modrinth', query: 'optimization' })
    assert.equal(calls, 2, 'the queue must run the next task after a rejection')
    assert.equal(result.length, 2)
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('requests to different registries run in parallel', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  let release: () => void = () => {}
  try {
    let active = 0
    let peak = 0
    const gate = new Promise<void>((resolve) => { release = resolve })
    const fetchImpl = (async (input: unknown) => {
      active++
      peak = Math.max(peak, active)
      await gate
      active--
      const body = String(input).includes('curseforge') ? fixture('curseforge-search.json') : fixture('modrinth-search.json')
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const client = createRegistryClient({ cacheRoot, fetchImpl, minIntervalMs: 0, curseforgeApiKey: 'test-key' })
    const pending = Promise.all([
      client.search({ registry: 'modrinth', query: 'optimization' }),
      client.search({ registry: 'curseforge', query: 'jei', loader: 'fabric', gameVersion: '1.21.4' })
    ])
    await new Promise((resolve) => setImmediate(resolve))
    const observedPeak = peak
    release()
    await pending
    assert.equal(observedPeak, 2, 'each registry has its own queue')
  } finally {
    release()
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a 429 honors Retry-After before retrying', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let current = 1_700_000_000_000
    const sleeps: number[] = []
    let calls = 0
    const fetchImpl = (async () => {
      calls++
      if (calls === 1) return new Response('{}', { status: 429, headers: { 'retry-after': '1' } })
      return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const client = createRegistryClient({
      cacheRoot,
      fetchImpl,
      minIntervalMs: 0,
      now: () => current,
      sleep: async (ms) => { sleeps.push(ms); current += ms }
    })
    const result = await client.search({ registry: 'modrinth', query: 'optimization' })
    assert.equal(calls, 2)
    assert.deepEqual(sleeps, [1000])
    assert.equal(result.length, 2)
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a Retry-After beyond the retry budget fails without waiting', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let current = 1_700_000_000_000
    const sleeps: number[] = []
    let calls = 0
    const fetchImpl = (async () => {
      calls++
      return new Response('{}', { status: 429, headers: { 'retry-after': '10' } })
    }) as typeof fetch
    const client = createRegistryClient({
      cacheRoot,
      fetchImpl,
      minIntervalMs: 0,
      retry: { maxDelayMs: 500 },
      now: () => current,
      sleep: async (ms) => { sleeps.push(ms); current += ms }
    })
    await assert.rejects(
      client.search({ registry: 'modrinth', query: 'jei' }),
      (error: unknown) => error instanceof RegistryError && error.code === 'REGISTRY_RATE_LIMITED'
    )
    assert.equal(calls, 1)
    assert.deepEqual(sleeps, [])
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a 5xx is retried before succeeding', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let current = 1_700_000_000_000
    const sleeps: number[] = []
    let calls = 0
    const fetchImpl = (async () => {
      calls++
      if (calls < 3) return new Response('{}', { status: 500 })
      return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const client = createRegistryClient({
      cacheRoot,
      fetchImpl,
      minIntervalMs: 0,
      now: () => current,
      sleep: async (ms) => { sleeps.push(ms); current += ms }
    })
    const result = await client.search({ registry: 'modrinth', query: 'optimization' })
    assert.equal(calls, 3)
    assert.deepEqual(sleeps, [500, 1000])
    assert.equal(result.length, 2)
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a 401 is not retried and does not fall back to cache', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const now = 1_700_000_000_000
    const warm = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      now: () => now,
      fetchImpl: (async () => new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch
    })
    const initial = await warm.search({ registry: 'modrinth', query: 'jei' })
    assert.ok(initial.length > 0, 'the cache must be seeded before the failing request')

    let calls = 0
    const client = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      ttlMs: 0,
      retry: { attempts: 3 },
      now: () => now,
      fetchImpl: (async () => { calls++; return new Response('{}', { status: 401 }) }) as typeof fetch
    })
    await assert.rejects(
      client.search({ registry: 'modrinth', query: 'jei' }),
      (error: unknown) => error instanceof RegistryError && error.code === 'REGISTRY_UNAUTHORIZED'
    )
    assert.equal(calls, 1)
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('an exhausted 5xx replay the last cached response', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const now = 1_700_000_000_000
    const fixtureResponse = () => new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
    const warm = createRegistryClient({ cacheRoot, minIntervalMs: 0, now: () => now, fetchImpl: (async () => fixtureResponse()) as typeof fetch })
    const initial = await warm.search({ registry: 'modrinth', query: 'optimization' })

    const failing = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      ttlMs: 0,
      retry: { attempts: 1 },
      now: () => now,
      fetchImpl: (async () => new Response('{}', { status: 500 })) as typeof fetch
    })
    const replay = await failing.search({ registry: 'modrinth', query: 'optimization' })
    assert.deepEqual(replay, initial)
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('an exhausted network error replays the last cached response', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const now = 1_700_000_000_000
    const warm = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      now: () => now,
      fetchImpl: (async () => new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch
    })
    const initial = await warm.search({ registry: 'modrinth', query: 'optimization' })

    const failing = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      ttlMs: 0,
      retry: { attempts: 1 },
      now: () => now,
      fetchImpl: (async () => { throw new Error('connection reset') }) as typeof fetch
    })
    const replay = await failing.search({ registry: 'modrinth', query: 'optimization' })
    assert.deepEqual(replay, initial)
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('an exhausted 5xx without cache raises REGISTRY_HTTP', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const client = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      retry: { attempts: 1 },
      fetchImpl: (async () => new Response('{}', { status: 503 })) as typeof fetch
    })
    await assert.rejects(
      client.search({ registry: 'modrinth', query: 'jei' }),
      (error: unknown) => error instanceof RegistryError && error.code === 'REGISTRY_HTTP' && error.status === 503
    )
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('an exhausted network error without cache raises REGISTRY_OFFLINE', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const client = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      retry: { attempts: 1 },
      fetchImpl: (async () => { throw new Error('connection reset') }) as typeof fetch
    })
    await assert.rejects(
      client.search({ registry: 'modrinth', query: 'jei' }),
      (error: unknown) => error instanceof RegistryError && error.code === 'REGISTRY_OFFLINE'
    )
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a cached response is replayed on the first network failure without retrying', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const now = 1_700_000_000_000
    const warm = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      now: () => now,
      fetchImpl: (async () => new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch
    })
    const initial = await warm.search({ registry: 'modrinth', query: 'optimization' })

    let calls = 0
    const failing = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      ttlMs: 0,
      now: () => now,
      fetchImpl: (async () => { calls++; throw new Error('connection reset') }) as typeof fetch
    })
    const replay = await failing.search({ registry: 'modrinth', query: 'optimization' })
    assert.deepEqual(replay, initial)
    assert.equal(calls, 1, 'a replayable cache must short-circuit the retry budget')
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a retry still respects the minimum interval', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let current = 1_700_000_000_000
    const times: number[] = []
    let calls = 0
    const fetchImpl = (async () => {
      calls++
      times.push(current)
      if (calls === 1) return new Response('{}', { status: 500 })
      return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const client = createRegistryClient({
      cacheRoot,
      fetchImpl,
      minIntervalMs: 250,
      // No backoff, so only the per-registry throttle can create spacing.
      retry: { baseDelayMs: 0 },
      now: () => current,
      sleep: async (ms) => { current += ms }
    })
    await client.search({ registry: 'modrinth', query: 'optimization' })
    assert.equal(calls, 2)
    assert.ok(times[1] - times[0] >= 250, `expected retry spacing >= 250ms, got ${times[1] - times[0]}`)
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a 429 without Retry-After fails immediately', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let current = 1_700_000_000_000
    const sleeps: number[] = []
    let calls = 0
    const client = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      retry: { attempts: 3 },
      now: () => current,
      sleep: async (ms) => { sleeps.push(ms); current += ms },
      fetchImpl: (async () => { calls++; return new Response('{}', { status: 429 }) }) as typeof fetch
    })
    await assert.rejects(
      client.search({ registry: 'modrinth', query: 'jei' }),
      (error: unknown) => error instanceof RegistryError && error.code === 'REGISTRY_RATE_LIMITED'
    )
    assert.equal(calls, 1, 'an unguided 429 must not retry after a guessed delay')
    assert.deepEqual(sleeps, [])
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a stale cache still honors Retry-After on a 429', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    let current = 1_700_000_000_000
    const stale = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      now: () => current,
      fetchImpl: (async () => new Response(JSON.stringify({ hits: [] }), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch
    })
    await stale.search({ registry: 'modrinth', query: 'optimization' })

    const sleeps: number[] = []
    let calls = 0
    const client = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      ttlMs: 0,
      now: () => current,
      sleep: async (ms) => { sleeps.push(ms); current += ms },
      fetchImpl: (async () => {
        calls++
        if (calls === 1) return new Response('{}', { status: 429, headers: { 'retry-after': '1' } })
        return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
      }) as typeof fetch
    })
    const result = await client.search({ registry: 'modrinth', query: 'optimization' })
    assert.equal(calls, 2, 'a stale cache must not disable Retry-After retries')
    assert.ok(sleeps.includes(1000), `expected a 1000ms wait, got ${JSON.stringify(sleeps)}`)
    assert.equal(result.length, 2, 'the fresh response wins over the stale cache')
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a stale cache still retries a transient 5xx before replaying', async () => {
  const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
  try {
    const now = 1_700_000_000_000
    const stale = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      now: () => now,
      fetchImpl: (async () => new Response(JSON.stringify({ hits: [] }), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch
    })
    await stale.search({ registry: 'modrinth', query: 'optimization' })

    let calls = 0
    const client = createRegistryClient({
      cacheRoot,
      minIntervalMs: 0,
      ttlMs: 0,
      now: () => now,
      sleep: async () => {},
      fetchImpl: (async () => {
        calls++
        if (calls === 1) return new Response('{}', { status: 500 })
        return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
      }) as typeof fetch
    })
    const result = await client.search({ registry: 'modrinth', query: 'optimization' })
    assert.equal(calls, 2, 'a stale cache must not disable 5xx retries')
    assert.equal(result.length, 2, 'the retried response wins over the stale cache')
  } finally {
    rmSync(cacheRoot, { recursive: true, force: true })
  }
})

test('a bare query or fragment endpoint normalizes without mangling routes', async () => {
  for (const endpoint of ['https://mirror.example/?', 'https://mirror.example/#']) {
    const cacheRoot = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-registry-'))
    try {
      const urls: string[] = []
      const client = createRegistryClient({
        cacheRoot,
        minIntervalMs: 0,
        endpoints: { modrinth: endpoint },
        fetchImpl: (async (input: unknown) => {
          urls.push(String(input))
          return new Response(JSON.stringify(fixture('modrinth-search.json')), { status: 200, headers: { 'content-type': 'application/json' } })
        }) as typeof fetch
      })
      assert.equal(client.capabilities?.().modrinth.ready, true, endpoint)
      await client.search({ registry: 'modrinth', query: 'optimization' })
      assert.ok(urls[0].startsWith('https://mirror.example/search?'), `${endpoint} produced ${urls[0]}`)
    } finally {
      rmSync(cacheRoot, { recursive: true, force: true })
    }
  }
})
