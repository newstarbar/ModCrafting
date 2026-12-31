import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { installClaudePromptHook, removeClaudePromptHook } from '../lib/claude-hooks.mjs'

function makeFixture(existingHooks) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-claude-hook-'))
  const bundle = path.join(home, 'bundle')
  fs.mkdirSync(path.join(bundle, 'hooks'), { recursive: true })
  fs.writeFileSync(path.join(bundle, 'hooks', 'user-prompt-submit.mjs'), '#!/usr/bin/env node\n// UserPromptSubmit modcrafting fixture\n')
  const settings = path.join(home, '.claude', 'settings.json')
  fs.mkdirSync(path.dirname(settings), { recursive: true })
  if (existingHooks !== undefined) fs.writeFileSync(settings, JSON.stringify({ model: 'sonnet', hooks: existingHooks }, null, 2))
  return { home, bundle, settings }
}

test('Claude prompt hook merges without overwriting user hooks and uninstall removes only ours', () => {
  const userHook = { hooks: [{ type: 'command', command: 'echo my-own-hook' }] }
  const fx = makeFixture({ UserPromptSubmit: [userHook], Stop: [userHook] })
  const ctx = { home: fx.home, dataDir: path.join(fx.home, '.modcrafting', 'data', 'claude'), bundleDir: fx.bundle, script: '' }
  const opts = { flags: new Set(), values: new Map() }

  const first = installClaudePromptHook({ id: 'claude' }, ctx, opts)
  assert.equal(first.action, 'updated', 'settings existed without our hook -> updated')
  const s1 = JSON.parse(fs.readFileSync(fx.settings, 'utf8'))
  assert.equal(s1.model, 'sonnet', 'existing settings preserved')
  assert.equal(s1.hooks.UserPromptSubmit.length, 2, 'user hook + our hook')
  assert.equal(s1.hooks.UserPromptSubmit[0].hooks[0].command, 'echo my-own-hook')
  assert.ok(s1.hooks.UserPromptSubmit[1].hooks[0].command.includes(fx.bundle.replace(/\\/g, '/')) === false, 'command points to durable dataDir copy not bundle temp')
  assert.ok(s1.hooks.UserPromptSubmit[1].hooks[0].command.includes('--modcrafting-data-root'))
  assert.deepEqual(s1.hooks.Stop, [userHook])
  assert.equal(fs.existsSync(first.hookFile), true, 'hook script copied to durable dataDir/hooks')

  const second = installClaudePromptHook({ id: 'claude' }, ctx, opts)
  assert.equal(second.action, 'unchanged', 'idempotent on re-install')
  const s2 = JSON.parse(fs.readFileSync(fx.settings, 'utf8'))
  assert.equal(s2.hooks.UserPromptSubmit.length, 2, 'no duplicate hook entries')

  const removed = removeClaudePromptHook(first, { dryRun: false, home: fx.home })
  assert.ok(removed.removed.includes('settings'))
  const s3 = JSON.parse(fs.readFileSync(fx.settings, 'utf8'))
  assert.equal(s3.hooks.UserPromptSubmit.length, 1, 'user hook remains after uninstall')
  assert.deepEqual(s3.hooks.Stop, [userHook])
})

test('Claude prompt hook creates settings.json when absent and supports dry-run without touching disk', () => {
  const fx = makeFixture(undefined)
  const ctx = { home: fx.home, dataDir: path.join(fx.home, '.modcrafting', 'data', 'claude'), bundleDir: fx.bundle, script: '' }
  const dry = installClaudePromptHook({ id: 'claude' }, ctx, { flags: new Set(['dry-run']), values: new Map() })
  assert.equal(fs.existsSync(fx.settings), false, 'dry-run must not create settings.json')
  assert.ok(dry.preview.includes('modcrafting-claude-prompt-hook'))

  const real = installClaudePromptHook({ id: 'claude' }, ctx, { flags: new Set(), values: new Map() })
  assert.equal(fs.existsSync(real.hookFile), true)
  removeClaudePromptHook(real, { dryRun: false, home: fx.home })
  const after = JSON.parse(fs.readFileSync(fx.settings, 'utf8'))
  assert.equal(after.hooks, undefined, 'empty hooks block cleaned up after removing ours')
})
