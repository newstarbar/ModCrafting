import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { FabricRuntime, createRuntimePaths, createPack } from '../../packages/modcrafting-core/src/index.ts'
import { startBrowserView } from '../../plugins/modcrafting-fabric/src/browser-server.ts'
import { openWorkbench } from '../../plugins/modcrafting-fabric/src/workbench.ts'
import { renderMedia, renderWorkbench } from '../../plugins/modcrafting-fabric/src/mcp-app/widget.ts'

const assets = { html: '<!doctype html><title>live view</title>', js: '/* live */', css: 'body{}' }

async function makeTemp() {
  return mkdtemp(path.join(os.tmpdir(), 'modcrafting-live-wb-'))
}

test('SSE /api/events pushes live session, activity, feedback, and navigate events', async (t) => {
  const root = await makeTemp()
  const project = path.join(root, 'mod')
  await mkdir(project, { recursive: true })
  const runtime = new FabricRuntime({ paths: createRuntimePaths(path.join(root, 'data')), version: 'test-sse' })
  const session = runtime.createSession({ name: 'SSE test', projectPath: project })
  const view = await startBrowserView(runtime, assets)
  t.after(async () => { runtime.close(); await view.close() })

  const parsed = new URL(view.url)
  const token = new URLSearchParams(parsed.hash.slice(1)).get('token')!
  const sseUrl = `${view.origin}/api/events?token=${encodeURIComponent(token)}&backendId=${encodeURIComponent(runtime.backendId)}&sessionId=${encodeURIComponent(session.sessionId)}`

  const controller = new AbortController()
  const res = await fetch(sseUrl, { signal: controller.signal })
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type') || '', /text\/event-stream/)

  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const received: Array<{ event: string; data: Record<string, unknown> }> = []

  const readUntil = async (predicate: () => boolean, timeoutMs = 4000) => {
    const deadline = Date.now() + timeoutMs
    while (!predicate() && Date.now() < deadline) {
      const chunk = await Promise.race([
        reader.read(),
        new Promise<{ done: true; value: undefined }>((resolve) => setTimeout(() => resolve({ done: true, value: undefined }), 150))
      ])
      if (chunk.value) {
        buffer += decoder.decode(chunk.value, { stream: true })
        const frames = buffer.split('\n\n')
        buffer = frames.pop() ?? ''
        for (const frame of frames) {
          const eventMatch = /^event:\s*(.+)$/m.exec(frame)
          const dataMatch = /^data:\s*(.+)$/m.exec(frame)
          if (eventMatch && dataMatch) {
            received.push({ event: eventMatch[1].trim(), data: JSON.parse(dataMatch[1]) as Record<string, unknown> })
          }
        }
      }
    }
  }

  await readUntil(() => received.some((item) => item.event === 'connected'))
  assert.equal(view.hasActiveClient(session.sessionId), true)

  runtime.recordEvent(session.sessionId, { source: 'agent', kind: 'fabric_project_scaffold', summary: 'Agent 创建了工程' })
  view.notifyNavigate(session.sessionId, 'textures', project)
  runtime.addUserFeedback(session.sessionId, { kind: 'issue_pin', panel: 'textures', summary: '把剑刃调亮一点' })

  await readUntil(() =>
    received.some((item) => item.event === 'activity') &&
    received.some((item) => item.event === 'navigate') &&
    received.some((item) => item.event === 'feedback_added')
  )
  assert.ok(received.some((item) => item.event === 'navigate' && item.data.view === 'textures'))
  assert.equal(runtime.pendingUserActions(session.sessionId).length, 1)
  const acked = runtime.acknowledgeUserFeedback(session.sessionId)
  assert.equal(acked.length, 1)
  assert.equal(runtime.pendingUserActions(session.sessionId).length, 0)

  controller.abort()
})

test('GET /api/bootstrap recovers seamlessly across backend restarts using persisted token', async (t) => {
  const root = await makeTemp()
  const dataDir = path.join(root, 'data')

  const runtime1 = new FabricRuntime({ paths: createRuntimePaths(dataDir), version: 'v1' })
  const s1 = runtime1.createSession({ name: 'Persistent task' })
  const view1 = await startBrowserView(runtime1, assets)
  const token1 = new URLSearchParams(new URL(view1.url).hash.slice(1)).get('token')!
  const backend1 = runtime1.backendId
  await view1.close()
  runtime1.close()

  const runtime2 = new FabricRuntime({ paths: createRuntimePaths(dataDir), version: 'v2' })
  const view2 = await startBrowserView(runtime2, assets)
  t.after(async () => { runtime2.close(); await view2.close() })
  assert.notEqual(runtime2.backendId, backend1)

  const token2 = new URLSearchParams(new URL(view2.url).hash.slice(1)).get('token')!
  assert.equal(token2, token1, 'persisted token should survive restart for the same dataRoot')

  const boot = await (await fetch(`${view2.origin}/api/bootstrap?sessionId=${encodeURIComponent(s1.sessionId)}`, {
    headers: { authorization: `Bearer ${token1}` }
  })).json() as { ok: boolean; backendId: string; sessionId: string }
  assert.equal(boot.ok, true)
  assert.equal(boot.backendId, runtime2.backendId)
  assert.equal(boot.sessionId, s1.sessionId)
})

test('--web-embed allows cross-site static shell while still blocking cross-site API requests', async (t) => {
  const root = await makeTemp()
  const runtime = new FabricRuntime({ paths: createRuntimePaths(path.join(root, 'data')), version: 'embed' })
  const session = runtime.createSession({ name: 'Embed test' })
  const view = await startBrowserView(runtime, assets, 0, { embed: true })
  t.after(async () => { runtime.close(); await view.close() })
  const token = new URLSearchParams(new URL(view.url).hash.slice(1)).get('token')!

  const page = await fetch(view.origin + '/', { headers: { 'sec-fetch-site': 'cross-site' } })
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-security-policy') || '', /frame-ancestors \*/)

  const api = await fetch(view.origin + '/api/state', {
    headers: { authorization: `Bearer ${token}`, 'x-modcrafting-backend': runtime.backendId, 'x-modcrafting-session': session.sessionId, 'sec-fetch-site': 'cross-site' }
  })
  assert.equal(api.status, 403)
})

test('openWorkbench accepts empty dir, non-existent dir, and modpack root, and reuses active SSE tab', async () => {
  const root = await makeTemp()
  const emptyDir = path.join(root, 'empty')
  await mkdir(emptyDir, { recursive: true })
  const futureDir = path.join(root, 'future-mod')
  const packDir = path.join(root, 'my-pack')
  await mkdir(packDir, { recursive: true })
  createPack(packDir, { name: 'Test Pack', targetId: 'fabric@1.21.4' })

  let launches = 0
  let navigatedView = ''
  const fakeOpen = async () => { launches += 1 }
  const baseUrl = 'http://127.0.0.1:19420/#token=' + 'a'.repeat(64)

  const resEmpty = await openWorkbench(baseUrl, { projectPath: emptyDir, sessionId: '11111111-1111-4111-8111-111111111111', backendId: '22222222-2222-4222-8222-222222222222' }, fakeOpen)
  assert.equal(resEmpty.ok, true)
  assert.equal(resEmpty.workspaceKind, 'empty')
  assert.equal(launches, 1)

  const resFuture = await openWorkbench(baseUrl, { projectPath: futureDir, sessionId: '11111111-1111-4111-8111-111111111111', backendId: '22222222-2222-4222-8222-222222222222', open: false }, fakeOpen)
  assert.equal(resFuture.ok, true)
  assert.equal(resFuture.workspaceKind, 'empty')

  const resPack = await openWorkbench(baseUrl, { projectPath: packDir, sessionId: '11111111-1111-4111-8111-111111111111', backendId: '22222222-2222-4222-8222-222222222222', open: false }, fakeOpen)
  assert.equal(resPack.ok, true)
  assert.equal(resPack.workspaceKind, 'modpack')
  assert.match(resPack.browserUrl!, /view=pack/)

  const resReuse = await openWorkbench(baseUrl, {
    projectPath: emptyDir,
    view: 'textures',
    sessionId: '11111111-1111-4111-8111-111111111111',
    backendId: '22222222-2222-4222-8222-222222222222',
    hasActiveClient: () => true,
    notifyNavigate: (_sid, view) => { navigatedView = view; return true }
  }, fakeOpen)
  assert.equal(resReuse.ok, true)
  assert.equal(resReuse.reusedTab, true)
  assert.equal(navigatedView, 'textures')
  assert.equal(launches, 1, 'must reuse active browser tab instead of spawning a duplicate')
})

test('MCP App widgets render screenshots, gui textures, texture warnings, and workbench cards cleanly', () => {
  const pngB64 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAI0lEQVR4XmP4z/D/PyV4OBowLeoEXoyuftSA4WkAqXgYGAAAJELrn3xHf+oAAAAASUVORK5CYII='

  const shotHtml = renderMedia({ ok: true, data: { path: '/tmp/shot.png', width: 1280, height: 720, base64: pngB64 } })
  assert.match(shotHtml, /<img alt="预览" src="data:image\/png;base64,/)
  assert.match(shotHtml, /1280×720/)

  const guiTexHtml = renderMedia({ ok: true, document: { id: 'hud_bar', path: 'assets/demo/textures/gui/hud_bar.png', revision: 'abc', width: 64, height: 16, image: `data:image/png;base64,${pngB64}` } })
  assert.match(guiTexHtml, /<img alt="预览" src="data:image\/png;base64,/)
  assert.match(guiTexHtml, /64×16/)
  assert.match(guiTexHtml, /hud_bar/)

  const itemTexHtml = renderMedia({
    ok: true,
    textureId: 'demo:item/ruby_sword',
    filePath: 'assets/demo/textures/item/ruby_sword.png',
    pixels: { width: 16, height: 16 },
    image: `data:image/png;base64,${pngB64}`,
    warnings: [{ code: 'LOW_CONTRAST', message: '边缘对比度偏低', fix: '增加深色描边' }]
  })
  assert.match(itemTexHtml, /16×16/)
  assert.match(itemTexHtml, /边缘对比度偏低/)
  assert.doesNotMatch(itemTexHtml, /\[object Object\]/)

  const wbHtml = renderWorkbench({ ok: true, browserUrl: 'http://127.0.0.1:19420/#token=abc', opened: true, reusedTab: true, mode: 'system', workspaceKind: 'mod', message: '已复用' })
  assert.match(wbHtml, /127\.0\.0\.1:19420/)
  assert.match(wbHtml, /已复用/)
})
