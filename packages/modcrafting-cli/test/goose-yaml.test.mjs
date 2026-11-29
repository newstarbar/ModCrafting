import test from 'node:test'
import assert from 'node:assert/strict'
import { removeGooseExtension, renderGooseExtension, upsertGooseExtension, gooseHasExtension } from '../lib/goose-yaml.mjs'

const values = { node: 'C:/node/node.exe', script: 'C:/bundle/dist/mcp-server.js', dataDir: 'C:/data' }
const PLAIN_CONTINUATION_PREFIXES = ['[', '{', '"', "'", '- "', '- [', '&a [', '!tag "', '? "']
const isConflict = (error) => error.code === 'CONFIG_CONFLICT'

/** Unsafe YAML must fail closed for upsert, status and removal alike. */
function assertUnsafeYaml(text) {
  assert.throws(() => upsertGooseExtension(text, values), isConflict, text)
  assert.throws(() => gooseHasExtension(text), isConflict, text)
  assert.throws(() => removeGooseExtension(text), isConflict, text)
}

/** One extensions section and one managed entry survive an idempotent upsert. */
function assertUpsertsCleanly(original, expectedRemoved = original) {
  const next = upsertGooseExtension(original, values)
  assert.equal((next.match(/^extensions:$/gm) ?? []).length, 1, original)
  assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1, original)
  assert.equal(gooseHasExtension(next), true, original)
  assert.equal(upsertGooseExtension(next, values), next, original)
  assert.equal(removeGooseExtension(next), expectedRemoved, original)
  if (original.includes('cmd: old')) {
    assert.equal(next.includes('cmd: old'), false, original)
    assert.equal(next.includes('cmd: "C:/node/node.exe"'), true, original)
  }
  return next
}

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
  for (const text of bad) assert.throws(() => upsertGooseExtension(text, values), isConflict, text)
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

test('refuses a column-0 comment that splits the managed block', () => {
  assertUnsafeYaml('extensions:\n  modcrafting-fabric:\n# managed entry\n    type: stdio\n    cmd: old\n    enabled: true\n')
})

test('refuses blank lines and indented comments inside the managed block', () => {
  const bad = [
    'extensions:\n  modcrafting-fabric:\n\n  # managed entry\n    type: stdio\n    cmd: old\n    enabled: true\n',
    'extensions:\n  modcrafting-fabric:\n    # managed entry\n    type: stdio\n',
    'extensions:\n  modcrafting-fabric:\n    type: stdio\n    # managed entry\n    cmd: old\n'
  ]
  for (const text of bad) assertUnsafeYaml(text)
})

test('keeps column-0 comments before a two-space sibling or top-level key', () => {
  const sibling = 'extensions:\n  modcrafting-fabric:\n    type: stdio\n    cmd: old\n# managed entry\n  other:\n    type: stdio\n'
  const next = upsertGooseExtension(sibling, values)
  assert.match(next, /enabled: true\n# managed entry\n {2}other:/)
  assert.equal(upsertGooseExtension(next, values), next)
  assert.equal(gooseHasExtension(next), true)
  assert.equal(removeGooseExtension(next), 'extensions:\n# managed entry\n  other:\n    type: stdio\n')

  const topLevel = upsertGooseExtension('extensions:\n  modcrafting-fabric:\n    type: stdio\n# note\nGOOSE_PROVIDER: openai\n', values)
  assert.match(topLevel, /enabled: true\n# note\nGOOSE_PROVIDER: openai\n$/)
  assert.equal(removeGooseExtension(topLevel), 'extensions:\n# note\nGOOSE_PROVIDER: openai\n')
})

test('refuses anchored, tagged, explicit and flow root documents', () => {
  const bad = [
    '&ext extensions:\n  other:\n    type: stdio\n',
    '? extensions\n  other: {}\n',
    '!!map extensions:\n  other:\n    type: stdio\n',
    '{extensions: {other: {type: stdio}}}\n'
  ]
  for (const text of bad) assertUnsafeYaml(text)
})

test('refuses document markers, sequences and non-mapping roots', () => {
  const bad = [
    '...\n',
    '---\nextensions:\n  other:\n    type: stdio\n---\nGOOSE_PROVIDER: openai\n',
    '---\n---\n',
    '- item\n',
    'hello\n',
    '  - item\n',
    '%YAML 1.2\n---\n',
    '@bad: x\n',
    '`bad`: x\n',
    '[a, b]\n'
  ]
  for (const text of bad) assertUnsafeYaml(text)
})

test('allows a single leading document start marker', () => {
  const original = '---\nGOOSE_PROVIDER: openai\n'
  const first = upsertGooseExtension(original, values)
  assert.match(first, /^---\nGOOSE_PROVIDER: openai\nextensions:/)
  assert.equal(gooseHasExtension(first), true)
  assert.equal(upsertGooseExtension(first, values), first)
  const removed = removeGooseExtension(first)
  assert.match(removed, /^---\nGOOSE_PROVIDER: openai\nextensions:\n$/)
  assert.equal(removed.includes('modcrafting-fabric'), false)
  assert.equal(removeGooseExtension(removed), removed)
})

test('refuses escaped top-level and managed keys that decode to reserved names', () => {
  const bad = [
    '"\\x65xtensions":\n  other:\n    type: stdio\n',
    '"\\u0065xtensions":\n  other:\n    type: stdio\n',
    '"\\U00000065xtensions":\n  other:\n    type: stdio\n',
    'extensions:\n  other:\n    type: stdio\n  "\\x6dodcrafting-fabric":\n    type: stdio\n',
    'extensions:\n  other:\n    type: stdio\n  "\\u006dodcrafting-fabric":\n    type: stdio\n'
  ]
  for (const text of bad) assertUnsafeYaml(text)
})

test('refuses alias and multi-line explicit keys that hide the managed name', () => {
  const bad = [
    'top_level: &k modcrafting-fabric\nextensions:\n  other:\n    type: stdio\n  *k:\n    type: stdio\n',
    'extensions:\n  other:\n    type: stdio\n  ?\n    modcrafting-fabric\n  :\n    type: stdio\n',
    'extensions:\n  other:\n    type: stdio\n  *k:\n    type: stdio\n',
    'extensions:\n  other:\n    type: stdio\n  &k other:\n    type: stdio\n',
    'extensions:\n  other:\n    type: stdio\n  !tag other:\n    type: stdio\n'
  ]
  for (const text of bad) assertUnsafeYaml(text)
})

test('refuses root scalars whose colon is only inside quotes or comments', () => {
  assertUnsafeYaml('"hello: world"\n')
  assertUnsafeYaml('GOOSE_PROVIDER # comment: yes\n')
})

test('accepts ordinary quoted keys and escaped non-reserved names', () => {
  const bare = [
    '"GOOSE_PROVIDER": openai',
    '"foo: bar": baz',
    "'it''s': yes",
    '"\\x66oo": bar',
    ''
  ].join('\n')
  const next = upsertGooseExtension(bare, values)
  assert.equal(next, `${bare}${renderGooseExtension(values)}\n`)
  assert.equal(gooseHasExtension(next), true)
  assert.equal(upsertGooseExtension(next, values), next)
  assert.equal(removeGooseExtension(next), `${bare}extensions:\n`)
})

test('accepts an indentationless sequence value and preserves it', () => {
  const bare = 'GOOSE_SEARCH_PATHS:\n- /a\n- /b\n'
  const appended = upsertGooseExtension(bare, values)
  assert.equal(appended, `${bare}${renderGooseExtension(values)}\n`)
  assert.equal(upsertGooseExtension(appended, values), appended)
  assert.equal(gooseHasExtension(appended), true)
  assert.equal(removeGooseExtension(appended), `${bare}extensions:\n`)

  const withSection = 'GOOSE_SEARCH_PATHS:\n- name: a\n  path: /a\n- /b\nextensions:\n  other:\n    type: stdio\n'
  const next = upsertGooseExtension(withSection, values)
  assert.match(next, /- \/b\nextensions:\n  other:\n    type: stdio\n+ {2}modcrafting-fabric:/)
  assert.equal(upsertGooseExtension(next, values), next)
  assert.equal(removeGooseExtension(next), withSection)
})

test('accepts flow values that start on the key line with column-0 closers', () => {
  const bare = 'KEY: [\n  1,\n  2\n]\n'
  const appended = upsertGooseExtension(bare, values)
  assert.equal(appended, `${bare}${renderGooseExtension(values)}\n`)
  assert.equal(upsertGooseExtension(appended, values), appended)
  assert.equal(gooseHasExtension(appended), true)
  assert.equal(removeGooseExtension(appended), `${bare}extensions:\n`)

  assertUnsafeYaml('KEY:\n[\n  1,\n  2\n]\n')
  assertUnsafeYaml('KEY:\n[\n  1\n]\nextensions:\n  other:\n    type: stdio\n')

  const nested = 'KEY: {\n  a: [1, 2]\n}\nextensions:\n  other:\n    type: stdio\n'
  const next = upsertGooseExtension(nested, values)
  assert.match(next, /\}\nextensions:\n  other:\n    type: stdio\n+ {2}modcrafting-fabric:/)
  assert.equal(upsertGooseExtension(next, values), next)
  assert.equal(removeGooseExtension(next), nested)

  const quoted = 'KEY: [\n  "a]", # ] is not depth\n  2\n]\nextensions:\n  other:\n    type: stdio\n'
  const quotedNext = upsertGooseExtension(quoted, values)
  assert.match(quotedNext, /\]\nextensions:\n  other:\n    type: stdio\n+ {2}modcrafting-fabric:/)
  assert.equal(removeGooseExtension(quotedNext), quoted)
})

test('accepts block scalar content containing YAML indicators at indented lines', () => {
  for (const marker of ['|', '>']) {
    const original = `SCRIPT: ${marker}\n  ---\n  - item\n  [\n  # data\n  KEY: value\nextensions:\n  other:\n    type: stdio\n`
    const next = upsertGooseExtension(original, values)
    assert.match(next, /SCRIPT: [|>]\n  ---\n  - item\n  \[\n  # data\n  KEY: value\nextensions:\n/)
    assert.match(next, /  other:\n    type: stdio\n+ {2}modcrafting-fabric:/)
    assert.equal(upsertGooseExtension(next, values), next)
    assert.equal(removeGooseExtension(next), original)
  }
})

test('keeps multiline quoted values inside extensions intact', () => {
  const originals = [
    'extensions:\n  other:\n    type: builtin\n    name: other\n    description: "hello\nname: value"\n    enabled: true\n',
    'extensions:\n  other:\n    type: builtin\n    name: other\n    description: "hello\n    modcrafting-fabric:\n    type: stdio\n    "\n    enabled: true\n'
  ]
  for (const original of originals) {
    const next = upsertGooseExtension(original, values)
    assert.equal(next.startsWith(original), true)
    assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1)
    assert.equal(gooseHasExtension(next), true)
    assert.equal(upsertGooseExtension(next, values), next)
    assert.equal(removeGooseExtension(next), original)
  }
})

test('keeps extensions text inside a multiline quoted root value opaque', () => {
  const original = 'KEY: "hello\nextensions:\n  other: {}\n"\n'
  const next = upsertGooseExtension(original, values)
  assert.equal(next, `${original}${renderGooseExtension(values)}\n`)
  assert.equal(gooseHasExtension(next), true)
  assert.equal(upsertGooseExtension(next, values), next)
  // remove keeps the real, now-empty section header, as with other appended configs.
  assert.equal(removeGooseExtension(next), `${original}extensions:\n`)
})

test('finds a real extensions section after a multiline quoted value', () => {
  const original = 'KEY: "hello\n  world"\nextensions:\n  other:\n    type: stdio\n'
  const next = upsertGooseExtension(original, values)
  assert.equal(next.startsWith(original), true)
  assert.match(next, /world"\nextensions:\n  other:\n    type: stdio\n+ {2}modcrafting-fabric:/)
  assert.equal(upsertGooseExtension(next, values), next)
  assert.equal(removeGooseExtension(next), original)
})

test('ignores column-zero flow continuations inside the extensions section', () => {
  const original = 'extensions:\n  other:\n    args: [\n"foo"\n]\n    type: stdio\n'
  const next = upsertGooseExtension(original, values)
  assert.equal(next.startsWith(original), true)
  assert.match(next, /\]\n    type: stdio\n+ {2}modcrafting-fabric:/)
  assert.equal(gooseHasExtension(next), true)
  assert.equal(upsertGooseExtension(next, values), next)
  assert.equal(removeGooseExtension(next), original)
})

test('treats quotes and managed-looking keys inside block scalars as data', () => {
  for (const marker of ['|', '>']) {
    const original = `extensions:\n  other: ${marker}\n    "unclosed\n    modcrafting-fabric:\n  later:\n    type: stdio\n`
    const next = upsertGooseExtension(original, values)
    assert.equal(next.startsWith(original), true)
    assert.match(next, /later:\n {4}type: stdio\n+ {2}modcrafting-fabric:/)
    assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1)
    assert.equal(gooseHasExtension(next), true)
    assert.equal(upsertGooseExtension(next, values), next)
    assert.equal(removeGooseExtension(next), original)
  }
})

test('treats block scalars after an explicit-key value indicator as data', () => {
  const original = 'extensions:\n  other:\n  - ? key\n    : |\n      "unclosed\n  later:\n    type: stdio\n'
  const next = upsertGooseExtension(original, values)
  assert.equal(next.startsWith(original), true)
  assert.match(next, /later:\n {4}type: stdio\n+ {2}modcrafting-fabric:/)
  assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1)
  assert.equal(gooseHasExtension(next), true)
  assert.equal(upsertGooseExtension(next, values), next)
  assert.equal(removeGooseExtension(next), original)
})

test('keeps a real extensions section after a plain scalar continuation', () => {
  for (const prefix of PLAIN_CONTINUATION_PREFIXES) {
    const original = `KEY: first\n  ${prefix}second\nextensions:\n  other:\n    type: stdio\n`
    const next = upsertGooseExtension(original, values)
    assert.equal(next.startsWith(original), true, prefix)
    assert.equal((next.match(/^extensions:$/gm) ?? []).length, 1, prefix)
    assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1, prefix)
    assert.equal(gooseHasExtension(next), true, prefix)
    assert.equal(upsertGooseExtension(next, values), next, prefix)
    assert.equal(removeGooseExtension(next), original, prefix)
  }
})

test('replaces a managed block after a nested plain scalar continuation', () => {
  for (const prefix of PLAIN_CONTINUATION_PREFIXES) {
    const original =
      'extensions:\n' +
      '  other:\n' +
      '    description: first\n' +
      `        ${prefix}second\n` +
      '    enabled: true\n' +
      '  modcrafting-fabric:\n' +
      '    type: stdio\n' +
      '    cmd: old\n' +
      '    enabled: true\n' +
      '  after:\n' +
      '    type: stdio\n'
    const next = upsertGooseExtension(original, values)
    assert.equal(next.includes(`        ${prefix}second\n`), true, prefix)
    assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1, prefix)
    assert.equal(next.includes('cmd: "C:/node/node.exe"'), true, prefix)
    assert.equal(next.includes('cmd: old'), false, prefix)
    assert.equal(gooseHasExtension(next), true, prefix)
    assert.equal(upsertGooseExtension(next, values), next, prefix)
    assert.equal(removeGooseExtension(next), removeGooseExtension(original), prefix)
  }
})

test('tracks plain continuations in a sequence item mapping by key column', () => {
  const original =
    'extensions:\n' +
    '  other:\n' +
    '  - name: first\n' +
    '        [second\n' +
    '  - name: after\n' +
    '  modcrafting-fabric:\n' +
    '    type: stdio\n' +
    '    cmd: old\n' +
    '    enabled: true\n'
  const next = upsertGooseExtension(original, values)
  assert.equal(next.startsWith('extensions:\n  other:\n  - name: first\n        [second\n  - name: after\n'), true)
  assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1)
  assert.equal(next.includes('cmd: "C:/node/node.exe"'), true)
  assert.equal(next.includes('cmd: old'), false)
  assert.equal(gooseHasExtension(next), true)
  assert.equal(upsertGooseExtension(next, values), next)
  assert.equal(removeGooseExtension(next), removeGooseExtension(original))
})

test('tracks plain continuations at deeper indentation and after key-line comments', () => {
  const originals = [
    'KEY: first\n            [second\nextensions:\n  other:\n    type: stdio\n',
    'KEY: first # note\nextensions:\n  other:\n    type: stdio\n'
  ]
  for (const original of originals) {
    const next = upsertGooseExtension(original, values)
    assert.equal(next.startsWith(original), true, original)
    assert.equal((next.match(/^extensions:$/gm) ?? []).length, 1, original)
    assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1, original)
    assert.equal(gooseHasExtension(next), true, original)
    assert.equal(upsertGooseExtension(next, values), next, original)
    assert.equal(removeGooseExtension(next), original, original)
  }
})

test('tracks bare plain values after an empty key', () => {
  const closingQuote = 'KEY:\n  first\n    "second\nextensions:\n  other:\n    type: stdio\n    note: text"\n'
  const quoteNext = assertUpsertsCleanly(closingQuote)
  assert.equal(quoteNext.startsWith(closingQuote), true)

  for (const prefix of PLAIN_CONTINUATION_PREFIXES) {
    const original = `KEY:\n  first\n  ${prefix}second\nextensions:\n  other:\n    type: stdio\n`
    const next = assertUpsertsCleanly(original)
    assert.equal(next.startsWith(original), true, prefix)
  }
})

test('tracks bare plain values inside extension sections and sequence items', () => {
  const nestedPlain =
    'extensions:\n' +
    '  other:\n' +
    '    description:\n' +
    '      first\n' +
    '        "second\n' +
    '  modcrafting-fabric:\n' +
    '    type: stdio\n' +
    '    cmd: old\n'
  const plainNext = assertUpsertsCleanly(nestedPlain, removeGooseExtension(nestedPlain))
  assert.equal(plainNext.includes('    description:\n      first\n        "second\n'), true)

  const nestedSequence =
    'extensions:\n' +
    '  other:\n' +
    '  - first\n' +
    '    [second\n' +
    '  modcrafting-fabric:\n' +
    '    type: stdio\n' +
    '    cmd: old\n' +
    '  after:\n' +
    '    note: text]\n'
  const sequenceNext = assertUpsertsCleanly(nestedSequence, removeGooseExtension(nestedSequence))
  assert.equal(sequenceNext.includes('  - first\n    [second\n'), true)
  assert.equal(sequenceNext.includes('  after:\n    note: text]\n'), true)
})

test('tracks bare block scalar content from the parent key indent', () => {
  for (const marker of ['|', '>']) {
    for (const content of ['[text', '{text', '"text', '!tag [text']) {
      for (const indicatorIndent of [2, 4]) {
        const original = `KEY:\n${' '.repeat(indicatorIndent)}${marker}\n  ${content}\nextensions:\n  other:\n    note: text]\n`
        const next = assertUpsertsCleanly(original)
        assert.equal(next.startsWith(original), true, `${marker} ${content} ${indicatorIndent}`)
      }
    }
  }
})

test('tracks nested bare block scalars below empty keys', () => {
  const nestedKey = 'X:\n    KEY:\n        |\n      text\nextensions:\n  other:\n    type: stdio\n'
  const nestedNext = assertUpsertsCleanly(nestedKey)
  assert.equal(nestedNext.startsWith(nestedKey), true)

  for (const marker of ['|', '>']) {
    for (const contentIndent of [5, 6]) {
      const original =
        'extensions:\n' +
        '  other:\n' +
        '    description:\n' +
        `      ${marker}\n` +
        `${' '.repeat(contentIndent)}[text\n` +
        '  modcrafting-fabric:\n' +
        '    type: stdio\n' +
        '    cmd: old\n' +
        '  after:\n' +
        '    note: text]\n'
      const next = assertUpsertsCleanly(original, removeGooseExtension(original))
      assert.equal(next.includes(`      ${marker}\n${' '.repeat(contentIndent)}[text\n`), true)
      assert.equal(next.includes('  after:\n    note: text]\n'), true)
    }
  }
})

test('keeps a bare parent across node properties and empty sequence dashes', () => {
  const fixtures = [
    {
      original: 'KEY:\n  &a\n    |\n [text\nextensions:\n  other:\n    note: text]\n',
      managed: false
    },
    {
      original:
        'extensions:\n  other:\n  -\n    |\n   [text\n  modcrafting-fabric:\n    type: stdio\n    cmd: old\n  after:\n    note: text]\n',
      managed: true
    },
    {
      original:
        'extensions:\n  other:\n  - &a\n    first\n   [second\n  modcrafting-fabric:\n    type: stdio\n    cmd: old\n  after:\n    note: text]\n',
      managed: true
    },
    {
      original:
        'extensions:\n  other:\n    description:\n      -\n        first\n       [second\n  modcrafting-fabric:\n    type: stdio\n    cmd: old\n  after:\n    note: text]\n',
      managed: true
    }
  ]
  for (const fixture of fixtures) {
    const expectedRemoved = fixture.managed ? removeGooseExtension(fixture.original) : fixture.original
    const next = assertUpsertsCleanly(fixture.original, expectedRemoved)
    assert.equal(next.startsWith(fixture.original), !fixture.managed, fixture.original)
  }
})

test('keeps an empty key parent across blank and comment lines', () => {
  const original = 'KEY:\n\n# note\n  first\n  [second\nextensions:\n  other:\n    type: stdio\n'
  const next = assertUpsertsCleanly(original)
  assert.equal(next.startsWith(original), true)
})

test('refuses a document marker inside a multiline quoted scalar', () => {
  assertUnsafeYaml('KEY: "hello\n---\nworld"\n')
  assertUnsafeYaml("KEY: 'hello\n---\nworld'\n")
})

test('refuses trailing content after a multiline quoted value closes', () => {
  assertUnsafeYaml('KEY: "hello\nworld" extra\n')
})

test('refuses scalar values directly under extensions', () => {
  assertUnsafeYaml('extensions:\n  |\n    text\n')
  assertUnsafeYaml('extensions:\n  foo\n')
  assertUnsafeYaml('extensions:\n  "foo"\n')
})

test('refuses anchored, tagged and explicit managed keys after a sibling', () => {
  const bad = [
    'extensions:\n  other:\n    type: stdio\n  &mc modcrafting-fabric:\n    type: stdio\n',
    'extensions:\n  other:\n    type: stdio\n  !!str modcrafting-fabric:\n    type: stdio\n',
    'extensions:\n  other:\n    type: stdio\n  ? modcrafting-fabric\n    type: stdio\n',
    'extensions:\n  other:\n    type: stdio\n  - modcrafting-fabric\n',
    'extensions:\n  other:\n    type: stdio\n  *modcrafting-fabric\n'
  ]
  for (const text of bad) assertUnsafeYaml(text)
})

test('ignores nested values mentioning the server name', () => {
  const original = 'extensions:\n  other:\n    description: modcrafting-fabric\n    note: modcrafting-fabric: literal\n'
  const next = upsertGooseExtension(original, values)
  assert.match(next, /^  modcrafting-fabric:$/m)
  assert.match(next, /    description: modcrafting-fabric/)
  assert.match(next, /    note: modcrafting-fabric: literal/)
  assert.equal(upsertGooseExtension(next, values), next)
  assert.equal(removeGooseExtension(next), original)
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

test('treats apostrophes inside flow plain scalars as data', () => {
  const original =
    'extensions:\n' +
    '  other:\n' +
    '    type: stdio\n' +
    '    cmd: other\n' +
    "    args: [don't]\n" +
    '  modcrafting-fabric:\n' +
    '    type: stdio\n' +
    '    cmd: old\n' +
    '  after:\n' +
    '    type: stdio\n' +
    '    cmd: after\n' +
    "    args: [isn't]\n"
  assert.equal(gooseHasExtension(original), true)
  const next = upsertGooseExtension(original, values)
  assert.equal((next.match(/^extensions:$/gm) ?? []).length, 1)
  assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1)
  assert.equal(next.includes('cmd: old'), false)
  assert.equal(next.includes("args: [don't]"), true)
  assert.equal(next.includes("args: [isn't]"), true)
  assert.equal(next.includes('cmd: after'), true)
  assert.equal(upsertGooseExtension(next, values), next)
  const removed = removeGooseExtension(next)
  assert.match(removed, /other:/)
  assert.match(removed, /after:/)
  assert.match(removed, /isn't/)
  assert.equal(removed.includes('modcrafting-fabric'), false)
})

test('treats apostrophes in top-level flow plain scalars as data', () => {
  const original = "KEY: [don't]\nextensions:\n  other:\n    type: stdio\nOTHER: [isn't]\n"
  const next = upsertGooseExtension(original, values)
  assert.equal((next.match(/^extensions:$/gm) ?? []).length, 1)
  assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1)
  assert.equal(next.includes("KEY: [don't]"), true)
  assert.equal(next.includes("OTHER: [isn't]"), true)
  assert.equal(gooseHasExtension(next), true)
  assert.equal(upsertGooseExtension(next, values), next)
})

test('removes only the managed extension after a flow plain-scalar quote', () => {
  const original =
    'extensions:\n' +
    '  modcrafting-fabric:\n' +
    '    type: stdio\n' +
    '    cmd: old\n' +
    "    note: [don't]\n" +
    '  other:\n' +
    '    type: stdio\n' +
    "    args: [isn't]\n" +
    '  after:\n' +
    '    type: stdio\n' +
    "    args: [isn't]\n"
  const removed = removeGooseExtension(original)
  assert.match(removed, /other:/)
  assert.match(removed, /after:/)
  assert.match(removed, /isn't/)
  assert.equal(removed.includes('modcrafting-fabric'), false)
})

test('keeps a multiline quoted flow value after a quoted key', () => {
  const original = 'x: {"a":"b}c\nd"}\nextensions:\n  other:\n    type: stdio\n'
  const next = assertUpsertsCleanly(original)
  assert.equal(next.startsWith(original), true)
})

test('does not open a quote in a flow plain-scalar continuation', () => {
  const original = 'x: [foo\n  "bar]\nextensions:\n  modcrafting-fabric:\n    type: stdio\n    cmd: old\n'
  const next = upsertGooseExtension(original, values)
  assert.equal(next.startsWith('x: [foo\n  "bar]\n'), true)
  assert.equal((next.match(/^extensions:$/gm) ?? []).length, 1)
  assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1)
  assert.equal(next.includes('cmd: old'), false)
  assert.equal(next.includes('cmd: "C:/node/node.exe"'), true)
  assert.equal(upsertGooseExtension(next, values), next)
})

test('accepts node properties before quoted flow scalars', () => {
  const original =
    'GOOSE_PROVIDER: openai\n' +
    'extensions:\n' +
    '  other:\n' +
    '    type: stdio\n' +
    '    args: [&a "x]y", !t "z"]\n'
  const next = assertUpsertsCleanly(original)
  assert.equal(next.includes('args: [&a "x]y", !t "z"]'), true)
})

test('does not treat a colon after a quoted flow key as plain', () => {
  for (const flow of ['{"a": "b"}', '{"a":"b"}', '{"a":"b}c"}']) {
    const original = `x: ${flow}\nextensions:\n  other:\n    type: stdio\n`
    const next = assertUpsertsCleanly(original)
    assert.equal(next.startsWith(original), true, flow)
  }
})

test('ends a flow anchor name at a comma', () => {
  const original =
    'GOOSE_PROVIDER: openai\n' +
    'extensions:\n' +
    '  other:\n' +
    '    type: stdio\n' +
    '    args: [&a,"x"]\n'
  const next = assertUpsertsCleanly(original)
  assert.equal(next.includes('args: [&a,"x"]'), true)
})

test('treats an anchored empty flow key with a quoted value as data', () => {
  const original =
    'x: [&a:"x[y"]\n' +
    'extensions:\n' +
    '  other:\n' +
    '    type: stdio\n' +
    '  modcrafting-fabric:\n' +
    '    type: stdio\n' +
    '    cmd: old\n' +
    '  after:\n' +
    '    type: stdio\n' +
    '    note: close ]\n'
  assert.equal(gooseHasExtension(original), true)
  const next = upsertGooseExtension(original, values)
  assert.equal((next.match(/^extensions:$/gm) ?? []).length, 1)
  assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1)
  assert.equal(next.includes('cmd: old'), false)
  assert.equal(next.startsWith('x: [&a:"x[y"]\n'), true)
  assert.equal(next.includes('    note: close ]\n'), true)
  assert.equal(upsertGooseExtension(next, values), next)
})

test('treats an aliased flow key with a quoted value as data', () => {
  const original =
    'k: &z foo\n' +
    'x: {*z:"x[y"}\n' +
    'extensions:\n' +
    '  other:\n' +
    '    type: stdio\n' +
    '  modcrafting-fabric:\n' +
    '    type: stdio\n' +
    '    cmd: old\n' +
    '  after:\n' +
    '    type: stdio\n' +
    '    note: close ]\n'
  assert.equal(gooseHasExtension(original), true)
  const next = upsertGooseExtension(original, values)
  assert.equal((next.match(/^extensions:$/gm) ?? []).length, 1)
  assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1)
  assert.equal(next.includes('cmd: old'), false)
  assert.equal(next.startsWith('k: &z foo\nx: {*z:"x[y"}\n'), true)
  assert.equal(next.includes('    note: close ]\n'), true)
  assert.equal(upsertGooseExtension(next, values), next)
})

test('removes only the managed extension after an anchored flow key quote', () => {
  const original =
    'extensions:\n' +
    '  modcrafting-fabric:\n' +
    '    type: stdio\n' +
    '    cmd: old\n' +
    '    note: [&a:"x[y"]\n' +
    '  other:\n' +
    '    type: stdio\n' +
    '    note: close ]\n' +
    '  after:\n' +
    '    type: stdio\n'
  const removed = removeGooseExtension(original)
  assert.match(removed, /other:/)
  assert.match(removed, /after:/)
  assert.match(removed, /note: close ]/)
  assert.equal(removed.includes('modcrafting-fabric'), false)
})

test('does not find extensions inside a quoted flow value after an anchored key', () => {
  const original =
    'x: [&a:"before]\n' +
    'extensions:\n' +
    '  modcrafting-fabric:\n' +
    '    type: stdio\n' +
    '    cmd: fake\n' +
    '  end"]\n'
  assert.equal(gooseHasExtension(original), false)
  const next = upsertGooseExtension(original, values)
  assert.equal(next.startsWith(original), true)
  assert.equal(next.endsWith(`${renderGooseExtension(values)}\n`), true)
  assert.match(next, /cmd: fake\n {2}end"\]\nextensions:\n {2}modcrafting-fabric:/)
  const tail = next.slice(next.indexOf('end"]\n') + 'end"]\n'.length)
  assert.equal((tail.match(/^extensions:$/gm) ?? []).length, 1)
  assert.equal((tail.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1)
  assert.equal(gooseHasExtension(next), true)
  assert.equal(upsertGooseExtension(next, values), next)
  assert.equal(removeGooseExtension(next), `${original}extensions:\n`)
})

test('ends a flow alias name at a colon', () => {
  const original =
    'k: &z foo\n' +
    'x: [*z:"x[y"]\n' +
    'extensions:\n' +
    '  other:\n' +
    '    type: stdio\n' +
    '  modcrafting-fabric:\n' +
    '    type: stdio\n' +
    '    cmd: old\n'
  assert.equal(gooseHasExtension(original), true)
  const next = upsertGooseExtension(original, values)
  assert.equal((next.match(/^extensions:$/gm) ?? []).length, 1)
  assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1)
  assert.equal(next.includes('cmd: old'), false)
  assert.equal(next.startsWith('k: &z foo\nx: [*z:"x[y"]\n'), true)
  assert.equal(upsertGooseExtension(next, values), next)
})

test('keeps a colon inside a tag shorthand name', () => {
  const original =
    'x: [!foo:bar "v]w"]\n' +
    'extensions:\n' +
    '  modcrafting-fabric:\n' +
    '    type: stdio\n' +
    '    cmd: old\n'
  assert.equal(gooseHasExtension(original), true)
  const next = upsertGooseExtension(original, values)
  assert.equal(next.startsWith('x: [!foo:bar "v]w"]\n'), true)
  assert.equal((next.match(/^extensions:$/gm) ?? []).length, 1)
  assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1)
  assert.equal(next.includes('cmd: old'), false)
  assert.equal(upsertGooseExtension(next, values), next)
})

test('accepts anchored flow and plain values in flow sequences', () => {
  for (const line of ['x: [&a:[b, c]]', 'x: [&a:b]']) {
    const original = `${line}\nextensions:\n  modcrafting-fabric:\n    type: stdio\n    cmd: old\n`
    const next = upsertGooseExtension(original, values)
    assert.equal(next.startsWith(`${line}\n`), true, line)
    assert.equal((next.match(/^extensions:$/gm) ?? []).length, 1, line)
    assert.equal((next.match(/^ {2}modcrafting-fabric:$/gm) ?? []).length, 1, line)
    assert.equal(next.includes('cmd: old'), false, line)
    assert.equal(upsertGooseExtension(next, values), next, line)
  }
})
