import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { makeHome } from './helpers.mjs'
import { HOSTS } from '../lib/hosts.mjs'
import { backupsDir } from '../lib/paths.mjs'
import { installHooks, removeHooks, hooksStatus } from '../lib/hooks.mjs'

process.env.MODCRAFTING_HOME = makeHome('hooks-backups')

const CONTENT = '{"name":"test"}\n'

const ctx = (home) => ({ platform: process.platform, env: {}, home, appData: path.join(home, 'AppData/Roaming'), configHome: path.join(home, '.config') })

function hookHost(id, hooks, status = 'verified') {
  return {
    id,
    label: `Test ${id}`,
    status,
    capabilities: {
      mcp: { kind: 'none' },
      skills: { global: () => [], project: () => null },
      rules: null,
      commands: null,
      hooks,
      native: null
    }
  }
}

const entry = (file, extra = {}) => ({ file: () => file, content: CONTENT, ...extra })

const hooked = { flags: new Set(['hooks']), values: new Map() }
const off = { flags: new Set(), values: new Map() }
const projectOptions = { flags: new Set(['hooks', 'project']), values: new Map() }

test('hooks are opt-in, idempotent and removable', () => {
  const home = makeHome('hooks'), file = path.join(home, 'hook.json'), hooksHost = hookHost('hooks-optin', { global: [entry(file)], project: [] })
  assert.deepEqual(installHooks(hooksHost, ctx(home), off), [])
  assert.equal(fs.existsSync(file), false)
  const first = installHooks(hooksHost, ctx(home), hooked)
  assert.equal(first[0].action, 'created')
  assert.equal(hooksStatus(hooksHost, ctx(home), hooked)[0].current, true)
  const second = installHooks(hooksHost, ctx(home), hooked)
  assert.equal(second[0].action, 'unchanged')
  const removed = removeHooks(first, {})
  assert.equal(removed.removed.length, 1)
  assert.equal(fs.existsSync(file), false)
})

test('an unchanged reinstall creates no backup and does not touch the file', () => {
  const home = makeHome('hooks-unchanged'), file = path.join(home, 'hook.json')
  const hooksHost = hookHost('hooks-unchanged', { global: [entry(file)], project: [] })
  const backupDir = path.join(backupsDir(), hooksHost.id)
  const backups = () => (fs.existsSync(backupDir) ? fs.readdirSync(backupDir).filter((name) => name.endsWith('.bak')).length : 0)

  assert.equal(installHooks(hooksHost, ctx(home), hooked)[0].action, 'created')
  assert.equal(backups(), 0)
  const mtime = fs.statSync(file).mtimeMs
  assert.equal(installHooks(hooksHost, ctx(home), hooked)[0].action, 'unchanged')
  assert.equal(backups(), 0)
  assert.equal(fs.statSync(file).mtimeMs, mtime)
})

test('dry-run previews a hook without writing it', () => {
  const home = makeHome('hooks-dry'), file = path.join(home, 'hooks', 'hook.json')
  const hooksHost = hookHost('hooks-dry', { global: [entry(file, { createParents: true })], project: [] })
  const result = installHooks(hooksHost, ctx(home), { flags: new Set(['hooks', 'dry-run']), values: new Map() })
  assert.equal(result[0].action, 'created')
  assert.equal(result[0].preview, CONTENT)
  assert.equal(fs.existsSync(path.join(home, 'hooks')), false)
})

test('removal without a checksum keeps the hook', () => {
  const home = makeHome('hooks-no-sha'), file = path.join(home, 'hook.json')
  const hooksHost = hookHost('hooks-no-sha', { global: [entry(file)], project: [] })
  const records = installHooks(hooksHost, ctx(home), hooked)
  const result = removeHooks(records.map(({ file, scope }) => ({ file, scope })))
  assert.equal(result.kept.length, 1)
  assert.match(result.kept[0].reason, /缺少校验值/)
  assert.equal(fs.existsSync(file), true)
})

test('removal ignores records that point at a directory or a missing path', () => {
  const home = makeHome('hooks-remove-dir'), dir = path.join(home, 'hook-dir')
  fs.mkdirSync(dir, { recursive: true })
  const result = removeHooks([{ file: dir, scope: 'global' }, { file: path.join(home, 'gone.json'), scope: 'global' }])
  assert.deepEqual(result, { removed: [], kept: [] })
  assert.equal(fs.existsSync(dir), true)
})

test('a documented host with a missing hook parent is skipped without creating it', () => {
  const home = makeHome('hooks-missing-parent'), file = path.join(home, 'missing', 'hooks', 'hook.json')
  const documented = hookHost('hooks-documented', { global: [entry(file)], project: [] }, 'documented')
  const result = installHooks(documented, ctx(home), hooked)
  assert.equal(result.length, 1)
  assert.equal(result[0].action, 'skipped')
  assert.match(result[0].reason, /目录不存在/)
  assert.equal(fs.existsSync(path.join(home, 'missing')), false)
})

test('relative project hook paths are stored absolute and removable from another cwd', () => {
  const home = makeHome('hooks-relative'), project = path.join(home, 'project')
  fs.mkdirSync(project, { recursive: true })
  const hooksHost = hookHost('hooks-relative', { global: [], project: [entry('.hooks/test.json', { file: () => '.hooks/test.json', createParents: true })] })
  const previous = process.cwd()
  let records
  try {
    process.chdir(project)
    records = installHooks(hooksHost, ctx(home), projectOptions)
  } finally {
    process.chdir(previous)
  }
  assert.equal(records[0].file, path.join(project, '.hooks', 'test.json'))
  assert.equal(fs.existsSync(path.join(project, '.hooks', 'test.json')), true)
  const result = removeHooks(records)
  assert.equal(result.removed.length, 1)
  assert.equal(fs.existsSync(path.join(project, '.hooks')), false)
})

test('hooksStatus reports a user-edited hook as stale', () => {
  const home = makeHome('hooks-stale'), file = path.join(home, 'hook.json')
  const hooksHost = hookHost('hooks-stale', { global: [entry(file)], project: [] })
  installHooks(hooksHost, ctx(home), hooked)
  fs.writeFileSync(file, 'edited\n')
  const status = hooksStatus(hooksHost, ctx(home), hooked)
  assert.equal(status[0].installed, true)
  assert.equal(status[0].current, false)
})

test('a refused target leaves no partial install', () => {
  const home = makeHome('hooks-preflight'), first = path.join(home, 'hooks', 'a.json'), bad = path.join(home, 'hooks', 'b.json')
  fs.mkdirSync(bad, { recursive: true })
  const hooksHost = hookHost('hooks-preflight', { global: [entry(first), entry(bad)], project: [] })
  assert.throws(() => installHooks(hooksHost, ctx(home), hooked), (error) => error.code === 'UNSAFE_PATH')
  assert.equal(fs.existsSync(first), false)
})

test('hosts without a hooks capability install and report nothing', () => {
  const home = makeHome('hooks-none')
  const plain = hookHost('hooks-none', null)
  assert.deepEqual(installHooks(plain, ctx(home), hooked), [])
  assert.deepEqual(hooksStatus(plain, ctx(home), hooked), [])
})

test('returned records keep the declaration order across skipped and written hooks', () => {
  const home = makeHome('hooks-order')
  const missing = path.join(home, 'missing', 'a.json')
  const present = path.join(home, 'present', 'b.json')
  fs.mkdirSync(path.dirname(present), { recursive: true })
  const hooksHost = hookHost('hooks-order', { global: [entry(missing), entry(present)], project: [] })
  const result = installHooks(hooksHost, ctx(home), hooked)
  assert.deepEqual(result.map((item) => item.action), ['skipped', 'created'])
  assert.deepEqual(result.map((item) => item.file), [missing, present])
  assert.equal(fs.existsSync(missing), false)
  assert.equal(fs.existsSync(present), true)
})

test('a modified hook is kept on removal with the edit reason', () => {
  const home = makeHome('hooks-modified'), file = path.join(home, 'hook.json')
  const hooksHost = hookHost('hooks-modified', { global: [entry(file)], project: [] })
  const records = installHooks(hooksHost, ctx(home), hooked)
  fs.writeFileSync(file, 'changed\n')
  const result = removeHooks(records)
  assert.equal(result.removed.length, 0)
  assert.equal(result.kept.length, 1)
  assert.match(result.kept[0].reason, /文件已被修改/)
  assert.equal(fs.readFileSync(file, 'utf8'), 'changed\n')
})

test('kiro has no project hook, so --hooks --project installs nothing', () => {
  const home = makeHome('hooks-kiro-project')
  const kiro = HOSTS.find((host) => host.id === 'kiro')
  assert.deepEqual(installHooks(kiro, ctx(home), projectOptions), [])
  assert.equal(fs.existsSync(path.join(home, '.kiro', 'hooks')), false)
})
