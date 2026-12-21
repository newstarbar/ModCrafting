import { createHash } from 'node:crypto'
import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { stageQoder, createPortableZip } from '../plugin/stage-qoder.mjs'
import { stageHosts } from '../plugin/stage-hosts.mjs'
import { stageWorkbuddy } from '../plugin/stage-workbuddy.mjs'
import { stageAgentPacks } from '../hosts/stage-agent-packs.mjs'
import { zipDirectory } from './zip-dir.mjs'
import { packageOffline } from './package-offline.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const inside = (parent, child) => { const relative = path.relative(parent, child); return !relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`)) }
const { values } = parseArgs({ options: {
  'candidate-json': { type: 'string' }, 'output-root': { type: 'string' }, tag: { type: 'string' }, help: { type: 'boolean' }
} })

if (values.help) {
  console.log('Usage: release:package --candidate-json ABSOLUTE-CANDIDATE-JSON --output-root ABSOLUTE-OUTPUT [--tag vX.Y.Z]')
  process.exit(0)
}
if (!values['candidate-json'] || !path.isAbsolute(values['candidate-json'])) throw Error('--candidate-json must be an absolute path')
if (!values['output-root'] || !path.isAbsolute(values['output-root'])) throw Error('--output-root must be an absolute path')

const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
const tag = values.tag || `v${packageJson.version}`
if (!/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(tag)) throw Error('Release tag must use vMAJOR.MINOR.PATCH with an optional prerelease suffix')
if (tag !== `v${packageJson.version}`) throw Error(`Tag ${tag} does not match package.json version v${packageJson.version}`)

const candidateFile = await realpath(values['candidate-json'])
const candidate = JSON.parse(await readFile(candidateFile, 'utf8'))
if (candidate.ok !== true || !candidate.product || !candidate.distribution) throw Error('Candidate receipt must identify a complete product and host distribution')
const product = path.resolve(candidate.product), distribution = path.resolve(candidate.distribution)
if (!path.isAbsolute(candidate.product) || !path.isAbsolute(candidate.distribution)) throw Error('Candidate product and distribution paths must be absolute')
for (const directory of [product, distribution]) {
  const stat = await lstat(directory)
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error(`Candidate path is not an ordinary directory: ${directory}`)
}
const productManifest = JSON.parse(await readFile(path.join(product, 'manifest.json'), 'utf8'))
const pluginIdentity = JSON.parse(await readFile(path.join(product, 'plugin/.codex-plugin/plugin.json'), 'utf8'))
if (pluginIdentity.name !== 'modcrafting-fabric' || pluginIdentity.version !== packageJson.version) throw Error('Candidate plugin version does not match package.json')
if (productManifest.target?.platform !== 'win32-x64' || productManifest.target?.observerProtocol !== 2) throw Error('Candidate is not the current Windows x64 / Observer V2 product')
if (candidate.coreBundleSha256 !== productManifest.files?.['plugin/dist/mcp-server.js']) throw Error('Candidate bundle fingerprint does not match its product manifest')
const observerSha256 = productManifest.files?.['observer/modcrafting-observer.jar']
if (!/^[a-f0-9]{64}$/.test(observerSha256 || '')) throw Error('Candidate Observer fingerprint is missing')

const outputRoot = path.resolve(values['output-root'])
if (inside(product, outputRoot) || inside(distribution, outputRoot) || inside(path.dirname(candidateFile), outputRoot)) throw Error('Release output must be outside candidate inputs')
await mkdir(outputRoot, { recursive: true })
if ((await lstat(outputRoot)).isSymbolicLink()) throw Error('Release output must not be a junction or symlink')
const bundleDirectory = path.join(root, 'temp/bundle-artifacts/modcrafting-bundle')
const bundleManifestFile = path.join(bundleDirectory, 'bundle.json')
if (!existsSync(bundleManifestFile)) throw Error('Missing runtime bundle: run "pnpm run bundle:stage" after plugin:stage')
const bundleManifest = JSON.parse(await readFile(bundleManifestFile, 'utf8'))
if (bundleManifest.version !== packageJson.version) throw Error('Bundle version does not match package.json')
if (bundleManifest.files?.['dist/mcp-server.js'] !== candidate.coreBundleSha256) throw Error('Bundle fingerprint does not match the candidate receipt')

const outputDirectory = await mkdtemp(path.join(outputRoot, 'modcrafting-release-'))
const stagingRoot = await mkdtemp(path.join(outputRoot, '.modcrafting-stage-'))

const qoderZip = path.join(outputDirectory, `ModCrafting-Qoder-Plugin-${tag}.zip`)
const hostsZip = path.join(outputDirectory, `ModCrafting-Multi-Host-${tag}.zip`)
const mcpZip = path.join(outputDirectory, `ModCrafting-MCP-${tag}.zip`)
const skillsZip = path.join(outputDirectory, `ModCrafting-Skills-${tag}.zip`)
const textureZip = path.join(outputDirectory, `ModCrafting-Texture-${tag}.zip`)
let offline
let agentPacksZip
try {
  const qoder = await stageQoder({ source: path.join(product, 'plugin'), outputRoot: path.join(stagingRoot, 'qoder') })
  const workbuddyDirectory = path.join(root, 'temp/plugin-artifacts/modcrafting-workbuddy')
  const workbuddy = existsSync(path.join(workbuddyDirectory, '.codebuddy-plugin/plugin.json'))
    ? { directory: workbuddyDirectory }
    : await stageWorkbuddy()
  const hosts = await stageHosts(product, path.join(stagingRoot, 'hosts'), { workbuddyDirectory: workbuddy.directory })
  await cp(qoder.zip, qoderZip, { errorOnExist: true, force: false })
  createPortableZip(hosts.directory, hostsZip)
  const agentPacks = await stageAgentPacks({ source: path.join(product, 'plugin'), output: path.join(stagingRoot, 'agent-packs') })
  agentPacksZip = path.join(outputDirectory, `ModCrafting-Agent-Packs-${tag}.zip`)
  zipDirectory(agentPacks.directory, agentPacksZip)
  zipDirectory(bundleDirectory, mcpZip)
  const skillsStage = path.join(stagingRoot, 'skills')
  await cp(path.join(bundleDirectory, 'skills'), path.join(skillsStage, 'skills'), { recursive: true })
  const index = []
  for (const name of bundleManifest.skills) {
    const markdown = await readFile(path.join(bundleDirectory, 'skills', name, 'SKILL.md'), 'utf8')
    const description = /^description:\s*(.+)$/m.exec(markdown)?.[1]?.trim() ?? ''
    index.push({ name, description, path: `skills/${name}/SKILL.md`, sha256: sha256(Buffer.from(markdown)) })
  }
  await writeFile(path.join(skillsStage, 'index.json'), `${JSON.stringify({ name: 'modcrafting-fabric', version: bundleManifest.version, skills: index }, null, 2)}\n`)
  await cp(path.join(bundleDirectory, 'LICENSE'), path.join(skillsStage, 'LICENSE'))
  zipDirectory(skillsStage, skillsZip)
  const textureStage = path.join(stagingRoot, 'texture')
  execFileSync(process.execPath, [path.join(root, 'scripts/plugin/build-texture.mjs'), `--out-dir=${textureStage}`], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  zipDirectory(textureStage, textureZip)
  offline = await packageOffline({ tag, output: path.join(stagingRoot, 'offline') })
  await cp(offline.file, path.join(outputDirectory, offline.filename), { errorOnExist: true, force: false })
} finally {
  await rm(stagingRoot, { recursive: true })
}

const sourceCommit = process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim()
const githubActionsRun = Boolean(process.env.GITHUB_RUN_ID)
const releaseInfo = {
  releaseManifestVersion: 1,
  tag,
  productVersion: packageJson.version,
  sourceCommit,
  target: productManifest.target,
  observer: { version: productManifest.observer?.version, protocol: productManifest.observer?.declaredProtocol, sha256: observerSha256 },
  coreBundleSha256: candidate.coreBundleSha256,
  packages: {
    qoder: path.basename(qoderZip),
    multiHost: path.basename(hostsZip),
    mcp: path.basename(mcpZip),
    skills: path.basename(skillsZip),
    agentPacks: path.basename(agentPacksZip),
    texture: path.basename(textureZip),
    offline: path.basename(path.join(outputDirectory, offline.filename))
  },
  validation: {
    githubActions: githubActionsRun ? `checks passed in run ${process.env.GITHUB_RUN_ID}` : 'not verified by local packaging',
    minecraftGameplay: 'not run by this workflow',
    qoderAuthenticatedChat: 'not run by this workflow'
  }
}
const infoFile = path.join(outputDirectory, `ModCrafting-Release-Info-${tag}.json`)
await writeFile(infoFile, `${JSON.stringify(releaseInfo, null, 2)}\n`, { flag: 'wx' })
const assets = [qoderZip, hostsZip, mcpZip, skillsZip, agentPacksZip, textureZip, path.join(outputDirectory, offline.filename), infoFile]
const sums = (await Promise.all(assets.map(async file => `${sha256(await readFile(file))}  ${path.basename(file)}`))).join('\n') + '\n'
const checksums = path.join(outputDirectory, `ModCrafting-SHA256SUMS-${tag}.txt`)
await writeFile(checksums, sums, { flag: 'wx' })

const prerelease = tag.includes('-')
const notesFile = path.join(outputDirectory, 'release-notes.md')
// A hand-written note for this tag wins over the generic template, so a
// release page can describe the actual changes without changing the packager.
const customNotesFile = path.join(root, 'docs/releases', `${tag}.md`)
const customNotes = existsSync(customNotesFile) ? await readFile(customNotesFile, 'utf8') : undefined
const verificationSummary = githubActionsRun
  ? 'GitHub Actions 已通过静态检查、插件回归、MCP 协议 Smoke、离线 Fabric-Bench 和 Windows 候选包构建。'
  : '此文件由本地打包器生成，尚未代表 GitHub Actions 检查通过。'
// Download links are absolute so the rendered Markdown is clickable on the
// release page and inside packaged copies of these notes.
const downloadUrl = file => `https://github.com/newstarbar/ModCrafting/releases/download/${tag}/${encodeURIComponent(path.basename(file))}`
const assetRows = [
  [path.join(outputDirectory, offline.filename), '不想碰命令行 —— 解压后双击 `install.cmd`'],
  [qoderZip, 'Qoder 桌面版 —— 在 Qoder 里「插件 → 上传插件」选中它'],
  [hostsZip, 'WorkBuddy / CodeBuddy —— 按包内 README 复制到插件目录'],
  [agentPacksZip, 'Gemini CLI / Kiro / Cline / Zed 等 —— 内含各宿主的安装包'],
  [mcpZip, '只要 MCP —— 自包含 bundle'],
  [skillsZip, '只要技能 —— 三份 SKILL.md'],
  [textureZip, '只要贴图工作台 —— 独立插件 modcrafting-texture，只编辑贴图'],
  [checksums, '想核对文件没下坏 —— 一般用不上'],
  [infoFile, '构建信息：commit、target、Observer 指纹']
]
const formatSize = bytes => bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
const assetTable = (await Promise.all(assetRows.map(async ([file, purpose]) =>
  `| ${purpose} | [\`${path.basename(file)}\`](${downloadUrl(file)})（${formatSize((await stat(file)).size)}） |`))).join('\n')
const notes = customNotes ?? (`# ModCrafting ${tag}\n\n` +
  `> ${tag} 属于 \`release\` 发布主线，面向 Minecraft 模组开发（Fabric / NeoForge / Forge，10 个里程碑 1.20.1–26.3），提供 Qoder 桌面 Plugin 和跨宿主插件包；默认发布与验证目标为 fabric@1.21.4。\n\n` +
  '| 项目 | 值 |\n|---|---|\n' +
  `| 版本 | \`${tag}\` |\n` +
  `| 目标平台 | Windows x64 / Fabric · NeoForge · Forge（1.20.1–26.3）/ Observer V2（仅 fabric@1.21.4） |\n` +
  '| 运行要求 | Node.js 22.15+ |\n\n' +
  '## 📦 下载安装\n\n' +
  '用 Claude Code、Codex、Cursor 这类工具的话，复制一行命令最省事：\n\n' +
  '```powershell\n' +
  `npx -y github:newstarbar/ModCrafting#${tag} install --auto --json\n` +
  '```\n\n' +
  '不想碰命令行，就点下面的文件直接下载：\n\n' +
  '| 你用的是 | 下载 |\n|---|---|\n' +
  '| **Claude Code / Codex / Cursor / Copilot** | 不用下载，运行上面那行命令即可 |\n' +
  `${assetTable}\n\n` +
  '## ✅ 验证范围\n\n' +
  `${verificationSummary}\n\n` +
  '## ⚠️ 已知边界\n\n' +
  '- 目标矩阵为 10 个 Minecraft 里程碑 × Fabric / NeoForge / Forge；截至本版本只有 8 个 Fabric 里程碑取得真实 Gradle 编译证据，Forge、NeoForge 与 26.x 仍为 declared，暂无 supported 目标。\n' +
  '- 游戏内自动测试仅 `fabric@1.21.4`；其他目标需构建后人工验收。\n' +
  '- 发布资产名已去掉 `Fabric` 前缀；安装键 `modcrafting-fabric` 与既有安装目录保持不变，升级不需要迁移。\n' +
  '- 该工作流不登录 Qoder、不启动交互式 Minecraft；真实宿主聊天与实机玩法结果需按仓库的候选验收记录单独确认。\n\n' +
  '## 升级方式\n\n' +
  '```powershell\n' +
  `npx -y github:newstarbar/ModCrafting#${tag} install --auto --json\n` +
  `npx -y github:newstarbar/ModCrafting#${tag} doctor --json\n` +
  '```\n')
await writeFile(notesFile, notes, { flag: 'wx' })

const result = { ok: true, tag, version: packageJson.version, prerelease, directory: outputDirectory, qoderZip, hostsZip, mcpZip, skillsZip, agentPacksZip, textureZip, offlineZip: path.join(outputDirectory, offline.filename), infoFile, checksums, notesFile }
console.log(JSON.stringify(result))
