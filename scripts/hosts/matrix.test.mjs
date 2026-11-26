import test from 'node:test'
import assert from 'node:assert/strict'
import { HOSTS } from '../../packages/modcrafting-cli/lib/hosts.mjs'
import { renderHostsDoc, renderReadmeTable } from './generate-matrix.mjs'

test('readme matrix covers every host exactly once', () => {
  const table = renderReadmeTable()
  const rows = table.split('\n').filter((line) => line.startsWith('|') && !line.includes('---'))
  assert.equal(rows.length, HOSTS.length + 1)
  for (const host of HOSTS) assert.ok(table.includes(`\`${host.id}\``), `missing ${host.id}`)
})

test('hosts doc includes an install command for every host', () => {
  const doc = renderHostsDoc()
  for (const host of HOSTS) {
    assert.ok(doc.includes(`### ${host.label} (\`${host.id}\`)`), `missing section ${host.id}`)
    if (host.id === 'generic') assert.ok(doc.includes('--config-path'))
    else assert.ok(doc.includes(`install --host ${host.id}`), `missing install ${host.id}`)
  }
})
