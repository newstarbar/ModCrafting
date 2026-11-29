import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { makeHome } from './helpers.mjs'
import { backupsDir } from '../lib/paths.mjs'
import { COMMAND_TEMPLATES, installCommands, removeCommands, renderCommand, commandsStatus } from '../lib/host-commands.mjs'

process.env.MODCRAFTING_HOME = makeHome('commands-backups')

function host(dir, format = 'markdown') {
  return {
    id: 'test-commands',
    label: 'Test Commands',
    status: 'verified',
    capabilities: {
      mcp: { kind: 'none' },
      skills: { global: () => [], project: () => null },
      rules: null,
      commands: { global: () => dir, project: () => dir, format, createParents: true },
      hooks: null,
      native: null
    }
  }
}

const options = { flags: new Set(), values: new Map() }
const projectOptions = { flags: new Set(['project']), values: new Map() }
const ctx = (home) => ({ platform: process.platform, env: {}, home, appData: path.join(home, 'AppData/Roaming'), configHome: path.join(home, '.config') })

test('markdown commands are installed once and removed', () => {
  const home = makeHome('commands-md'), dir = path.join(home, 'commands'), commandsHost = host(dir)
  const first = installCommands(commandsHost, ctx(home), options)
  assert.equal(first.length, 3)
  assert.equal(fs.existsSync(path.join(dir, 'mc-build.md')), true)
  assert.match(fs.readFileSync(path.join(dir, 'mc-build.md'), 'utf8'), /^---/)
  const second = installCommands(commandsHost, ctx(home), options)
  assert.deepEqual(second.map((item) => item.action), ['unchanged', 'unchanged', 'unchanged'])
  assert.equal(commandsStatus(commandsHost, ctx(home), options).every((item) => item.current), true)
  const removed = removeCommands(first)
  assert.equal(removed.removed.length, 3)
  assert.equal(fs.existsSync(dir), false)
})

test('toml commands use a triple-quoted prompt', () => {
  const text = renderCommand({ name: 'mc-build', description: 'd', prompt: 'p' }, 'toml')
  assert.match(text, /prompt = """/)
})

test('toml uses {{args}} while markdown keeps $ARGUMENTS', () => {
  const template = { name: 'x', description: 'd', argumentHint: 'h', prompt: 'use $ARGUMENTS here' }
  const toml = renderCommand(template, 'toml')
  assert.ok(toml.includes('use {{args}} here'))
  assert.equal(toml.includes('$ARGUMENTS'), false)
  const markdown = renderCommand(template, 'markdown')
  assert.ok(markdown.includes('use $ARGUMENTS here'))
  assert.equal(markdown.includes('{{args}}'), false)
  const custom = renderCommand(template, 'toml', '<<ARGS>>')
  assert.ok(custom.includes('use <<ARGS>> here'))
  assert.equal(custom.includes('$ARGUMENTS'), false)
})

test('toml rendering escapes quotes, backslashes, CR and tabs', () => {
  const text = renderCommand(
    { name: 'x', description: 'say "hi" \\ path', argumentHint: 'h', prompt: 'C:\\Users\\me\r\nline "two"\ttab' },
    'toml'
  )
  assert.equal(text.split('\n')[0], 'description = "say \\"hi\\" \\\\ path"')
  assert.equal(text.includes('\r'), false)
  assert.ok(text.includes('C:\\\\Users\\\\me\\nline \\"two\\"\ttab'))
  assert.equal((text.match(/"""/g) ?? []).length, 2)
  for (const template of COMMAND_TEMPLATES) {
    const rendered = renderCommand(template, 'toml')
    assert.equal((rendered.match(/"""/g) ?? []).length, 2)
    assert.equal(rendered.includes('\r'), false)
    assert.match(rendered, /^description = "/)
  }
})

test('modified command files are kept', () => {
  const home = makeHome('commands-kept'), dir = path.join(home, 'commands'), commandsHost = host(dir)
  const records = installCommands(commandsHost, ctx(home), options)
  fs.writeFileSync(path.join(dir, 'mc-build.md'), 'changed')
  const result = removeCommands(records)
  assert.equal(result.kept.length, 1)
  assert.equal(fs.readFileSync(path.join(dir, 'mc-build.md'), 'utf8'), 'changed')
})

test('a hard-linked command file is refused without writing anything', () => {
  const home = makeHome('commands-hardlink'), dir = path.join(home, 'commands'), commandsHost = host(dir)
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'mc-build.md')
  fs.writeFileSync(file, 'original\n')
  fs.linkSync(file, path.join(home, 'elsewhere.md'))
  assert.throws(
    () => installCommands(commandsHost, ctx(home), options),
    (error) => error.code === 'UNSAFE_PATH'
  )
  assert.equal(fs.existsSync(path.join(dir, 'mc-inspect.md')), false)
  assert.equal(fs.existsSync(path.join(dir, 'mc-test.md')), false)
  assert.equal(fs.readFileSync(file, 'utf8'), 'original\n')
})

test('dry-run writes nothing', () => {
  const home = makeHome('commands-dry'), dir = path.join(home, 'commands'), commandsHost = host(dir)
  const dry = { ...options, flags: new Set(['dry-run']) }
  const result = installCommands(commandsHost, ctx(home), dry)
  assert.equal(result[0].action, 'created')
  assert.equal(fs.existsSync(dir), false)
})

test('removal without a checksum keeps the file', () => {
  const home = makeHome('commands-no-sha'), dir = path.join(home, 'commands'), commandsHost = host(dir)
  const records = installCommands(commandsHost, ctx(home), options)
  const legacy = records.map(({ file, scope }) => ({ file, scope }))
  const result = removeCommands(legacy)
  assert.equal(result.kept.length, 3)
  assert.match(result.kept[0].reason, /缺少校验值/)
  assert.equal(fs.existsSync(path.join(dir, 'mc-build.md')), true)
  assert.equal(fs.existsSync(path.join(dir, 'mc-inspect.md')), true)
})

test('removal ignores records that point at a directory or a missing path', () => {
  const home = makeHome('commands-remove-dir'), dir = path.join(home, 'commands')
  fs.mkdirSync(dir, { recursive: true })
  const result = removeCommands([
    { file: dir, scope: 'global' },
    { file: path.join(home, 'gone.md'), scope: 'global' }
  ])
  assert.deepEqual(result, { removed: [], kept: [] })
  assert.equal(fs.existsSync(dir), true)
})

test('hosts without a commands capability or project directory install nothing', () => {
  const home = makeHome('commands-none'), dir = path.join(home, 'commands')
  const noCommands = {
    id: 'no-commands',
    label: 'No Commands',
    status: 'verified',
    capabilities: {
      mcp: { kind: 'none' },
      skills: { global: () => [], project: () => null },
      rules: null,
      hooks: null,
      native: null
    }
  }
  assert.deepEqual(installCommands(noCommands, ctx(home), options), [])
  const base = host(dir)
  const noProject = {
    ...base,
    capabilities: {
      ...base.capabilities,
      commands: { global: () => dir, project: () => null, format: 'markdown', createParents: true }
    }
  }
  assert.deepEqual(installCommands(noProject, ctx(home), projectOptions), [])
  assert.deepEqual(commandsStatus(noProject, ctx(home), projectOptions), [])
  assert.equal(fs.existsSync(dir), false)
})

test('unchanged reinstall creates no backups', () => {
  const home = makeHome('commands-unchanged'), dir = path.join(home, 'commands')
  const commandsHost = { ...host(dir), id: 'commands-unchanged-host' }
  const backupDir = path.join(backupsDir(), commandsHost.id)
  const backups = () => (fs.existsSync(backupDir) ? fs.readdirSync(backupDir).filter((name) => name.endsWith('.bak')).length : 0)

  assert.deepEqual(installCommands(commandsHost, ctx(home), options).map((item) => item.action), ['created', 'created', 'created'])
  assert.equal(backups(), 0)
  const content = fs.readFileSync(path.join(dir, 'mc-build.md'), 'utf8')
  assert.deepEqual(installCommands(commandsHost, ctx(home), options).map((item) => item.action), ['unchanged', 'unchanged', 'unchanged'])
  assert.equal(backups(), 0)
  assert.equal(fs.readFileSync(path.join(dir, 'mc-build.md'), 'utf8'), content)
})

test('an edited command is updated with a backup, then stays unchanged', () => {
  const home = makeHome('commands-update'), dir = path.join(home, 'commands')
  const commandsHost = { ...host(dir), id: 'commands-update-host' }
  installCommands(commandsHost, ctx(home), options)
  const file = path.join(dir, 'mc-build.md')
  fs.writeFileSync(file, 'user edit\n')
  const updated = installCommands(commandsHost, ctx(home), options)
  assert.equal(updated.find((item) => item.file === file).action, 'updated')
  const backupDir = path.join(backupsDir(), commandsHost.id)
  const backups = () => fs.readdirSync(backupDir).filter((name) => name.startsWith('mc-build.md.') && name.endsWith('.bak'))
  assert.equal(backups().length, 1)
  assert.equal(fs.readFileSync(path.join(backupDir, backups()[0]), 'utf8'), 'user edit\n')
  const mtime = fs.statSync(file).mtimeMs
  const again = installCommands(commandsHost, ctx(home), options)
  assert.equal(again.find((item) => item.file === file).action, 'unchanged')
  assert.equal(fs.statSync(file).mtimeMs, mtime)
  assert.equal(backups().length, 1)
})

test('toml host writes toml files and removes them', () => {
  const home = makeHome('commands-toml'), dir = path.join(home, 'commands'), commandsHost = host(dir, 'toml')
  const records = installCommands(commandsHost, ctx(home), options)
  assert.deepEqual(fs.readdirSync(dir).sort(), ['mc-build.toml', 'mc-inspect.toml', 'mc-test.toml'])
  const inspect = fs.readFileSync(path.join(dir, 'mc-inspect.toml'), 'utf8')
  assert.match(inspect, /^description = "/)
  assert.ok(inspect.includes('{{args}}'))
  assert.equal(inspect.includes('$ARGUMENTS'), false)
  assert.equal(fs.existsSync(path.join(dir, 'mc-build.md')), false)
  const result = removeCommands(records)
  assert.equal(result.removed.length, 3)
  assert.equal(fs.existsSync(dir), false)
})

test('host argsPlaceholder overrides the format default', () => {
  const home = makeHome('commands-args'), dir = path.join(home, 'commands')
  const base = host(dir, 'toml')
  const commandsHost = {
    ...base,
    capabilities: {
      ...base.capabilities,
      commands: { ...base.capabilities.commands, argsPlaceholder: '<<ARGS>>' }
    }
  }
  installCommands(commandsHost, ctx(home), options)
  const text = fs.readFileSync(path.join(dir, 'mc-build.toml'), 'utf8')
  assert.ok(text.includes('<<ARGS>>'))
  assert.equal(text.includes('{{args}}'), false)
  assert.equal(text.includes('$ARGUMENTS'), false)
  assert.equal(commandsStatus(commandsHost, ctx(home), options).every((item) => item.current), true)
})

test('documented host with a missing parent is skipped without creating it', () => {
  const home = makeHome('commands-missing-parent'), dir = path.join(home, 'missing', 'commands')
  const documented = { ...host(dir), status: 'documented' }
  const result = installCommands(documented, ctx(home), options)
  assert.equal(result.length, 1)
  assert.equal(result[0].action, 'skipped')
  assert.match(result[0].reason, /目录不存在/)
  assert.equal(fs.existsSync(path.join(home, 'missing')), false)
  assert.equal(fs.existsSync(dir), false)
})

test('project scope installs into the directory returned by capability.project', () => {
  const home = makeHome('commands-project'), globalDir = path.join(home, 'global-commands'), projectDir = path.join(home, 'project-commands')
  let received
  const base = host(globalDir)
  const commandsHost = {
    ...base,
    capabilities: {
      ...base.capabilities,
      commands: {
        global: () => globalDir,
        project: (context) => {
          received = context
          return projectDir
        },
        format: 'markdown',
        createParents: true
      }
    }
  }
  const result = installCommands(commandsHost, ctx(home), projectOptions)
  assert.equal(result.length, 3)
  assert.equal(received.home, home)
  assert.equal(result[0].scope, 'project')
  assert.equal(result[0].file, path.join(projectDir, 'mc-inspect.md'))
  assert.equal(fs.existsSync(path.join(projectDir, 'mc-build.md')), true)
  assert.equal(fs.existsSync(globalDir), false)
})

test('relative project paths are stored absolute and removable from another cwd', () => {
  const home = makeHome('commands-relative'), project = path.join(home, 'project')
  fs.mkdirSync(project, { recursive: true })
  const base = host(path.join(home, 'unused'))
  const commandsHost = {
    ...base,
    capabilities: {
      ...base.capabilities,
      commands: { global: () => path.join(home, 'unused'), project: () => '.commands', format: 'markdown', createParents: true }
    }
  }
  const previous = process.cwd()
  let records
  try {
    process.chdir(project)
    records = installCommands(commandsHost, ctx(home), projectOptions)
  } finally {
    process.chdir(previous)
  }
  assert.equal(records[0].file, path.join(project, '.commands', 'mc-inspect.md'))
  assert.equal(fs.existsSync(path.join(project, '.commands', 'mc-inspect.md')), true)
  const result = removeCommands(records)
  assert.equal(result.removed.length, 3)
  assert.equal(fs.existsSync(path.join(project, '.commands')), false)
})

test('commandsStatus reports a user-edited command as stale', () => {
  const home = makeHome('commands-stale'), dir = path.join(home, 'commands'), commandsHost = host(dir)
  installCommands(commandsHost, ctx(home), options)
  fs.appendFileSync(path.join(dir, 'mc-test.md'), '\nedited\n')
  const status = commandsStatus(commandsHost, ctx(home), options)
  const testCommand = status.find((item) => item.name === 'mc-test')
  assert.equal(testCommand.installed, true)
  assert.equal(testCommand.current, false)
  assert.equal(status.filter((item) => item.current).length, 2)
})

test('commandsStatus ignores a directory at the command path', () => {
  const home = makeHome('commands-status-dir'), dir = path.join(home, 'commands')
  fs.mkdirSync(path.join(dir, 'mc-test.md'), { recursive: true })
  const testCommand = commandsStatus(host(dir), ctx(home), options).find((item) => item.name === 'mc-test')
  assert.equal(testCommand.installed, false)
  assert.equal(testCommand.current, false)
})
