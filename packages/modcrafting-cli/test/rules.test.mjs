import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { makeHome } from './helpers.mjs'
import { installRules, removeRules, rulesStatus } from '../lib/rules.mjs'

process.env.MODCRAFTING_HOME = makeHome('rules-backups')

function host(file, block = false) {
  return {
    id: 'test-rules',
    label: 'Test Rules',
    status: 'verified',
    capabilities: {
      mcp: { kind: 'none' },
      skills: { global: () => [], project: () => null },
      rules: { global: [{ file: () => file, block }], project: [{ file: () => file, block }] },
      commands: null,
      hooks: null,
      native: null
    }
  }
}

const options = { flags: new Set(), values: new Map() }
const ctx = (home) => ({ platform: process.platform, env: {}, home, appData: path.join(home, 'AppData/Roaming'), configHome: path.join(home, '.config') })

test('dedicated rules file is created, idempotent and removed', () => {
  const home = makeHome('rules-dedicated'), file = path.join(home, 'RULES.md'), rulesHost = host(file)
  const first = installRules(rulesHost, ctx(home), options)
  assert.equal(first[0].action, 'created')
  assert.match(fs.readFileSync(file, 'utf8'), /modcrafting:begin/)
  const second = installRules(rulesHost, ctx(home), options)
  assert.equal(second[0].action, 'unchanged')
  assert.equal(rulesStatus(rulesHost, ctx(home), options)[0].current, true)
  const removed = removeRules(first)
  assert.equal(removed.removed.length, 1)
  assert.equal(fs.existsSync(file), false)
})

test('shared rules file keeps outside content and removes only the managed block', () => {
  const home = makeHome('rules-shared'), file = path.join(home, 'AGENTS.md'), rulesHost = host(file, true)
  fs.writeFileSync(file, '# Project\n\nkeep me\n')
  const records = installRules(rulesHost, ctx(home), options)
  const text = fs.readFileSync(file, 'utf8')
  assert.match(text, /# Project/)
  assert.match(text, /modcrafting:begin/)
  assert.match(text, /keep me/)
  removeRules(records)
  assert.equal(fs.readFileSync(file, 'utf8'), '# Project\n\nkeep me\n')
})

test('user-modified managed block is kept on uninstall', () => {
  const home = makeHome('rules-kept'), file = path.join(home, 'RULES.md'), rulesHost = host(file)
  const records = installRules(rulesHost, ctx(home), options)
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('ModCrafting Fabric', 'My edited rules'))
  const result = removeRules(records)
  assert.equal(result.kept.length, 1)
  assert.match(fs.readFileSync(file, 'utf8'), /My edited rules/)
})

test('incomplete managed block is a config conflict', () => {
  const home = makeHome('rules-conflict'), file = path.join(home, 'RULES.md'), rulesHost = host(file, true)
  fs.writeFileSync(file, '<!-- modcrafting:begin -->\nno end\n')
  assert.throws(() => installRules(rulesHost, ctx(home), options), /托管块/)
})

test('dry-run writes nothing', () => {
  const home = makeHome('rules-dry'), file = path.join(home, 'RULES.md'), rulesHost = host(file)
  const dry = { ...options, flags: new Set(['dry-run']) }
  const result = installRules(rulesHost, ctx(home), dry)
  assert.equal(result[0].action, 'created')
  assert.equal(fs.existsSync(file), false)
})
