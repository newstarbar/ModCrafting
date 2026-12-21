import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, writeFile, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Client, isJSONRPCRequest, isJSONRPCNotification, isJSONRPCResultResponse, isJSONRPCErrorResponse } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import Ajv from 'ajv/dist/2020.js'
import { validatePlugin } from './validate.mjs'
import { EXPECTED_ALL_TOOL_COUNT, EXPECTED_TOOL_COUNT } from './tool-count.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const source = path.resolve(process.argv[2] || path.join(root, 'temp/plugin-artifacts/modcrafting-fabric'))
validatePlugin(source, true)
const scope = await mkdtemp(path.join(os.tmpdir(), 'modcrafting-mcp-smoke-'))
const stage = path.join(scope, 'plugin')
await cp(source, stage, { recursive: true })
const { manifest, config } = validatePlugin(stage, true)
const serverConfig = config.mcpServers['modcrafting-fabric']
const entry = path.resolve(stage, serverConfig.cwd, serverConfig.args[0])
const guard = path.join(scope, 'isolate.mjs')
await writeFile(guard, `import { registerHooks } from 'node:module';\nimport { fileURLToPath } from 'node:url';\nimport path from 'node:path';\nconst allowed = ${JSON.stringify(stage + path.sep)};\nregisterHooks({ resolve(specifier, context, next) { const value = next(specifier, context); if (value.url.startsWith('file:') && !fileURLToPath(value.url).startsWith(allowed)) throw new Error('MODULE_OUTSIDE_STAGE'); return value; } });\n`)

async function bounded(work, label, timeout = 8000) {
  let timer
  try { return await Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`HARD_TIMEOUT: ${label}`)), timeout) })]) }
  finally { clearTimeout(timer) }
}

class AuditedTransport extends StdioClientTransport {
  wire = ''
  diagnostics = ''
  sent = []
  async start() {
    await super.start()
    this.child = this._process
    this.exit = new Promise((resolve) => this.child.once('exit', (code, signal) => resolve({ code, signal })))
    this.child.stdout.on('data', (chunk) => { this.wire += chunk })
  }
  async send(message) { this.sent.push(message); return super.send(message) }
  audit() {
    for (const line of this.wire.trim().split('\n').filter(Boolean)) {
      const message = JSON.parse(line)
      assert.ok(isJSONRPCRequest(message) || isJSONRPCNotification(message) || isJSONRPCResultResponse(message) || isJSONRPCErrorResponse(message), 'stdout must contain only SDK-valid JSON-RPC')
    }
  }
}

async function session(env, use, args = ['--import', pathToFileURL(guard).href, entry]) {
  const transport = new AuditedTransport({ command: process.execPath, args, cwd: scope, env: { ...env, MODCRAFTING_WORKBENCH_STANDBY: '0' }, stderr: 'pipe' })
  transport.stderr.on('data', (chunk) => { transport.diagnostics += chunk })
  const client = new Client({ name: 'modcrafting-protocol-smoke', version: '1.0.0' }, { versionNegotiation: { mode: 'legacy' } })
  client.onerror = () => {}
  try {
    await bounded(client.connect(transport), 'initialize')
    return await use(client, transport)
  } catch (error) {
    if (transport.diagnostics.includes('INVALID_DATA_DIRECTORY')) error.message = 'INVALID_DATA_DIRECTORY: startup rejected'
    else if (transport.diagnostics) process.stderr.write(transport.diagnostics)
    throw error
  } finally {
    await bounded(client.close(), 'close', 5000).catch(() => { transport.child?.kill('SIGKILL') })
    if (transport.child && transport.child.exitCode === null && transport.child.signalCode === null) transport.child.kill('SIGKILL')
    if (transport.exit) await bounded(transport.exit, 'owned child exit', 3000)
    transport.audit()
  }
}

const data = path.join(scope, 'data')
const fixtures = path.join(scope, 'fixtures')
await mkdir(fixtures)
for (const valid of [true, false]) {
  const project = path.join(fixtures, valid ? 'valid' : 'invalid')
  await mkdir(path.join(project, 'src/main/resources'), { recursive: true })
  await writeFile(path.join(project, 'src/main/resources/fabric.mod.json'), valid ? JSON.stringify({ schemaVersion: 1, id: 'smoke_fixture', version: '0.0.0', environment: '*', depends: { minecraft: '~1.21.4' } }) : '{invalid JSON')
  await writeFile(path.join(project, 'gradlew.bat'), '@echo off\r\nexit /b 99\r\n')
  await writeFile(path.join(project, 'gradle.properties'), 'minecraft_version=1.21.4\n')
}
const textureSource = path.join(fixtures, 'texture.png')
await writeFile(textureSource, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAI0lEQVR4XmP4z/D/PyV4OBowLeoEXoyuftSA4WkAqXgYGAAAJELrn3xHf+oAAAAASUVORK5CYII=', 'base64'))
const call = async (client, name, args = {}) => {
  const value = await bounded(client.callTool({ name, arguments: args }), `tools/call ${name}`)
  return value.structuredContent || JSON.parse(value.content.find((entry) => entry.type === 'text').text)
}

let toolCount = 0, sessionId
await session({ MODCRAFTING_DATA: data, PATH: fixtures, JAVA_HOME: path.join(scope, 'missing-jdk'), MODCRAFTING_JAVA_HOME: '' }, async (client, transport) => {
  assert.equal(client.getServerVersion().version, manifest.version)
  assert.ok(transport.sent.some((message) => message.method === 'initialize'))
  assert.ok(transport.sent.some((message) => message.method === 'notifications/initialized'))
  const { tools } = await bounded(client.listTools(), 'tools/list')
  toolCount = tools.length
  assert.equal(toolCount, EXPECTED_TOOL_COUNT, 'default core tool count differs from EXPECTED_TOOL_COUNT')
  const coreSource = [
    await readFile(path.join(root, 'plugins/modcrafting-fabric/src/tools/core-tools.ts'), 'utf8'),
    await readFile(path.join(root, 'plugins/modcrafting-fabric/src/tools/source-tools.ts'), 'utf8')
  ].join('\n')
  assert.equal((coreSource.match(/\bregisterTool\('/g) || []).length, EXPECTED_TOOL_COUNT, 'EXPECTED_TOOL_COUNT is stale')

  const names = tools.map((tool) => tool.name)
  assert.equal(new Set(names).size, names.length)
  for (const name of ['mod_session', 'mod_workbench', 'mod_plan', 'mod_environment', 'mod_project', 'mod_api_lookup', 'mod_source', 'mod_validate', 'mod_build', 'mod_texture', 'mod_model', 'mod_data', 'mc_client', 'mc_control', 'mc_observe', 'mc_test']) {
    assert.ok(names.includes(name), `Missing core tool ${name}`)
  }

  const ajv = new Ajv({ strict: false, validateFormats: false })
  for (const tool of tools) {
    assert.equal(ajv.validateSchema(tool.inputSchema), true, `Invalid schema: ${tool.name}`)
    assert.ok(typeof tool.title === 'string' && tool.title.length > 0, `Missing title: ${tool.name}`)
    assert.ok(tool.annotations, `Missing annotations: ${tool.name}`)
    for (const hint of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) {
      assert.equal(typeof tool.annotations[hint], 'boolean', `annotations.${hint} must be boolean: ${tool.name}`)
    }
  }
  assert.equal(tools.filter((tool) => tool.annotations.readOnlyHint).length, 3)
  assert.deepEqual(tools.filter((tool) => tool.annotations.destructiveHint).map((tool) => tool.name).sort(), ['mc_control', 'mc_test'])

  const { resources } = await bounded(client.listResources(), 'resources/list')
  assert.equal(resources.length, 4, 'exactly four UI cards are expected')
  for (const resource of resources) {
    assert.match(resource.uri, /^ui:\/\/modcrafting\/[a-z]+\.html$/)
    assert.equal(resource.mimeType, 'text/html;profile=mcp-app')
    const read = await bounded(client.readResource({ uri: resource.uri }), `resources/read ${resource.uri}`)
    const html = read.contents[0].text
    assert.ok(Buffer.byteLength(html) < 256 * 1024, 'the host stops inlining HTML above 256KB')
    assert.ok(html.includes('<div id="root">'), 'the card needs a mount point')
    assert.equal(/<script src=|<link\b|src="https?:|href="https?:/.test(html), false, 'cards must be self-contained')
  }

  // Always-on workbench + environment status
  const environment = await call(client, 'mod_environment', { action: 'status' })
  assert.equal(environment.platform, process.platform)
  assert.equal(environment.target.minecraft, '1.21.4')
  assert.equal(environment.java.ok, false)
  assert.ok(environment.browserUrl, 'workbench must be enabled by default and return a ready browserUrl')
  const envUrl = new URL(environment.browserUrl)
  const envFrag = new URLSearchParams(envUrl.hash.slice(1))
  assert.match(envFrag.get('sessionId') || '', /^[0-9a-f-]{36}$/i)
  assert.match(envFrag.get('backendId') || '', /^[0-9a-f-]{36}$/i)

  // Code-First Mojmap scaffold + scan + native textures + models + lang + validate
  const newProject = path.join(scope, 'code-first-mod')
  const created = await call(client, 'mod_project', { action: 'scaffold', projectPath: newProject, modId: 'smoke_cf', modName: 'Smoke CF' })
  assert.equal(created.project.valid, true)
  assert.equal(created.mapping, 'mojmap')
  assert.equal((await readFile(path.join(newProject, 'gradle/wrapper/gradle-wrapper.jar'))).subarray(0, 2).toString(), 'PK')
  assert.match(await readFile(path.join(newProject, 'gradle/wrapper/gradle-wrapper.properties'), 'utf8'), /distributionSha256Sum=[a-f0-9]{64}/)

  const scanned = await call(client, 'mod_project', { action: 'scan', projectPath: newProject })
  assert.equal(scanned.ok, true)
  assert.equal(scanned.index.mapping, 'mojmap')
  assert.ok(scanned.index.javaFiles.length >= 4)

  const valOk = await call(client, 'mod_validate', { projectPath: newProject })
  assert.equal(valOk.ok, true)

  sessionId = (await call(client, 'mod_session', { action: 'create', name: 'MCP protocol smoke', projectPath: newProject })).session.sessionId
  const wb = await call(client, 'mod_workbench', { sessionId, projectPath: newProject, view: 'overview', open: false })
  assert.equal(wb.ok, true)
  assert.ok(wb.browserUrl)

  // Native texture save + read across arbitrary category (block)
  const savedTex = await call(client, 'mod_texture', { action: 'save', projectPath: newProject, texturePath: 'block/smoke_ore', width: 16, height: 16, pngBase64: (await readFile(textureSource)).toString('base64'), expectedRevision: null })
  assert.equal(savedTex.saved, true)
  const listedTex = await call(client, 'mod_texture', { action: 'list', projectPath: newProject })
  assert.equal(listedTex.textures.length, 1)

  // Native model save + resolve
  const savedModel = await call(client, 'mod_model', { action: 'save_model', projectPath: newProject, modelId: 'block/smoke_ore', json: { parent: 'minecraft:block/cube_all', textures: { all: 'smoke_cf:block/smoke_ore' } }, expectedRevision: null })
  assert.equal(savedModel.saved, true)
  const resolvedModel = await call(client, 'mod_model', { action: 'read_model', projectPath: newProject, modelId: 'block/smoke_ore' })
  assert.equal(resolvedModel.elements.length, 1)

  // Recipe catalog works without minecraft-data downloaded
  const catalog = await call(client, 'mod_data', { action: 'recipe_catalog', projectPath: newProject })
  assert.equal(catalog.ok, true)
  assert.ok(catalog.items.length >= 25)

  // Cold docs / knowledge still report ASSET_NOT_READY without downloading
  const coldDocs = await call(client, 'mod_api_lookup', { action: 'docs', query: 'registry' })
  assert.equal(coldDocs.ok, false)
  assert.equal(coldDocs.code, 'ASSET_NOT_READY')
  const coldData = await call(client, 'mod_api_lookup', { action: 'vanilla_data', kind: 'item', query: 'stone', projectPath: path.join(fixtures, 'valid') })
  assert.equal(coldData.ok, false)
  assert.deepEqual(await readdir(path.join(data, 'knowledge')), [])
  assert.deepEqual(await readdir(path.join(data, 'assets')), [])

  // Deterministic test gates
  const template = await call(client, 'mc_test', { action: 'template', featureType: 'new_item' })
  assert.equal(template.spec.version, 2)
  const gameSpec = { version: 2, id: 'smoke_game', featureType: 'new_item', subject: {}, setup: [], actions: [{ type: 'wait', ms: 0 }], assertions: [{ type: 'inventory_contains', itemId: 'minecraft:stone' }], cleanup: [] }
  const noGame = await call(client, 'mc_test', { action: 'start', sessionId, spec: gameSpec })
  assert.equal(noGame.code, 'ENVIRONMENT_UNAVAILABLE')
  assert.equal(noGame.verdict, 'INCONCLUSIVE')
  const visual = await call(client, 'mc_test', { action: 'start', sessionId, spec: { ...gameSpec, id: 'visual_game', visualOnly: true } })
  assert.equal(visual.code, 'MANUAL_ACCEPTANCE_REQUIRED')

  await call(client, 'mod_session', { action: 'end', sessionId })
  transport.child.stdin.end()
  const exited = await bounded(transport.exit, 'stdin EOF exit', 3000)
  assert.equal(exited.code, 0)
})

// Verify opt-in `--toolsets=all` exposes all 22 consolidated tools
await session({ MODCRAFTING_DATA: path.join(scope, 'all-toolsets') }, async (client) => {
  const { tools } = await bounded(client.listTools(), 'all tools/list')
  assert.equal(tools.length, EXPECTED_ALL_TOOL_COUNT)
}, ['--import', pathToFileURL(guard).href, entry, '--toolsets=all'])

// Verify `--legacy-tools` compatibility flag exposes legacy tool names alongside core tools
await session({ MODCRAFTING_DATA: path.join(scope, 'legacy-tools') }, async (client) => {
  const { tools } = await bounded(client.listTools(), 'legacy tools/list')
  const names = new Set(tools.map((t) => t.name))
  assert.ok(names.has('modcrafting_session') && names.has('fabric_project_scaffold') && names.has('mod_api_lookup'))
}, ['--import', pathToFileURL(guard).href, entry, '--legacy-tools'])

// Legacy data-directory env aliases
for (const key of ['PLUGIN_DATA', 'CODEX_PLUGIN_DATA']) {
  await session({ [key]: path.join(scope, key) }, async (client) => { assert.equal((await client.listTools()).tools.length, toolCount) })
}

// Invalid data directories fail promptly
const invalidDirectory = path.join(scope, 'not-a-directory')
await writeFile(invalidDirectory, 'fixture blocks mkdir')
for (const value of ['', 'relative-directory', invalidDirectory]) {
  const started = Date.now()
  await assert.rejects(session({ MODCRAFTING_DATA: value }, async () => assert.fail('Invalid data must not initialize')), /INVALID_DATA_DIRECTORY/)
  assert.ok(Date.now() - started < 4000, 'invalid directory must fail promptly')
}

// `--text=digest` shrinks text while keeping browserUrl verbatim and structuredContent complete
await session({ MODCRAFTING_DATA: path.join(scope, 'digest') }, async (client) => {
  const reply = await client.callTool({ name: 'mod_environment', arguments: { action: 'status' } })
  const text = reply.content.find((entry) => entry.type === 'text').text
  assert.ok(text.length <= 3200, `digest text must stay under 3.2KB, got ${text.length}`)
  assert.equal(reply.structuredContent.assets.length, 5)
  assert.ok(text.includes(reply.structuredContent.browserUrl), 'digest must preserve browserUrl verbatim')
}, ['--import', pathToFileURL(guard).href, entry, '--text=digest'])

// `--web-only` prints a bootstrapped URL carrying sessionId & backendId
{
  const { spawn } = await import('node:child_process')
  const child = spawn(process.execPath, [entry, '--web-only'], { cwd: scope, env: { ...process.env, MODCRAFTING_DATA: path.join(scope, 'web-only'), MODCRAFTING_WORKBENCH_STANDBY: '0' }, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
  const url = await bounded(new Promise((resolve, reject) => {
    let buffered = ''
    child.stderr.on('data', (chunk) => { buffered += chunk; const match = /ModCrafting browser: (\S+)/.exec(buffered); if (match) resolve(match[1]) })
    child.once('exit', (code) => reject(new Error(`--web-only exited early with ${code}`)))
  }), 'web-only bootstrap url', 8000)
  const fragment = new URLSearchParams(new URL(url).hash.slice(1))
  assert.match(fragment.get('sessionId') || '', /^[0-9a-f-]{36}$/i)
  assert.match(fragment.get('backendId') || '', /^[0-9a-f-]{36}$/i)
  child.kill('SIGTERM')
  await bounded(new Promise((resolve) => child.once('exit', resolve)), 'web-only shutdown', 5000)
}

// `--plan` headless automation runner
{
  const { execFile } = await import('node:child_process')
  const planData = path.join(scope, 'plan-data')
  const runPlanFile = (file) => new Promise((resolve) => execFile(process.execPath, [entry, `--plan=${file}`], { cwd: scope, timeout: 60000, windowsHide: true, env: { ...process.env, MODCRAFTING_DATA: planData } }, (error, stdout) => resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout })))
  const planPath = path.join(scope, 'plan.json')
  await writeFile(planPath, JSON.stringify({ version: 1, name: 'smoke-plan', projectPath: path.join(fixtures, 'valid'), stopOnFailure: true, steps: [{ op: 'inspect' }, { op: 'validate' }] }))
  const run = await runPlanFile(planPath)
  assert.equal(run.code, 0)
  const summary = JSON.parse(run.stdout)
  assert.equal(summary.ok, true)
  assert.equal(summary.verdict, 'PASS')
  const broken = await runPlanFile(path.join(scope, 'missing-plan.json'))
  assert.notEqual(broken.code, 0)
}

const summary = { ok: true, node: process.version, toolCount, allToolCount: EXPECTED_ALL_TOOL_COUNT, protocol: ['initialize', 'notifications/initialized', 'tools/list', 'tools/call'], isolatedModules: true, alwaysOnWorkbench: true, uiCards: 4, digest: true, webOnlyBootstrap: true, plan: 'PASS', scope }
await writeFile(path.join(scope, 'summary.json'), JSON.stringify(summary, null, 2))
console.log(JSON.stringify(summary))
