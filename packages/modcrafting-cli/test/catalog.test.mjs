import test from 'node:test'
import assert from 'node:assert/strict'
import { HOSTS } from '../lib/hosts.mjs'
import { HOST_STATUSES, capabilitiesOf, statusOf } from '../lib/host-capabilities.mjs'
import { applyMcp } from '../lib/configs.mjs'

test('every host exposes a valid status and capability view', () => {
  const seen = new Set()
  for (const host of HOSTS) {
    assert.equal(seen.has(host.id), false, `duplicate host id: ${host.id}`)
    seen.add(host.id)
    for (const alias of host.aliases) {
      assert.equal(seen.has(alias), false, `duplicate alias: ${alias}`)
      seen.add(alias)
    }
    assert.ok(HOST_STATUSES.has(statusOf(host)), `${host.id}: ${statusOf(host)}`)
    const capabilities = capabilitiesOf(host)
    assert.ok(capabilities.mcp, `${host.id} has no mcp capability`)
    assert.ok(capabilities.skills, `${host.id} has no skills capability`)
  }
})

test('legacy hosts map onto the three statuses', () => {
  const byId = (id) => HOSTS.find((host) => host.id === id)
  assert.equal(statusOf(byId('codex')), 'verified')
  assert.equal(statusOf(byId('trae')), 'documented')
  assert.equal(statusOf(byId('dsh')), 'delegated')
  assert.equal(capabilitiesOf(byId('codex')).mcp.kind, 'toml')
})

test('explicit status is honoured and validated', () => {
  assert.equal(statusOf({ id: 'explicit', status: 'verified' }), 'verified')
  assert.throws(() => statusOf({ id: 'typo', status: 'beta' }), /beta/)
})

test('capabilities-only CLI hosts map to delegated', () => {
  assert.equal(statusOf({ id: 'synthetic-cli', capabilities: { mcp: { kind: 'cli' } } }), 'delegated')
})

test('partial capabilities get safe defaults', () => {
  const declared = capabilitiesOf({
    id: 'partial-caps',
    capabilities: {
      mcp: { kind: 'json', paths: () => [] },
      rules: { dir: '.rules' }
    }
  })
  assert.equal(declared.mcp.kind, 'json')
  assert.deepEqual(declared.rules, { dir: '.rules' })
  assert.equal(declared.commands, null)
  assert.equal(declared.hooks, null)
  assert.equal(declared.native, null)
  assert.deepEqual(declared.skills.global({}), [])
  assert.equal(declared.skills.project({}), null)

  const bare = capabilitiesOf({ id: 'bare-caps', capabilities: {} })
  assert.equal(bare.mcp.kind, 'none')
  assert.deepEqual(bare.skills.global({}), [])
  assert.equal(bare.skills.project({}), null)
})

test('a capabilities-only CLI host keeps its install hint', () => {
  const host = {
    id: 'synthetic-cli',
    label: 'Synthetic CLI',
    capabilities: { mcp: { kind: 'cli' }, native: { kind: 'cli', install: 'x install' } }
  }
  assert.throws(() => applyMcp(host, {}, { flags: new Set(), values: new Map() }, {}), /x install/)
})
