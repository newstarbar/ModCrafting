import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { createZip } from '../lib/zip.mjs'
import { parseLatestRelease, releaseVersionFromTag, trimNotes } from '../lib/releases.mjs'
import { makeBundle, makeHome, run, runAsync } from './helpers.mjs'

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

function zipOf(directory, prefix = '') {
  const entries = []
  const walk = (current, relative = '') => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name)
      const name = `${relative}${entry.name}`
      if (entry.isDirectory()) walk(file, `${name}/`)
      else entries.push([`${prefix}${name}`, fs.readFileSync(file)])
    }
  }
  walk(directory)
  return createZip(entries)
}

async function withServer(handler, fn) {
  const server = http.createServer(handler)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  try {
    return await fn(base)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

function releasePayload(version) {
  return JSON.stringify({
    tag_name: `v${version}`,
    name: `ModCrafting v${version}`,
    draft: false,
    prerelease: false,
    published_at: '2026-12-19T00:00:00Z',
    html_url: `https://github.com/newstarbar/ModCrafting/releases/tag/v${version}`,
    body: `## 更新\n- 新版本 ${version}\n`
  })
}

/** Serves the GitHub-shaped latest release API and download assets for one version. */
function releaseServer({ latest, assetsVersion = latest } = {}) {
  const zip = zipOf(makeBundle('update-target', assetsVersion), 'modcrafting-bundle/')
  const digest = sha256(zip)
  const hits = { api: 0, download: 0 }
  return {
    hits,
    handler(request, response) {
      if (request.url === '/repos/newstarbar/ModCrafting/releases/latest') {
        hits.api += 1
        response.writeHead(200, { 'content-type': 'application/json' }).end(latest === undefined ? releasePayload(assetsVersion) : latest)
        return
      }
      if (request.url === `/v${assetsVersion}/ModCrafting-MCP-v${assetsVersion}.zip`) {
        hits.download += 1
        response.writeHead(200).end(zip)
        return
      }
      if (request.url === `/v${assetsVersion}/ModCrafting-SHA256SUMS-v${assetsVersion}.txt`) {
        response.writeHead(200).end(`${digest}  ModCrafting-MCP-v${assetsVersion}.zip\n`)
        return
      }
      response.writeHead(404).end('missing')
    }
  }
}

test('release payload validation only accepts stable versions from this repository', () => {
  assert.equal(releaseVersionFromTag('v1.2.3'), '1.2.3')
  assert.equal(releaseVersionFromTag('v1.2.3-beta.1'), undefined)
  assert.equal(releaseVersionFromTag('../1.2.3'), undefined)
  assert.equal(parseLatestRelease(JSON.parse(releasePayload('2.0.0'))).version, '2.0.0')
  assert.equal(parseLatestRelease({ tag_name: 'v2.0.0', html_url: 'https://evil.example/release' }).url, undefined)
  assert.throws(() => parseLatestRelease({ tag_name: 'v2.0.0', prerelease: true }), /预发布/)
  assert.throws(() => parseLatestRelease({ tag_name: 'nightly' }), /稳定版本号/)
  assert.equal(trimNotes('x'.repeat(5000)).length, 4001)
})

test('update --check reports the latest version without writing anything', async () => {
  const server = releaseServer({ latest: releasePayload('9.9.9'), assetsVersion: '9.9.9' })
  await withServer(server.handler, async (base) => {
    const home = makeHome('check')
    const before = fs.existsSync(path.join(home, '.modcrafting', 'state.json'))
    const result = await runAsync(['update', '--check', '--json'], {
      home,
      env: { MODCRAFTING_RELEASE_API: base, MODCRAFTING_RELEASE_BASE: base, MODCRAFTING_NO_NETWORK: '' }
    })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.json.check, true)
    assert.equal(result.json.latest, '9.9.9')
    assert.equal(result.json.updateAvailable, true)
    assert.equal(result.json.release.url, 'https://github.com/newstarbar/ModCrafting/releases/tag/v9.9.9')
    assert.equal(result.json.release.notes, '## 更新\n- 新版本 9.9.9')
    assert.equal(server.hits.download, 0)
    assert.equal(fs.existsSync(path.join(home, '.modcrafting', 'state.json')), before)
  })
})

test('update discovers, downloads and installs the latest release, then becomes a no-op', async () => {
  const oldBundle = makeBundle('update-old', '9.8.0')
  const server = releaseServer({ latest: releasePayload('9.9.9'), assetsVersion: '9.9.9' })
  await withServer(server.handler, async (base) => {
    const home = makeHome('update')
    const env = { MODCRAFTING_RELEASE_API: base, MODCRAFTING_RELEASE_BASE: base, MODCRAFTING_NO_NETWORK: '' }
    const seeded = run(['install', '--host', 'cursor', '--bundle-dir', oldBundle, '--json'], { home })
    assert.equal(seeded.status, 0, seeded.stderr)
    assert.equal(seeded.json.bundle.version, '9.8.0')

    const updated = await runAsync(['update', '--json'], { home, env })
    assert.equal(updated.status, 0, updated.stderr)
    assert.equal(updated.json.command, 'update')
    assert.equal(updated.json.upToDate, false)
    assert.equal(updated.json.bundle.version, '9.9.9')
    assert.equal(updated.json.previous.cursor, '9.8.0')
    assert.equal(server.hits.download, 1)

    const state = JSON.parse(fs.readFileSync(path.join(home, '.modcrafting', 'state.json'), 'utf8'))
    assert.equal(state.installs.cursor.bundleVersion, '9.9.9')
    const configFile = state.installs.cursor.configFile
    const config = JSON.parse(fs.readFileSync(configFile, 'utf8'))
    const entry = config.mcpServers['modcrafting-fabric'].args[0]
    assert.match(entry.replace(/\\/g, '/'), /versions\/9\.9\.9\/dist\/mcp-server\.js$/)
    assert.equal(fs.existsSync(path.join(home, '.modcrafting', 'versions', '9.9.9', 'bundle.json')), true)

    const again = await runAsync(['update', '--json'], { home, env })
    assert.equal(again.status, 0, again.stderr)
    assert.equal(again.json.upToDate, true)
    assert.equal(again.json.latest, '9.9.9')
    assert.equal(server.hits.download, 1)
  })
})

test('update --json fails cleanly on a non-stable tag and never downloads', async () => {
  const server = releaseServer({ latest: JSON.stringify({ tag_name: 'v9.9.9-rc.1', draft: false, prerelease: false }), assetsVersion: '9.9.9' })
  await withServer(server.handler, async (base) => {
    const home = makeHome('bad-tag')
    const result = await runAsync(['update', '--json'], {
      home,
      env: { MODCRAFTING_RELEASE_API: base, MODCRAFTING_RELEASE_BASE: base, MODCRAFTING_NO_NETWORK: '' }
    })
    assert.equal(result.status, 4)
    assert.equal(result.json.ok, false)
    assert.equal(server.hits.download, 0)
  })
})

test('offline update without a pinned version explains the next step', async () => {
  const home = makeHome('offline-update')
  const result = run(['update', '--json'], { home })
  assert.equal(result.status, 4)
  assert.match(result.json.message, /bundle-version/)
})
