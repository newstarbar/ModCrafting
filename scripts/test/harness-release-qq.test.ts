import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MAX_ANNOUNCEMENT_CHARS,
  QQ_FOLDERS,
  QQ_RETENTION_VERSIONS,
  announcementFromNotes,
  buildQqKit,
  bundleZipNameFor,
  parseReleaseNotes,
  qqAssetNames,
  resolveAnnouncement,
  sumsNameFor,
  validateAnnouncement,
  validateReleaseAssets,
  videoNameFor
} from '../release/qq-kit.mjs'
import { createZip, readZip } from '../../packages/modcrafting-cli/lib/zip.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('curated v1.0.0 QQ announcement fits the 1-600 character limit and names the single install pack', () => {
  const result = resolveAnnouncement({ root, tag: 'v1.0.0' })
  assert.equal(result.source, 'docs/releases/qq/v1.0.0.txt')
  assert.ok(result.chars <= MAX_ANNOUNCEMENT_CHARS, `announcement is ${result.chars} chars`)
  assert.ok(result.chars > 300, 'curated announcement should carry the release highlights')
  assert.match(result.text, /^ModCrafting v1\.0\.0 正式发布/)
  assert.ok(result.text.includes('开发过程回放'))
  assert.ok(result.text.includes('1080p 60fps MP4'))
  assert.ok(result.text.includes(`群文件「${QQ_FOLDERS.install}」`))
  assert.ok(result.text.includes('ModCrafting-v1.0.0.zip'))
  assert.ok(!result.text.includes('Qoder'), 'announcement should not single out one host')
  assert.ok(result.text.includes('npx -y modcrafting@1.0.0 install --auto --json'))
  assert.ok(result.text.includes('https://github.com/newstarbar/ModCrafting/releases/tag/v1.0.0'))
})

test('validateAnnouncement rejects empty or over-long announcements', () => {
  assert.throws(() => validateAnnouncement('   \n'), /不能为空/)
  assert.throws(() => validateAnnouncement('字'.repeat(MAX_ANNOUNCEMENT_CHARS + 1)), /最多 600 字/)
  const ok = validateAnnouncement('公告\r\n第二行  ')
  assert.equal(ok.text, '公告\n第二行')
  assert.equal(ok.chars, ok.text.length)
})

test('release notes parser keeps real v1.0.0 highlights, nested details and date', () => {
  const notes = parseReleaseNotes(readFileSync(path.join(root, 'docs/releases/v1.0.0.md'), 'utf8'), 'v1.0.0')
  assert.equal(notes.date, '2026-12-31')
  assert.ok(notes.summary.includes('开发过程回放'))
  const playback = notes.highlights.find((item: any) => item.section === '新增' && item.title.includes('开发过程回放'))
  assert.ok(playback, 'missing 开发过程回放 highlight')
  assert.ok(playback.sub.length > 0, 'nested detail bullets should be captured')
  assert.ok(notes.highlights.some((item: any) => item.section === '变更' && item.title.includes('源码图谱片段')))
  assert.ok(notes.highlights.some((item: any) => item.section === '变更' && item.title.includes('品牌 Logo')))
  assert.ok(!notes.highlights.some((item: any) => item.section === '下载安装' || item.section === '验证范围'))
})

test('announcement fallback from release notes stays within budget and clamps long notes', () => {
  const notes = parseReleaseNotes(readFileSync(path.join(root, 'docs/releases/v1.0.0.md'), 'utf8'), 'v1.0.0')
  const text = announcementFromNotes(notes, { tag: 'v1.0.0' })
  const checked = validateAnnouncement(text)
  assert.ok(checked.chars <= MAX_ANNOUNCEMENT_CHARS)
  assert.match(text, /^ModCrafting v1\.0\.0 已发布/)
  assert.ok(text.includes('开发过程回放'))
  assert.ok(text.includes('npx -y modcrafting@1.0.0 install --auto --json'))
  assert.ok(!text.includes('Qoder'))
  assert.ok(text.includes(`群文件「${QQ_FOLDERS.install}」`))
  assert.ok(text.includes('ModCrafting-v1.0.0.zip'))

  const many = Array.from({ length: 9 }, (_, index) =>
    `- **超长特性 ${index}** — ${'这是一段很长的更新说明文字，用来测试自动公告在超过六百字时会被收敛。'.repeat(3)}`).join('\n')
  const synthetic = `# ModCrafting v9.9.9\n\n> 摘要\n\n| 项目 | 值 |\n|---|---|\n| 发布日期 | 2027-01-01 |\n\n## ✨ 新增\n${many}\n`
  const parsed = parseReleaseNotes(synthetic, 'v9.9.9')
  assert.equal(parsed.date, '2027-01-01')
  const bounded = announcementFromNotes(parsed, { tag: 'v9.9.9' })
  assert.ok(bounded.length <= MAX_ANNOUNCEMENT_CHARS, `bounded announcement is ${bounded.length} chars`)
  assert.ok(bounded.startsWith('ModCrafting v9.9.9 已发布'))
  assert.ok(bounded.includes('超长特性 0'))
  assert.ok(bounded.includes('npx -y modcrafting@9.9.9 install --auto --json'))
  assert.ok(bounded.includes('https://github.com/newstarbar/ModCrafting/releases/tag/v9.9.9'))
})

test('buildQqKit produces one single-file install pack per version plus optional video', async () => {
  const sandbox = mkdtempSync(path.join(root, 'temp/qq-unit-'))
  try {
    const packageJson = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
    const tag = `v${packageJson.version}`
    const version = packageJson.version
    const releaseDir = path.join(sandbox, 'release')
    mkdirSync(releaseDir, { recursive: true })
    const names: string[] = qqAssetNames(tag)
    const offlineEntries: [string, Buffer][] = [
      [`ModCrafting-Offline-${tag}/install.cmd`, Buffer.from('@echo fixture install\r\n')],
      [`ModCrafting-Offline-${tag}/cli/bin/modcrafting.mjs`, Buffer.from('console.log("fixture cli")\n'.repeat(40))],
      [`ModCrafting-Offline-${tag}/bundle/bundle.json`, Buffer.from(JSON.stringify({ version, files: {} }))]
    ]
    const contents = new Map<string, Buffer>()
    contents.set(names[0], createZip(offlineEntries, { compress: true }))
    for (const [index, name] of names.slice(1).entries()) contents.set(name, Buffer.from(`asset ${index} ${name} `.repeat(30)))
    const extra = [`ModCrafting-Agent-Packs-${tag}.zip`, `ModCrafting-Release-Info-${tag}.json`]
    for (const name of extra) contents.set(name, Buffer.from(`extra asset ${name} `.repeat(20)))
    const sumLines = [...contents.entries()].map(([name, bytes]) =>
      `${createHash('sha256').update(bytes).digest('hex')}  ${name}`)
    const sumsBytes = Buffer.from(`${sumLines.join('\n')}\n`)
    writeFileSync(path.join(releaseDir, sumsNameFor(tag)), sumsBytes)
    for (const [name, bytes] of contents) writeFileSync(path.join(releaseDir, name), bytes)

    const videoSource = path.join(sandbox, 'promo.mp4')
    writeFileSync(videoSource, Buffer.from('demo-video-bytes-'.repeat(64)))
    const outputRoot = path.join(sandbox, 'out')
    const receipt = await buildQqKit({ root, tag, releaseDir, outputRoot, video: videoSource })

    assert.equal(receipt.ok, true)
    assert.equal(receipt.tag, tag)
    assert.equal(receipt.source.kind, 'local-release-dir')
    assert.equal(receipt.announcement.source, 'docs/releases/qq/v1.0.0.txt')
    assert.ok(receipt.announcement.chars <= MAX_ANNOUNCEMENT_CHARS)
    assert.equal(readFileSync(receipt.announcement.file, 'utf8').trim(), receipt.announcement.text)

    // Exactly one file for the QQ install folder, named with the version.
    const installDir: string = receipt.upload.installDirectory
    assert.equal(path.basename(installDir), '安装包')
    assert.equal(path.basename(path.dirname(installDir)), '待上传')
    assert.deepEqual(receipt.upload.installFiles.map((entry: any) => entry.name), [bundleZipNameFor(tag)])
    assert.equal(bundleZipNameFor(tag), `ModCrafting-${tag}.zip`)
    assert.equal(path.basename(receipt.bundle.file), bundleZipNameFor(tag))
    assert.equal(receipt.bundle.file, path.join(installDir, bundleZipNameFor(tag)))
    assert.deepEqual(readdirSync(installDir), [bundleZipNameFor(tag)])

    // The pack extracts once: offline install is at the root, other host zips live under 可选插件/.
    const zipBytes = readFileSync(receipt.bundle.file)
    const entries: Map<string, Buffer> = readZip(zipBytes)
    const notesName = `ModCrafting-更新说明-${tag}.txt`
    const expectedEntries = [
      'install.cmd',
      'cli/bin/modcrafting.mjs',
      'bundle/bundle.json',
      notesName,
      ...[...names.slice(1), sumsNameFor(tag)].map((name) => `可选插件/${name}`)
    ].sort()
    assert.deepEqual([...entries.keys()].sort(), expectedEntries)
    assert.ok(entries.get('install.cmd')!.equals(offlineEntries[0][1]))
    assert.ok(entries.get('cli/bin/modcrafting.mjs')!.equals(offlineEntries[1][1]))
    for (const name of names.slice(1)) assert.ok(entries.get(`可选插件/${name}`)!.equals(contents.get(name)!))
    assert.ok(entries.get(`可选插件/${sumsNameFor(tag)}`)!.equals(sumsBytes))
    assert.ok(!entries.has(`可选插件/ModCrafting-Offline-${tag}.zip`), 'offline zip should be unpacked, not nested')
    for (const name of extra) assert.ok(![...entries.keys()].some((entry) => entry.includes(name)), `${name} stays on GitHub only`)

    const notesText = entries.get(notesName)!.toString('utf8')
    assert.ok(notesText.includes(`ModCrafting-${tag}.zip`))
    assert.ok(notesText.includes('install.cmd'))
    assert.ok(notesText.includes('可选插件'))
    assert.ok(notesText.includes(`ModCrafting-Qoder-Plugin-${tag}.zip`))
    assert.ok(notesText.includes(`npx -y modcrafting@${version} install --auto --json`))
    assert.ok(notesText.includes('开发过程回放'))
    assert.ok(notesText.includes(`QQ 群文件位置：「${QQ_FOLDERS.install}」`))
    assert.ok(notesText.includes(`各保留最近 ${QQ_RETENTION_VERSIONS} 个正式版`))

    const rawTotal = [...entries.values()].reduce((total, bytes) => total + bytes.length, 0)
    assert.ok(receipt.bundle.bytes < rawTotal, `bundle ${receipt.bundle.bytes} should be smaller than raw ${rawTotal}`)
    assert.equal(receipt.bundle.sha256, createHash('sha256').update(zipBytes).digest('hex'))

    // One video file for the videos folder, renamed with the version.
    assert.equal(path.basename(receipt.upload.videoDirectory!), '演示视频')
    assert.equal(path.basename(path.dirname(receipt.upload.videoDirectory!)), '待上传')
    assert.equal(receipt.upload.video?.name, videoNameFor(tag))
    assert.ok(existsSync(receipt.upload.video.file))
    assert.ok(readFileSync(receipt.upload.video.file).equals(readFileSync(videoSource)))

    const storedReceipt = JSON.parse(readFileSync(path.join(receipt.outputDirectory, 'qq-kit.json'), 'utf8'))
    assert.deepEqual(storedReceipt.bundle, receipt.bundle)
    assert.equal(receipt.retention.keepLatestVersions, 2)
    assert.equal(QQ_RETENTION_VERSIONS, 2)
    assert.ok(receipt.retention.policy.includes('删除最老版本'))
    assert.deepEqual(storedReceipt.bundle.layout.extras, [...names.slice(1), sumsNameFor(tag)])
    assert.ok(!existsSync(path.join(receipt.outputDirectory, '.pack-stage')), 'staging folder should be cleaned up')
    assert.ok(!existsSync(path.join(installDir, `ModCrafting-更新说明-${tag}.txt`)), 'notes live inside the pack, not beside it')

    const tampered = path.join(sandbox, 'tampered')
    mkdirSync(tampered, { recursive: true })
    for (const name of [...names, sumsNameFor(tag)]) cpSync(path.join(releaseDir, name), path.join(tampered, name))
    writeFileSync(path.join(tampered, names[0]), Buffer.from('tampered'))
    assert.throws(() => validateReleaseAssets(tampered, tag), /SHA-256/)

    const incomplete = path.join(sandbox, 'incomplete')
    mkdirSync(incomplete, { recursive: true })
    for (const name of [...names.slice(1), sumsNameFor(tag)]) cpSync(path.join(releaseDir, name), path.join(incomplete, name))
    assert.throws(() => validateReleaseAssets(incomplete, tag), /发布资产缺少/)
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})
