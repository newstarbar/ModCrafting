import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { HOSTS } from '../../packages/modcrafting-cli/lib/hosts.mjs'
import { renderHostsDoc, renderReadmeTable, replaceBlock } from './generate-matrix.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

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

test('readme matrix renders representative capability and status cells', () => {
  const table = renderReadmeTable()
  assert.match(table, /^\| OpenAI Codex CLI \| `codex` \| ✓ \| ✓ \| — \| — \| — \| ✓ \| 已验证 \|$/m)
  assert.match(table, /^\| DeepSeek Harness \(dsh\) \| `dsh` \| 官方命令 \| — \| — \| — \| — \| ✓ \| 官方命令 \|$/m)
  assert.match(table, /^\| Trae \| `trae` \| ✓ \| ✓ \| — \| — \| — \| — \| 按文档核对 \|$/m)
  assert.match(table, /^\| Claude Desktop \| `claude-desktop` \| ✓ \| — \| — \| — \| — \| — \| 已验证 \|$/m)
  assert.match(table, /^\| 其它 MCP 客户端 \| `generic` \| 指定文件 \| — \| — \| — \| — \| — \| 按文档核对 \|$/m)
})

test('hosts:check reports no drift for the committed matrix', () => {
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/hosts/generate-matrix.mjs'), '--check'], { cwd: root, encoding: 'utf8', windowsHide: true })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /宿主矩阵与宿主目录一致/)
})

test('replaceBlock rejects missing, duplicated and reversed markers', () => {
  const begin = '<!-- b -->'
  const end = '<!-- e -->'
  assert.throws(() => replaceBlock('no markers', begin, end, 'x'), /缺少标记/)
  assert.throws(() => replaceBlock(`${begin}\n${begin}\n${end}`, begin, end, 'x'), /标记重复/)
  assert.throws(() => replaceBlock(`${end}\n${begin}`, begin, end, 'x'), /标记顺序/)
  assert.equal(replaceBlock(`${begin}\nold\n${end}`, begin, end, 'new'), `${begin}\nnew\n${end}`)
})
