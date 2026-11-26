import test from 'node:test'
import assert from 'node:assert/strict'
import { removeGooseExtension, renderGooseExtension, upsertGooseExtension, gooseHasExtension } from '../lib/goose-yaml.mjs'

const values = { node: 'C:/node/node.exe', script: 'C:/bundle/dist/mcp-server.js', dataDir: 'C:/data' }

test('appends an extensions block when missing', () => {
  const text = upsertGooseExtension('GOOSE_PROVIDER: openai\n', values)
  assert.match(text, /extensions:\n  modcrafting-fabric:/)
  assert.match(text, /MODCRAFTING_DATA: "C:\/data"/)
  assert.equal(gooseHasExtension(text), true)
})

test('replaces an existing modcrafting extension idempotently', () => {
  const first = upsertGooseExtension('extensions:\n  other:\n    type: stdio\n', values)
  const second = upsertGooseExtension(first, values)
  assert.equal(second, first)
})

test('removes only the modcrafting extension', () => {
  const text = upsertGooseExtension('extensions:\n  other:\n    type: stdio\n', values)
  const removed = removeGooseExtension(text)
  assert.match(removed, /other:/)
  assert.equal(removed.includes('modcrafting-fabric'), false)
})

test('refuses flow style and anchors', () => {
  assert.throws(() => upsertGooseExtension('extensions: {other: {type: stdio}}\n', values), /flow|锚点/)
  assert.throws(() => upsertGooseExtension('extensions: &base\n  other: {}\n', values), /flow|锚点/)
})

test('preserves CRLF line endings and is byte-identical on a second upsert', () => {
  const first = upsertGooseExtension('GOOSE_PROVIDER: openai\r\n', values)
  assert.equal(/(?<!\r)\n/.test(first), false)
  assert.match(first, /extensions:\r\n  modcrafting-fabric:/)
  assert.equal(upsertGooseExtension(first, values), first)
})

test('preserves an existing BOM', () => {
  const prefix = String.fromCharCode(0xfeff)
  const first = upsertGooseExtension(`${prefix}GOOSE_PROVIDER: openai\n`, values)
  assert.equal(first.charCodeAt(0), 0xfeff)
  assert.equal(gooseHasExtension(first), true)
  assert.equal(upsertGooseExtension(first, values), first)
})

test('keeps a trailing comment on the extensions line', () => {
  const original = 'extensions:  # goose extensions\n  other:\n    type: stdio\n'
  const first = upsertGooseExtension(original, values)
  assert.match(first, /^extensions:  # goose extensions\n/m)
  assert.match(first, /modcrafting-fabric:/)
  const replaced = upsertGooseExtension(first, { ...values, dataDir: 'C:/other' })
  assert.match(replaced, /^extensions:  # goose extensions\n/m)
  assert.match(replaced, /MODCRAFTING_DATA: "C:\/other"/)
  assert.equal(upsertGooseExtension(replaced, { ...values, dataDir: 'C:/other' }), replaced)
})

test('remove preserves CRLF, BOM and foreign extensions', () => {
  const prefix = String.fromCharCode(0xfeff)
  const installed = upsertGooseExtension(`${prefix}extensions:\r\n  other:\r\n    type: stdio\r\n`, values)
  const removed = removeGooseExtension(installed)
  assert.equal(removed.charCodeAt(0), 0xfeff)
  assert.equal(/(?<!\r)\n/.test(removed), false)
  assert.match(removed, /other:\r\n/)
  assert.equal(removed.includes('modcrafting-fabric'), false)
  assert.equal(removeGooseExtension(removed), removed)
})

test('handles a block at the end of the file followed by blank lines', () => {
  const installed = upsertGooseExtension('GOOSE_PROVIDER: openai\n', values)
  const withBlanks = `${installed}\n\n`
  assert.equal(upsertGooseExtension(withBlanks, values), withBlanks)
  const removed = removeGooseExtension(withBlanks)
  assert.equal(removed.includes('modcrafting-fabric'), false)
  assert.match(removed, /GOOSE_PROVIDER: openai/)
})

test('keeps top-level keys after the extensions section unchanged', () => {
  const original = 'extensions:\n  other:\n    type: stdio\nGOOSE_PROVIDER: openai\n'
  const first = upsertGooseExtension(original, values)
  assert.match(first, /enabled: true\nGOOSE_PROVIDER: openai\n$/)
  assert.match(first, /other:\n {4}type: stdio/)
  assert.equal(upsertGooseExtension(first, values), first)
  const removed = removeGooseExtension(first)
  assert.equal(removed, original)
})

test('refuses non-canonical top-level extensions spellings', () => {
  const bad = [
    'extensions :\n  other: {}\n',
    'extensions : # comment\n  other: {}\n',
    '"extensions":\n  other: {}\n',
    "'extensions':\n  other: {}\n",
    '  extensions:\n    other: {}\n',
    'extensions:# no space\n  other: {}\n'
  ]
  for (const text of bad) assert.throws(() => upsertGooseExtension(text, values), /flow|锚点/, text)
})

test('detects a duplicate extensions key after a column-0 comment', () => {
  const text = 'extensions:\n  other:\n    type: stdio\n# comment\nextensions:\n  second:\n    type: stdio\n'
  assert.throws(() => upsertGooseExtension(text, values), /多个顶层 extensions/)
})

test('refuses non-canonical managed keys', () => {
  const bad = [
    'extensions:\n    modcrafting-fabric:\n      type: stdio\n',
    'extensions:\n  "modcrafting-fabric":\n    type: stdio\n',
    'extensions:\n  modcrafting-fabric :\n    type: stdio\n',
    'extensions:\n  modcrafting-fabric: {type: stdio}\n',
    'extensions:\n  modcrafting-fabric: &base\n    type: stdio\n'
  ]
  for (const text of bad) assert.throws(() => upsertGooseExtension(text, values), /flow|锚点|非标准|缩进/, text)
  const duplicate = 'extensions:\n  modcrafting-fabric:\n    type: stdio\n  modcrafting-fabric:\n    enabled: true\n'
  assert.throws(() => upsertGooseExtension(duplicate, values), /重复出现/)
})

test('refuses ambiguous indentation and blank lines inside the managed block', () => {
  const bad = [
    'extensions:\n  modcrafting-fabric:\n    type: stdio\n   cmd: x\n',
    'extensions:\n  modcrafting-fabric:\n    type: stdio\n cmd: x\n',
    'extensions:\n  modcrafting-fabric:\n    type: stdio\n\n    cmd: x\n',
    'extensions:\n  modcrafting-fabric:\n    type: stdio\n  # ambiguous\n'
  ]
  for (const text of bad) assert.throws(() => upsertGooseExtension(text, values), /缩进|空白行|归属/, text)
})

test('leaves a following sibling intact when replacing and removing', () => {
  const original = 'extensions:\n  modcrafting-fabric:\n    type: stdio\n  other:\n    type: stdio\n'
  const next = upsertGooseExtension(original, values)
  assert.match(next, /enabled: true\n {2}other:/)
  assert.equal(upsertGooseExtension(next, values), next)
  assert.equal(removeGooseExtension(next), 'extensions:\n  other:\n    type: stdio\n')
})

test('refuses block-level flow mappings, sequences and aliases in the section', () => {
  const bad = [
    'extensions:\n  {other: {type: stdio}}\n',
    'extensions:\n  [other]\n',
    'extensions:\n  &base\n  other: {}\n',
    'extensions:\n  *base\n'
  ]
  for (const text of bad) assert.throws(() => upsertGooseExtension(text, values), /flow|锚点/, text)
})

test('renders an argv list for starter snippets', () => {
  const text = renderGooseExtension({ node: 'npx', args: ['-y', 'modcrafting-mcp@1.2.3'], dataDir: 'C:/data' })
  assert.match(text, /^extensions:\n  modcrafting-fabric:/)
  assert.match(text, /cmd: "npx"/)
  assert.match(text, /      - "-y"\n      - "modcrafting-mcp@1\.2\.3"/)
  assert.match(text, /MODCRAFTING_DATA: "C:\/data"/)
})

test('refuses extensions children whose mapping indent is not exactly two spaces', () => {
  const bad = [
    'extensions:\n    other:\n      type: stdio\n',
    'extensions:\n   other:\n     type: stdio\n',
    'extensions:\n other:\n   type: stdio\n',
    'extensions:\n  - other\n',
    'extensions:\n  ? other\n'
  ]
  for (const text of bad) {
    assert.throws(
      () => upsertGooseExtension(text, values),
      (error) => error.code === 'CONFIG_CONFLICT',
      text
    )
  }
})
