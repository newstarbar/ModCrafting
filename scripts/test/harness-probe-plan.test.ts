import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { capabilitiesFor } from '../../packages/modcrafting-core/src/version/capabilities.ts'
import { getRegistry } from '../../packages/modcrafting-core/src/version/registry.ts'
import { classifyProbeOutcome } from '../../scripts/probe/all.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('the probe runner plans every cell and agrees with the capability table', () => {
  const run = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/probe/all.mjs', '--list'], { cwd: root, encoding: 'utf8', windowsHide: true })
  assert.equal(run.status, 0, run.stderr)
  const lines = run.stdout.trim().split('\n')
  const body = lines.filter((line) => /^[a-z]+@/.test(line))
  const registry = getRegistry()
  assert.equal(body.length, registry.cells().length, '计划必须覆盖整张矩阵，不能悄悄漏格')

  // Every blocked cell must state why — that reason is what an Agent would report.
  const blocked = body.filter((line) => /\bblocked\b/.test(line))
  const expectedBlocked = registry.cells().filter((cell) => capabilitiesFor({ loader: cell.loader, minecraft: cell.minecraft, release: cell.release }).createProject.state === 'blocked')
  assert.equal(blocked.length, expectedBlocked.length, '阻塞格数量必须与能力表一致')
  for (const line of blocked) assert.match(line, /\S/, `阻塞格必须带原因：${line}`)

  assert.match(lines.at(-1) ?? '', /共 \d+ 格/)
})

test('a declared cell with no concrete blocker turns CI red when its build fails', () => {
  const cell = { key: 'neoforge@1.21.4', create: 'available', requires: [] as string[], probeRequired: true }
  assert.equal(classifyProbeOutcome(cell, { code: 'BUILD_FAILED' }), 'BUILD_FAILED')
  assert.equal(classifyProbeOutcome({ ...cell, requires: ['26.x 映射方案待定'] }, { code: 'BUILD_FAILED' }), 'BLOCKED_AS_EXPECTED')
  assert.equal(classifyProbeOutcome({ ...cell, create: 'blocked' }, { code: 'BUILD_FAILED' }), 'BLOCKED_AS_EXPECTED')
  assert.equal(classifyProbeOutcome(cell, { code: 'JDK_MISSING' }), 'JDK_MISSING')
  assert.equal(classifyProbeOutcome(cell, { code: 'OK' }), 'OK')
})

test('a probe that prints nothing is a failure, not a silent pass', () => {
  const cell = { key: 'fabric@1.21.4', create: 'available', requires: [] as string[], probeRequired: false }
  assert.equal(classifyProbeOutcome(cell, {}), 'NO_OUTPUT')
  assert.equal(classifyProbeOutcome(cell, { code: undefined }), 'NO_OUTPUT')
})
