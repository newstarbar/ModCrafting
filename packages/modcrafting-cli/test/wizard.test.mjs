import test from 'node:test'
import assert from 'node:assert/strict'
import { buildHostRows, canInteract, initialSelection } from '../lib/wizard.mjs'
import { HOST_IDS } from '../lib/hosts.mjs'

const detected = [
  { id: 'claude', host: { id: 'claude', label: 'Claude Code' }, strong: true, evidence: { env: [], paths: ['x'] } },
  { id: 'cursor', host: { id: 'cursor', label: 'Cursor' }, strong: false, evidence: { env: ['CURSOR'], paths: [] } }
]

test('detected hosts are listed first, strong ones pre-checked, with an expand row', () => {
  const rows = buildHostRows(detected)
  assert.deepEqual(rows.slice(0, 2).map((row) => [row.id, row.evidence]), [['claude', 'strong'], ['cursor', 'weak']])
  assert.equal(rows[2].kind, 'expand')
  assert.deepEqual([...initialSelection(detected)], ['claude'])
})

test('expanding shows every named host without duplicates', () => {
  const rows = buildHostRows(detected, { showAll: true })
  const ids = rows.filter((row) => row.kind === 'host').map((row) => row.id)
  assert.equal(ids.length, HOST_IDS.filter((id) => id !== 'generic').length)
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(ids[0], 'claude')
  assert.equal(rows.some((row) => row.kind === 'expand'), false)
  assert.equal(rows.at(-1).kind, 'collapse')
})

test('a fresh machine lists all hosts instead of an empty picker', () => {
  const rows = buildHostRows([])
  assert.equal(rows[0].kind, 'host')
  assert.equal(rows.some((row) => row.kind === 'expand'), false)
  assert.deepEqual([...initialSelection([])], [])
})

test('non-interactive streams never start the wizard', () => {
  assert.equal(canInteract({ stdin: {}, stdout: {}, env: {} }), false)
  assert.equal(canInteract({ stdin: { isTTY: true, setRawMode() {} }, stdout: { isTTY: true }, env: { CI: '1' } }), false)
  assert.equal(canInteract({ stdin: { isTTY: true, setRawMode() {} }, stdout: { isTTY: true }, env: { TERM: 'dumb' } }), false)
  assert.equal(canInteract({ stdin: { isTTY: true, setRawMode() {} }, stdout: { isTTY: true }, env: {} }), true)
})
