import test from 'node:test'
import assert from 'node:assert/strict'
import { HOSTS } from '../lib/hosts.mjs'
import { HOST_STATUSES, capabilitiesOf, statusOf } from '../lib/host-capabilities.mjs'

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
