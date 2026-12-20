#!/usr/bin/env node
/**
 * Local update-test fixture.
 *
 * Serves a fake GitHub "latest release" API plus a downloadable bundle derived
 * from the current staged bundle with a higher version, so the workbench
 * update flow (check -> confirm -> download/verify -> awaiting restart) can be
 * exercised without touching GitHub or publishing anything. Never leaves
 * 127.0.0.1 and never modifies the source bundle.
 */
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createZip } from '../../packages/modcrafting-cli/lib/zip.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

const { values } = parseArgs({ options: {
  bundle: { type: 'string' },
  version: { type: 'string' },
  port: { type: 'string', default: '19777' },
  help: { type: 'boolean' }
} })

if (values.help) {
  console.log('Usage: dev:update-fixture [--bundle DIR] [--version X.Y.Z] [--port 19777]')
  console.log('Serves a local GitHub-shaped "latest" release for update testing. Defaults to the staged bundle and bumps its minor version.')
  process.exit(0)
}

const source = path.resolve(values.bundle ?? path.join(root, 'temp/bundle-artifacts/modcrafting-bundle'))
const manifestFile = path.join(source, 'bundle.json')
if (!fs.existsSync(manifestFile)) {
  throw new Error(`找不到 ${manifestFile}。先运行 pnpm run plugin:stage && pnpm run bundle:stage，或用 --bundle 指向一个已安装的 bundle 目录。`)
}
const sourceManifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
const sourceVersion = String(sourceManifest.version ?? '')
const parse = (value) => {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value)
  if (!match) throw new Error(`需要 X.Y.Z 版本号，收到：${value}`)
  return match.slice(1).map(Number)
}
const [major, minor] = parse(sourceVersion)
const targetVersion = values.version ?? `${major}.${minor + 1}.0`
const [tMajor, tMinor, tPatch] = parse(targetVersion)
const [sMajor, sMinor, sPatch] = [major, minor, parse(sourceVersion)[2]]
if (tMajor < sMajor || (tMajor === sMajor && (tMinor < sMinor || (tMinor === sMinor && tPatch <= sPatch)))) {
  throw new Error(`目标版本 ${targetVersion} 必须高于当前 bundle 版本 ${sourceVersion}`)
}

const work = path.join(root, 'temp', `update-fixture-${targetVersion}`)
const target = path.join(work, 'bundle')
fs.rmSync(work, { recursive: true, force: true })
fs.mkdirSync(work, { recursive: true })
fs.cpSync(source, target, { recursive: true })

// The build embeds __PLUGIN_VERSION__ as a JSON string; every occurrence is that value.
const entryFile = path.join(target, sourceManifest.entry)
let serverCode = fs.readFileSync(entryFile, 'utf8')
const replaced = serverCode.split(`"${sourceVersion}"`).length - 1
if (replaced === 0) throw new Error(`在 ${sourceManifest.entry} 里找不到版本字面量 "${sourceVersion}"，无法生成本地测试 bundle`)
serverCode = serverCode.replaceAll(`"${sourceVersion}"`, `"${targetVersion}"`)
fs.writeFileSync(entryFile, serverCode)

const patchJson = (relative, patch) => {
  const file = path.join(target, relative)
  if (!fs.existsSync(file)) return
  const data = JSON.parse(fs.readFileSync(file, 'utf8'))
  patch(data)
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`)
}
const coreHash = sha256(fs.readFileSync(entryFile))
patchJson('compatibility.json', (data) => { data.version = targetVersion; data.coreBundleSha256 = coreHash })
patchJson('cli/package.json', (data) => { data.version = targetVersion })

const manifest = JSON.parse(fs.readFileSync(path.join(target, 'bundle.json'), 'utf8'))
for (const relative of Object.keys(manifest.files)) {
  const file = path.join(target, relative)
  if (!fs.existsSync(file)) throw new Error(`测试 bundle 缺少文件：${relative}`)
  manifest.files[relative] = sha256(fs.readFileSync(file))
}
manifest.version = targetVersion
fs.writeFileSync(path.join(target, 'bundle.json'), `${JSON.stringify(manifest, null, 2)}\n`)

const entries = []
const walk = (directory, prefix = '') => {
  for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, item.name)
    const relative = `${prefix}${item.name}`
    if (item.isDirectory()) walk(full, `${relative}/`)
    else entries.push([relative, fs.readFileSync(full)])
  }
}
walk(target)
const zip = createZip(entries)
const asset = `ModCrafting-MCP-v${targetVersion}.zip`
const sums = `${sha256(zip)}  ${asset}\n`
const apiPayload = JSON.stringify({
  tag_name: `v${targetVersion}`,
  name: `ModCrafting v${targetVersion}（本地更新测试）`,
  draft: false,
  prerelease: false,
  published_at: new Date().toISOString(),
  html_url: `https://github.com/newstarbar/ModCrafting/releases/tag/v${targetVersion}`,
  body: `## 本地更新测试\n- 由当前 ${sourceVersion} bundle 派生，仅版本号不同\n- 用于验证自动检查、下载校验与确认更新\n`
})

const port = Number(values.port)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`端口非法：${values.port}`)
const connections = new Set()
const server = http.createServer((request, response) => {
  const route = request.url ?? ''
  if (route === '/repos/newstarbar/ModCrafting/releases/latest') {
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(apiPayload)
    console.log(`[fixture] latest -> v${targetVersion}`)
    return
  }
  if (route === `/v${targetVersion}/${asset}`) {
    response.writeHead(200, { 'content-type': 'application/zip' }).end(zip)
    console.log(`[fixture] bundle -> ${asset} (${zip.length} bytes)`)
    return
  }
  if (route === `/v${targetVersion}/ModCrafting-SHA256SUMS-v${targetVersion}.txt`) {
    response.writeHead(200, { 'content-type': 'text/plain' }).end(sums)
    console.log('[fixture] checksums served')
    return
  }
  response.writeHead(404).end('not found')
})
server.on('connection', (socket) => {
  connections.add(socket)
  socket.on('close', () => connections.delete(socket))
})
server.listen(port, '127.0.0.1', () => {
  console.log(`本地更新测试服务：v${sourceVersion} -> v${targetVersion}`)
  console.log(`  API / 下载基址：http://127.0.0.1:${port}`)
  console.log(`  测试 bundle：${target}`)
  console.log('')
  console.log('测试方式一（推荐，不改宿主配置）：在终端启动一个手动工作台，再打开它打印的链接：')
  console.log(`  $env:MODCRAFTING_RELEASE_API='http://127.0.0.1:${port}'`)
  console.log(`  $env:MODCRAFTING_RELEASE_BASE='http://127.0.0.1:${port}'`)
  console.log('  node <安装器目录>/versions/<当前版本>/dist/mcp-server.js --web-only --web-port=19800')
  console.log('  （如果想与正式宿主隔离，可再设置 $env:MODCRAFTING_DATA="$env:TEMP\\mc-update-test-data"）')
  console.log('')
  console.log('测试方式二：把上面两个变量临时加进宿主 MCP 条目的 env 后重启宿主，在现有工作台里点更新。')
  console.log('更新成功后安装器会重写宿主条目（临时变量随之移除），重启宿主即可加载新版本。')
  console.log('再次测试：重新安装回原版本，或用 --bundle 指向当前已安装目录并换一个更高的 --version。')
})
const shutdown = () => {
  for (const socket of connections) socket.destroy()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 500).unref()
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
