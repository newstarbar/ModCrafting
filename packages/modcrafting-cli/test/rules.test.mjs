import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { makeHome, sha256 } from './helpers.mjs'
import { backupsDir } from '../lib/paths.mjs'
import {
  extractRulesBlock,
  installRules,
  removeRules,
  removeRulesBlock,
  renderRulesBlock,
  rulesStatus,
  RULES_BEGIN,
  RULES_END
} from '../lib/rules.mjs'

process.env.MODCRAFTING_HOME = makeHome('rules-backups')

const BOM = String.fromCharCode(0xfeff)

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

test('unchanged reinstall neither rewrites the file nor adds a backup', () => {
  const home = makeHome('rules-unchanged'), file = path.join(home, 'AGENTS.md')
  const rulesHost = { ...host(file, true), id: 'rules-unchanged-host' }
  fs.writeFileSync(file, '# Project\n')
  assert.equal(installRules(rulesHost, ctx(home), options)[0].action, 'updated')
  const content = fs.readFileSync(file, 'utf8')
  const mtime = fs.statSync(file).mtimeMs
  const backupDir = path.join(backupsDir(), rulesHost.id)
  const backupsBefore = fs.readdirSync(backupDir).length

  assert.equal(installRules(rulesHost, ctx(home), options)[0].action, 'unchanged')
  assert.equal(fs.readFileSync(file, 'utf8'), content)
  assert.equal(fs.statSync(file).mtimeMs, mtime)
  assert.equal(fs.readdirSync(backupDir).length, backupsBefore)
})

test('CRLF shared file installs once and then reports unchanged', () => {
  const home = makeHome('rules-crlf'), file = path.join(home, 'AGENTS.md'), rulesHost = host(file, true)
  fs.writeFileSync(file, '# Project\r\n\r\nkeep me\r\n')
  assert.equal(installRules(rulesHost, ctx(home), options)[0].action, 'updated')
  const text = fs.readFileSync(file, 'utf8')
  assert.equal(/(?<!\r)\n/.test(text), false)
  assert.match(text, /keep me/)
  assert.equal(installRules(rulesHost, ctx(home), options)[0].action, 'unchanged')
  assert.equal(rulesStatus(rulesHost, ctx(home), options)[0].current, true)
})

test('BOM is preserved on existing files and never added', () => {
  const home = makeHome('rules-bom'), file = path.join(home, 'RULES.md'), rulesHost = host(file)
  fs.writeFileSync(file, `${BOM}${RULES_BEGIN}\nstale\n${RULES_END}\n`)
  const records = installRules(rulesHost, ctx(home), options)
  assert.equal(records[0].action, 'updated')
  assert.equal(fs.readFileSync(file, 'utf8').charCodeAt(0), 0xfeff)
  assert.equal(installRules(rulesHost, ctx(home), options)[0].action, 'unchanged')
  removeRules(records)
  assert.equal(fs.readFileSync(file, 'utf8'), BOM)

  const fresh = path.join(home, 'FRESH.md')
  installRules(host(fresh), ctx(home), options)
  assert.notEqual(fs.readFileSync(fresh, 'utf8').charCodeAt(0), 0xfeff)
})

test('shared file in a missing directory is skipped without creating it', () => {
  const home = makeHome('rules-shared-missing'), file = path.join(home, 'missing', 'AGENTS.md')
  const result = installRules(host(file, true), ctx(home), options)
  assert.equal(result[0].action, 'skipped')
  assert.equal(fs.existsSync(path.dirname(file)), false)
})

test('documented hosts need an existing parent; verified hosts may create one level', () => {
  const home = makeHome('rules-parents')
  const documentedFile = path.join(home, 'docs', 'AGENTS.md')
  const documented = installRules({ ...host(documentedFile), status: 'documented' }, ctx(home), options)
  assert.equal(documented[0].action, 'skipped')
  assert.equal(fs.existsSync(path.dirname(documentedFile)), false)

  const verifiedFile = path.join(home, 'one', 'RULES.md')
  const verified = installRules(host(verifiedFile), ctx(home), options)
  assert.equal(verified[0].action, 'created')
  assert.equal(fs.existsSync(verifiedFile), true)

  const deepFile = path.join(home, 'one', 'two', 'three', 'RULES.md')
  const deep = installRules(host(deepFile), ctx(home), options)
  assert.equal(deep[0].action, 'skipped')
  assert.equal(fs.existsSync(path.dirname(deepFile)), false)
})

test('project scope selects the project rule and receives ctx', () => {
  const home = makeHome('rules-project'), globalFile = path.join(home, 'global.md')
  const base = host(globalFile)
  const rulesHost = {
    ...base,
    capabilities: {
      ...base.capabilities,
      rules: {
        global: [{ file: () => globalFile, block: false }],
        project: [{ file: (context) => path.join(context.home, 'project', 'RULES.md'), block: false }]
      }
    }
  }
  const projectOptions = { flags: new Set(['project']), values: new Map() }
  const result = installRules(rulesHost, ctx(home), projectOptions)
  assert.equal(result[0].scope, 'project')
  assert.equal(result[0].file, path.join(home, 'project', 'RULES.md'))
  assert.equal(fs.existsSync(result[0].file), true)
  assert.equal(fs.existsSync(globalFile), false)
})

test('relative project rules are stored absolute and removable from another cwd', () => {
  const home = makeHome('rules-relative'), project = path.join(home, 'project')
  fs.mkdirSync(project, { recursive: true })
  const base = host(path.join(home, 'unused'))
  const rulesHost = {
    ...base,
    capabilities: {
      ...base.capabilities,
      rules: {
        global: [{ file: () => path.join(home, 'unused'), block: false }],
        project: [{ file: () => 'GEMINI.md', block: false }]
      }
    }
  }
  const projectOptions = { flags: new Set(['project']), values: new Map() }
  const previous = process.cwd()
  let records
  let status
  try {
    process.chdir(project)
    records = installRules(rulesHost, ctx(home), projectOptions)
    status = rulesStatus(rulesHost, ctx(home), projectOptions)
  } finally {
    process.chdir(previous)
  }
  const file = path.join(project, 'GEMINI.md')
  assert.equal(path.isAbsolute(records[0].file), true)
  assert.equal(records[0].file, file)
  assert.equal(status[0].file, file)
  assert.equal(status[0].current, true)
  assert.equal(fs.existsSync(file), true)
  const result = removeRules(records)
  assert.equal(result.removed.length, 1)
  assert.equal(fs.existsSync(file), false)
})

test('duplicate or reversed managed blocks are a config conflict', () => {
  const home = makeHome('rules-duplicate'), file = path.join(home, 'RULES.md')
  fs.writeFileSync(file, `${renderRulesBlock()}\n\n${renderRulesBlock()}\n`)
  assert.throws(
    () => installRules(host(file), ctx(home), options),
    (error) => error.code === 'CONFIG_CONFLICT' && /托管块/.test(error.message)
  )
  assert.throws(() => extractRulesBlock(`${RULES_END}\n${RULES_BEGIN}\n`), /托管块/)
})

test('inline sentinel mentions are prose, not a managed block', () => {
  const home = makeHome('rules-inline'), file = path.join(home, 'RULES.md')
  const prose = `Mention ${RULES_BEGIN} and ${RULES_END} in a sentence.\n`
  fs.writeFileSync(file, prose)
  assert.equal(extractRulesBlock(prose), undefined)
  const records = installRules(host(file), ctx(home), options)
  assert.equal(records[0].action, 'updated')
  const text = fs.readFileSync(file, 'utf8')
  assert.ok(text.includes(prose.trimEnd()))
  assert.ok(text.split('\n').includes(RULES_BEGIN))
  assert.equal(rulesStatus(host(file), ctx(home), options)[0].installed, true)
})

test('marker lines tolerate and normalise trailing whitespace', () => {
  const home = makeHome('rules-trailing'), file = path.join(home, 'RULES.md'), rulesHost = host(file)
  fs.writeFileSync(file, `${RULES_BEGIN}  \nstale\n${RULES_END}\t\n`)
  assert.equal(extractRulesBlock(fs.readFileSync(file, 'utf8')), `${RULES_BEGIN}\nstale\n${RULES_END}`)
  assert.equal(installRules(rulesHost, ctx(home), options)[0].action, 'updated')
  const lines = fs.readFileSync(file, 'utf8').split('\n')
  assert.equal(lines[0], RULES_BEGIN)
  assert.ok(lines.includes(RULES_END))
  assert.equal(installRules(rulesHost, ctx(home), options)[0].action, 'unchanged')
})

test('removeRules dry-run writes nothing', () => {
  const home = makeHome('rules-remove-dry'), file = path.join(home, 'RULES.md'), rulesHost = host(file)
  const records = installRules(rulesHost, ctx(home), options)
  const content = fs.readFileSync(file, 'utf8')
  const mtime = fs.statSync(file).mtimeMs
  const result = removeRules(records, { dryRun: true })
  assert.equal(result.removed.length, 1)
  assert.equal(fs.readFileSync(file, 'utf8'), content)
  assert.equal(fs.statSync(file).mtimeMs, mtime)
})

test('updating an existing file creates a backup', () => {
  const home = makeHome('rules-backup-update'), file = path.join(home, 'AGENTS.md')
  const rulesHost = { ...host(file, true), id: 'rules-backup-update-host' }
  fs.writeFileSync(file, '# Project\n')
  assert.equal(installRules(rulesHost, ctx(home), options)[0].action, 'updated')
  const backupDir = path.join(backupsDir(), rulesHost.id)
  const names = fs.readdirSync(backupDir).filter((name) => name.endsWith('.bak'))
  assert.equal(names.length, 1)
  assert.equal(fs.readFileSync(path.join(backupDir, names[0]), 'utf8'), '# Project\n')
})

test('rulesStatus reports a user-edited block as stale', () => {
  const home = makeHome('rules-status-stale'), file = path.join(home, 'RULES.md'), rulesHost = host(file)
  installRules(rulesHost, ctx(home), options)
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('ModCrafting Fabric', 'Edited by user'))
  const status = rulesStatus(rulesHost, ctx(home), options)[0]
  assert.equal(status.installed, true)
  assert.equal(status.current, false)
})

test('removeRulesBlock keeps surrounding Markdown whitespace', () => {
  assert.equal(removeRulesBlock(`Line with hard break  \n${renderRulesBlock()}\n`).text, 'Line with hard break  \n')
  assert.equal(removeRulesBlock(`${renderRulesBlock()}\n    indented code\n`).text, '    indented code\n')
})

test('removal without a checksum keeps the block', () => {
  const home = makeHome('rules-no-sha'), file = path.join(home, 'RULES.md')
  const records = installRules(host(file), ctx(home), options)
  const legacy = records.map((record) => ({ file: record.file, scope: record.scope, block: record.block }))
  const result = removeRules(legacy)
  assert.equal(result.kept.length, 1)
  assert.match(result.kept[0].reason, /缺少校验值/)
  assert.ok(fs.readFileSync(file, 'utf8').includes(RULES_BEGIN))
})

test('removal keeps the dominant EOL instead of forcing CRLF', () => {
  const home = makeHome('rules-mixed-eol'), file = path.join(home, 'AGENTS.md')
  const block = renderRulesBlock()
  fs.writeFileSync(file, `# Project\r\nsecond line\nthird line\n\n${block}\n`)
  const records = [{ file, scope: 'global', block: true, sha256: sha256(Buffer.from(block)) }]
  const result = removeRules(records)
  assert.equal(result.removed.length, 1)
  assert.equal(fs.readFileSync(file, 'utf8'), '# Project\nsecond line\nthird line\n')
})
