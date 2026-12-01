import test from 'node:test'
import assert from 'node:assert/strict'
import { GAP_COVERAGE_THRESHOLD, packIntentSchema } from '../../packages/modcrafting-core/src/pack-model.ts'
import {
  buildGapReport,
  buildSearchQueries,
  discoverPack,
  packDiscoverRequestSchema,
  rankCandidates,
  runDiscovery
} from '../../packages/modcrafting-core/src/pack/pack-discover.ts'
import type { RegistryProject } from '../../packages/modcrafting-core/src/pack/registry-model.ts'
import { RegistryError, type RegistryReader } from '../../packages/modcrafting-core/src/pack/registry-client.ts'

const intent = packIntentSchema.parse({
  goal: '一个以任务书驱动的空岛整合包',
  features: ['quest book', 'rewards'],
  mustHave: ['skyblock'],
  niceToHave: ['map'],
  keywords: ['ftb quests', '任务书']
})

const target = { loader: 'fabric' as const, minecraft: '1.21.4' }

function project(overrides: Partial<RegistryProject> & Pick<RegistryProject, 'projectId' | 'slug' | 'title'>): RegistryProject {
  return {
    registry: 'modrinth',
    projectId: overrides.projectId,
    slug: overrides.slug,
    title: overrides.title,
    description: '',
    categories: [],
    downloads: 0,
    updatedAt: '2025-01-01T00:00:00Z',
    license: { id: 'MIT', redistributable: true },
    environment: 'client_and_server',
    loaders: ['fabric'],
    gameVersions: ['1.21.4'],
    url: `https://modrinth.com/mod/${overrides.slug}`,
    ...overrides
  }
}

const quests = project({
  projectId: 'ftbq0001',
  slug: 'ftb-quests',
  title: 'FTB Quests',
  description: 'A team-based quest book with chapters, rewards and a visual editor.',
  categories: ['adventure', 'utility'],
  downloads: 900_000,
  updatedAt: '2026-10-01T00:00:00Z'
})

const questHelper = project({
  registry: 'curseforge',
  projectId: '2001',
  slug: 'quest-helper',
  title: 'Quest Helper',
  description: 'Adds a small quest book to the game.',
  categories: ['adventure'],
  downloads: 5_000_000,
  updatedAt: '2023-01-01T00:00:00Z',
  loaders: ['forge'],
  gameVersions: ['1.20.1'],
  url: 'https://www.curseforge.com/minecraft/mc-mods/quest-helper'
})

const sodium = project({
  projectId: 'AANobbMI',
  slug: 'sodium',
  title: 'Sodium',
  description: 'Modern rendering engine and client-side optimization mod.',
  categories: ['optimization'],
  downloads: 12_000_000,
  updatedAt: '2026-11-01T00:00:00Z'
})

test('query building dedupes and caps without losing explicit keywords', () => {
  const queries = buildSearchQueries(intent, target)
  assert.ok(queries.includes('ftb quests'))
  assert.ok(queries.includes('任务书'))
  assert.ok(queries.includes('quest book'))
  assert.equal(new Set(queries).size, queries.length, 'a query must not be sent twice')
  assert.ok(queries.length <= 8, 'a noisy intent must not fan out without bound')
})

test('candidate ranking is deterministic and relevance beats raw downloads', () => {
  const first = rankCandidates(intent, [sodium, questHelper, quests])
  const second = rankCandidates(intent, [quests, sodium, questHelper])
  assert.deepEqual(first, second, 'input order must not change the result')
  assert.equal(first[0].projectId, 'ftbq0001', 'the on-target quest mod must beat a more downloaded off-target one')
  assert.ok(first[0].covered.includes('quest book'))
  assert.ok(first[0].covered.includes('rewards'))
  assert.ok(first[0].missing.includes('skyblock'))
  assert.equal(first[0].registry, 'modrinth')
  assert.ok(first[0].score >= first[1].score)
})

test('the gap report names missing features and offers concrete near misses', () => {
  const ranked = rankCandidates(intent, [sodium, questHelper, quests])
  const empty = buildGapReport(intent, [], ranked)
  assert.equal(empty.coverage, 0)
  assert.deepEqual(new Set(empty.missing), new Set(['quest book', 'rewards', 'skyblock']))
  assert.ok(empty.nearMiss.some((candidate) => candidate.projectId === 'ftbq0001' && candidate.missing.includes('skyblock')))
  assert.equal(empty.authorFromScratch, false, 'a close mod exists, so the answer is adapt rather than author from scratch')

  const accepted = buildGapReport(intent, [ranked[0]], ranked)
  assert.ok(accepted.coverage > 0 && accepted.coverage < 1)
  assert.equal(accepted.missing.includes('skyblock'), true)

  const nothing = buildGapReport(intent, [], rankCandidates(intent, [sodium]))
  assert.equal(nothing.authorFromScratch, true, 'no plausible candidate means authoring is the real next step')
})

test('the coverage threshold is the boundary between accepted and gap', () => {
  assert.equal(GAP_COVERAGE_THRESHOLD > 0 && GAP_COVERAGE_THRESHOLD < 1, true)
  const full = buildGapReport(packIntentSchema.parse({ goal: 'x', features: ['quest book'], mustHave: [], niceToHave: [] }), [], rankCandidates(packIntentSchema.parse({ goal: 'x', features: ['quest book'], mustHave: [], niceToHave: [] }), [quests]))
  assert.equal(full.nearMiss.length, 0, 'a candidate covering everything is not a near miss')
  assert.equal(full.authorFromScratch, false)
})

test('runDiscovery merges both registries, dedupes queries and degrades per registry', async () => {
  let searches = 0
  const reader: RegistryReader = {
    search: async ({ registry }) => {
      searches++
      if (registry === 'curseforge') throw new Error('no key')
      return [quests]
    },
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  }
  const result = await runDiscovery(reader, { intent, target, registries: ['modrinth', 'curseforge'], limit: 5 })
  assert.equal(result.candidates.length, 1, 'the same project found by several queries is one candidate')
  assert.equal(result.candidates[0].registry, 'modrinth')
  assert.equal(result.warnings.length, 1)
  assert.match(result.warnings[0], /curseforge/i)
  assert.ok(result.queries.length > 1)
  assert.ok(searches > result.queries.length, 'each query is sent to each selected registry')
})

test('a mostly-Chinese intent with no candidates warns that the query language is the problem', async () => {
  const chinese = packIntentSchema.parse({
    goal: '做一个以《三角洲行动》为灵感的撤离射击整合包',
    features: ['搜打撤闭环', '带入装备与仓库结算', '敌对 AI 交战'],
    mustHave: ['撤离点倒计时'],
    niceToHave: ['任务书']
  })
  const reader: RegistryReader = {
    search: async () => [],
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  }
  const result = await runDiscovery(reader, { intent: chinese, target, registries: ['modrinth'] })
  assert.equal(result.candidates.length, 0)
  assert.match(result.warnings.join('\n'), /英文规范能力名/)
})

test('an English intent with no candidates stays silent about query language', async () => {
  const english = packIntentSchema.parse({
    goal: 'an extraction shooter modpack',
    features: ['extraction shooter', 'persistent stash'],
    mustHave: ['guns'],
    niceToHave: []
  })
  const reader: RegistryReader = {
    search: async () => [],
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  }
  const result = await runDiscovery(reader, { intent: english, target, registries: ['modrinth'] })
  assert.equal(result.candidates.length, 0)
  assert.doesNotMatch(result.warnings.join('\n'), /英文规范能力名/)
})

test('a targetId nested in the intent is hoisted instead of failing validation', async () => {
  const nested = packIntentSchema.parse({
    goal: 'an extraction shooter modpack',
    features: ['extraction shooter'],
    mustHave: [],
    niceToHave: [],
    targetId: 'fabric@1.21.4'
  })
  const request = packDiscoverRequestSchema.parse({ intent: nested })
  const reader: RegistryReader = {
    search: async () => [],
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  }
  const result = await discoverPack(reader, request)
  assert.equal(result.targetId, 'fabric@1.21.4')
  assert.throws(() => packDiscoverRequestSchema.parse({ intent: packIntentSchema.parse({ goal: 'x', features: [], mustHave: [], niceToHave: [] }) }), /targetId/)
})

test('an empty intent still produces a usable report instead of dividing by zero', () => {
  const empty = packIntentSchema.parse({ goal: 'just a vibe', features: [], mustHave: [], niceToHave: [] })
  const report = buildGapReport(empty, [], rankCandidates(empty, [sodium]))
  assert.equal(report.coverage, 1)
  assert.deepEqual(report.missing, [])
  assert.equal(report.authorFromScratch, false)
})

test('runDiscovery queries registries concurrently', async () => {
  let started = 0
  let firstReleaseAt = -1
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const timer = setTimeout(() => {
    if (firstReleaseAt < 0) firstReleaseAt = started
    release()
  }, 1000)
  const reader: RegistryReader = {
    search: async ({ registry }) => {
      started++
      if (started === 2) {
        if (firstReleaseAt < 0) firstReleaseAt = started
        release()
      }
      await gate
      return [project({ registry, projectId: registry, slug: registry, title: registry })]
    },
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  }
  const result = await runDiscovery(reader, {
    intent: packIntentSchema.parse({ goal: 'x', features: ['quests'], mustHave: [], niceToHave: [] }),
    target,
    registries: ['modrinth', 'curseforge'],
    limit: 5
  })
  clearTimeout(timer)
  assert.equal(started, 2)
  assert.equal(firstReleaseAt, 2, 'both registries must start before either is released')
  assert.equal(result.candidates.length, 2)
})

test('an unavailable registry is skipped once and the warning carries remediation', async () => {
  const searched: string[] = []
  const reader: RegistryReader = {
    capabilities: () => ({
      modrinth: { ready: true },
      curseforge: { ready: false, cached: false, code: 'REGISTRY_ENDPOINT_INVALID', message: 'CurseForge API 基址无效。', remediation: '检查环境变量 MODCRAFTING_CURSEFORGE_API。' }
    }),
    search: async ({ registry }) => { searched.push(registry); return [] },
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  }
  const result = await runDiscovery(reader, { intent, target, registries: ['modrinth', 'curseforge'], limit: 5 })
  assert.equal(searched.includes('curseforge'), false)
  assert.equal(result.warnings.length, 1)
  assert.match(result.warnings[0], /MODCRAFTING_CURSEFORGE_API/)
  assert.match(result.warnings[0], /本次未查询该数据源/)
})

test('an unavailable CurseForge is skipped even when registries are omitted', async () => {
  const searched: string[] = []
  const reader: RegistryReader = {
    capabilities: () => ({
      modrinth: { ready: true },
      curseforge: { ready: false, cached: false, code: 'REGISTRY_MISSING_KEY', message: 'CurseForge 检索需要 API Key。', remediation: '设置环境变量 MODCRAFTING_CURSEFORGE_API_KEY。' }
    }),
    search: async ({ registry }) => { searched.push(registry); return [] },
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  }
  const result = await runDiscovery(reader, { intent, target, limit: 5 })
  assert.deepEqual([...new Set(searched)], ['modrinth'])
  assert.equal(result.warnings.length, 1)
  assert.match(result.warnings[0], /MODCRAFTING_CURSEFORGE_API_KEY/)
})

test('a failing registry stops after the first query while the other finishes', async () => {
  let curseforgeCalls = 0
  let modrinthCalls = 0
  const reader: RegistryReader = {
    search: async ({ registry }) => {
      if (registry === 'curseforge') {
        curseforgeCalls++
        throw new RegistryError('REGISTRY_MISSING_KEY', 'CurseForge 检索需要 API Key。', '设置环境变量 MODCRAFTING_CURSEFORGE_API_KEY。')
      }
      modrinthCalls++
      return []
    },
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  }
  const result = await runDiscovery(reader, {
    intent: packIntentSchema.parse({ goal: 'x', features: ['one', 'two', 'three'], mustHave: [], niceToHave: [] }),
    target,
    registries: ['modrinth', 'curseforge'],
    limit: 5
  })
  assert.equal(curseforgeCalls, 1)
  assert.equal(modrinthCalls, 3)
  assert.equal(result.warnings.length, 1)
  assert.match(result.warnings[0], /MODCRAFTING_CURSEFORGE_API_KEY/)
})

test('registry completion order does not change the ranked result', async () => {
  const projects = [quests, questHelper, sodium]
  const makeReader = (delays: Record<'modrinth' | 'curseforge', number>, completed: string[]): RegistryReader => ({
    search: async ({ registry }) => {
      await new Promise((resolve) => setTimeout(resolve, delays[registry]))
      completed.push(registry)
      return projects.filter((entry) => entry.registry === registry)
    },
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  })
  const firstOrder: string[] = []
  const secondOrder: string[] = []
  const first = await runDiscovery(makeReader({ modrinth: 5, curseforge: 1 }, firstOrder), { intent, target, limit: 10 })
  const second = await runDiscovery(makeReader({ modrinth: 1, curseforge: 5 }, secondOrder), { intent, target, limit: 10 })
  const keys = (result: Awaited<ReturnType<typeof runDiscovery>>) =>
    result.candidates.map((candidate) => `${candidate.registry}:${candidate.projectId}`)
  assert.notDeepEqual(firstOrder, secondOrder, 'the two runs must finish in different registry orders')
  assert.deepEqual(keys(first), keys(second))
})

test('warnings follow requested registry order and duplicate registries are deduped', async () => {
  const searched: string[] = []
  const reader: RegistryReader = {
    capabilities: () => ({
      modrinth: { ready: false, cached: false, code: 'REGISTRY_ENDPOINT_INVALID', message: 'Modrinth API 基址无效。', remediation: '检查环境变量 MODCRAFTING_MODRINTH_API。' },
      curseforge: { ready: false, cached: false, code: 'REGISTRY_MISSING_KEY', message: 'CurseForge 检索需要 API Key。', remediation: '设置环境变量 MODCRAFTING_CURSEFORGE_API_KEY。' }
    }),
    search: async ({ registry }) => { searched.push(registry); return [] },
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  }
  const result = await runDiscovery(reader, { intent, target, registries: ['curseforge', 'modrinth', 'curseforge'], limit: 5 })
  assert.deepEqual(searched, [], 'unavailable registries are never queried')
  assert.equal(result.warnings.length, 2, 'a duplicated registry must not produce a duplicated warning')
  assert.match(result.warnings[0], /^curseforge:/)
  assert.match(result.warnings[1], /^modrinth:/)
})

test('an empty registry list returns a usable result with no warnings', async () => {
  const searched: string[] = []
  const reader: RegistryReader = {
    search: async ({ registry }) => { searched.push(registry); return [] },
    versions: async () => [],
    project: async () => { throw new Error('unused') }
  }
  const result = await runDiscovery(reader, { intent, target, registries: [], limit: 5 })
  assert.deepEqual(searched, [])
  assert.deepEqual(result.warnings, [])
  assert.deepEqual(result.candidates, [])
})
