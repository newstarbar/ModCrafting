import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeInstall, recordHost } from '../lib/state.mjs'

test('normalizeInstall fills every managed capability array', () => {
  assert.deepEqual(normalizeInstall({ bundleVersion: '1.0.0' }), {
    bundleVersion: '1.0.0',
    skills: [],
    rules: [],
    commands: [],
    hooks: []
  })
})

test('recordHost preserves earlier capability records', () => {
  const state = { stateVersion: 1, installs: {} }
  recordHost(state, 'gemini', { bundleVersion: '1.0.0', configFile: 'settings.json', entry: {}, rules: [{ file: 'r' }] })
  assert.deepEqual(state.installs.gemini.rules, [{ file: 'r' }])
  assert.deepEqual(state.installs.gemini.commands, [])
  recordHost(state, 'gemini', { skills: [{ file: 's' }] })
  assert.deepEqual(state.installs.gemini.rules, [{ file: 'r' }])
  assert.deepEqual(state.installs.gemini.skills, [{ file: 's' }])
  recordHost(state, 'gemini', { rules: [] })
  assert.deepEqual(state.installs.gemini.rules, [{ file: 'r' }])
})
