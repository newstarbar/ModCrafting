import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { makeHome } from './helpers.mjs'
import { normalizeInstall, readState, recordHost, writeState } from '../lib/state.mjs'

/** Point MODCRAFTING_HOME at a throw-away tree for the duration of one test. */
function withHome(fn) {
  const home = makeHome('state')
  const previous = process.env.MODCRAFTING_HOME
  process.env.MODCRAFTING_HOME = path.join(home, '.modcrafting')
  try {
    return fn(process.env.MODCRAFTING_HOME)
  } finally {
    if (previous === undefined) delete process.env.MODCRAFTING_HOME
    else process.env.MODCRAFTING_HOME = previous
    fs.rmSync(home, { recursive: true, force: true })
  }
}

test('normalizeInstall fills every managed capability array', () => {
  assert.deepEqual(normalizeInstall({ bundleVersion: '1.0.0' }), {
    bundleVersion: '1.0.0',
    skills: [],
    rules: [],
    commands: [],
    hooks: []
  })
})

test('normalizeInstall treats malformed values as an empty record', () => {
  for (const value of [null, undefined, 'oops', 42, []]) {
    assert.deepEqual(normalizeInstall(value), { skills: [], rules: [], commands: [], hooks: [] })
  }
})

test('readState returns an empty state when no file exists', () => {
  withHome(() => {
    assert.deepEqual(readState(), { stateVersion: 1, installs: {} })
  })
})

test('readState fills capability arrays for older state files', () => {
  withHome(() => {
    writeState({
      stateVersion: 1,
      installs: {
        gemini: { bundleVersion: '1.0.0', configFile: 'settings.json', entry: { command: 'gemini' } }
      }
    })
    const state = readState()
    assert.deepEqual(state.installs.gemini, {
      bundleVersion: '1.0.0',
      configFile: 'settings.json',
      entry: { command: 'gemini' },
      skills: [],
      rules: [],
      commands: [],
      hooks: []
    })
  })
})

test('readState drops malformed entries without losing valid hosts', () => {
  withHome(() => {
    writeState({
      stateVersion: 1,
      installs: {
        good: { bundleVersion: '2.0.0', rules: [{ file: 'r' }] },
        badNull: null,
        badPrimitive: 'oops',
        badArray: []
      }
    })
    const state = readState()
    assert.deepEqual(Object.keys(state.installs), ['good'])
    assert.deepEqual(state.installs.good, {
      bundleVersion: '2.0.0',
      rules: [{ file: 'r' }],
      skills: [],
      commands: [],
      hooks: []
    })
  })
})

test('readState falls back to empty state for invalid JSON', () => {
  withHome((modcraftingHome) => {
    fs.mkdirSync(modcraftingHome, { recursive: true })
    fs.writeFileSync(path.join(modcraftingHome, 'state.json'), '{ not json')
    assert.deepEqual(readState(), { stateVersion: 1, installs: {} })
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

test('recordHost keeps scalar pointers when a later payload omits or nulls them', () => {
  const state = { stateVersion: 1, installs: {} }
  recordHost(state, 'gemini', { bundleVersion: '1.0.0', configFile: 'settings.json', entry: { command: 'gemini' } })
  recordHost(state, 'gemini', { skills: [{ file: 's' }] })
  assert.equal(state.installs.gemini.bundleVersion, '1.0.0')
  assert.equal(state.installs.gemini.configFile, 'settings.json')
  assert.deepEqual(state.installs.gemini.entry, { command: 'gemini' })
  recordHost(state, 'gemini', { bundleVersion: null, configFile: null, entry: null })
  assert.equal(state.installs.gemini.bundleVersion, '1.0.0')
  assert.equal(state.installs.gemini.configFile, 'settings.json')
  assert.deepEqual(state.installs.gemini.entry, { command: 'gemini' })
})

test('recordHost keeps earlier files, replaces same-file records and ignores records without file', () => {
  const state = { stateVersion: 1, installs: {} }
  recordHost(state, 'gemini', { rules: [{ file: 'r', version: 1 }, { file: 'keep', version: 1 }] })
  recordHost(state, 'gemini', { rules: [{ file: 'r', version: 2 }, { noFile: true }, { file: 'r', version: 3 }] })
  assert.deepEqual(state.installs.gemini.rules, [
    { file: 'r', version: 3 },
    { file: 'keep', version: 1 }
  ])
})

test('recordHost stamps a valid ISO installedAt', () => {
  const state = { stateVersion: 1, installs: {} }
  recordHost(state, 'gemini', { bundleVersion: '1.0.0' })
  const { installedAt } = state.installs.gemini
  assert.equal(new Date(installedAt).toISOString(), installedAt)
})

test('recordHost initialises installs and tolerates a missing payload', () => {
  const state = { stateVersion: 1 }
  recordHost(state, 'gemini')
  assert.deepEqual(state.installs.gemini.skills, [])
  assert.deepEqual(state.installs.gemini.rules, [])
  assert.deepEqual(state.installs.gemini.commands, [])
  assert.deepEqual(state.installs.gemini.hooks, [])
})
