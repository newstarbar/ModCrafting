#!/usr/bin/env node
/**
 * Build the QQ-group release deliverables for one version:
 *   - a paste-ready announcement (curated docs/releases/qq/<tag>.txt wins;
 *     otherwise derived from docs/releases/<tag>.md and clamped to 600 chars)
 *   - a QQ install kit ZIP plus the same files unpacked for drag & drop
 *   - an optional promo video renamed for the QQ "演示视频" folder
 *
 * Source assets are either the local release directory (CI passes the output
 * of release:package) or downloaded from the published GitHub Release so the
 * QQ kit always mirrors the bytes users get from GitHub/npm.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { zipDirectory } from './zip-dir.mjs'
import { readZip } from '../../packages/modcrafting-cli/lib/zip.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const inside = (parent, child) => {
  const relative = path.relative(parent, child)
  return !relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`))
}

export const MAX_ANNOUNCEMENT_CHARS = 600

/** Each QQ top-level folder keeps this many latest stable releases (one file per release per folder). */
export const QQ_RETENTION_VERSIONS = 2

/** Top-level QQ group folders. QQ only allows folders at the root (no nesting). */
export const QQ_FOLDERS = {
  install: 'ModCrafting 安装包',
  videos: 'ModCrafting 演示视频'
}

/** Release assets mirrored into QQ group files, in the order people need them. */
export function qqAssetNames(tag) {
  return [
    `ModCrafting-Offline-${tag}.zip`,
    `ModCrafting-Qoder-Plugin-${tag}.zip`,
    `ModCrafting-Texture-${tag}.zip`,
    `ModCrafting-Multi-Host-${tag}.zip`,
    `ModCrafting-MCP-${tag}.zip`,
    `ModCrafting-Skills-${tag}.zip`
  ]
}

export function sumsNameFor(tag) {
  return `ModCrafting-SHA256SUMS-${tag}.txt`
}

export function installNotesNameFor(tag) {
  return `ModCrafting-更新说明-${tag}.txt`
}

export function bundleZipNameFor(tag) {
  return `ModCrafting-${tag}.zip`
}

export function videoNameFor(tag) {
  return `ModCrafting-开发过程回放-${tag}-1080p60.mp4`
}

function stripInline(value) {
  return String(value ?? '')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function shorten(value, max) {
  const clean = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max)
  const boundary = Math.max(
    cut.lastIndexOf('；'), cut.lastIndexOf('。'), cut.lastIndexOf('，'), cut.lastIndexOf('、'),
    cut.lastIndexOf('：'), cut.lastIndexOf(';'), cut.lastIndexOf(','), cut.lastIndexOf(' ')
  )
  return `${boundary >= max * 0.55 ? cut.slice(0, boundary) : cut}…`
}

export function parseSums(text) {
  const map = new Map()
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line.trim())
    if (match) map.set(match[2].trim(), match[1].toLowerCase())
  }
  return map
}

export function validateAnnouncement(value) {
  const text = String(value ?? '').replace(/\r\n?/g, '\n').trim()
  const chars = text.length
  const codePoints = [...text].length
  if (!text) throw new Error('QQ 群公告不能为空')
  if (chars > MAX_ANNOUNCEMENT_CHARS) {
    throw new Error(`QQ 群公告最多 ${MAX_ANNOUNCEMENT_CHARS} 字，当前 ${chars} 字；请精简 docs/releases/qq/<tag>.txt`)
  }
  return { text, chars, codePoints }
}

/**
 * Pull dates and top-level bullets from a release note. Only the 新增 / 变更 /
 * 修复 sections become highlights; 下载安装 / 验证范围 / 已知边界 are ignored.
 */
export function parseReleaseNotes(markdown, tag) {
  const text = String(markdown ?? '').replace(/\r\n?/g, '\n')
  const lines = text.split('\n')
  const date = /\|\s*发布日期\s*\|\s*([^|\n]+?)\s*\|/.exec(text)?.[1]?.trim() ?? ''
  const summaryLine = lines.map((line) => line.trim()).find((line) => line.startsWith('>')) ?? ''
  const summary = stripInline(summaryLine.replace(/^>\s?/, ''))
  const sections = []
  let section = null
  let last = null
  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      section = { title: stripInline(line.replace(/^##\s+/, '')), items: [] }
      sections.push(section)
      last = null
      continue
    }
    if (/^###\s+/.test(line)) { last = null; continue }
    if (!section) continue
    const top = /^-\s+\*\*(.+?)\*\*\s*(.*)$/.exec(line)
    if (top) {
      last = { title: stripInline(top[1]), summary: stripInline(top[2].replace(/^[—–:：-]\s*/, '')), sub: [] }
      section.items.push(last)
      continue
    }
    if (!last) continue
    const sub = /^\s{2,}-\s+(.+)$/.exec(line)
    if (sub) { last.sub.push(stripInline(sub[1])); continue }
    if (/^\s{2,}\S/.test(line)) {
      const piece = stripInline(line)
      if (!piece) continue
      if (last.sub.length) last.sub[last.sub.length - 1] = `${last.sub[last.sub.length - 1]} ${piece}`.trim()
      else last.summary = `${last.summary} ${piece}`.trim()
    }
  }
  const highlights = []
  for (const wanted of ['新增', '变更', '修复']) {
    for (const item of sections.filter((entry) => entry.title.includes(wanted)).flatMap((entry) => entry.items)) {
      highlights.push({ section: wanted, ...item })
    }
  }
  return { tag, version: tag.replace(/^v/, ''), date, summary, highlights }
}

function describeHighlight(item, max) {
  const detail = item.summary || item.sub?.[0] || ''
  return shorten(detail, max)
}

/** Deterministic fallback when no curated docs/releases/qq/<tag>.txt exists. */
export function announcementFromNotes(notes, { tag }) {
  const version = tag.replace(/^v/, '')
  const header = `ModCrafting ${tag} 已发布 🎉\n\n本次更新：`
  const tail = [
    `📦 群文件「${QQ_FOLDERS.install}」下载 ModCrafting-${tag}.zip，解压后双击里面的 install.cmd（推荐）`,
    `• 一行安装：npx -y modcrafting@${version} install --auto --json`,
    `• 完整说明：https://github.com/newstarbar/ModCrafting/releases/tag/${tag}`
  ].join('\n')
  const candidates = notes.highlights.slice(0, 5)
  const compose = (items) => `${header}\n${items.join('\n')}\n\n${tail}`
  const linesFor = (items, max) => items.map((item) => {
    const detail = describeHighlight(item, max)
    return detail ? `• ${item.title}：${detail}` : `• ${item.title}`
  })
  let count = candidates.length
  let max = 42
  let lines = linesFor(candidates.slice(0, count), max)
  while (count > 0 && compose(lines).length > MAX_ANNOUNCEMENT_CHARS) {
    if (max > 12) max -= 8
    else count -= 1
    lines = linesFor(candidates.slice(0, count), max)
  }
  const text = compose(lines)
  if (text.length > MAX_ANNOUNCEMENT_CHARS) {
    throw new Error(`自动生成的 QQ 群公告超过 ${MAX_ANNOUNCEMENT_CHARS} 字（${text.length} 字），请手动编写 docs/releases/qq/${tag}.txt`)
  }
  return validateAnnouncement(text).text
}

function relativeLabel(projectRoot, file) {
  const relative = path.relative(projectRoot, file)
  return inside(projectRoot, file) ? relative.replace(/\\/g, '/') : path.basename(file)
}

export function resolveAnnouncement({ root: projectRoot = root, tag, notesMarkdown, announcementPath, announcementText } = {}) {
  if (announcementText !== undefined) {
    return { ...validateAnnouncement(announcementText), source: 'inline' }
  }
  if (announcementPath) {
    const file = path.resolve(announcementPath)
    if (!existsSync(file)) throw new Error(`找不到指定的公告文件：${file}`)
    return { ...validateAnnouncement(readFileSync(file, 'utf8')), source: relativeLabel(projectRoot, file) }
  }
  const curatedFile = path.join(projectRoot, 'docs/releases/qq', `${tag}.txt`)
  if (existsSync(curatedFile)) {
    return { ...validateAnnouncement(readFileSync(curatedFile, 'utf8')), source: relativeLabel(projectRoot, curatedFile) }
  }
  let markdown = notesMarkdown
  if (markdown === undefined) {
    const notesFile = path.join(projectRoot, 'docs/releases', `${tag}.md`)
    if (!existsSync(notesFile)) {
      throw new Error(`缺少 QQ 群公告来源：请创建 docs/releases/qq/${tag}.txt，或提供 docs/releases/${tag}.md`)
    }
    markdown = readFileSync(notesFile, 'utf8')
  }
  const notes = parseReleaseNotes(markdown, tag)
  return {
    ...validateAnnouncement(announcementFromNotes(notes, { tag })),
    source: `auto:docs/releases/${tag}.md`
  }
}

export function buildInstallNotes({ tag, version = tag.replace(/^v/, ''), notes, announcement }) {
  const date = notes?.date || ''
  const lines = [
    `ModCrafting ${tag} 更新说明`,
    '='.repeat(36),
    '',
    `发布日期：${date || '见 GitHub Release'}`,
    `GitHub Release：https://github.com/newstarbar/ModCrafting/releases/tag/${tag}`,
    `QQ 群文件位置：「${QQ_FOLDERS.install}」与「${QQ_FOLDERS.videos}」文件夹（各保留最近 ${QQ_RETENTION_VERSIONS} 个正式版，每版一个文件）`,
    '',
    '怎么安装',
    '--------',
    `• 推荐（不想碰命令行）：下载 ModCrafting-${tag}.zip，解压后双击根目录里的 install.cmd`,
    '  macOS / Linux 运行 ./install.sh；需要 Node.js 22.15 或更新版本：https://nodejs.org',
    `• 也可以一行安装：npx -y modcrafting@${version} install --auto --json`,
    `  装完运行 npx -y modcrafting@${version} doctor --json 体检`,
    '',
    '解压后的「可选插件」文件夹',
    '--------------------------',
    `• Qoder 桌面版：ModCrafting-Qoder-Plugin-${tag}.zip —— 在 Qoder 里「插件 → 上传插件」选中它`,
    `• WorkBuddy / CodeBuddy：ModCrafting-Multi-Host-${tag}.zip —— 按包内 README 复制到插件目录`,
    `• 只要贴图工作台：ModCrafting-Texture-${tag}.zip —— 独立插件 modcrafting-texture`,
    `• 只要 MCP / 只要技能：ModCrafting-MCP-${tag}.zip / ModCrafting-Skills-${tag}.zip`,
    `• 核对文件：ModCrafting-SHA256SUMS-${tag}.txt（Windows 可运行 certutil -hashfile <文件> SHA256）`,
    '• Gemini CLI / Kiro / Cline / Zed 等 Agent Packs 与构建信息请到上面的 GitHub Release 下载',
    '',
    '本次更新',
    '--------'
  ]
  if (notes?.summary) lines.push(notes.summary, '')
  if (notes?.highlights?.length) {
    let section = ''
    for (const item of notes.highlights) {
      if (item.section !== section) {
        section = item.section
        lines.push('', `【${section}】`)
      }
      lines.push(item.summary ? `• ${item.title}：${item.summary}` : `• ${item.title}`)
      for (const sub of item.sub ?? []) lines.push(`  · ${sub}`)
    }
  } else if (announcement) {
    lines.push(announcement)
  }
  lines.push('')
  return `${lines.join('\n')}\n`
}

/**
 * Verify the required release assets exist and match the release's
 * SHA256SUMS document. Extra assets (Agent Packs, Release Info) are ignored.
 */
export function validateReleaseAssets(directory, tag) {
  const dir = path.resolve(directory)
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`发布资产目录不存在：${dir}`)
  const sumsName = sumsNameFor(tag)
  const sumsFile = path.join(dir, sumsName)
  if (!existsSync(sumsFile)) throw new Error(`缺少 ${sumsName}（目录：${dir}）`)
  const sums = parseSums(readFileSync(sumsFile, 'utf8'))
  const assets = []
  for (const name of qqAssetNames(tag)) {
    const file = path.join(dir, name)
    if (!existsSync(file)) throw new Error(`发布资产缺少 ${name}（目录：${dir}）；请使用 release:package 的完整输出目录，或去掉 --release-dir 从 GitHub Release 下载`)
    const bytes = readFileSync(file)
    const digest = sha256(bytes)
    const expected = sums.get(name)
    if (!expected) throw new Error(`${sumsName} 中没有 ${name} 的记录`)
    if (expected !== digest) throw new Error(`${name} 的 SHA-256 与 ${sumsName} 不符（${digest} != ${expected}）`)
    assets.push({ name, file, bytes: bytes.length, sha256: digest })
  }
  const sumsBytes = readFileSync(sumsFile)
  assets.push({ name: sumsName, file: sumsFile, bytes: sumsBytes.length, sha256: sha256(sumsBytes) })
  return { directory: dir, assets, sums }
}

function resolveRepo(explicit) {
  if (explicit) return explicit
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8', cwd: root, windowsHide: true }).trim()
    const match = /github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/.exec(url)
    if (match) return match[1]
  } catch { /* fall through */ }
  return 'newstarbar/ModCrafting'
}

function downloadReleaseAssets({ tag, directory, repo }) {
  const args = ['release', 'download', tag, '--repo', repo, '--dir', directory, '--clobber']
  for (const name of [...qqAssetNames(tag), sumsNameFor(tag)]) args.push('--pattern', name)
  try {
    execFileSync('gh', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
  } catch (error) {
    const detail = `${error.stdout ?? ''}${error.stderr ?? ''}`.trim()
    throw new Error(`下载 GitHub Release 资产失败（${tag}，${repo}）：${detail || error.message}`)
  }
}

export async function buildQqKit({
  tag,
  releaseDir,
  repo,
  outputRoot,
  video,
  announcementPath,
  announcementText,
  root: projectRoot = root
} = {}) {
  const packageJson = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8'))
  const resolvedTag = tag ?? `v${packageJson.version}`
  if (!/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(resolvedTag)) {
    throw new Error('Release tag must use vMAJOR.MINOR.PATCH with an optional prerelease suffix')
  }
  if (resolvedTag !== `v${packageJson.version}`) {
    throw new Error(`Tag ${resolvedTag} does not match package.json version v${packageJson.version}`)
  }
  const version = resolvedTag.replace(/^v/, '')
  const outRoot = path.resolve(outputRoot ?? path.join(projectRoot, 'temp/qq-artifacts'))
  const outputDirectory = path.join(outRoot, resolvedTag)
  if (outputDirectory === projectRoot || !inside(outRoot, outputDirectory)) {
    throw new Error(`QQ 资源包输出目录不合法：${outputDirectory}`)
  }
  const resolvedReleaseDir = releaseDir ? path.resolve(releaseDir) : undefined
  if (resolvedReleaseDir && (inside(resolvedReleaseDir, outputDirectory) || inside(outputDirectory, resolvedReleaseDir))) {
    throw new Error('QQ 资源包输出目录不能与发布资产目录互相嵌套')
  }
  if (outputDirectory === resolvedReleaseDir) throw new Error('QQ 资源包输出目录不能等于发布资产目录')

  const notesFile = path.join(projectRoot, 'docs/releases', `${resolvedTag}.md`)
  const notesMarkdown = existsSync(notesFile) ? await readFile(notesFile, 'utf8') : undefined
  const notes = notesMarkdown === undefined
    ? { tag: resolvedTag, version, date: '', summary: '', highlights: [] }
    : parseReleaseNotes(notesMarkdown, resolvedTag)
  const announcement = resolveAnnouncement({
    root: projectRoot,
    tag: resolvedTag,
    notesMarkdown,
    announcementPath,
    announcementText
  })

  await rm(outputDirectory, { recursive: true, force: true })
  await mkdir(outputDirectory, { recursive: true })
  const uploadRoot = path.join(outputDirectory, '待上传')
  const installDirectory = path.join(uploadRoot, '安装包')
  await mkdir(installDirectory, { recursive: true })

  let source
  let verified
  if (resolvedReleaseDir) {
    verified = validateReleaseAssets(resolvedReleaseDir, resolvedTag)
    source = { kind: 'local-release-dir', path: resolvedReleaseDir }
  } else {
    const repoName = resolveRepo(repo)
    const cache = path.join(outRoot, '.cache', resolvedTag)
    await rm(cache, { recursive: true, force: true })
    await mkdir(cache, { recursive: true })
    downloadReleaseAssets({ tag: resolvedTag, directory: cache, repo: repoName })
    verified = validateReleaseAssets(cache, resolvedTag)
    source = { kind: 'github-release', repo: repoName }
  }

  const announcementFile = path.join(outputDirectory, 'announcement.txt')
  await writeFile(announcementFile, `${announcement.text}\n`, 'utf8')

  const stageDirectory = path.join(outputDirectory, '.pack-stage')
  await rm(stageDirectory, { recursive: true, force: true })
  await mkdir(stageDirectory, { recursive: true })
  try {
    const offlineName = `ModCrafting-Offline-${resolvedTag}.zip`
    const offline = verified.assets.find((asset) => asset.name === offlineName)
    if (!offline) throw new Error(`发布资产缺少 ${offlineName}`)
    const offlineEntries = readZip(readFileSync(offline.file))
    const prefix = `ModCrafting-Offline-${resolvedTag}/`
    const stripPrefix = offlineEntries.size > 0 && [...offlineEntries.keys()].every((name) => name.startsWith(prefix))
    for (const [entryName, bytes] of offlineEntries) {
      const relative = stripPrefix ? entryName.slice(prefix.length) : entryName
      if (!relative) continue
      const target = path.join(stageDirectory, relative)
      if (!inside(stageDirectory, target)) throw new Error(`离线包条目路径越界：${entryName}`)
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, bytes)
    }
    if (!existsSync(path.join(stageDirectory, 'install.cmd'))) {
      throw new Error('离线安装包缺少 install.cmd，无法生成 QQ 安装包')
    }
    const extrasDirectory = path.join(stageDirectory, '可选插件')
    await mkdir(extrasDirectory, { recursive: true })
    const extraNames = []
    for (const asset of verified.assets) {
      if (asset.name === offline.name) continue
      await cp(asset.file, path.join(extrasDirectory, asset.name))
      extraNames.push(asset.name)
    }
    const installNotes = buildInstallNotes({ tag: resolvedTag, version, notes, announcement: announcement.text })
    const installNotesName = installNotesNameFor(resolvedTag)
    await writeFile(path.join(stageDirectory, installNotesName), installNotes, 'utf8')

    const bundleName = bundleZipNameFor(resolvedTag)
    const bundleFile = path.join(installDirectory, bundleName)
    const packed = zipDirectory(stageDirectory, bundleFile, { compress: true })
    const bundleBytes = readFileSync(bundleFile)
    const bundleSha = sha256(bundleBytes)

    let videoInfo = null
    let videoDirectory = null
    if (video) {
      const videoSource = path.resolve(video)
      if (!existsSync(videoSource) || !statSync(videoSource).isFile()) throw new Error(`找不到演示视频：${videoSource}`)
      videoDirectory = path.join(uploadRoot, '演示视频')
      await mkdir(videoDirectory, { recursive: true })
      const videoFile = path.join(videoDirectory, videoNameFor(resolvedTag))
      await cp(videoSource, videoFile)
      const videoBytes = readFileSync(videoFile)
      videoInfo = { source: videoSource, file: videoFile, name: path.basename(videoFile), bytes: videoBytes.length, sha256: sha256(videoBytes) }
    }

    const receipt = {
      ok: true,
      tag: resolvedTag,
      version,
      date: notes.date,
      source,
      outputDirectory,
      announcement: {
        file: announcementFile,
        source: announcement.source,
        chars: announcement.chars,
        codePoints: announcement.codePoints,
        limit: MAX_ANNOUNCEMENT_CHARS,
        text: announcement.text
      },
      qqFolders: { install: QQ_FOLDERS.install, videos: QQ_FOLDERS.videos },
      retention: {
        keepLatestVersions: QQ_RETENTION_VERSIONS,
        policy: `每个 QQ 一级文件夹保留最近 ${QQ_RETENTION_VERSIONS} 个正式版（每版一个带版本号的文件）；上传新版本，超过 ${QQ_RETENTION_VERSIONS} 个版本时删除最老版本`
      },
      bundle: {
        file: bundleFile,
        name: bundleName,
        bytes: packed.bytes,
        sha256: bundleSha,
        entries: packed.files,
        layout: {
          entry: 'install.cmd',
          extrasDirectory: '可选插件',
          extras: extraNames,
          notes: installNotesName
        }
      },
      upload: {
        installDirectory,
        installFiles: [{ name: bundleName, bytes: packed.bytes, sha256: bundleSha }],
        videoDirectory,
        video: videoInfo
      }
    }
    await writeFile(path.join(outputDirectory, 'qq-kit.json'), `${JSON.stringify(receipt, null, 2)}\n`, 'utf8')
    return receipt
  } finally {
    await rm(stageDirectory, { recursive: true, force: true })
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: {
    tag: { type: 'string' },
    'release-dir': { type: 'string' },
    'output-root': { type: 'string' },
    repo: { type: 'string' },
    video: { type: 'string' },
    announcement: { type: 'string' },
    help: { type: 'boolean' }
  } })
  if (values.help) {
    console.log('Usage: release:qq [--tag vX.Y.Z] [--release-dir ABSOLUTE] [--output-root DIR] [--repo owner/name] [--video ABSOLUTE.mp4] [--announcement FILE]')
    console.log('Builds announcement.txt, 待上传/安装包/ModCrafting-<tag>.zip (offline-ready install + 可选插件/ + notes) and, with --video, 待上传/演示视频/.')
    console.log(`Each QQ top-level folder receives one file per release and keeps the latest ${QQ_RETENTION_VERSIONS} releases; without --release-dir the assets are downloaded from the published GitHub Release (gh).`)
    process.exit(0)
  }
  try {
    if (values['release-dir'] && !path.isAbsolute(values['release-dir'])) throw new Error('--release-dir must be an absolute path')
    const result = await buildQqKit({
      tag: values.tag,
      releaseDir: values['release-dir'],
      repo: values.repo,
      outputRoot: values['output-root'],
      video: values.video,
      announcementPath: values.announcement
    })
    console.log(JSON.stringify(result))
  } catch (error) {
    console.error(JSON.stringify({ ok: false, message: error.message }, null, 2))
    process.exitCode = 1
  }
}
