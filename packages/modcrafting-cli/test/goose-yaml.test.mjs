import test from 'node:test'
import assert from 'node:assert/strict'
import { removeGooseExtension, upsertGooseExtension, gooseHasExtension } from '../lib/goose-yaml.mjs'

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
