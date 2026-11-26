import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { makeBundle, makeHome, run } from './helpers.mjs'

const bundle = makeBundle('new-hosts')

test('gemini installs MCP, rules and commands idempotently', () => {
  const home = makeHome('gemini')
  fs.mkdirSync(path.join(home, '.gemini'), { recursive: true })
  const first = run(['install', '--host', 'gemini', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(first.status, 0, first.stderr)
  const settings = JSON.parse(fs.readFileSync(path.join(home, '.gemini', 'settings.json'), 'utf8'))
  assert.ok(settings.mcpServers['modcrafting-fabric'])
  assert.match(fs.readFileSync(path.join(home, '.gemini', 'GEMINI.md'), 'utf8'), /modcrafting:begin/)
  assert.equal(fs.existsSync(path.join(home, '.gemini', 'commands', 'mc-build.toml')), true)
  const second = run(['install', '--host', 'gemini', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(second.status, 0, second.stderr)
  assert.equal(second.json.hosts[0].config.action, 'unchanged')
  assert.equal(second.json.hosts[0].rules[0].action, 'unchanged')
  assert.equal(second.json.hosts[0].commands[0].action, 'unchanged')
  const removed = run(['uninstall', '--host', 'gemini', '--json'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  assert.equal(fs.existsSync(path.join(home, '.gemini', 'commands', 'mc-build.toml')), false)
  const rulesFile = path.join(home, '.gemini', 'GEMINI.md')
  assert.equal(!fs.existsSync(rulesFile) || !fs.readFileSync(rulesFile, 'utf8').includes('modcrafting:begin'), true)
})

test('doctor reports installed rules and commands', () => {
  const home = makeHome('gemini-doctor')
  fs.mkdirSync(path.join(home, '.gemini'), { recursive: true })
  const installed = run(['install', '--host', 'gemini', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)

  const doctor = run(['doctor', '--host', 'gemini', '--json'], { home })
  assert.equal(doctor.status, 0, doctor.stderr)
  const host = doctor.json.hosts[0]
  assert.equal(host.capabilities.rules.supported, true)
  assert.equal(host.capabilities.rules.installed, 1)
  assert.equal(host.capabilities.rules.total, 1)
  assert.equal(host.capabilities.rules.current, true)
  assert.equal(host.capabilities.commands.supported, true)
  assert.equal(host.capabilities.commands.installed, 3)
  assert.equal(host.capabilities.commands.total, 3)
  assert.equal(host.rules[0].installed, true)
  assert.equal(host.commands[0].current, true)
  assert.equal(doctor.json.problems.some((problem) => /规则文件|命令文件/.test(problem)), false)
})

test('a per-host rule conflict does not abort uninstall or clear state', () => {
  const home = makeHome('gemini-conflict')
  fs.mkdirSync(path.join(home, '.gemini'), { recursive: true })
  const installed = run(['install', '--host', 'gemini', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(installed.status, 0, installed.stderr)

  const rulesFile = path.join(home, '.gemini', 'GEMINI.md')
  fs.writeFileSync(rulesFile, fs.readFileSync(rulesFile, 'utf8').replace('<!-- modcrafting:end -->', ''))

  const removed = run(['uninstall', '--host', 'gemini', '--json'], { home })
  assert.equal(removed.status, 3)
  assert.equal(removed.json.ok, false)
  assert.match(removed.json.hosts[0].error, /托管块/)
  assert.match(fs.readFileSync(rulesFile, 'utf8'), /modcrafting:begin/)

  const doctor = run(['doctor', '--host', 'gemini', '--json'], { home })
  assert.equal(doctor.json.hosts.some((item) => item.host === 'gemini'), true)
})
