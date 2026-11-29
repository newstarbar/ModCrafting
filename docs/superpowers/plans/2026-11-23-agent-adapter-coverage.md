# Agent Adapter Coverage Implementation Plan（Agent 适配分层全覆盖）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 ModCrafting 的宿主适配从「15 个宿主的 MCP + 技能」升级为 26 个具名宿主的分层适配：能力描述符、rules/commands/hooks 写入、统一 Agent-Packs 发布资产和同源文档。

**Architecture:** 以 `hosts.mjs` 为唯一宿主目录，通过 `host-capabilities.mjs` 把现有 `config`/`skills` 字段桥接成统一的 `capabilities` 视图；写入器按能力分派，新宿主只声明数据和格式；`scripts/hosts/` 负责生成 Agent Packs 与文档矩阵；`release:package` 复用同一 bundle 产出新资产。

**Tech Stack:** Node.js 22.15+、ESM、`node:test`、零运行时依赖 CLI、现有 pnpm 脚本与 GitHub Actions。

---

## 文件结构

**新建**

- `packages/modcrafting-cli/lib/host-capabilities.mjs`：状态与能力视图。
- `packages/modcrafting-cli/lib/rules.mjs`：rules/上下文文件写入。
- `packages/modcrafting-cli/lib/host-commands.mjs`：命令文件写入与模板。
- `packages/modcrafting-cli/lib/hooks.mjs`：可选钩子写入（第一批只给 Kiro）。
- `packages/modcrafting-cli/lib/goose-yaml.mjs`：Goose YAML 定位式补丁。
- `packages/modcrafting-cli/test/catalog.test.mjs`、`state.test.mjs`、`rules.test.mjs`、`host-commands.test.mjs`、`hooks.test.mjs`、`goose-yaml.test.mjs`、`hosts-new.test.mjs`。
- `scripts/hosts/generate-matrix.mjs`：生成 README/文档矩阵。
- `scripts/hosts/matrix.test.mjs`：矩阵测试。
- `scripts/hosts/pack-registry.mjs`：Agent Pack 注册表。
- `scripts/hosts/stage-agent-packs.mjs`：生成 Agent Packs。
- `scripts/hosts/validate-agent-packs.mjs`：结构校验。
- `scripts/hosts/agent-packs.test.mjs`：Pack 测试。
- `plugins/modcrafting-agent-packs/gemini-cli/`、`qwen-code/`、`kiro/`：手写原生包模板。
- `docs/hosts.md`、`docs/hosts-verification.md`：生成矩阵与验证记录。

**修改**

- `packages/modcrafting-cli/lib/hosts.mjs`：新增 11 个宿主条目。
- `packages/modcrafting-cli/lib/configs.mjs`、`skills.mjs`、`commands.mjs`、`state.mjs`、`report.mjs`、`args.mjs`。
- `packages/modcrafting-cli/test/helpers.mjs`、`hosts.test.mjs`、`cli.test.mjs`。
- `scripts/plugin/stage-hosts.mjs`、`scripts/release/package-release.mjs`。
- `README.md`、`docs/install.md`、`docs/README.md`、`docs/host-distribution.md`。
- `package.json`、`.github/workflows/plugin.yml`。

---

## Task 1: 能力视图与状态迁移

**Files:**
- Create: `packages/modcrafting-cli/lib/host-capabilities.mjs`
- Create: `packages/modcrafting-cli/test/catalog.test.mjs`
- Modify: `packages/modcrafting-cli/lib/configs.mjs`
- Modify: `packages/modcrafting-cli/lib/skills.mjs`
- Modify: `packages/modcrafting-cli/lib/commands.mjs`
- Modify: `packages/modcrafting-cli/lib/report.mjs`

- [ ] **Step 1: 写失败测试**

创建 `packages/modcrafting-cli/test/catalog.test.mjs`：

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { HOSTS } from '../lib/hosts.mjs'
import { HOST_STATUSES, capabilitiesOf, statusOf } from '../lib/host-capabilities.mjs'

test('every host exposes a valid status and capability view', () => {
  const seen = new Set()
  for (const host of HOSTS) {
    assert.equal(seen.has(host.id), false, `duplicate host id: ${host.id}`)
    seen.add(host.id)
    for (const alias of host.aliases) {
      assert.equal(seen.has(alias), false, `duplicate alias: ${alias}`)
      seen.add(alias)
    }
    assert.ok(HOST_STATUSES.has(statusOf(host)), `${host.id}: ${statusOf(host)}`)
    const capabilities = capabilitiesOf(host)
    assert.ok(capabilities.mcp, `${host.id} has no mcp capability`)
    assert.ok(capabilities.skills, `${host.id} has no skills capability`)
  }
})

test('legacy hosts map onto the three statuses', () => {
  const byId = (id) => HOSTS.find((host) => host.id === id)
  assert.equal(statusOf(byId('codex')), 'verified')
  assert.equal(statusOf(byId('trae')), 'documented')
  assert.equal(statusOf(byId('dsh')), 'delegated')
  assert.equal(capabilitiesOf(byId('codex')).mcp.kind, 'toml')
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test packages/modcrafting-cli/test/catalog.test.mjs`

Expected: FAIL，`ERR_MODULE_NOT_FOUND` 指向 `host-capabilities.mjs`。

- [ ] **Step 3: 创建能力视图**

创建 `packages/modcrafting-cli/lib/host-capabilities.mjs`：

```js
/**
 * Canonical capability view over the host registry.
 *
 * Existing hosts keep their legacy `config` / `skills` fields so the first
 * migration step cannot regress any working host. New hosts may declare
 * `capabilities` directly. Every reader uses this module instead of branching
 * on host ids.
 */

export const HOST_STATUSES = new Set(['verified', 'documented', 'delegated'])

export function statusOf(host) {
  if (host.status) return host.status
  if (host.capabilities?.mcp?.kind === 'cli' || host.config?.kind === 'cli') return 'delegated'
  return host.verified === 'yes' ? 'verified' : 'documented'
}

export function capabilitiesOf(host) {
  if (host.capabilities) return host.capabilities
  return {
    mcp: host.config ?? { kind: 'none' },
    skills: host.skills ?? { global: () => [], project: () => null },
    rules: null,
    commands: null,
    hooks: null,
    native: host.plugin ? { kind: 'legacy-plugin', install: host.plugin.install } : null
  }
}
```

- [ ] **Step 4: 把 MCP 写入器改为读能力视图**

修改 `packages/modcrafting-cli/lib/configs.mjs`：

```js
// 顶部导入
import { SERVER_NAME } from './hosts.mjs'
import { capabilitiesOf, statusOf } from './host-capabilities.mjs'

const configOf = (host) => capabilitiesOf(host).mcp
```

把 `configCandidates` 改为：

```js
export function configCandidates(host, ctx, options) {
  if (host.id === 'generic') {
    const override = options.values?.get('config-path')
    if (!override) throw new CliError('generic 宿主必须提供 --config-path <文件>', { code: 'USAGE' })
    return [path.resolve(override)]
  }
  const config = configOf(host)
  if (!config || config.kind === 'none' || typeof config.paths !== 'function') {
    throw new CliError(`${host.label} 不支持直接写 MCP 配置`, { code: 'UNSUPPORTED_HOST', exitCode: EXIT.UNSUPPORTED })
  }
  const candidates = config.paths(ctx)
  if (!candidates.length) {
    throw new CliError(`${host.label} 不支持直接写 MCP 配置`, { code: 'UNSUPPORTED_HOST', exitCode: EXIT.UNSUPPORTED })
  }
  return candidates
}
```

把 `readEntry` 改为：

```js
export function readEntry(host, ctx, options) {
  const file = pickConfigFile(configCandidates(host, ctx, options))
  if (!exists(file)) return { file, entry: undefined }
  if (configOf(host).kind === 'toml') return { file, block: readServerBlock(stripBom(readText(file).text), SERVER_NAME) }
  return { file, entry: entryAt(host, readJson(file).data) }
}
```

把 `snippet` 改为：

```js
export function snippet(host, ctx) {
  const config = configOf(host)
  const entry = config.entry(ctx)
  if (config.kind === 'toml') return renderServerBlock(SERVER_NAME, entry)
  const build = (keys, value) => (keys.length === 1 ? { [keys[0]]: value } : { [keys[0]]: build(keys.slice(1), value) })
  return JSON.stringify(build([...config.rootKey], { [SERVER_NAME]: entry }), null, 2)
}
```

把 `applyMcp` 改为：

```js
export function applyMcp(host, ctx, options, state) {
  const config = configOf(host)
  if (config.kind === 'cli') {
    throw new CliError(
      `${host.label} 必须通过官方命令安装：\n  ${host.native?.install ?? host.plugin?.install ?? ''}\n然后重启宿主。`,
      { code: 'UNSUPPORTED_HOST', exitCode: EXIT.UNSUPPORTED }
    )
  }
  const file = pickConfigFile(configCandidates(host, ctx, options))
  const entry = config.entry(ctx)
  const dryRun = options.flags.has('dry-run')
  const explicitPath = host.id === 'generic' && Boolean(options.values?.get('config-path'))
  guardParent(file, host, { allowCreate: explicitPath || (config.createParents === true && statusOf(host) === 'verified'), dryRun })
  assertWritablePath(file)

  if (config.kind === 'toml') {
    const document = exists(file) ? readText(file) : { exists: false, text: '' }
    const result = upsertServerBlock(stripBom(document.text), SERVER_NAME, entry)
    if (!result.changed) return { host: host.id, file, action: 'unchanged', entry }
    if (dryRun) return { host: host.id, file, action: document.exists ? 'update' : 'create', entry, preview: result.text }
    const backup = backupFile(file, path.join(backupsDir(), host.id))
    atomicWrite(file, result.text)
    return { host: host.id, file, action: document.exists ? 'updated' : 'created', backup, entry }
  }

  const document = readJson(file)
  const existing = entryAt(host, document.data)
  if (existing !== undefined && deepEqual(existing, entry)) return { host: host.id, file, action: 'unchanged', entry }
  const next = structuredClone(document.data)
  setPath(next, [...config.rootKey, SERVER_NAME], entry)
  const text = serializeJson(next, { eol: document.eol, indent: detectIndent(document.text) })
  if (document.exists && readText(file).text === text) return { host: host.id, file, action: 'unchanged', entry }
  const action = existing === undefined ? 'created' : 'updated'
  if (dryRun) return { host: host.id, file, action: document.exists ? action : 'created', entry, preview: text }
  const backup = document.exists ? backupFile(file, path.join(backupsDir(), host.id)) : undefined
  atomicWrite(file, text)
  return { host: host.id, file, action: document.exists ? action : 'created', backup, entry }
}
```

把 `removeMcp` 和 `configStatus` 中的 `host.config` 替换为 `const config = configOf(host)` 后的 `config`；把 `entryAt` 的 `for (const key of host.config.rootKey)` 改为 `for (const key of configOf(host).rootKey)`。其余逻辑不变。

- [ ] **Step 5: 把技能写入器改为读能力视图**

修改 `packages/modcrafting-cli/lib/skills.mjs`：

```js
import { SKILL_NAMES } from './hosts.mjs'
import { capabilitiesOf, statusOf } from './host-capabilities.mjs'

const skillsOf = (host) => capabilitiesOf(host).skills
```

把 `skillRoots` 改为：

```js
export function skillRoots(host, ctx, options) {
  const skills = skillsOf(host)
  if (options.flags.has('project')) {
    const relative = skills.project(ctx)
    if (!relative) throw new CliError(`${host.label} 不支持项目级技能目录`, { code: 'UNSUPPORTED_HOST', exitCode: EXIT.UNSUPPORTED })
    return [{ root: path.join(process.cwd(), relative), scope: 'project' }]
  }
  const candidates = skills.global(ctx)
  if (!candidates.length) return []
  const existing = candidates.find((root) => exists(root))
  if (existing) return [{ root: existing, scope: 'global' }]
  if (statusOf(host) !== 'verified') return []
  return [{ root: candidates[0], scope: 'global' }]
}
```

把 `skillsStatus` 的 `host.skills.global(ctx)` 改为 `skillsOf(host).global(ctx)`。

- [ ] **Step 6: 更新 doctor 与人类输出**

修改 `packages/modcrafting-cli/lib/commands.mjs` 顶部：

```js
import { HOSTS, resolveHost } from './hosts.mjs'
import { capabilitiesOf, statusOf } from './host-capabilities.mjs'
```

在 `doctor` 的 `report.push` 前加入：

```js
const status = statusOf(host)
```

把 `verified: host.verified,` 改为：

```js
verified: status === 'verified' ? 'yes' : status === 'documented' ? 'partial' : 'no',
status,
```

在 `install` 的 `const entry = ...` 改为：

```js
const status = statusOf(host)
const entry = { host: host.id, label: host.label, restartHint: host.restartHint, verified: status === 'verified' ? 'yes' : status === 'documented' ? 'partial' : 'no', status }
```

把 `install` 中两处 `host.config.kind === 'cli'` 改为 `capabilitiesOf(host).mcp.kind === 'cli'`。

修改 `packages/modcrafting-cli/lib/report.mjs` 第 55 行：

```js
out.push(`${host.label} [${host.host}] ${host.status === 'verified' ? '' : `(${host.status})`}`)
```

- [ ] **Step 7: 运行 CLI 测试**

Run: `pnpm run cli:test`

Expected: 全部通过（现有 58 个测试 + 2 个新测试）。

- [ ] **Step 8: 提交**

```bash
git add packages/modcrafting-cli/lib/host-capabilities.mjs packages/modcrafting-cli/lib/configs.mjs packages/modcrafting-cli/lib/skills.mjs packages/modcrafting-cli/lib/commands.mjs packages/modcrafting-cli/lib/report.mjs packages/modcrafting-cli/test/catalog.test.mjs
git commit -m "refactor(cli): add host capability view and status migration"
```

---

## Task 2: 宿主矩阵生成与漂移检查

**Files:**
- Create: `scripts/hosts/generate-matrix.mjs`
- Create: `scripts/hosts/matrix.test.mjs`
- Create: `docs/hosts.md`
- Modify: `README.md`
- Modify: `package.json`
- Modify: `.github/workflows/plugin.yml`

- [ ] **Step 1: 写失败测试**

创建 `scripts/hosts/matrix.test.mjs`：

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { HOSTS } from '../../packages/modcrafting-cli/lib/hosts.mjs'
import { renderHostsDoc, renderReadmeTable } from './generate-matrix.mjs'

test('readme matrix covers every host exactly once', () => {
  const table = renderReadmeTable()
  const rows = table.split('\n').filter((line) => line.startsWith('|') && !line.includes('---'))
  assert.equal(rows.length, HOSTS.length + 1)
  for (const host of HOSTS) assert.ok(table.includes(`\`${host.id}\``), `missing ${host.id}`)
})

test('hosts doc includes an install command for every host', () => {
  const doc = renderHostsDoc()
  for (const host of HOSTS) {
    assert.ok(doc.includes(`### ${host.label} (\`${host.id}\`)`), `missing section ${host.id}`)
    if (host.id === 'generic') assert.ok(doc.includes('--config-path'))
    else assert.ok(doc.includes(`install --host ${host.id}`), `missing install ${host.id}`)
  }
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test scripts/hosts/matrix.test.mjs`

Expected: FAIL，`ERR_MODULE_NOT_FOUND`。

- [ ] **Step 3: 实现生成器**

创建 `scripts/hosts/generate-matrix.mjs`：

```js
#!/usr/bin/env node
/** Generate the host matrix from the single host catalog. Never hand-edit the tables. */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { HOSTS } from '../../packages/modcrafting-cli/lib/hosts.mjs'
import { capabilitiesOf, statusOf } from '../../packages/modcrafting-cli/lib/host-capabilities.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const VIEW = { platform: 'win32', env: {}, home: '~', appData: '%APPDATA%', configHome: '~/.config' }
const STATUS_LABEL = { verified: '已验证', documented: '按文档核对', delegated: '官方命令' }

const mark = (value) => (value ? '✓' : '—')

function mcpLabel(host, mcp) {
  if (host.id === 'generic') return '指定文件'
  if (mcp.kind === 'cli') return '官方命令'
  if (mcp.kind === 'manual') return '手动'
  return mcp.kind === 'none' ? '—' : '✓'
}

function skillsSupported(capabilities) {
  if (typeof capabilities.skills?.global !== 'function') return false
  return capabilities.skills.global(VIEW).length > 0
}

export function renderReadmeTable(hosts = HOSTS) {
  const rows = hosts.map((host) => {
    const capabilities = capabilitiesOf(host)
    return `| ${host.label} | \`${host.id}\` | ${mcpLabel(host, capabilities.mcp)} | ${mark(skillsSupported(capabilities))} | ${mark(capabilities.rules)} | ${mark(capabilities.commands)} | ${mark(capabilities.hooks)} | ${mark(capabilities.native)} | ${STATUS_LABEL[statusOf(host)]} |`
  })
  return [
    '| 宿主 | `--host` | MCP | Skills | Rules | Commands | Hooks | Native | 状态 |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows
  ].join('\n')
}

export function renderHostsDoc(hosts = HOSTS) {
  const lines = [
    '# 宿主矩阵',
    '',
    '此文件由 `pnpm run hosts:matrix` 从宿主目录生成；`pnpm run hosts:check` 在 CI 拦截漂移。',
    '',
    renderReadmeTable(hosts),
    '',
    '## 安装与排错',
    ''
  ]
  for (const host of hosts) {
    const capabilities = capabilitiesOf(host)
    lines.push(`### ${host.label} (\`${host.id}\`)`)
    lines.push('')
    lines.push(`- 状态：${STATUS_LABEL[statusOf(host)]}`)
    if (host.id === 'generic') lines.push('- 安装：`modcrafting install --host generic --config-path <JSON 文件>`')
    else lines.push(`- 安装：\`npx -y github:newstarbar/ModCrafting#release install --host ${host.id}\``)
    lines.push(`- 重启：${host.restartHint ?? '重启宿主'}`)
    if (host.docsUrl) lines.push(`- 官方文档：${host.docsUrl}`)
    lines.push(`- 原生包：${capabilities.native ? '有，随 ModCrafting-Agent-Packs 发布' : '无'}`)
    if (host.quirks?.length) lines.push(`- 注意：${host.quirks.join('；')}`)
    lines.push('')
  }
  return `${lines.join('\n').trimEnd()}\n`
}

function replaceBlock(text, begin, end, body) {
  const start = text.indexOf(begin)
  const stop = text.indexOf(end)
  if (start === -1 || stop === -1 || stop < start) throw new Error(`缺少标记 ${begin} / ${end}`)
  return `${text.slice(0, start + begin.length)}\n${body}\n${text.slice(stop)}`
}

function normalize(text) {
  return text.replace(/\r\n/g, '\n')
}

function main() {
  const { values } = parseArgs({ options: { check: { type: 'boolean' }, help: { type: 'boolean' } } })
  if (values.help) {
    console.log('Usage: generate-matrix [--check]. Regenerates README, docs/install.md and docs/hosts.md from hosts.mjs.')
    return
  }
  const readmeFile = path.join(root, 'README.md')
  const hostsFile = path.join(root, 'docs/hosts.md')
  const nextReadme = replaceBlock(readFileSync(readmeFile, 'utf8'), '<!-- hosts:begin -->', '<!-- hosts:end -->', renderReadmeTable())
  const nextHosts = renderHostsDoc()
  if (values.check) {
    const drift = []
    if (normalize(readFileSync(readmeFile, 'utf8')) !== normalize(nextReadme)) drift.push('README.md')
    if (normalize(readFileSync(hostsFile, 'utf8')) !== normalize(nextHosts)) drift.push('docs/hosts.md')
    if (drift.length) {
      console.error(`宿主矩阵已漂移：${drift.join('、')}。运行 pnpm run hosts:matrix 后提交。`)
      process.exitCode = 1
    } else {
      console.log('宿主矩阵与宿主目录一致。')
    }
  } else {
    writeFileSync(readmeFile, nextReadme)
    writeFileSync(hostsFile, nextHosts)
    console.log('已更新 README.md 与 docs/hosts.md。')
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
```

- [ ] **Step 4: 给 README 加标记并生成表格**

把 `README.md` 的「支持的 Agent 宿主」表格替换为：

```markdown
<!-- hosts:begin -->
<!-- hosts:end -->
```

然后运行：

```bash
node scripts/hosts/generate-matrix.mjs
```

Expected: 生成 `docs/hosts.md`，README 表格恢复为 15 行。

- [ ] **Step 5: 加 npm 脚本**

修改 `package.json` 的 `scripts`：

```json
"hosts:matrix": "node scripts/hosts/generate-matrix.mjs",
"hosts:check": "node scripts/hosts/generate-matrix.mjs --check",
"hosts:test": "node --test scripts/hosts/matrix.test.mjs",
```

- [ ] **Step 6: 在 CI 中检查漂移**

在 `.github/workflows/plugin.yml` 的 `cli:test` 步骤后加入：

```yaml
      - name: Check generated host matrix
        run: pnpm run hosts:check
```

- [ ] **Step 7: 运行测试**

Run: `pnpm run hosts:test`

Expected: 2 个测试通过。

Run: `pnpm run hosts:check`

Expected: `宿主矩阵与宿主目录一致。`

- [ ] **Step 8: 提交**

```bash
git add scripts/hosts/generate-matrix.mjs scripts/hosts/matrix.test.mjs docs/hosts.md README.md package.json .github/workflows/plugin.yml
git commit -m "feat(hosts): generate host matrix from the host catalog"
```

---

## Task 3: 扩展安装记录

**Files:**
- Modify: `packages/modcrafting-cli/lib/state.mjs`
- Create: `packages/modcrafting-cli/test/state.test.mjs`

- [ ] **Step 1: 写失败测试**

创建 `packages/modcrafting-cli/test/state.test.mjs`：

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeInstall, recordHost } from '../lib/state.mjs'

test('normalizeInstall fills every managed capability array', () => {
  assert.deepEqual(normalizeInstall({ bundleVersion: '1.0.0' }), {
    bundleVersion: '1.0.0',
    skills: [],
    rules: [],
    commands: [],
    hooks: []
  })
})

test('recordHost preserves earlier capability records', () => {
  const state = { stateVersion: 1, installs: {} }
  recordHost(state, 'gemini', { bundleVersion: '1.0.0', configFile: 'settings.json', entry: {}, rules: [{ file: 'r' }] })
  assert.deepEqual(state.installs.gemini.rules, [{ file: 'r' }])
  assert.deepEqual(state.installs.gemini.commands, [])
  recordHost(state, 'gemini', { skills: [{ file: 's' }] })
  assert.deepEqual(state.installs.gemini.rules, [{ file: 'r' }])
  assert.deepEqual(state.installs.gemini.skills, [{ file: 's' }])
  recordHost(state, 'gemini', { rules: [] })
  assert.deepEqual(state.installs.gemini.rules, [{ file: 'r' }])
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test packages/modcrafting-cli/test/state.test.mjs`

Expected: FAIL，`normalizeInstall` 未导出。

- [ ] **Step 3: 实现**

修改 `packages/modcrafting-cli/lib/state.mjs`：

```js
export function normalizeInstall(value) {
  return {
    ...value,
    skills: Array.isArray(value.skills) ? value.skills : [],
    rules: Array.isArray(value.rules) ? value.rules : [],
    commands: Array.isArray(value.commands) ? value.commands : [],
    hooks: Array.isArray(value.hooks) ? value.hooks : []
  }
}

export function readState() {
  const file = stateFile()
  if (!exists(file)) return structuredClone(EMPTY)
  try {
    const { data } = readJson(file)
    const installs = data.installs && typeof data.installs === 'object' ? data.installs : {}
    return { stateVersion: 1, installs: Object.fromEntries(Object.entries(installs).map(([id, value]) => [id, normalizeInstall(value)])) }
  } catch {
    return structuredClone(EMPTY)
  }
}

function mergeRecords(previous, next) {
  if (!Array.isArray(next)) return Array.isArray(previous) ? previous : []
  const byFile = new Map()
  for (const record of previous ?? []) if (record?.file) byFile.set(record.file, record)
  for (const record of next) if (record?.file) byFile.set(record.file, record)
  return [...byFile.values()]
}

export function recordHost(state, hostId, payload) {
  const previous = state.installs[hostId] ?? {}
  state.installs[hostId] = normalizeInstall({
    ...previous,
    bundleVersion: payload.bundleVersion ?? previous.bundleVersion,
    configFile: payload.configFile ?? previous.configFile,
    entry: payload.entry ?? previous.entry,
    skills: mergeRecords(previous.skills, payload.skills),
    rules: mergeRecords(previous.rules, payload.rules),
    commands: mergeRecords(previous.commands, payload.commands),
    hooks: mergeRecords(previous.hooks, payload.hooks),
    installedAt: new Date().toISOString()
  })
}
```

- [ ] **Step 4: 运行测试**

Run: `node --test packages/modcrafting-cli/test/state.test.mjs`

Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/modcrafting-cli/lib/state.mjs packages/modcrafting-cli/test/state.test.mjs
git commit -m "feat(cli): track rules, commands and hooks in installer state"
```

---

## Task 4: rules 写入器

**Files:**
- Create: `packages/modcrafting-cli/lib/rules.mjs`
- Create: `packages/modcrafting-cli/test/rules.test.mjs`

- [ ] **Step 1: 写失败测试**

创建 `packages/modcrafting-cli/test/rules.test.mjs`：

```js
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test packages/modcrafting-cli/test/rules.test.mjs`

Expected: FAIL，`rules.mjs` 不存在。

- [ ] **Step 3: 实现 rules 写入器**

创建 `packages/modcrafting-cli/lib/rules.mjs`：

```js
/** Managed rules/context files. Only the sentinel block is owned; everything else is preserved. */
import fs from 'node:fs'
import path from 'node:path'
import { CliError, EXIT } from './args.mjs'
import { capabilitiesOf, statusOf } from './host-capabilities.mjs'
import { assertWritablePath, atomicWrite, backupFile, detectEol, ensureDir, exists, readText, sha256 } from './fsx.mjs'
import { backupsDir } from './paths.mjs'

export const RULES_BEGIN = '<!-- modcrafting:begin -->'
export const RULES_END = '<!-- modcrafting:end -->'

export const RULES_BODY = `# ModCrafting Fabric

当用户要求制作、修改、构建或验证 Minecraft Fabric 1.21.4 模组时：

- 先读取 ModCrafting 的 \`modcrafting-start\` 技能，按其中的沟通与 session 约定执行。
- MCP 工具由 \`modcrafting-fabric\` 服务提供；构建、游戏准备与测试以真实工具结果为准。
- 不把截图、桥接成功或构建成功当作玩法验收；报告需区分通过、失败与暂时无法验证。
- 详细技能：\`fabric-mod-development\`、\`fabric-game-validation\`。`

export function renderRulesBlock(body = RULES_BODY, eol = '\n') {
  const normalized = body.replace(/\r\n/g, '\n').trimEnd()
  return `${RULES_BEGIN}${eol}${normalized}${eol}${RULES_END}`
}

export function extractRulesBlock(text) {
  const normalized = text.replace(/\r\n/g, '\n')
  const begin = normalized.indexOf(RULES_BEGIN)
  const end = normalized.indexOf(RULES_END)
  if (begin === -1 && end === -1) return undefined
  if (begin === -1 || end === -1 || end < begin) {
    throw Object.assign(new CliError('共享规则文件里的 modcrafting 托管块不完整；请先修复或删除该块。', { code: 'CONFIG_CONFLICT', exitCode: EXIT.CONFIG }), { code: 'CONFIG_CONFLICT' })
  }
  return normalized.slice(begin, end + RULES_END.length)
}

export function upsertRulesBlock(text, body = RULES_BODY, eol = '\n') {
  const normalized = text.replace(/\r\n/g, '\n')
  const begin = normalized.indexOf(RULES_BEGIN)
  const end = normalized.indexOf(RULES_END)
  if (begin === -1 && end === -1) {
    const base = normalized.trimEnd()
    return `${base}${base ? '\n\n' : ''}${renderRulesBlock(body, '\n')}\n`.replace(/\n/g, eol)
  }
  const current = extractRulesBlock(normalized)
  const before = normalized.slice(0, begin)
  const after = normalized.slice(end + RULES_END.length)
  return `${before}${renderRulesBlock(body, '\n')}${after}`.replace(/\n/g, eol)
}

export function removeRulesBlock(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const normalized = text.replace(/\r\n/g, '\n')
  const begin = normalized.indexOf(RULES_BEGIN)
  const end = normalized.indexOf(RULES_END)
  if (begin === -1 && end === -1) return { changed: false, text }
  extractRulesBlock(normalized)
  const before = normalized.slice(0, begin).replace(/\s+$/, '')
  const after = normalized.slice(end + RULES_END.length).replace(/^\s+/, '')
  const joined = [before, after].filter(Boolean).join('\n\n')
  const output = joined ? `${joined}\n` : ''
  return { changed: true, text: output.replace(/\n/g, eol) }
}

function descriptors(host, options) {
  const capability = capabilitiesOf(host).rules
  if (!capability) return []
  const scope = options.flags.has('project') ? 'project' : 'global'
  return (capability[scope] ?? []).map((entry) => ({ ...entry, scope }))
}

function skipReason(host, file, scope) {
  const parent = path.dirname(file)
  if (exists(parent)) return undefined
  if (scope === 'project') return undefined
  if (statusOf(host) === 'verified' && exists(path.dirname(parent))) return undefined
  return `目录不存在：${parent}`
}

export function installRules(host, ctx, options) {
  const dryRun = options.flags.has('dry-run')
  const records = []
  for (const entry of descriptors(host, options)) {
    const file = typeof entry.file === 'function' ? entry.file(ctx) : entry.file
    const reason = skipReason(host, file, entry.scope)
    if (reason) {
      records.push({ file, scope: entry.scope, block: Boolean(entry.block), action: 'skipped', reason })
      continue
    }
    const parent = path.dirname(file)
    if (!exists(parent)) {
      if (dryRun) {
        records.push({ file, scope: entry.scope, block: Boolean(entry.block), action: 'create', sha256: sha256(Buffer.from(renderRulesBlock())) })
        continue
      }
      ensureDir(parent)
    }
    assertWritablePath(file)
    const existing = readText(file)
    if (entry.block && !existing.exists) {
      records.push({ file, scope: entry.scope, block: true, action: 'skipped', reason: '共享文件不存在，不创建' })
      continue
    }
    const next = existing.exists
      ? upsertRulesBlock(existing.text, RULES_BODY, detectEol(existing.text))
      : `${renderRulesBlock(RULES_BODY)}\n`
    const action = !existing.exists ? 'created' : next === existing.text ? 'unchanged' : 'updated'
    const record = { file, scope: entry.scope, block: Boolean(entry.block), sha256: sha256(Buffer.from(renderRulesBlock())), action }
    if (dryRun) records.push({ ...record, preview: next })
    else {
      if (existing.exists) backupFile(file, path.join(backupsDir(), host.id))
      atomicWrite(file, next)
      records.push(record)
    }
  }
  return records
}

export function removeRules(records, { dryRun = false } = {}) {
  const removed = []
  const kept = []
  for (const record of records ?? []) {
    if (!record?.file || !exists(record.file)) continue
    const text = readText(record.file).text
    const block = extractRulesBlock(text)
    if (!block) continue
    if (record.sha256 && sha256(Buffer.from(block)) !== record.sha256) {
      kept.push({ ...record, reason: '托管块已被修改，保留不删' })
      continue
    }
    const result = removeRulesBlock(text)
    if (!dryRun) {
      if (!result.text && record.block === false) fs.rmSync(record.file, { force: true })
      else atomicWrite(record.file, result.text)
    }
    removed.push(record)
  }
  return { removed, kept }
}

export function rulesStatus(host, ctx, options) {
  const result = []
  for (const entry of descriptors(host, options)) {
    const file = typeof entry.file === 'function' ? entry.file(ctx) : entry.file
    if (!exists(file)) {
      result.push({ file, scope: entry.scope, installed: false, current: false })
      continue
    }
    const block = extractRulesBlock(readText(file).text)
    result.push({ file, scope: entry.scope, installed: Boolean(block), current: Boolean(block) && sha256(Buffer.from(block)) === sha256(Buffer.from(renderRulesBlock())) })
  }
  return result
}
```

- [ ] **Step 4: 运行测试**

Run: `node --test packages/modcrafting-cli/test/rules.test.mjs`

Expected: 5 个测试通过。

- [ ] **Step 5: 提交**

```bash
git add packages/modcrafting-cli/lib/rules.mjs packages/modcrafting-cli/test/rules.test.mjs
git commit -m "feat(cli): add managed rules file writer"
```

---

## Task 5: commands 写入器

**Files:**
- Create: `packages/modcrafting-cli/lib/host-commands.mjs`
- Create: `packages/modcrafting-cli/test/host-commands.test.mjs`

- [ ] **Step 1: 写失败测试**

创建 `packages/modcrafting-cli/test/host-commands.test.mjs`：

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { makeHome } from './helpers.mjs'
import { installCommands, removeCommands, renderCommand, commandsStatus } from '../lib/host-commands.mjs'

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

test('modified command files are kept', () => {
  const home = makeHome('commands-kept'), dir = path.join(home, 'commands'), commandsHost = host(dir)
  const records = installCommands(commandsHost, ctx(home), options)
  fs.writeFileSync(path.join(dir, 'mc-build.md'), 'changed')
  const result = removeCommands(records)
  assert.equal(result.kept.length, 1)
  assert.equal(fs.readFileSync(path.join(dir, 'mc-build.md'), 'utf8'), 'changed')
})

test('dry-run writes nothing', () => {
  const home = makeHome('commands-dry'), dir = path.join(home, 'commands'), commandsHost = host(dir)
  const dry = { ...options, flags: new Set(['dry-run']) }
  const result = installCommands(commandsHost, ctx(home), dry)
  assert.equal(result[0].action, 'created')
  assert.equal(fs.existsSync(dir), false)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test packages/modcrafting-cli/test/host-commands.test.mjs`

Expected: FAIL，`host-commands.mjs` 不存在。

- [ ] **Step 3: 实现**

创建 `packages/modcrafting-cli/lib/host-commands.mjs`：

```js
/** Managed command files for hosts with a slash-command mechanism. */
import fs from 'node:fs'
import path from 'node:path'
import { capabilitiesOf, statusOf } from './host-capabilities.mjs'
import { assertWritablePath, atomicWrite, backupFile, ensureDir, exists, readText, removeIfEmpty, sha256 } from './fsx.mjs'
import { backupsDir } from './paths.mjs'

export const COMMAND_TEMPLATES = [
  {
    name: 'mc-inspect',
    description: '检查模组工程并打开可视化工作台。',
    argumentHint: '工程路径（可省略，使用当前工作目录）',
    prompt: '按 modcrafting-start 的沟通约定执行。使用 $ARGUMENTS 中的工程路径；省略时使用当前工作目录，只有无法确定时才问。检查环境和工程，调用 modcrafting_open_workbench 打开同一后端的工作台；空目录先打开不带 projectPath 的介绍页，说明可以新建模组。用普通中文简短说明当前能否开始、需要处理的实际问题和下一步，附可点击链接。此命令不编辑工程、不下载资料、不构建、不启动游戏、不执行 Git 操作。'
  },
  {
    name: 'mc-build',
    description: '打包当前模组并说明结果。',
    argumentHint: '工程路径（可省略）',
    prompt: '按 modcrafting-start 的沟通约定执行。优先使用 $ARGUMENTS 路径，否则使用当前工作目录。检查环境和 fabric_validate，再执行 fabric_build_start(task="build")，通过 fabric_job_status 等待真实结束；任务编号不等于成功。首次下载前说明网络和实际缓存位置，遵循用户授权与宿主策略。成功后用普通中文给出模组产物位置；失败时解释原因与下一步，详细日志按需提供。不自动修改代码、启动游戏或发布。'
  },
  {
    name: 'mc-test',
    description: '在游戏中检查模组效果。',
    argumentHint: '想检查的功能，可附工程路径',
    prompt: '使用 fabric-game-validation 和 modcrafting-start，结合 $ARGUMENTS、当前工程和上文需求检查游戏效果；已有信息不要重复询问。先确认打包成功，再使用插件启动独立测试客户端并检查连接。配套组件由插件自动应用；版本不匹配时给出更新完整包并重启的处理方式。自动测试仅允许 ModCrafting Test World，并包含准备、操作、结果检查和清理。等待结束，以「已通过 / 未通过 / 暂时无法验证」说明功能结果及具体原因。截图或发送命令成功不等于功能通过。'
  }
]

function escapeToml(value) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

export function renderCommand(template, format) {
  if (format === 'toml') {
    return `description = "${escapeToml(template.description)}"\nprompt = """\n${template.prompt.replace(/"""/g, '\\"\\"\\"')}\n"""\n`
  }
  return `---\ndescription: ${template.description}\nargument-hint: ${template.argumentHint}\n---\n\n${template.prompt}\n`
}

function extensionFor(format) {
  return format === 'toml' ? 'toml' : 'md'
}

export function installCommands(host, ctx, options) {
  const capability = capabilitiesOf(host).commands
  if (!capability) return []
  const scope = options.flags.has('project') ? 'project' : 'global'
  const directory = capability[scope]?.(ctx)
  if (!directory) return []
  const dryRun = options.flags.has('dry-run')
  const parent = path.dirname(directory)
  if (!exists(parent) && !(capability.createParents === true && statusOf(host) === 'verified') && scope === 'global') {
    return [{ file: directory, scope, action: 'skipped', reason: `目录不存在：${parent}` }]
  }
  assertWritablePath(path.join(directory, `.modcrafting-${process.pid}.probe`))
  const records = []
  for (const template of COMMAND_TEMPLATES) {
    const file = path.join(directory, `${template.name}.${extensionFor(capability.format)}`)
    const text = renderCommand(template, capability.format)
    const existing = readText(file)
    const action = !existing.exists ? 'created' : existing.text === text ? 'unchanged' : 'updated'
    const record = { file, scope, sha256: sha256(Buffer.from(text)), action }
    if (dryRun) {
      records.push({ ...record, preview: text })
      continue
    }
    if (action === 'unchanged') {
      records.push(record)
      continue
    }
    ensureDir(directory)
    if (existing.exists) backupFile(file, path.join(backupsDir(), host.id))
    atomicWrite(file, text)
    records.push(record)
  }
  return records
}

export function removeCommands(records, { dryRun = false } = {}) {
  const removed = []
  const kept = []
  for (const record of records ?? []) {
    if (!record?.file || !exists(record.file)) continue
    const actual = sha256(fs.readFileSync(record.file))
    if (record.sha256 && actual !== record.sha256) {
      kept.push({ ...record, reason: '文件已被修改，保留不删' })
      continue
    }
    if (!dryRun) {
      fs.rmSync(record.file, { force: true })
      removeIfEmpty(path.dirname(record.file))
    }
    removed.push(record)
  }
  return { removed, kept }
}

export function commandsStatus(host, ctx, options) {
  const capability = capabilitiesOf(host).commands
  if (!capability) return []
  const scope = options.flags.has('project') ? 'project' : 'global'
  const directory = capability[scope]?.(ctx)
  if (!directory) return []
  return COMMAND_TEMPLATES.map((template) => {
    const file = path.join(directory, `${template.name}.${extensionFor(capability.format)}`)
    const installed = exists(file)
    return { file, scope, name: template.name, installed, current: installed && sha256(fs.readFileSync(file)) === sha256(Buffer.from(renderCommand(template, capability.format))) }
  })
}
```

- [ ] **Step 4: 运行测试**

Run: `node --test packages/modcrafting-cli/test/host-commands.test.mjs`

Expected: 4 个测试通过。

- [ ] **Step 5: 提交**

```bash
git add packages/modcrafting-cli/lib/host-commands.mjs packages/modcrafting-cli/test/host-commands.test.mjs
git commit -m "feat(cli): add slash-command file writer"
```

---

## Task 6: Gemini CLI 宿主与写入器接线

**Files:**
- Modify: `packages/modcrafting-cli/lib/hosts.mjs`
- Modify: `packages/modcrafting-cli/lib/commands.mjs`
- Modify: `packages/modcrafting-cli/lib/report.mjs`
- Modify: `packages/modcrafting-cli/test/helpers.mjs`
- Create: `packages/modcrafting-cli/test/hosts-new.test.mjs`

- [ ] **Step 1: 写失败测试**

创建 `packages/modcrafting-cli/test/hosts-new.test.mjs`：

```js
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test packages/modcrafting-cli/test/hosts-new.test.mjs`

Expected: FAIL，`未知宿主：gemini`。

- [ ] **Step 3: 添加 Gemini 宿主条目**

在 `packages/modcrafting-cli/lib/hosts.mjs` 的 `generic` 条目之前插入：

```js
  {
    id: 'gemini',
    aliases: ['gemini-cli'],
    label: 'Gemini CLI',
    docsUrl: 'https://github.com/google-gemini/gemini-cli',
    status: 'documented',
    restartHint: '重启 Gemini CLI 会话',
    detect: { env: ['GEMINI_CLI', 'GEMINI_HOME'], paths: (ctx) => [path.join(ctx.home, '.gemini')] },
    quirks: ['父目录不存在时不写配置；扩展包走 Agent-Packs'],
    capabilities: {
      mcp: {
        kind: 'json',
        entryShape: 'mcpServers',
        paths: (ctx) => [path.join(ctx.home, '.gemini', 'settings.json')],
        rootKey: ['mcpServers'],
        createParents: false,
        entry: (ctx) => stdioEntry(ctx)
      },
      skills: { global: (ctx) => [path.join(ctx.home, '.gemini', 'skills')], project: () => '.gemini/skills' },
      rules: {
        global: [{ file: (ctx) => path.join(ctx.home, '.gemini', 'GEMINI.md'), block: false }],
        project: [{ file: () => 'GEMINI.md', block: false }]
      },
      commands: {
        global: (ctx) => path.join(ctx.home, '.gemini', 'commands'),
        project: () => '.gemini/commands',
        format: 'toml',
        createParents: false
      },
      hooks: null,
      native: { kind: 'gemini-extension', template: 'plugins/modcrafting-agent-packs/gemini-cli' }
    }
  },
```

- [ ] **Step 4: 接线 install / uninstall / doctor**

在 `packages/modcrafting-cli/lib/commands.mjs` 顶部加入：

```js
import { installRules, removeRules, rulesStatus } from './rules.mjs'
import { installCommands, removeCommands, commandsStatus } from './host-commands.mjs'
```

在 `install` 的 `entry.skills = installSkills(...)` 后加入：

```js
    const rules = installRules(host, ctx, options)
    const commands = installCommands(host, ctx, options)
    entry.rules = rules
    entry.commands = commands
```

把 `recordHost` 调用扩为：

```js
      recordHost(state, host.id, {
        bundleVersion: bundle.manifest.version,
        configFile: entry.config.file,
        entry: entry.config.entry,
        skills: entry.skills.filter((item) => item.action !== 'skipped'),
        rules: rules.filter((item) => item.action !== 'skipped'),
        commands: commands.filter((item) => item.action !== 'skipped')
      })
```

在 `uninstall` 的循环中，把顺序改为：

```js
    const commands = removeCommands(state.installs[host.id]?.commands, { dryRun })
    const rules = removeRules(state.installs[host.id]?.rules, { dryRun })
    const skills = removeSkills(state.installs[host.id]?.skills, { dryRun })
    const config = removeMcp(host, ctx, options)
    results.push({ host: host.id, label: host.label, config, skills, rules, commands })
```

在 `doctor` 的循环中，`skills` 之后加入：

```js
    let rules = []
    let commands = []
    try { rules = rulesStatus(host, ctx, options) } catch { rules = [] }
    try { commands = commandsStatus(host, ctx, options) } catch { commands = [] }
```

把 `report.push` 里加入：

```js
      rules: rules.map(({ file, installed, current }) => ({ file, installed, current })),
      commands: commands.map(({ file, name, installed, current }) => ({ file, name, installed, current })),
      capabilities: {
        mcp: { supported: capabilitiesOf(host).mcp.kind !== 'none', installed: config.hasEntry, file: config.file },
        skills: { supported: Boolean(capabilitiesOf(host).skills), installed: skills.filter((item) => item.installed).length, total: skills.length },
        rules: { supported: Boolean(capabilitiesOf(host).rules), installed: rules.filter((item) => item.installed).length, total: rules.length, current: rules.every((item) => item.current) },
        commands: { supported: Boolean(capabilitiesOf(host).commands), installed: commands.filter((item) => item.installed).length, total: commands.length, current: commands.every((item) => item.current) },
        hooks: { supported: Boolean(capabilitiesOf(host).hooks), installed: (installation?.hooks ?? []).length },
        native: { available: Boolean(capabilitiesOf(host).native), installHint: host.restartHint }
      },
```

在 `doctor` 的 `problems` 循环中加入：

```js
    if (item.rules.some((rule) => rule.installed && !rule.current)) problems.push(`${item.host} 规则文件不是最新版本`)
    if (item.commands.some((command) => command.installed && !command.current)) problems.push(`${item.host} 命令文件不是最新版本`)
```

在 `packages/modcrafting-cli/lib/report.mjs` 的 install 输出中，`技能` 行后加入：

```js
      const rules = host.rules ?? []
      const commands = host.commands ?? []
      if (rules.length) out.push(`  规则：${rules.filter((item) => item.action === 'created' || item.action === 'updated').length} 个变更`)
      if (commands.length) out.push(`  命令：${commands.filter((item) => item.action === 'created' || item.action === 'updated').length} 个变更`)
```

在 uninstall 输出中，`技能` 行后加入：

```js
      if (host.rules?.removed.length) out.push(`  规则：删除 ${host.rules.removed.length} 个`)
      if (host.rules?.kept.length) out.push(`  规则：保留 ${host.rules.kept.length} 个（托管块已修改）`)
      if (host.commands?.removed.length) out.push(`  命令：删除 ${host.commands.removed.length} 个`)
```

- [ ] **Step 5: 更新测试环境变量过滤**

修改 `packages/modcrafting-cli/test/helpers.mjs` 的 `HOST_ENV`：

```js
const HOST_ENV = /^(CODEX|CLAUDE|CLAUDECODE|CURSOR|DEVIN|WINDSURF|CODEIUM|OPENCODE|PI|ZCODE|DSH|QODER|TRAE|WORKBUDDY|CODEBUDDY|COPILOT|KIMI|GITHUB_COPILOT|GEMINI|QWEN|AMAZONQ|GOOSE|CRUSH|CLINE|ROO|KIRO|JUNIE|ZED|WARP)/
```

- [ ] **Step 6: 运行测试**

Run: `node --test packages/modcrafting-cli/test/hosts-new.test.mjs`

Expected: PASS。

Run: `pnpm run cli:test`

Expected: 全部通过；`hosts.test.mjs` 自动覆盖 Gemini。

- [ ] **Step 7: 重新生成宿主矩阵**

Run: `pnpm run hosts:matrix`

Expected: README 与 `docs/hosts.md` 纳入 Gemini CLI。

- [ ] **Step 8: 提交**

```bash
git add packages/modcrafting-cli/lib/hosts.mjs packages/modcrafting-cli/lib/commands.mjs packages/modcrafting-cli/lib/report.mjs packages/modcrafting-cli/test/helpers.mjs packages/modcrafting-cli/test/hosts-new.test.mjs README.md docs/hosts.md
git commit -m "feat(cli): add Gemini CLI host with rules and commands"
```

---

## Task 7: Kiro 宿主与可选钩子

**Files:**
- Create: `packages/modcrafting-cli/lib/hooks.mjs`
- Create: `packages/modcrafting-cli/test/hooks.test.mjs`
- Modify: `packages/modcrafting-cli/lib/hosts.mjs`
- Modify: `packages/modcrafting-cli/lib/commands.mjs`
- Modify: `packages/modcrafting-cli/lib/args.mjs`
- Modify: `packages/modcrafting-cli/test/helpers.mjs`
- Modify: `packages/modcrafting-cli/test/hosts-new.test.mjs`

- [ ] **Step 1: 写失败测试**

创建 `packages/modcrafting-cli/test/hooks.test.mjs`：

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { makeHome } from './helpers.mjs'
import { installHooks, removeHooks, hooksStatus } from '../lib/hooks.mjs'

process.env.MODCRAFTING_HOME = makeHome('hooks-backups')

function host(file) {
  return {
    id: 'test-hooks',
    label: 'Test Hooks',
    status: 'verified',
    capabilities: {
      mcp: { kind: 'none' },
      skills: { global: () => [], project: () => null },
      rules: null,
      commands: null,
      hooks: { global: [{ file: () => file, content: '{"name":"test"}\n' }], project: [] },
      native: null
    }
  }
}

const ctx = (home) => ({ platform: process.platform, env: {}, home, appData: path.join(home, 'AppData/Roaming'), configHome: path.join(home, '.config') })

test('hooks are opt-in, idempotent and removable', () => {
  const home = makeHome('hooks'), file = path.join(home, 'hook.json'), hooksHost = host(file)
  assert.deepEqual(installHooks(hooksHost, ctx(home), { flags: new Set(), values: new Map() }), [])
  assert.equal(fs.existsSync(file), false)
  const options = { flags: new Set(['hooks']), values: new Map() }
  const first = installHooks(hooksHost, ctx(home), options)
  assert.equal(first[0].action, 'created')
  assert.equal(hooksStatus(hooksHost, ctx(home), options)[0].current, true)
  const second = installHooks(hooksHost, ctx(home), options)
  assert.equal(second[0].action, 'unchanged')
  const removed = removeHooks(first, {})
  assert.equal(removed.removed.length, 1)
  assert.equal(fs.existsSync(file), false)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test packages/modcrafting-cli/test/hooks.test.mjs`

Expected: FAIL，`hooks.mjs` 不存在。

- [ ] **Step 3: 实现钩子写入器**

创建 `packages/modcrafting-cli/lib/hooks.mjs`：

```js
/** Optional host hooks. Only install when the user explicitly passes --hooks. */
import fs from 'node:fs'
import path from 'node:path'
import { capabilitiesOf } from './host-capabilities.mjs'
import { atomicWrite, backupFile, ensureDir, exists, readText, removeIfEmpty, sha256 } from './fsx.mjs'
import { backupsDir } from './paths.mjs'

function entries(host, options) {
  const capability = capabilitiesOf(host).hooks
  if (!capability) return []
  const scope = options.flags.has('project') ? 'project' : 'global'
  return (capability[scope] ?? []).map((entry) => ({ ...entry, scope }))
}

export function installHooks(host, ctx, options) {
  if (!options.flags.has('hooks')) return []
  const dryRun = options.flags.has('dry-run')
  const records = []
  for (const entry of entries(host, options)) {
    const file = typeof entry.file === 'function' ? entry.file(ctx) : entry.file
    const parent = path.dirname(file)
    if (!exists(parent) && entry.createParents !== true && entry.scope === 'global') {
      records.push({ file, scope: entry.scope, action: 'skipped', reason: `目录不存在：${parent}` })
      continue
    }
    const text = entry.content
    const existing = readText(file)
    const action = !existing.exists ? 'created' : existing.text === text ? 'unchanged' : 'updated'
    const record = { file, scope: entry.scope, sha256: sha256(Buffer.from(text)), action }
    if (dryRun) {
      records.push({ ...record, preview: text })
      continue
    }
    if (action === 'unchanged') {
      records.push(record)
      continue
    }
    ensureDir(parent)
    if (existing.exists) backupFile(file, path.join(backupsDir(), host.id))
    atomicWrite(file, text)
    records.push(record)
  }
  return records
}

export function removeHooks(records, { dryRun = false } = {}) {
  const removed = []
  const kept = []
  for (const record of records ?? []) {
    if (!record?.file || !exists(record.file)) continue
    if (record.sha256 && sha256(fs.readFileSync(record.file)) !== record.sha256) {
      kept.push({ ...record, reason: '文件已被修改，保留不删' })
      continue
    }
    if (!dryRun) {
      fs.rmSync(record.file, { force: true })
      removeIfEmpty(path.dirname(record.file))
    }
    removed.push(record)
  }
  return { removed, kept }
}

export function hooksStatus(host, ctx, options) {
  const capability = capabilitiesOf(host).hooks
  if (!capability) return []
  const scope = options.flags.has('project') ? 'project' : 'global'
  return (capability[scope] ?? []).map((entry) => {
    const file = typeof entry.file === 'function' ? entry.file(ctx) : entry.file
    const installed = exists(file)
    return { file, scope, installed, current: installed && sha256(fs.readFileSync(file)) === sha256(Buffer.from(entry.content)) }
  })
}
```

- [ ] **Step 4: 添加 Kiro 宿主条目**

在 `hosts.mjs` 顶部 helper 区域加入：

```js
import { inside } from './paths.mjs'

/** Kiro ignores relative paths, filesystem roots, the home directory and its ancestors. */
const kiroHome = (ctx) => {
  const fallback = path.join(ctx.home, '.kiro')
  const configured = ctx.env?.KIRO_HOME
  if (!configured || !path.isAbsolute(configured)) return fallback
  const resolved = path.resolve(configured)
  if (path.parse(resolved).root === resolved) return fallback
  if (inside(resolved, ctx.home)) return fallback
  return resolved
}
```

在 `hosts.mjs` 的 `gemini` 条目后插入：

```js
  {
    id: 'kiro',
    aliases: [],
    label: 'Kiro',
    docsUrl: 'https://kiro.dev/docs',
    status: 'documented',
    restartHint: '重启 Kiro 会话',
    detect: { env: ['KIRO_HOME', 'KIRO_SESSION'], paths: (ctx) => [kiroHome(ctx)] },
    quirks: [
      '钩子默认不装；--hooks 写入全局 SessionStart 提醒（IDE 与 CLI V3 会话启动时触发，CLI 未实测）',
      'MCP、skills 与 steering 只写入 KIRO_HOME（默认 ~/.kiro）下已存在的 settings、skills 与 steering 目录；全新安装请先启动一次 Kiro'
    ],
    capabilities: {
      mcp: {
        kind: 'json',
        entryShape: 'mcpServers',
        paths: (ctx) => [path.join(kiroHome(ctx), 'settings', 'mcp.json')],
        rootKey: ['mcpServers'],
        createParents: false,
        entry: (ctx) => stdioEntry(ctx)
      },
      skills: { global: (ctx) => [path.join(kiroHome(ctx), 'skills')], project: () => '.kiro/skills' },
      rules: {
        global: [{ file: (ctx) => path.join(kiroHome(ctx), 'steering', 'modcrafting.md'), block: false }],
        project: [{ file: () => '.kiro/steering/modcrafting.md', block: false }]
      },
      commands: null,
      hooks: {
        global: [{
          file: (ctx) => path.join(kiroHome(ctx), 'hooks', 'modcrafting-session.json'),
          createParents: true,
          content: `${JSON.stringify({
            version: 'v1',
            hooks: [{
              name: 'modcrafting-session',
              trigger: 'SessionStart',
              action: {
                type: 'agent',
                prompt: '在调用 ModCrafting 工具前，先创建或恢复 modcrafting_session，并确认 sessionId。'
              },
              enabled: true,
              description: 'Remind the agent to create or resume a ModCrafting session.'
            }]
          }, null, 2)}\n`
        }],
        project: []
      },
      native: { kind: 'kiro-power', template: 'plugins/modcrafting-agent-packs/kiro' }
    }
  },
```

- [ ] **Step 5: 接线 hooks**

在 `commands.mjs` 顶部加入：

```js
import { installHooks, removeHooks, hooksStatus } from './hooks.mjs'
```

在 `install` 的 `commands` 后加入：

```js
    const hooks = installHooks(host, ctx, options)
    entry.hooks = hooks
```

在 `recordHost` 中加入：

```js
        hooks: hooks.filter((item) => item.action !== 'skipped'),
```

在 `uninstall` 中，把 `commands` 前加入：

```js
    const hooks = removeHooks(state.installs[host.id]?.hooks, { dryRun })
```

并把 `results.push` 扩为：

```js
    results.push({ host: host.id, label: host.label, config, skills, rules, commands, hooks })
```

在 `doctor` 中加入：

```js
    let hooks = []
    try { hooks = hooksStatus(host, ctx, options) } catch { hooks = [] }
```

并加入 `report.push`：

```js
      hooks: hooks.map(({ file, installed, current }) => ({ file, installed, current })),
```

在 `args.mjs` 的 `BOOLEAN` 集合加入 `'hooks'`，并在 `HELP` 的「写入控制」中加入：

```
  --hooks                  安装宿主可选钩子（当前仅 Kiro 全局，默认关闭）
```

- [ ] **Step 6: 扩展 Kiro 测试**

在 `hosts-new.test.mjs` 追加：

```js
test('kiro installs steering and optional hook', () => {
  const home = makeHome('kiro')
  fs.mkdirSync(path.join(home, '.kiro', 'settings'), { recursive: true })
  fs.mkdirSync(path.join(home, '.kiro', 'steering'), { recursive: true })
  const first = run(['install', '--host', 'kiro', '--bundle-dir', bundle, '--json'], { home })
  assert.equal(first.status, 0, first.stderr)
  assert.equal(fs.existsSync(path.join(home, '.kiro', 'steering', 'modcrafting.md')), true)
  assert.equal(fs.existsSync(path.join(home, '.kiro', 'hooks', 'modcrafting-session.json')), false)
  const hooked = run(['install', '--host', 'kiro', '--bundle-dir', bundle, '--hooks', '--json'], { home })
  assert.equal(hooked.status, 0, hooked.stderr)
  assert.equal(fs.existsSync(path.join(home, '.kiro', 'hooks', 'modcrafting-session.json')), true)
  const removed = run(['uninstall', '--host', 'kiro', '--json'], { home })
  assert.equal(removed.status, 0, removed.stderr)
  assert.equal(fs.existsSync(path.join(home, '.kiro', 'hooks', 'modcrafting-session.json')), false)
})
```

- [ ] **Step 7: 运行测试**

Run: `node --test packages/modcrafting-cli/test/hooks.test.mjs packages/modcrafting-cli/test/hosts-new.test.mjs`

Expected: PASS。

Run: `pnpm run cli:test`

Expected: 全部通过。

- [ ] **Step 8: 重新生成宿主矩阵**

Run: `pnpm run hosts:matrix`

Expected: README 与 `docs/hosts.md` 纳入 Kiro。

- [ ] **Step 9: 提交**

```bash
git add packages/modcrafting-cli/lib/hooks.mjs packages/modcrafting-cli/lib/hosts.mjs packages/modcrafting-cli/lib/commands.mjs packages/modcrafting-cli/lib/args.mjs packages/modcrafting-cli/test/helpers.mjs packages/modcrafting-cli/test/hooks.test.mjs packages/modcrafting-cli/test/hosts-new.test.mjs README.md docs/hosts.md
git commit -m "feat(cli): add Kiro host and opt-in hooks"
```

---

## Task 8: Agent Packs 生成器与 Gemini/Kiro 模板

**Files:**
- Create: `scripts/hosts/pack-registry.mjs`
- Create: `scripts/hosts/stage-agent-packs.mjs`
- Create: `scripts/hosts/validate-agent-packs.mjs`
- Create: `scripts/hosts/agent-packs.test.mjs`
- Create: `plugins/modcrafting-agent-packs/gemini-cli/gemini-extension.json`
- Create: `plugins/modcrafting-agent-packs/gemini-cli/GEMINI.md`
- Create: `plugins/modcrafting-agent-packs/kiro/POWER.md`
- Create: `plugins/modcrafting-agent-packs/kiro/mcp.json`
- Create: `plugins/modcrafting-agent-packs/kiro/steering/modcrafting.md`
- Modify: `package.json`
- Modify: `.github/workflows/plugin.yml`

- [ ] **Step 1: 写失败测试**

创建 `scripts/hosts/agent-packs.test.mjs`：

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { stageAgentPacks } from './stage-agent-packs.mjs'
import { validateAgentPacks } from './validate-agent-packs.mjs'

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mc-packs-'))
  const source = path.join(root, 'plugin')
  const files = {
    '.codex-plugin/plugin.json': JSON.stringify({ name: 'modcrafting-fabric', version: '0.2.2' }),
    'dist/mcp-server.js': '// bundle\n',
    'LICENSE': 'license\n',
    'THIRD_PARTY_NOTICES.txt': 'notices\n',
    'assets/modcrafting.png': 'png\n',
    'skills/modcrafting-start/SKILL.md': '---\nname: modcrafting-start\ndescription: test\n---\n',
    'skills/fabric-mod-development/SKILL.md': '---\nname: fabric-mod-development\ndescription: test\n---\n',
    'skills/fabric-game-validation/SKILL.md': '---\nname: fabric-game-validation\ndescription: test\n---\n'
  }
  for (const [relative, text] of Object.entries(files)) {
    const file = path.join(source, relative)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, text)
  }
  return { root, source, output: path.join(root, 'packs') }
}

test('stages and validates Gemini and Kiro packs', async () => {
  const f = await fixture()
  const result = await stageAgentPacks({ source: f.source, output: f.output })
  assert.equal(result.packs.length, 2)
  assert.equal(existsSync(path.join(f.output, 'gemini-cli', 'gemini-extension.json')), true)
  assert.equal(existsSync(path.join(f.output, 'kiro', 'POWER.md')), true)
  const pack = JSON.parse(await readFile(path.join(f.output, 'gemini-cli', 'pack.json'), 'utf8'))
  assert.equal(pack.version, '0.2.2')
  assert.equal(pack.host, 'gemini')
  validateAgentPacks(f.output)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test scripts/hosts/agent-packs.test.mjs`

Expected: FAIL，`stage-agent-packs.mjs` 不存在。

- [ ] **Step 3: 创建模板**

`plugins/modcrafting-agent-packs/gemini-cli/gemini-extension.json`：

```json
{
  "name": "modcrafting-fabric",
  "version": "{{VERSION}}",
  "mcpServers": {
    "modcrafting-fabric": {
      "command": "node",
      "args": ["${extensionPath}/dist/mcp-server.js"],
      "env": { "MODCRAFTING_DATA": "${extensionPath}/.data" }
    }
  },
  "contextFileName": "GEMINI.md"
}
```

`plugins/modcrafting-agent-packs/gemini-cli/GEMINI.md`：

```markdown
# ModCrafting Fabric

当用户要求制作、修改、构建或验证 Minecraft Fabric 1.21.4 模组时：

- 先读取 ModCrafting 的 `modcrafting-start` 技能，按其中的沟通与 session 约定执行。
- MCP 工具由 `modcrafting-fabric` 服务提供；构建、游戏准备与测试以真实工具结果为准。
- 不把截图、桥接成功或构建成功当作玩法验收；报告需区分通过、失败与暂时无法验证。
- 详细技能：`fabric-mod-development`、`fabric-game-validation`。
```

`plugins/modcrafting-agent-packs/kiro/POWER.md`：

```markdown
---
name: modcrafting-fabric
displayName: ModCrafting Fabric
description: Develop and deterministically validate Minecraft Fabric 1.21.4 mods.
keywords: [minecraft, fabric, modding, gradle, testing]
---

# ModCrafting Fabric

使用随包 MCP 服务完成工程检查、构建、游戏准备与测试。任务开始时先创建或恢复 `modcrafting_session`。
```

`plugins/modcrafting-agent-packs/kiro/mcp.json`：

```json
{
  "mcpServers": {
    "modcrafting-fabric": {
      "command": "node",
      "args": ["${powerPath}/dist/mcp-server.js"],
      "env": { "MODCRAFTING_DATA": "${powerPath}/.data" }
    }
  }
}
```

`plugins/modcrafting-agent-packs/kiro/steering/modcrafting.md`：

```markdown
# ModCrafting Fabric

当用户要求制作、修改、构建或验证 Minecraft Fabric 1.21.4 模组时，先读取 `modcrafting-start` 技能，再调用 MCP 工具。构建与测试以真实结果为准，不把截图或桥接成功当作玩法验收。
```

- [ ] **Step 4: 创建注册表**

创建 `scripts/hosts/pack-registry.mjs`：

```js
export const PACKS = [
  {
    host: 'gemini',
    id: 'gemini-cli',
    kind: 'installable',
    template: 'plugins/modcrafting-agent-packs/gemini-cli',
    required: ['gemini-extension.json', 'GEMINI.md'],
    install: 'gemini extensions install <this directory>',
    commands: { format: 'toml', directory: 'commands' }
  },
  {
    host: 'kiro',
    id: 'kiro',
    kind: 'installable',
    template: 'plugins/modcrafting-agent-packs/kiro',
    required: ['POWER.md', 'mcp.json', 'steering/modcrafting.md'],
    install: 'Kiro > Powers > Add Power from Local Path',
    commands: null
  }
]

export const PACK_BY_HOST = new Map(PACKS.map((pack) => [pack.host, pack]))
```

- [ ] **Step 5: 实现生成器**

创建 `scripts/hosts/stage-agent-packs.mjs`：

```js
#!/usr/bin/env node
/** Build host-native/starter packs from the verified bundle plus hand-written templates. */
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { PACKS } from './pack-registry.mjs'
import { COMMAND_TEMPLATES, renderCommand } from '../../packages/modcrafting-cli/lib/host-commands.mjs'
import { RULES_BODY } from '../../packages/modcrafting-cli/lib/rules.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

function starterReadme(pack, version) {
  return `# ModCrafting Fabric — ${pack.id}

这是一个 starter pack，不是可一键安装的宿主扩展。

1. 运行 \`npx -y github:newstarbar/ModCrafting#release install --host ${pack.host}\` 写入 MCP 配置。
2. 或把 \`mcp-snippet.json\` 中的 \`MODCRAFTING_DATA\` 替换为绝对路径后粘贴到宿主设置。
3. 把 \`${pack.rules}\` 复制到宿主规则目录（项目级或全局）。
${pack.commands ? `4. 把 \`${pack.commands.directory}/\` 中的命令复制到宿主的命令/工作流目录。\n` : ''}
版本：${version}
`
}

async function copyShared(source, target) {
  for (const relative of ['dist', 'skills', 'assets', 'LICENSE', 'THIRD_PARTY_NOTICES.txt']) {
    const from = path.join(source, relative)
    if (!existsSync(from)) throw new Error(`pack source missing: ${relative}`)
    await cp(from, path.join(target, relative), { recursive: true })
  }
}

async function renderTemplates(directory, version) {
  for (const name of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, name.name)
    if (name.isDirectory()) await renderTemplates(file, version)
    else if (name.isFile() && /\.(json|md|toml|yaml|yml|txt)$/.test(name.name)) {
      const text = await readFile(file, 'utf8')
      if (text.includes('{{VERSION}}')) await writeFile(file, text.replaceAll('{{VERSION}}', version))
    }
  }
}

async function walk(directory, prefix = '') {
  const files = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name), relative = `${prefix}${entry.name}`
    if (entry.isDirectory()) files.push(...await walk(file, `${relative}/`))
    else if (entry.isFile()) files.push(relative)
  }
  return files.sort()
}

export async function stageAgentPacks({ source = path.join(root, 'temp/plugin-artifacts/modcrafting-fabric'), output = path.join(root, 'temp/agent-packs'), hosts } = {}) {
  if (!existsSync(path.join(source, 'dist/mcp-server.js'))) throw new Error('AGENT_PACKS_MISSING_PLUGIN: run pnpm run plugin:build && pnpm run plugin:stage first')
  const manifest = JSON.parse(await readFile(path.join(source, '.codex-plugin/plugin.json'), 'utf8'))
  await rm(output, { recursive: true, force: true })
  const packs = []
  for (const pack of PACKS) {
    if (hosts && !hosts.includes(pack.host)) continue
    const directory = path.join(output, pack.id)
    await mkdir(directory, { recursive: true })
    await copyShared(source, directory)
    if (pack.template) {
      await cp(path.join(root, pack.template), directory, { recursive: true })
    } else {
      await mkdir(path.dirname(path.join(directory, pack.rules)), { recursive: true })
      await writeFile(path.join(directory, pack.rules), `${RULES_BODY}\n`)
      await writeFile(path.join(directory, 'mcp-snippet.json'), `${JSON.stringify({
        mcpServers: {
          'modcrafting-fabric': {
            command: 'npx',
            args: ['-y', `modcrafting-mcp@${manifest.version}`],
            env: { MODCRAFTING_DATA: '<absolute path to a writable data directory>' }
          }
        }
      }, null, 2)}\n`)
      await writeFile(path.join(directory, 'README.md'), starterReadme(pack, manifest.version))
    }
    if (pack.commands) {
      await mkdir(path.join(directory, pack.commands.directory), { recursive: true })
      for (const template of COMMAND_TEMPLATES) {
        await writeFile(path.join(directory, pack.commands.directory, `${template.name}.${pack.commands.format === 'toml' ? 'toml' : 'md'}`), renderCommand(template, pack.commands.format))
      }
    }
    await renderTemplates(directory, manifest.version)
    const files = {}
    for (const relative of await walk(directory)) files[relative] = sha256(await readFile(path.join(directory, relative)))
    await writeFile(path.join(directory, 'pack.json'), `${JSON.stringify({
      packVersion: 1,
      host: pack.host,
      hostLabel: pack.id,
      kind: pack.kind,
      version: manifest.version,
      status: 'documented',
      install: pack.install ?? `运行 npx -y github:newstarbar/ModCrafting#release install --host ${pack.host}，或按 README 复制`,
      files
    }, null, 2)}\n`)
    packs.push({ host: pack.host, directory, files: Object.keys(files).length + 1 })
  }
  return { directory: output, packs }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { source: { type: 'string' }, output: { type: 'string' }, host: { type: 'string' }, help: { type: 'boolean' } } })
  if (values.help) console.log('Usage: agent-packs:stage [--source DIR] [--output DIR] [--host id]')
  else console.log(JSON.stringify({ ok: true, ...await stageAgentPacks({ source: values.source ? path.resolve(values.source) : undefined, output: values.output ? path.resolve(values.output) : undefined, hosts: values.host ? values.host.split(',') : undefined }) }))
}
```

- [ ] **Step 6: 实现校验器**

创建 `scripts/hosts/validate-agent-packs.mjs`：

```js
#!/usr/bin/env node
/** Structural validation for staged Agent Packs. No host login is performed. */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PACKS } from './pack-registry.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const PERSONAL_PATH = /(?:^|[^A-Za-z])[A-Za-z]:[\\/]|\/home\/[^/]+\//
const ALLOWED_TOKENS = ['${extensionPath}', '${powerPath}', '${CODEBUDDY_PLUGIN_ROOT}', '<absolute path to a writable data directory>']
const TEXT = /\.(json|md|toml|yaml|yml|txt)$/

function walk(directory, prefix = '') {
  const files = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name), relative = `${prefix}${entry.name}`
    if (entry.isDirectory()) files.push(...walk(file, `${relative}/`))
    else if (entry.isFile()) files.push(relative)
  }
  return files.sort()
}

function scanText(target, relative, problems) {
  if (!TEXT.test(relative)) return
  const text = readFileSync(path.join(target, relative), 'utf8')
  if (text.includes('{{')) problems.push(`${relative}: unresolved template token`)
  if (!PERSONAL_PATH.test(text)) return
  const stripped = ALLOWED_TOKENS.reduce((value, token) => value.split(token).join(''), text)
  if (PERSONAL_PATH.test(stripped)) problems.push(`${relative}: contains a personal absolute path`)
}

export function validateAgentPacks(directory) {
  const problems = []
  for (const pack of PACKS) {
    const target = path.join(directory, pack.id)
    if (!existsSync(target)) {
      problems.push(`${pack.id}: missing directory`)
      continue
    }
    for (const relative of pack.required) if (!existsSync(path.join(target, relative))) problems.push(`${pack.id}: missing ${relative}`)
    const manifestFile = path.join(target, 'pack.json')
    if (!existsSync(manifestFile)) {
      problems.push(`${pack.id}: missing pack.json`)
      continue
    }
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'))
    if (manifest.host !== pack.host || !manifest.version || !manifest.install || !manifest.files) problems.push(`${pack.id}: invalid pack.json`)
    for (const [relative, expected] of Object.entries(manifest.files)) {
      const file = path.join(target, relative)
      if (!existsSync(file)) problems.push(`${pack.id}: missing hashed file ${relative}`)
      else if (sha256(readFileSync(file)) !== expected) problems.push(`${pack.id}: hash mismatch ${relative}`)
    }
    for (const relative of walk(target)) scanText(target, relative, problems)
  }
  if (problems.length) throw new Error(`Agent Packs validation failed:\n- ${problems.join('\n- ')}`)
  return true
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const directory = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'temp/agent-packs')
  validateAgentPacks(directory)
  console.log(`Agent Packs validation passed: ${directory}`)
}
```

- [ ] **Step 7: 加 npm 脚本和 CI**

`package.json` 增加：

```json
"agent-packs:stage": "node scripts/hosts/stage-agent-packs.mjs",
"agent-packs:validate": "node scripts/hosts/validate-agent-packs.mjs",
"agent-packs:test": "node --test scripts/hosts/agent-packs.test.mjs",
```

并把 `hosts:test` 改为 `node --test scripts/hosts/matrix.test.mjs scripts/hosts/agent-packs.test.mjs`。

`.github/workflows/plugin.yml` 在 `workbuddy:smoke` 后加入：

```yaml
      - name: Stage Agent Packs
        run: pnpm run agent-packs:stage
      - name: Validate Agent Packs
        run: pnpm run agent-packs:validate
      - name: Test Agent Pack generation
        run: pnpm run agent-packs:test
```

- [ ] **Step 8: 运行测试**

Run: `pnpm run agent-packs:test`

Expected: 1 个测试通过。

Run: `pnpm run plugin:stage && pnpm run agent-packs:stage && pnpm run agent-packs:validate`

Expected: 生成 `temp/agent-packs/gemini-cli` 与 `temp/agent-packs/kiro`，校验通过。

- [ ] **Step 9: 提交**

```bash
git add scripts/hosts/pack-registry.mjs scripts/hosts/stage-agent-packs.mjs scripts/hosts/validate-agent-packs.mjs scripts/hosts/agent-packs.test.mjs plugins/modcrafting-agent-packs package.json .github/workflows/plugin.yml
git commit -m "feat(hosts): stage and validate Gemini and Kiro agent packs"
```

---

## Task 9: 剩余 CLI 宿主（Qwen、Amazon Q、Goose、Crush）

**Files:**
- Modify: `packages/modcrafting-cli/lib/hosts.mjs`
- Create: `packages/modcrafting-cli/lib/goose-yaml.mjs`
- Create: `packages/modcrafting-cli/test/goose-yaml.test.mjs`
- Modify: `packages/modcrafting-cli/lib/configs.mjs`
- Modify: `packages/modcrafting-cli/test/hosts.test.mjs`
- Modify: `packages/modcrafting-cli/test/hosts-new.test.mjs`
- Create: `plugins/modcrafting-agent-packs/qwen-code/qwen-extension.json`
- Create: `plugins/modcrafting-agent-packs/qwen-code/QWEN.md`
- Modify: `scripts/hosts/pack-registry.mjs`
- Modify: `scripts/hosts/agent-packs.test.mjs`

- [ ] **Step 1: 写 Goose YAML 失败测试**

创建 `packages/modcrafting-cli/test/goose-yaml.test.mjs`：

```js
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test packages/modcrafting-cli/test/goose-yaml.test.mjs`

Expected: FAIL，`goose-yaml.mjs` 不存在。

- [ ] **Step 3: 实现 Goose YAML 补丁**

创建 `packages/modcrafting-cli/lib/goose-yaml.mjs`：

```js
/** Minimal Goose config.yaml patcher. Refuses anything it cannot safely locate. */
import { CliError, EXIT } from './args.mjs'

const HEADER = '  modcrafting-fabric:'

function block(values) {
  return [
    HEADER,
    '    type: stdio',
    `    cmd: ${JSON.stringify(values.node)}`,
    `    args: [${JSON.stringify(values.script)}]`,
    '    envs:',
    `      MODCRAFTING_DATA: ${JSON.stringify(values.dataDir)}`,
    '    enabled: true'
  ].join('\n')
}

export function renderGooseExtension(values) {
  return `extensions:\n${block(values)}`
}

function unsafe(text) {
  return /extensions:\s*[\[{]/.test(text) || /extensions:\s*&/.test(text) || /\t/.test(text)
}

export function gooseHasExtension(text) {
  return text.replace(/\r\n/g, '\n').includes(HEADER)
}

export function upsertGooseExtension(text, values) {
  const normalized = text.replace(/\r\n/g, '\n')
  if (unsafe(normalized)) throw new CliError('Goose config.yaml 使用了 flow 写法、锚点或制表符，安装器不会冒险改写；请用 --print-snippet 手工添加。', { code: 'CONFIG_CONFLICT', exitCode: EXIT.CONFIG })
  const lines = normalized.split('\n')
  const start = lines.findIndex((line) => /^extensions:\s*(#.*)?$/.test(line))
  if (start === -1 && lines.some((line) => /^extensions:/.test(line))) {
    throw new CliError('Goose config.yaml 的 extensions 行带内联内容，安装器不会改写；请用 --print-snippet 手工添加。', { code: 'CONFIG_CONFLICT', exitCode: EXIT.CONFIG })
  }
  if (start === -1) {
    const body = normalized.trimEnd()
    return `${body}${body ? '\n\n' : ''}extensions:\n${block(values)}\n`
  }
  let end = lines.length
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^[^\s#]/.test(lines[index])) { end = index; break }
  }
  const existing = lines.findIndex((line, index) => index > start && index < end && line === HEADER)
  if (existing !== -1) {
    let stop = existing + 1
    while (stop < end && /^ {4}/.test(lines[stop])) stop += 1
    lines.splice(existing, stop - existing, ...block(values).split('\n'))
    return `${lines.join('\n').replace(/\n+$/, '')}\n`
  }
  lines.splice(end, 0, ...block(values).split('\n'))
  return `${lines.join('\n').replace(/\n+$/, '')}\n`
}

export function removeGooseExtension(text) {
  const normalized = text.replace(/\r\n/g, '\n')
  const lines = normalized.split('\n')
  const start = lines.findIndex((line) => line === 'extensions:')
  if (start === -1) return text
  let end = lines.length
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^[^\s#]/.test(lines[index])) { end = index; break }
  }
  const existing = lines.findIndex((line, index) => index > start && index < end && line === HEADER)
  if (existing === -1) return text
  let stop = existing + 1
  while (stop < end && /^ {4}/.test(lines[stop])) stop += 1
  lines.splice(existing, stop - existing)
  return `${lines.join('\n').replace(/\n+$/, '')}\n`
}
```

- [ ] **Step 4: 接线 Goose YAML**

在 `configs.mjs` 顶部加入：

```js
import { gooseHasExtension, removeGooseExtension, renderGooseExtension, upsertGooseExtension } from './goose-yaml.mjs'
```

在 `snippet` 的 TOML 分支后加入：

```js
  if (config.kind === 'yaml') return renderGooseExtension({ node: ctx.node, script: ctx.script, dataDir: ctx.dataDir })
```

在 `applyMcp` 的 TOML 分支后加入：

```js
  if (config.kind === 'yaml') {
    const document = exists(file) ? readText(file) : { exists: false, text: '' }
    const next = upsertGooseExtension(document.text, { node: ctx.node, script: ctx.script, dataDir: ctx.dataDir })
    if (document.exists && next === document.text) return { host: host.id, file, action: 'unchanged', entry }
    if (dryRun) return { host: host.id, file, action: document.exists ? 'update' : 'create', entry, preview: next }
    const backup = document.exists ? backupFile(file, path.join(backupsDir(), host.id)) : undefined
    atomicWrite(file, next)
    return { host: host.id, file, action: document.exists ? 'updated' : 'created', backup, entry }
  }
```

在 `removeMcp` 的 TOML 分支后加入：

```js
  if (config.kind === 'yaml') {
    if (!exists(file)) return { host: host.id, file, action: 'absent' }
    const document = readText(file)
    const next = removeGooseExtension(document.text)
    if (next === document.text) return { host: host.id, file, action: 'absent' }
    if (dryRun) return { host: host.id, file, action: 'remove' }
    const backup = backupFile(file, path.join(backupsDir(), host.id))
    atomicWrite(file, next)
    return { host: host.id, file, action: 'removed', backup }
  }
```

在 `readEntry` 的 TOML 分支后加入：

```js
  if (configOf(host).kind === 'yaml') return { file, block: readText(file).text }
```

在 `configStatus` 中加入：

```js
    if (config.kind === 'yaml') return { file, exists: true, readable: true, hasEntry: gooseHasExtension(readText(file).text) }
```

- [ ] **Step 5: 添加四个宿主条目**

在 `hosts.mjs` 的 `kiro` 条目后插入：

```js
  {
    id: 'qwen',
    aliases: ['qwen-code'],
    label: 'Qwen Code',
    docsUrl: 'https://github.com/QwenLM/qwen-code',
    status: 'documented',
    restartHint: '重启 Qwen Code 会话',
    detect: { env: ['QWEN_HOME', 'QWEN_CODE'], paths: (ctx) => [path.join(ctx.home, '.qwen')] },
    quirks: ['扩展包走 Agent-Packs；父目录不存在时不写配置'],
    capabilities: {
      mcp: {
        kind: 'json',
        entryShape: 'mcpServers',
        paths: (ctx) => [path.join(ctx.home, '.qwen', 'settings.json')],
        rootKey: ['mcpServers'],
        createParents: false,
        entry: (ctx) => stdioEntry(ctx)
      },
      skills: { global: (ctx) => [path.join(ctx.home, '.qwen', 'skills')], project: () => '.qwen/skills' },
      rules: {
        global: [{ file: (ctx) => path.join(ctx.home, '.qwen', 'QWEN.md'), block: false }],
        project: [{ file: () => 'QWEN.md', block: false }]
      },
      commands: { global: (ctx) => path.join(ctx.home, '.qwen', 'commands'), project: () => '.qwen/commands', format: 'toml', createParents: false },
      hooks: null,
      native: { kind: 'qwen-extension', template: 'plugins/modcrafting-agent-packs/qwen-code' }
    }
  },
  {
    id: 'amazon-q',
    aliases: ['amazonq', 'q'],
    label: 'Amazon Q Developer CLI',
    docsUrl: 'https://docs.aws.amazon.com/amazonq/latest/qdeveloper-ug/command-line.html',
    status: 'documented',
    restartHint: '重启 q 会话',
    detect: { env: ['AMAZONQ_HOME'], paths: (ctx) => [path.join(ctx.home, '.aws', 'amazonq')] },
    quirks: ['只写已存在的 ~/.aws/amazonq 目录'],
    capabilities: {
      mcp: {
        kind: 'json',
        entryShape: 'mcpServers',
        paths: (ctx) => [path.join(ctx.home, '.aws', 'amazonq', 'mcp.json')],
        rootKey: ['mcpServers'],
        createParents: false,
        entry: (ctx) => stdioEntry(ctx)
      },
      skills: { global: () => [], project: () => null },
      rules: {
        global: [{ file: (ctx) => path.join(ctx.home, '.aws', 'amazonq', 'AGENTS.md'), block: false }],
        project: [{ file: () => 'AGENTS.md', block: true }]
      },
      commands: null,
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
  {
    id: 'goose',
    aliases: [],
    label: 'Goose',
    docsUrl: 'https://block.github.io/goose/docs/getting-started/using-extensions',
    status: 'documented',
    restartHint: '重启 goose 会话',
    detect: { env: ['GOOSE_HOME', 'GOOSE_PROVIDER'], paths: (ctx) => [path.join(ctx.configHome, 'goose')] },
    quirks: ['config.yaml 使用定位式补丁；flow 写法/锚点会拒绝写入'],
    capabilities: {
      mcp: {
        kind: 'yaml',
        entryShape: 'goose.extensions',
        paths: (ctx) => [path.join(ctx.configHome, 'goose', 'config.yaml')],
        rootKey: ['extensions'],
        createParents: false,
        entry: (ctx) => stdioEntry(ctx)
      },
      skills: { global: () => [], project: () => null },
      rules: {
        global: [{ file: (ctx) => path.join(ctx.configHome, 'goose', 'AGENTS.md'), block: false }],
        project: [{ file: () => 'AGENTS.md', block: true }]
      },
      commands: null,
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
  {
    id: 'crush',
    aliases: [],
    label: 'Crush',
    docsUrl: 'https://github.com/charmbracelet/crush',
    status: 'documented',
    restartHint: '重启 crush 会话',
    detect: { env: ['CRUSH_HOME', 'CRUSH_CONFIG'], paths: (ctx) => [path.join(ctx.configHome, 'crush')] },
    quirks: ['MCP 条目写在 mcp 键下'],
    capabilities: {
      mcp: {
        kind: 'json',
        entryShape: 'crush.mcp',
        paths: (ctx) => [path.join(ctx.configHome, 'crush', 'crush.json')],
        rootKey: ['mcp'],
        createParents: false,
        entry: (ctx) => stdioEntry(ctx, { type: 'stdio' })
      },
      skills: { global: () => [], project: () => null },
      rules: {
        global: [{ file: (ctx) => path.join(ctx.configHome, 'crush', 'CRUSH.md'), block: false }],
        project: [{ file: () => 'CRUSH.md', block: true }]
      },
      commands: null,
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
```

- [ ] **Step 6: 更新测试准备逻辑**

修改 `packages/modcrafting-cli/test/hosts.test.mjs` 的 `configFileFor` 和 `prepare`，改用能力视图：

```js
import { capabilitiesOf } from '../lib/host-capabilities.mjs'

function configFileFor(home, host) {
  const ctx = {
    platform: process.platform,
    env: {},
    home,
    appData: path.join(home, 'AppData', 'Roaming'),
    configHome: path.join(home, '.config')
  }
  const candidates = capabilitiesOf(host).mcp.paths(ctx)
  return candidates[0]
}

function prepare(home, host) {
  const mcp = capabilitiesOf(host).mcp
  if (mcp.createParents || typeof mcp.paths !== 'function') return
  const file = configFileFor(home, host)
  if (file) fs.mkdirSync(path.dirname(file), { recursive: true })
}
```

- [ ] **Step 7: 添加 Qwen 扩展模板与注册表**

创建 `plugins/modcrafting-agent-packs/qwen-code/qwen-extension.json`：

```json
{
  "name": "modcrafting-fabric",
  "version": "{{VERSION}}",
  "mcpServers": {
    "modcrafting-fabric": {
      "command": "node",
      "args": ["${extensionPath}/dist/mcp-server.js"],
      "env": { "MODCRAFTING_DATA": "${extensionPath}/.data" }
    }
  },
  "contextFileName": "QWEN.md"
}
```

创建 `plugins/modcrafting-agent-packs/qwen-code/QWEN.md`，内容与 `GEMINI.md` 相同（把标题改为 `# ModCrafting Fabric for Qwen Code`）。

在 `scripts/hosts/pack-registry.mjs` 的 `PACKS` 中追加：

```js
  {
    host: 'qwen',
    id: 'qwen-code',
    kind: 'installable',
    template: 'plugins/modcrafting-agent-packs/qwen-code',
    required: ['qwen-extension.json', 'QWEN.md'],
    install: 'qwen extensions install <this directory>',
    commands: { format: 'toml', directory: 'commands' }
  },
```

并在 `agent-packs.test.mjs` 把 `assert.equal(result.packs.length, 2)` 改为 `3`，并加入：

```js
  assert.equal(existsSync(path.join(f.output, 'qwen-code', 'qwen-extension.json')), true)
```

- [ ] **Step 8: 追加 CLI 宿主测试**

在 `hosts-new.test.mjs` 追加：

```js
test('qwen installs commands, goose uses YAML, amazon-q and crush write JSON', () => {
  const qwenHome = makeHome('qwen')
  fs.mkdirSync(path.join(qwenHome, '.qwen'), { recursive: true })
  const qwen = run(['install', '--host', 'qwen', '--bundle-dir', bundle, '--json'], { home: qwenHome })
  assert.equal(qwen.status, 0, qwen.stderr)
  assert.equal(fs.existsSync(path.join(qwenHome, '.qwen', 'commands', 'mc-test.toml')), true)

  const gooseHome = makeHome('goose')
  fs.mkdirSync(path.join(gooseHome, '.config', 'goose'), { recursive: true })
  const goose = run(['install', '--host', 'goose', '--bundle-dir', bundle, '--json'], { home: gooseHome })
  assert.equal(goose.status, 0, goose.stderr)
  assert.match(fs.readFileSync(path.join(gooseHome, '.config', 'goose', 'config.yaml'), 'utf8'), /modcrafting-fabric/)

  const qHome = makeHome('amazon-q')
  fs.mkdirSync(path.join(qHome, '.aws', 'amazonq'), { recursive: true })
  const q = run(['install', '--host', 'amazon-q', '--bundle-dir', bundle, '--json'], { home: qHome })
  assert.equal(q.status, 0, q.stderr)
  assert.ok(JSON.parse(fs.readFileSync(path.join(qHome, '.aws', 'amazonq', 'mcp.json'), 'utf8')).mcpServers['modcrafting-fabric'])

  const crushHome = makeHome('crush')
  fs.mkdirSync(path.join(crushHome, '.config', 'crush'), { recursive: true })
  const crush = run(['install', '--host', 'crush', '--bundle-dir', bundle, '--json'], { home: crushHome })
  assert.equal(crush.status, 0, crush.stderr)
  assert.ok(JSON.parse(fs.readFileSync(path.join(crushHome, '.config', 'crush', 'crush.json'), 'utf8')).mcp['modcrafting-fabric'])
})
```

- [ ] **Step 9: 运行测试**

Run: `node --test packages/modcrafting-cli/test/goose-yaml.test.mjs packages/modcrafting-cli/test/hosts-new.test.mjs`

Expected: PASS。

Run: `pnpm run cli:test`

Expected: 全部通过。

- [ ] **Step 10: 重新生成宿主矩阵**

Run: `pnpm run hosts:matrix`

Expected: README 与 `docs/hosts.md` 纳入 Qwen、Amazon Q、Goose、Crush。

- [ ] **Step 11: 提交**

```bash
git add packages/modcrafting-cli/lib/hosts.mjs packages/modcrafting-cli/lib/goose-yaml.mjs packages/modcrafting-cli/lib/configs.mjs packages/modcrafting-cli/test/goose-yaml.test.mjs packages/modcrafting-cli/test/hosts.test.mjs packages/modcrafting-cli/test/hosts-new.test.mjs plugins/modcrafting-agent-packs/qwen-code scripts/hosts/pack-registry.mjs scripts/hosts/agent-packs.test.mjs README.md docs/hosts.md
git commit -m "feat(cli): add Qwen, Amazon Q, Goose and Crush hosts"
```

---

## Task 10: 剩余 IDE 宿主（Cline、Roo、Junie、Zed、Warp）

**Files:**
- Modify: `packages/modcrafting-cli/lib/hosts.mjs`
- Modify: `packages/modcrafting-cli/lib/commands.mjs`
- Modify: `packages/modcrafting-cli/lib/configs.mjs`
- Modify: `packages/modcrafting-cli/test/hosts-new.test.mjs`
- Modify: `scripts/hosts/pack-registry.mjs`
- Modify: `scripts/hosts/stage-agent-packs.mjs`
- Modify: `scripts/hosts/agent-packs.test.mjs`

- [ ] **Step 1: 写失败测试**

在 `hosts-new.test.mjs` 追加：

```js
test('IDE hosts write rules and commands only into existing directories', () => {
  const clineHome = makeHome('cline')
  const globalStorage = path.join(clineHome, 'AppData', 'Roaming', 'Code', 'User', 'globalStorage', 'saoudrizwan.claude-dev', 'settings')
  fs.mkdirSync(globalStorage, { recursive: true })
  const cline = run(['install', '--host', 'cline', '--bundle-dir', bundle, '--json'], { home: clineHome })
  assert.equal(cline.status, 0, cline.stderr)
  assert.ok(JSON.parse(fs.readFileSync(path.join(globalStorage, 'cline_mcp_settings.json'), 'utf8')).mcpServers['modcrafting-fabric'])

  const rooHome = makeHome('roo')
  const rooStorage = path.join(rooHome, 'AppData', 'Roaming', 'Code', 'User', 'globalStorage', 'rooveterinaryinc.roo-cline', 'settings')
  fs.mkdirSync(rooStorage, { recursive: true })
  const roo = run(['install', '--host', 'roo', '--bundle-dir', bundle, '--json'], { home: rooHome })
  assert.equal(roo.status, 0, roo.stderr)
  assert.ok(JSON.parse(fs.readFileSync(path.join(rooStorage, 'mcp_settings.json'), 'utf8')).mcpServers['modcrafting-fabric'])

  const junieHome = makeHome('junie')
  fs.mkdirSync(path.join(junieHome, '.junie'), { recursive: true })
  const junie = run(['install', '--host', 'junie', '--bundle-dir', bundle, '--json'], { home: junieHome })
  assert.equal(junie.status, 0, junie.stderr)
  assert.equal(fs.existsSync(path.join(junieHome, '.junie', 'guidelines.md')), true)

  const zedHome = makeHome('zed')
  const zedFile = path.join(zedHome, '.config', 'zed', 'settings.json')
  fs.mkdirSync(path.dirname(zedFile), { recursive: true })
  fs.writeFileSync(zedFile, `${JSON.stringify({ theme: 'One Dark' }, null, 2)}\n`)
  const zed = run(['install', '--host', 'zed', '--bundle-dir', bundle, '--json'], { home: zedHome })
  assert.equal(zed.status, 0, zed.stderr)
  const zedData = JSON.parse(fs.readFileSync(zedFile, 'utf8'))
  assert.equal(zedData.theme, 'One Dark')
  assert.deepEqual(zedData.context_servers['modcrafting-fabric'].command.args[0], path.join(bundle, 'dist', 'mcp-server.js'))

  const warpHome = makeHome('warp')
  const warp = run(['install', '--host', 'warp', '--bundle-dir', bundle, '--json'], { home: warpHome })
  assert.equal(warp.status, 0, warp.stderr)
  assert.equal(warp.json.hosts[0].config.action, 'manual')
  assert.match(warp.json.hosts[0].config.preview, /modcrafting-fabric/)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test packages/modcrafting-cli/test/hosts-new.test.mjs`

Expected: FAIL，`未知宿主：cline`。

- [ ] **Step 3: 添加五个宿主条目**

在 `hosts.mjs` 的 `crush` 条目后插入：

```js
  {
    id: 'cline',
    aliases: [],
    label: 'Cline',
    docsUrl: 'https://docs.cline.bot/mcp/configuring-mcp-servers',
    status: 'documented',
    restartHint: '重启 VS Code 或在 Cline 的 MCP 面板重新加载',
    detect: { env: ['CLINE_HOME'], paths: (ctx) => [path.join(ctx.appData, 'Code', 'User', 'globalStorage', 'saoudrizwan.claude-dev')] },
    quirks: ['VS Code / Insiders / VSCodium 的 globalStorage 路径不同，只写已存在的那个'],
    capabilities: {
      mcp: {
        kind: 'json',
        entryShape: 'mcpServers',
        paths: (ctx) => [
          path.join(ctx.appData, 'Code', 'User', 'globalStorage', 'saoudrizwan.claude-dev', 'settings', 'cline_mcp_settings.json'),
          path.join(ctx.appData, 'Code - Insiders', 'User', 'globalStorage', 'saoudrizwan.claude-dev', 'settings', 'cline_mcp_settings.json'),
          path.join(ctx.appData, 'VSCodium', 'User', 'globalStorage', 'saoudrizwan.claude-dev', 'settings', 'cline_mcp_settings.json')
        ],
        rootKey: ['mcpServers'],
        createParents: false,
        entry: (ctx) => stdioEntry(ctx, { type: 'stdio' })
      },
      skills: { global: () => [], project: () => null },
      rules: {
        global: [{ file: (ctx) => path.join(ctx.appData, 'Code', 'User', 'globalStorage', 'saoudrizwan.claude-dev', 'rules', 'modcrafting.md'), block: false }],
        project: [{ file: () => '.clinerules/modcrafting.md', block: false }]
      },
      commands: { global: null, project: () => '.clinerules/workflows', format: 'markdown', createParents: true },
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
  {
    id: 'roo',
    aliases: ['roo-code'],
    label: 'Roo Code',
    docsUrl: 'https://docs.roocode.com/features/mcp/using-mcp-in-roo',
    status: 'documented',
    restartHint: '重启 VS Code 或在 Roo Code 的 MCP 面板重新加载',
    detect: { env: ['ROO_HOME'], paths: (ctx) => [path.join(ctx.appData, 'Code', 'User', 'globalStorage', 'rooveterinaryinc.roo-cline')] },
    quirks: ['项目级 MCP 使用 .roo/mcp.json；安装器写全局 globalStorage'],
    capabilities: {
      mcp: {
        kind: 'json',
        entryShape: 'mcpServers',
        paths: (ctx) => [
          path.join(ctx.appData, 'Code', 'User', 'globalStorage', 'rooveterinaryinc.roo-cline', 'settings', 'mcp_settings.json'),
          path.join(ctx.appData, 'Code - Insiders', 'User', 'globalStorage', 'rooveterinaryinc.roo-cline', 'settings', 'mcp_settings.json'),
          path.join(ctx.appData, 'VSCodium', 'User', 'globalStorage', 'rooveterinaryinc.roo-cline', 'settings', 'mcp_settings.json')
        ],
        rootKey: ['mcpServers'],
        createParents: false,
        entry: (ctx) => stdioEntry(ctx, { type: 'stdio' })
      },
      skills: { global: () => [], project: () => null },
      rules: {
        global: [{ file: (ctx) => path.join(ctx.appData, 'Code', 'User', 'globalStorage', 'rooveterinaryinc.roo-cline', 'rules', 'modcrafting.md'), block: false }],
        project: [{ file: () => '.roo/rules/modcrafting.md', block: false }]
      },
      commands: { global: null, project: () => '.roo/commands', format: 'markdown', createParents: true },
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
  {
    id: 'junie',
    aliases: [],
    label: 'Junie',
    docsUrl: 'https://www.jetbrains.com/help/junie/get-started-junie.html',
    status: 'documented',
    restartHint: '重启 Junie 会话',
    detect: { env: ['JUNIE_HOME'], paths: (ctx) => [path.join(ctx.home, '.junie')] },
    quirks: ['MCP 路径按官方 CLI 文档核对；父目录不存在不写'],
    capabilities: {
      mcp: {
        kind: 'json',
        entryShape: 'mcpServers',
        paths: (ctx) => [path.join(ctx.home, '.junie', 'mcp.json')],
        rootKey: ['mcpServers'],
        createParents: false,
        entry: (ctx) => stdioEntry(ctx)
      },
      skills: { global: () => [], project: () => null },
      rules: {
        global: [{ file: (ctx) => path.join(ctx.home, '.junie', 'guidelines.md'), block: false }],
        project: [{ file: () => '.junie/guidelines.md', block: false }]
      },
      commands: null,
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
  {
    id: 'zed',
    aliases: [],
    label: 'Zed',
    docsUrl: 'https://zed.dev/docs/ai/mcp',
    status: 'documented',
    restartHint: '重启 Zed',
    detect: { env: ['ZED_HOME'], paths: (ctx) => [path.join(ctx.configHome, 'zed')] },
    quirks: ['MCP 使用 context_servers 键，条目形状与 mcpServers 不同'],
    capabilities: {
      mcp: {
        kind: 'json',
        entryShape: 'zed.context_servers',
        paths: (ctx) => [path.join(ctx.configHome, 'zed', 'settings.json')],
        rootKey: ['context_servers'],
        createParents: false,
        entry: (ctx) => ({
          source: 'custom',
          command: { path: ctx.node, args: [ctx.script, ...ctx.flags], env: { MODCRAFTING_DATA: ctx.dataDir } }
        })
      },
      skills: { global: () => [], project: () => null },
      rules: {
        global: [{ file: (ctx) => path.join(ctx.configHome, 'zed', '.rules'), block: false }],
        project: [{ file: () => '.rules', block: false }]
      },
      commands: null,
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
  {
    id: 'warp',
    aliases: [],
    label: 'Warp',
    docsUrl: 'https://docs.warp.dev/knowledge-and-collaboration/mcp',
    status: 'documented',
    restartHint: '在 Warp 的 MCP 设置里粘贴片段并重启',
    detect: { env: ['WARP_HOME'], paths: (ctx) => [path.join(ctx.home, '.warp')] },
    quirks: ['MCP 没有稳定文件路径，只输出片段；rules 写 WARP.md'],
    capabilities: {
      mcp: { kind: 'manual', entryShape: 'gui', paths: () => [], rootKey: ['mcpServers'], createParents: false, entry: (ctx) => stdioEntry(ctx) },
      skills: { global: () => [], project: () => null },
      rules: {
        global: [{ file: (ctx) => path.join(ctx.home, '.warp', 'WARP.md'), block: false }],
        project: [{ file: () => 'WARP.md', block: false }]
      },
      commands: null,
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
```

修改 `packages/modcrafting-cli/test/hosts.test.mjs`：导入 `capabilitiesOf`，把循环开头的跳过条件改为：

```js
  if (host.id === 'generic' || host.id === 'dsh' || capabilitiesOf(host).mcp.kind === 'manual') continue
```

- [ ] **Step 4: 支持 manual MCP**

在 `configs.mjs` 的 `applyMcp` 中，`const config = configOf(host)` 之后加入：

```js
  if (config.kind === 'manual') return { host: host.id, file: '', action: 'manual', entry: config.entry(ctx), preview: snippet(host, ctx) }
```

`install` 不需要特殊分支：`applyMcp` 返回 `manual` 后，技能、规则、命令与状态记录照常执行。

在 `configStatus` 开头加入：

```js
  const config = configOf(host)
  if (config.kind === 'manual') return { file: '', exists: false, readable: true, manual: true, hasEntry: true }
```

在 `report.mjs` 的 `ICONS` 加入 `manual: '⇢'`，并在 install 分支的 `if (host.delegate)` 后加入：

```js
      if (config.action === 'manual') out.push(config.preview)
```

在 doctor 分支把 `state` 改为：

```js
      const state = config.manual ? '手动配置' : config.hasEntry ? '已配置' : config.exists ? '配置存在但无条目' : '未配置'
```

在 `removeMcp` 开头加入：

```js
  const config = configOf(host)
  if (config.kind === 'manual') return { host: host.id, action: 'manual' }
```

在 `readEntry` 开头加入：

```js
  const config = configOf(host)
  if (config.kind === 'manual') return { file: '', entry: undefined }
```

- [ ] **Step 5: 扩展 starter pack 注册表**

修改 `scripts/hosts/pack-registry.mjs` 追加：

```js
  { host: 'amazon-q', id: 'amazon-q', kind: 'starter', template: null, required: ['README.md', 'mcp-snippet.json'], rules: 'AGENTS.md', commands: null },
  { host: 'goose', id: 'goose', kind: 'starter', template: null, required: ['README.md', 'mcp-snippet.json'], rules: 'AGENTS.md', commands: null },
  { host: 'crush', id: 'crush', kind: 'starter', template: null, required: ['README.md', 'mcp-snippet.json'], rules: 'CRUSH.md', commands: null },
  { host: 'cline', id: 'cline', kind: 'starter', template: null, required: ['README.md', 'mcp-snippet.json', '.clinerules/modcrafting.md'], rules: '.clinerules/modcrafting.md', commands: { format: 'markdown', directory: '.clinerules/workflows' } },
  { host: 'roo', id: 'roo-code', kind: 'starter', template: null, required: ['README.md', 'mcp-snippet.json', '.roo/rules/modcrafting.md'], rules: '.roo/rules/modcrafting.md', commands: { format: 'markdown', directory: '.roo/commands' } },
  { host: 'junie', id: 'junie', kind: 'starter', template: null, required: ['README.md', 'mcp-snippet.json', 'guidelines.md'], rules: 'guidelines.md', commands: null },
  { host: 'zed', id: 'zed', kind: 'starter', template: null, required: ['README.md', 'mcp-snippet.json', '.rules'], rules: '.rules', commands: null },
  { host: 'warp', id: 'warp', kind: 'starter', template: null, required: ['README.md', 'mcp-snippet.json', 'WARP.md'], rules: 'WARP.md', commands: null },
```

（生成器的 starter 分支已在 Task 8 实现；这里只补注册表。）

- [ ] **Step 6: 更新 Pack 测试数量**

在 `scripts/hosts/agent-packs.test.mjs` 把 `assert.equal(result.packs.length, 3)` 改为 `11`（Gemini、Kiro、Qwen、Amazon Q、Goose、Crush、Cline、Roo、Junie、Zed、Warp）。并加入：

```js
  assert.equal(existsSync(path.join(f.output, 'cline', '.clinerules', 'modcrafting.md')), true)
  assert.equal(existsSync(path.join(f.output, 'warp', 'WARP.md')), true)
  validateAgentPacks(f.output)
```

- [ ] **Step 7: 运行测试**

Run: `node --test packages/modcrafting-cli/test/hosts-new.test.mjs`

Expected: PASS。

Run: `pnpm run agent-packs:test`

Expected: 通过（Pack 数量按实际注册表调整）。

Run: `pnpm run cli:test`

Expected: 全部通过。

- [ ] **Step 8: 重新生成宿主矩阵**

Run: `pnpm run hosts:matrix`

Expected: README 与 `docs/hosts.md` 纳入 Cline、Roo、Junie、Zed、Warp。

- [ ] **Step 9: 提交**

```bash
git add packages/modcrafting-cli/lib/hosts.mjs packages/modcrafting-cli/lib/commands.mjs packages/modcrafting-cli/lib/configs.mjs packages/modcrafting-cli/test/hosts-new.test.mjs scripts/hosts/pack-registry.mjs scripts/hosts/stage-agent-packs.mjs scripts/hosts/agent-packs.test.mjs README.md docs/hosts.md
git commit -m "feat(cli): add Cline, Roo, Junie, Zed and Warp hosts"
```

---

## Task 11: Agent-Packs 发布资产与 Multi-Host 扩展

**Files:**
- Modify: `scripts/plugin/stage-hosts.mjs`
- Modify: `scripts/release/package-release.mjs`
- Modify: `scripts/test/harness-host-distribution.test.ts`
- Modify: `docs/distribution.md`

- [ ] **Step 1: 写失败测试**

在 `scripts/test/harness-host-distribution.test.ts` 追加：

```ts
test('Multi-Host staging includes a validated WorkBuddy package when supplied', async () => {
  const f = await productFixture(), output = path.join(f.root, 'output')
  const workbuddy = path.join(f.root, 'workbuddy')
  await mkdir(workbuddy, { recursive: true })
  await writeFile(path.join(workbuddy, 'README.md'), 'fixture workbuddy')
  const result = await stageHosts(f.product, output, { workbuddyDirectory: workbuddy })
  assert.ok(result.plugins.workbuddy)
  assert.equal(existsSync(path.join(result.directory, result.plugins.workbuddy, 'README.md')), true)
})
```

注意：这个测试用一个最小 WorkBuddy 目录，验证复制和清单；`stageHosts` 不应调用严格的 `validateWorkbuddy`，否则 fixture 不合法。实现只做普通文件复制与 manifest 记录。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm test -- --test-name-pattern "Multi-Host staging includes"`（或直接运行 `node --experimental-strip-types --test scripts/test/harness-host-distribution.test.ts`）

Expected: FAIL，`stageHosts` 不识别第三个参数。

- [ ] **Step 3: 扩展 stage-hosts**

修改 `scripts/plugin/stage-hosts.mjs`：

```js
export async function stageHosts(productDirectory, outputRoot = path.join(root, 'temp/host-artifacts'), { workbuddyDirectory } = {}) {
```

在复制 codex/claude/qoder 之后加入：

```js
  if (workbuddyDirectory) {
    const sourceDirectory = path.resolve(workbuddyDirectory)
    const files = await ordinaryFiles(sourceDirectory)
    const target = path.join(destination, 'workbuddy', 'modcrafting-workbuddy')
    for (const file of files) {
      await mkdir(path.dirname(path.join(target, file)), { recursive: true })
      await copyFile(path.join(sourceDirectory, file), path.join(target, file))
    }
  }
```

把 `const plugins = { codex: 'product/plugin', claude: 'claude/modcrafting-fabric', qoder: 'qoder/modcrafting-fabric' }` 改为：

```js
  const plugins = { codex: 'product/plugin', claude: 'claude/modcrafting-fabric', qoder: 'qoder/modcrafting-fabric', ...(workbuddyDirectory ? { workbuddy: 'workbuddy/modcrafting-workbuddy' } : {}) }
```

- [ ] **Step 4: 接入发布打包**

修改 `scripts/release/package-release.mjs`：

1. 导入：
```js
import { stageWorkbuddy } from '../plugin/stage-workbuddy.mjs'
import { stageAgentPacks } from '../hosts/stage-agent-packs.mjs'
```

2. 在 `stageHosts` 之前调用：
```js
  const workbuddyDirectory = path.join(root, 'temp/plugin-artifacts/modcrafting-workbuddy')
  const workbuddy = existsSync(path.join(workbuddyDirectory, '.codebuddy-plugin/plugin.json'))
    ? { directory: workbuddyDirectory }
    : await stageWorkbuddy()
  const hosts = await stageHosts(product, path.join(stagingRoot, 'hosts'), { workbuddyDirectory: workbuddy.directory })
```

3. 在 `let offline` 后加入 `let agentPacksZip`。在 `try` 内 `hosts` 后加入：
```js
  const agentPacks = await stageAgentPacks({ source: path.join(product, 'plugin'), output: path.join(stagingRoot, 'agent-packs') })
  agentPacksZip = path.join(outputDirectory, `ModCrafting-Agent-Packs-${tag}.zip`)
  zipDirectory(agentPacks.directory, agentPacksZip)
```

4. 在 `releaseInfo.packages` 加入：
```js
    agentPacks: path.basename(agentPacksZip),
```

5. 在 `assets` 数组加入 `agentPacksZip`，并在末尾 `result` 对象加入 `agentPacksZip`。

6. 在 notes 的下载列表加入：
```
- **各宿主 Agent Packs**：`${path.basename(agentPacksZip)}`，含 Gemini/Qwen/Kiro 扩展与 Cline/Roo/Zed/Warp 等 starter pack。
```

- [ ] **Step 5: 更新分发文档**

在 `docs/distribution.md` 的 Release 资产表加入：

```markdown
| `ModCrafting-Agent-Packs-<tag>.zip` | 11 个宿主的原生包/starter pack、安装说明与 `pack.json` |
```

在依赖关系图加入 `agent-packs:stage` 行。

- [ ] **Step 6: 运行测试**

Run: `node --experimental-strip-types --test scripts/test/harness-host-distribution.test.ts`

Expected: 5 个测试通过。

- [ ] **Step 7: 提交**

```bash
git add scripts/plugin/stage-hosts.mjs scripts/release/package-release.mjs scripts/test/harness-host-distribution.test.ts docs/distribution.md
git commit -m "feat(release): add Agent Packs asset and expand Multi-Host staging"
```

---

## Task 12: 文档全覆盖、CI 与最终验收

**Files:**
- Modify: `scripts/hosts/generate-matrix.mjs`
- Modify: `docs/install.md`
- Modify: `docs/README.md`
- Modify: `docs/host-distribution.md`
- Create: `docs/hosts-verification.md`
- Modify: `AGENTS.md`
- Modify: `README.md`
- Modify: `.github/workflows/plugin.yml`
- Modify: `package.json`

- [ ] **Step 1: 扩展矩阵生成器到 install.md**

在 `generate-matrix.mjs` 增加 `renderInstallTable(hosts)`，输出列：

```js
export function renderInstallTable(hosts = HOSTS) {
  const rows = hosts.map((host) => {
    const capabilities = capabilitiesOf(host)
    const mcp = capabilities.mcp
    const paths = typeof mcp.paths === 'function' ? mcp.paths(VIEW) : []
    const configPath = host.id === 'generic' ? '`--config-path` 指定' : paths.length ? paths.map((file) => `\`${file}\``).join(' 或 ') : mcp.kind === 'manual' ? '手动粘贴片段' : '—'
    const skills = typeof capabilities.skills?.global === 'function' ? capabilities.skills.global(VIEW) : []
    const skillPath = skills.length ? skills.map((file) => `\`${file}/\``).join('、') : '—'
    return `| ${host.label} | \`${host.id}\` | ${configPath} | ${skillPath} | ${STATUS_LABEL[statusOf(host)]} |`
  })
  return ['| 宿主 | `--host` | MCP 配置 | 技能目录 | 状态 |', '|---|---|---|---|---|', ...rows].join('\n')
}
```

在 `main` 里加入 `docs/install.md` 的读写与漂移检查：

```js
  const installFile = path.join(root, 'docs/install.md')
  const nextInstall = replaceBlock(readFileSync(installFile, 'utf8'), '<!-- install-hosts:begin -->', '<!-- install-hosts:end -->', renderInstallTable())
```

把 `if (values.check)` 的漂移数组与 `else` 分支改为：

```js
    if (normalize(readFileSync(installFile, 'utf8')) !== normalize(nextInstall)) drift.push('docs/install.md')
    if (drift.length) {
      console.error(`宿主矩阵已漂移：${drift.join('、')}。运行 pnpm run hosts:matrix 后提交。`)
      process.exitCode = 1
    } else {
      console.log('宿主矩阵与宿主目录一致。')
    }
  } else {
    writeFileSync(readmeFile, nextReadme)
    writeFileSync(hostsFile, nextHosts)
    writeFileSync(installFile, nextInstall)
    console.log('已更新 README.md、docs/install.md 与 docs/hosts.md。')
  }
```

- [ ] **Step 2: 给 install.md 加标记**

把「宿主矩阵」下的表格替换为：

```markdown
<!-- install-hosts:begin -->
<!-- install-hosts:end -->
```

在命令表加入一行：

```markdown
| `install --hooks` | 安装宿主可选钩子（当前仅 Kiro 全局，默认关闭） |
```

运行：

```bash
pnpm run hosts:matrix
```

Expected: README 与 `docs/install.md` 表格更新为 26 行。

- [ ] **Step 3: 更新文档索引与分发说明**

在 `docs/README.md` 加入：

```markdown
| [宿主矩阵](hosts.md) | 26 个宿主的 MCP/Skills/Rules/Commands/Hooks/Native 能力与安装命令 |
| [宿主验证记录](hosts-verification.md) | 每个宿主的核对来源、日期与真实布局证据 |
```

在 `docs/host-distribution.md` 的宿主表加入 Agent-Packs 列与 11 个新宿主。

创建 `docs/hosts-verification.md`：

```markdown
# 宿主验证记录

本文件记录每个宿主的核对来源与证据类型。`documented` 只表示按官方文档核对过，不等于真实会话已验证。

| 宿主 | 来源 | 核对日期 | 证据类型 | 备注 |
|---|---|---|---|---|
| Gemini CLI | 官方仓库文档 | 2026-11-23 | 官方文档 | 扩展包结构已校验，未登录真实会话 |
| Qwen Code | 官方仓库文档 | 2026-11-23 | 官方文档 | 扩展包结构已校验，未登录真实会话 |
| Amazon Q Developer CLI | AWS 官方文档 | 2026-11-23 | 官方文档 | 只写已存在目录 |
| Goose | 官方文档 | 2026-11-23 | 官方文档 | YAML 定位式补丁，未运行 goose |
| Crush | 官方仓库文档 | 2026-11-23 | 官方文档 | JSON 配置结构已校验 |
| Cline | 官方文档 | 2026-11-23 | 官方文档 | VS Code globalStorage 路径按渠道检测 |
| Roo Code | 官方文档 | 2026-11-23 | 官方文档 | 全局 globalStorage，项目级路径写入文档 |
| Kiro | 官方文档 | 2026-11-23 | 官方文档 | Power 与 hooks 模板待真实宿主确认 |
| Junie | JetBrains 官方文档 | 2026-11-23 | 官方文档 | MCP 路径待真实 CLI 确认 |
| Zed | 官方文档 | 2026-11-23 | 官方文档 | `context_servers` 结构已校验 |
| Warp | 官方文档 | 2026-11-23 | 官方文档 | 仅片段，不直写配置 |
```

- [ ] **Step 4: 更新 AGENTS.md 架构清单**

在 `AGENTS.md` 的架构列表加入：

```markdown
- `plugins/modcrafting-agent-packs/`：各宿主 Agent Pack 的手写模板；共享 bundle 与 skills 由 `scripts/hosts/stage-agent-packs.mjs` 注入。
```

在常用命令加入：

```powershell
pnpm run hosts:matrix
pnpm run hosts:check
pnpm run agent-packs:stage
pnpm run agent-packs:validate
```

- [ ] **Step 5: 确认 CI**

确认 `.github/workflows/plugin.yml` 中已有以下四步且各出现一次（Task 2 与 Task 8 已加入；不要重复添加）：

```yaml
      - name: Check generated host matrix
        run: pnpm run hosts:check
      - name: Stage Agent Packs
        run: pnpm run agent-packs:stage
      - name: Validate Agent Packs
        run: pnpm run agent-packs:validate
      - name: Test Agent Pack generation
        run: pnpm run agent-packs:test
```

（Task 2 已加 `hosts:check`，Task 8 已加 Agent Packs 三步；本节只确认它们在最终工作流中各出现一次。）

- [ ] **Step 6: 最终验证**

Run:

```bash
pnpm run typecheck
pnpm run cli:test
pnpm run hosts:check
pnpm run hosts:test
pnpm run agent-packs:test
pnpm run plugin:build
pnpm run plugin:validate
pnpm run plugin:stage
pnpm run bundle:stage
pnpm run agent-packs:stage
pnpm run agent-packs:validate
pnpm run plugin:smoke
pnpm run workbuddy:stage
pnpm run workbuddy:smoke
pnpm run bench:fabric
```

Expected: 全部通过；`agent-packs:validate` 输出 11 个 Pack 通过。

- [ ] **Step 7: 提交**

```bash
git add scripts/hosts/generate-matrix.mjs docs/install.md docs/README.md docs/host-distribution.md docs/hosts-verification.md AGENTS.md README.md .github/workflows/plugin.yml package.json
git commit -m "docs(hosts): generate full host matrix and record verification boundaries"
```

---

## Task 13: 版本递增与候选包（发布前）

**Files:**
- Modify: `package.json`
- Modify: `plugins/modcrafting-fabric/.codex-plugin/plugin.json`
- Generated: `plugins/modcrafting-fabric/compatibility.json`

- [ ] **Step 1: 递增版本**

当前版本是 `0.2.2`，本轮本地验证版本递增为 `0.2.3`：

```bash
npm pkg set version=0.2.3
node -e "const fs=require('fs');const f='plugins/modcrafting-fabric/.codex-plugin/plugin.json';const data=JSON.parse(fs.readFileSync(f,'utf8'));data.version='0.2.3';fs.writeFileSync(f,JSON.stringify(data,null,2)+'\n')"
```

- [ ] **Step 2: 重新生成兼容性指纹**

Run: `pnpm run plugin:build`

Expected: `plugins/modcrafting-fabric/compatibility.json` 的 `version` 变为 `0.2.3`，`coreBundleSha256` 更新。

- [ ] **Step 3: 重跑分发链**

Run:

```bash
pnpm run plugin:stage
pnpm run bundle:stage
pnpm run agent-packs:stage
pnpm run agent-packs:validate
pnpm run claude:stage
pnpm run claude:check
pnpm run workbuddy:stage
pnpm run workbuddy:smoke
```

Expected: 全部通过，无版本漂移。

- [ ] **Step 4: 候选包（需要 JDK 21 与 JAVA_HOME）**

Run:

```bash
pnpm run candidate:build
pnpm run product:stage
pnpm run host:stage
pnpm run release:npm
pnpm run release:offline
CANDIDATE_JSON="D:/project_file/Full-stack/ModCrafting/temp/release-candidate/candidate.json"
OUTPUT_ROOT="D:/project_file/Full-stack/ModCrafting/temp/release-output"
pnpm run release:package -- --candidate-json "$CANDIDATE_JSON" --output-root "$OUTPUT_ROOT" --tag v0.2.3
```

Expected: 8 个资产（原 7 个 + Agent-Packs），`SHA256SUMS` 与 `Release-Info` 包含 `agentPacks`。

- [ ] **Step 5: 提交**

```bash
git add package.json plugins/modcrafting-fabric/.codex-plugin/plugin.json plugins/modcrafting-fabric/compatibility.json
git commit -m "chore(release): prepare v0.2.3"
```

---

## 自查记录

- **Spec coverage:** 能力描述符（Task 1）、矩阵生成（Task 2、12）、rules/commands/hooks（Task 4、5、7）、Gemini/Kiro 试点（Task 6、7）、剩余 CLI 宿组（Task 9）、剩余 IDE 宿组（Task 10）、Agent Packs（Task 8、10）、Multi-Host 扩展（Task 11）、文档与验证边界（Task 12）、版本与候选包（Task 13）均有对应任务。
- **Placeholder scan:** 计划中没有 TBD/TODO；版本号、命令、文件路径均为具体值。
- **Type consistency:** `capabilitiesOf`、`statusOf`、`installRules`、`installCommands`、`installHooks`、`removeRules`、`removeCommands`、`removeHooks`、`stageAgentPacks`、`validateAgentPacks` 的签名在各任务中一致。

---

## 评审遗留（非阻塞，发布后跟进）

以下条目经 Task 7 / Task 8 复审确认不影响合并，记录在此避免遗漏：

- `uninstall` 的 MCP 清理仍按当前 env 重新计算配置路径（`configs.mjs`），未使用 state 里的 `configFile`；对 `KIRO_HOME` 等 env-root 宿主，若卸载时环境变化会在旧 profile 留下条目。建议后续让 `removeMcp` 优先使用 `state.installs[host.id]?.configFile`。
- Kiro 旧格式 `.kiro.hook` 迁移：仅存在于未发布的 a60920c，reinstall 不清理旧记录；若该提交从未发布可忽略。
- `hooksStatus` 对目录/symlink 报 `installed:false`，`removeHooks` 对非普通文件静默跳过；建议给 reason 并在 doctor 告警。
- install 人类输出对 skipped 钩子显示「无变化」，建议与 rules/commands 一起区分「跳过 N 个（原因）」。
- `hooks.mjs` 与 `commands.mjs`/`rules.mjs` 的 install/remove 循环重复且有分叉，可抽共享 managed-file helper。
- `docs/hosts.md` 的 Kiro caveat 可补一句：无效 `KIRO_HOME`（盘根/主目录/祖先）会被忽略并回退 `~/.kiro`。
- Agent Packs：validator 只校验路径末段是否为链接，未检查祖先 junction；模板/shared 无文件白名单，dotfile/未知扩展名会被登记但不扫描 token；starter rules 未防与共享/生成文件重名；URL 剥离为大小写敏感启发式；`packVersion`/`kind`/`hostLabel` 与扩展 JSON 版本未交叉校验。均为防御性收紧项。
- CI 的 `hosts:test` 已包含 agent-packs 测试，`agent-packs:test` 步骤重复执行（约 0.3s，可接受）；`docs/commands.md` 尚未记录 `agent-packs:*`。
