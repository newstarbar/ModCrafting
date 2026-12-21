import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { encodePng } from '../../packages/modcrafting-core/src/index.ts'
import { startTextureWorkbench } from '../../plugins/modcrafting-fabric/src/texture-workbench-server.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

async function fixture() {
  const base = await mkdtemp(path.join(os.tmpdir(), 'modcrafting-texture-studio-'))
  const project = path.join(base, 'project')
  const resources = path.join(project, 'src/main/resources')
  await mkdir(path.join(project, 'src/main/java/example'), { recursive: true })
  await mkdir(path.join(resources, 'assets/texture_only/textures/item'), { recursive: true })
  await mkdir(path.join(resources, 'assets/texture_only/lang'), { recursive: true })
  await writeFile(path.join(resources, 'fabric.mod.json'), JSON.stringify({ schemaVersion: 1, id: 'texture_only', version: '0.0.0', environment: '*', depends: { minecraft: '~1.21.4' } }))
  await writeFile(path.join(project, 'gradle.properties'), 'minecraft_version=1.21.4\n')
  await writeFile(path.join(project, 'gradlew.bat'), '@echo off\r\n')
  await writeFile(path.join(project, 'src/main/java/example/ExampleMod.java'), 'public class ExampleMod {}\n')
  await writeFile(path.join(resources, 'assets/texture_only/lang/en_us.json'), JSON.stringify({ item: 'Example' }))
  await writeFile(path.join(resources, 'recipe_keep.json'), JSON.stringify({ type: 'minecraft:crafting_shaped' }))
  return { base, project, dataRoot: path.join(base, 'data') }
}

async function snapshot(dir: string, prefix = ''): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) for (const [key, value] of await snapshot(full, relative)) out.set(key, value)
    else out.set(relative, createHash('sha256').update(await readFile(full)).digest('hex'))
  }
  return out
}

function pixelsBase64(values: [number, number, number, number]): string {
  const data = Buffer.alloc(16 * 16 * 4)
  for (let index = 0; index < 16 * 16; index += 1) data.set(values, index * 4)
  return data.toString('base64')
}

test('standalone texture workbench exposes only texture operations and leaves non-texture project files untouched', async (t) => {
  const f = await fixture()
  const workbench = await startTextureWorkbench({
    paths: { dataRoot: f.dataRoot, knowledgeRoot: path.join(f.dataRoot, 'knowledge'), assetsRoot: path.join(f.dataRoot, 'assets'), reportsRoot: path.join(f.dataRoot, 'reports'), logsRoot: path.join(f.dataRoot, 'logs') },
    version: 'test', assets: { html: '<!doctype html><title>texture</title>', js: 'export {}', css: '' }
  })
  t.after(async () => { await workbench.close() })
  const link = new URL(workbench.urlFor(f.project))
  const hash = new URLSearchParams(link.hash.slice(1))
  const token = hash.get('token')!
  assert.equal(hash.get('project'), f.project)
  const before = await snapshot(f.project)

  const staticPage = await fetch(`${link.origin}/`)
  assert.equal(staticPage.status, 200)
  assert.match(await staticPage.text(), /texture/)

  const unauthorized = await fetch(`${link.origin}/api/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  assert.equal(unauthorized.status, 401)
  const crossSite = await fetch(`${link.origin}/api/action`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}'
  })
  assert.equal(crossSite.status, 403)

  const call = async (action: unknown) => {
    const response = await fetch(`${link.origin}/api/action`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(action)
    })
    return { status: response.status, body: await response.json() as any }
  }

  const opened = await call({ operation: 'project', projectPath: f.project })
  assert.equal(opened.body.project.valid, true)
  assert.equal(opened.body.project.modId, 'texture_only')
  const listed = await call({ operation: 'native_textures', projectPath: f.project })
  assert.deepEqual(listed.body.textures, [])

  const saved = await call({ operation: 'native_texture_save', projectPath: f.project, texturePath: 'item/test_sword', width: 16, height: 16, pixelsBase64: pixelsBase64([200, 60, 40, 255]), expectedRevision: null })
  assert.equal(saved.body.ok, true)
  assert.match(saved.body.revision, /^[a-f0-9]{64}$/)
  const read = await call({ operation: 'native_texture_read', projectPath: f.project, texturePath: 'item/test_sword' })
  assert.equal(read.body.exists, true)

  const png = encodePng({ width: 16, height: 16, data: new Uint8ClampedArray(16 * 16 * 4).fill(180) })
  const upload = await fetch(`${link.origin}/api/texture-source`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'image/png' }, body: png })
  assert.equal(upload.status, 200)
  const sourceToken = (await upload.json() as any).sourceToken as string
  const imported = await call({ operation: 'texture', request: { action: 'import', projectPath: f.project, textureId: 'texture_only:item/ai_blade', sourceToken, options: { size: 16 } } })
  assert.equal(imported.body.ok, true)
  assert.ok(imported.body.candidateId)
  const prompt = await call({ operation: 'texture', request: { action: 'prompt', projectPath: f.project, description: '红色长剑', size: 16 } })
  assert.equal(prompt.body.ok, true)
  assert.match(prompt.body.target.textureId, /^texture_only:item\//)

  const bind = await call({ operation: 'texture', request: { action: 'bind', projectPath: f.project, contentId: 'texture_only:item', textureId: 'texture_only:item/ai_blade', expectedRevision: null } })
  assert.equal(bind.status, 400)
  assert.equal(bind.body.code, 'TEXTURE_BIND_UNAVAILABLE')
  const forbidden = await call({ operation: 'build', projectPath: f.project })
  assert.equal(forbidden.status, 400)
  const forbiddenEdit = await call({ operation: 'content', request: { action: 'save', projectPath: f.project } })
  assert.equal(forbiddenEdit.status, 400)

  const after = await snapshot(f.project)
  const texturePrefix = 'src/main/resources/assets/texture_only/textures/'
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter((file) => before.get(file) !== after.get(file))
  assert.ok(changed.includes(`${texturePrefix}item/test_sword.png`), 'the saved texture must be written')
  assert.ok(changed.every((file) => file.startsWith(texturePrefix)), `only texture files may change, also changed: ${changed.filter((file) => !file.startsWith(texturePrefix)).join(', ')}`)
  assert.equal(before.get('src/main/java/example/ExampleMod.java'), after.get('src/main/java/example/ExampleMod.java'))
  assert.equal(before.get('src/main/resources/assets/texture_only/lang/en_us.json'), after.get('src/main/resources/assets/texture_only/lang/en_us.json'))
})

test('dedicated texture plugin builds with two tools and its workbench tool returns a usable local link', async () => {
  const out = await mkdtemp(path.join(os.tmpdir(), 'modcrafting-texture-plugin-'))
  const build = spawnSync(process.execPath, [path.join(root, 'scripts/plugin/build-texture.mjs'), `--out-dir=${out}`], { cwd: root, encoding: 'utf8', timeout: 120_000, windowsHide: true })
  assert.equal(build.status, 0, `${build.stdout}\n${build.stderr}`)
  const manifest = JSON.parse(await readFile(path.join(out, '.codex-plugin/plugin.json'), 'utf8'))
  const config = JSON.parse(await readFile(path.join(out, '.mcp.json'), 'utf8'))
  const edition = JSON.parse(await readFile(path.join(out, 'texture-edition.json'), 'utf8'))
  assert.equal(manifest.name, 'modcrafting-texture')
  assert.equal(manifest.skills, './skills/')
  assert.deepEqual(edition.tools, ['mod_texture', 'texture_workbench'])
  assert.ok(edition.webBytes.js < 400_000, `texture UI unexpectedly large: ${edition.webBytes.js}`)
  assert.deepEqual((await readdir(path.join(out, 'skills'))).sort(), ['texture-authoring'])
  assert.deepEqual(config.mcpServers['modcrafting-texture'].args, ['./dist/texture-server.js'])

  const f = await fixture()
  const env = { ...process.env, MODCRAFTING_TEXTURE_DATA: path.join(out, 'data') }
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(out, config.mcpServers['modcrafting-texture'].args[0])], cwd: out, env, stderr: 'pipe' })
  const client = new Client({ name: 'texture-edition-test', version: '1.0.0' }, { versionNegotiation: { mode: 'legacy' } })
  try {
    await client.connect(transport)
    const { tools } = await client.listTools()
    assert.deepEqual(tools.map((tool) => tool.name).sort(), ['mod_texture', 'texture_workbench'])
    const response = await client.callTool({ name: 'texture_workbench', arguments: { projectPath: f.project, open: false } }) as any
    assert.equal(response.structuredContent.ok, true, JSON.stringify(response))
    const browserUrl = new URL(response.structuredContent.browserUrl)
    const token = new URLSearchParams(browserUrl.hash.slice(1)).get('token')!
    const page = await fetch(`${browserUrl.origin}/`)
    assert.equal(page.status, 200)
    const state = await fetch(`${browserUrl.origin}/api/action`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ operation: 'project', projectPath: f.project })
    })
    assert.equal((await state.json() as any).project.modId, 'texture_only')
    const listed = await client.callTool({ name: 'mod_texture', arguments: { action: 'list', projectPath: f.project } }) as any
    assert.deepEqual(listed.structuredContent.textures, [])
  } finally {
    await client.close().catch(() => {})
  }
})
