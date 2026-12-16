import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  createRuntimePaths,
  FabricRuntime,
  listNativeSounds,
  readPlanWorkspace,
  savePlanDocument,
  scaffoldCodeFirstMod,
  scanModProject,
  updatePlanMeta,
  workspaceRevisions
} from '../../packages/modcrafting-core/src/index.ts'
import { startBrowserView } from '../../plugins/modcrafting-fabric/src/browser-server.ts'

function withTempDir(run: (dir: string) => Promise<void> | void): Promise<void> {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-plan-studio-'))
  return Promise.resolve(run(dir)).finally(() => {
    rmSync(dir, { recursive: true, force: true })
  })
}

test('plan workspace reads, saves, tracks revisions, milestones, comments, and approvals on an empty directory', async () => {
  await withTempDir((dir) => {
    const initial = readPlanWorkspace(dir)
    assert.equal(initial.hasUserPlan, false)
    assert.equal(initial.meta.status, 'draft')

    const saved = savePlanDocument({
      rootPath: dir,
      doc: 'user',
      content: [
        '# 视觉演进规划',
        '',
        '## 关键决策',
        '| 维度 | 方案 | 原因 |',
        '| --- | --- | --- |',
        '| 画面 | 样条运镜 | 电影级镜头感 |',
        '',
        '## 里程碑',
        '- [ ] 修复 10-arg drawTexture 平铺缝隙',
        '- [x] 升级 Observer 无 HUD 截帧'
      ].join('\n'),
      summary: 'initial plan'
    })
    assert.equal(saved.hasUserPlan, true)
    assert.equal(saved.sections.user.length >= 3, true)
    assert.equal(saved.decisions.length, 1)
    assert.equal(saved.decisions[0].topic, '画面')
    assert.equal(saved.milestones.length, 2)
    assert.equal(saved.milestones[0].done, false)
    assert.equal(saved.milestones[1].done, true)

    assert.throws(
      () => savePlanDocument({ rootPath: dir, doc: 'user', content: '# conflict', expectedRevision: 'stale-rev' }),
      /规划文档已被外部更新/
    )

    const toggled = updatePlanMeta({
      rootPath: dir,
      toggleMilestoneId: saved.milestones[0].id
    })
    assert.equal(toggled.state.milestones.filter((m) => m.done).length, 2)

    const commented = updatePlanMeta({
      rootPath: dir,
      addComment: {
        sectionId: saved.sections.user[1].id,
        sectionTitle: saved.sections.user[1].title,
        doc: 'user',
        author: 'user',
        body: '请补充正常地形截帧标准'
      }
    })
    assert.equal(commented.state.meta.comments.length, 1)
    assert.equal(commented.state.meta.comments[0].resolvedAt, undefined)

    const resolved = updatePlanMeta({
      rootPath: dir,
      resolveCommentId: commented.state.meta.comments[0].id
    })
    assert.ok(resolved.state.meta.comments[0].resolvedAt)

    const approved = updatePlanMeta({ rootPath: dir, approve: true })
    assert.equal(approved.state.meta.status, 'approved')
    assert.ok(approved.state.meta.approvedAt)
    assert.equal(approved.state.meta.approvedRevision, approved.state.userRevision)

    const revBefore = workspaceRevisions({ workspacePath: dir, projectPath: dir })
    savePlanDocument({ rootPath: dir, doc: 'agent', content: '# Agent 执行清单\n- [ ] Step 1\n' })
    const revAfter = workspaceRevisions({ workspacePath: dir, projectPath: dir })
    assert.notEqual(revAfter.plan, revBefore.plan)
    assert.equal(revAfter.project, revBefore.project)
  })
})

test('universal scanner classifies client_visual / mixin mods and lists sounds', async () => {
  await withTempDir((dir) => {
    mkdirSync(path.join(dir, 'src/main/java/com/demo/mixin'), { recursive: true })
    mkdirSync(path.join(dir, 'src/main/java/com/demo/client'), { recursive: true })
    mkdirSync(path.join(dir, 'src/main/resources/assets/demo/sounds'), { recursive: true })
    mkdirSync(path.join(dir, 'src/main/resources/assets/demo/lang'), { recursive: true })
    mkdirSync(path.join(dir, 'src/main/resources/assets/demo/textures/gui'), { recursive: true })
    mkdirSync(path.join(dir, 'docs/screenshots'), { recursive: true })

    writeFileSync(path.join(dir, 'src/main/resources/fabric.mod.json'), JSON.stringify({
      schemaVersion: 1,
      id: 'demo',
      version: '0.2.0',
      name: 'Demo Visual Mod',
      environment: 'client',
      icon: 'assets/demo/icon.png',
      mixins: ['demo.mixins.json']
    }))
    writeFileSync(path.join(dir, 'src/main/resources/demo.mixins.json'), JSON.stringify({
      package: 'com.demo.mixin',
      client: ['CameraMixin']
    }))
    writeFileSync(path.join(dir, 'src/main/java/com/demo/mixin/CameraMixin.java'), [
      'package com.demo.mixin;',
      '@Mixin(Camera.class)',
      'public class CameraMixin {',
      '  @Inject(method = "update", at = @At("TAIL"))',
      '  private void onUpdate() {}',
      '}'
    ].join('\n'))
    writeFileSync(path.join(dir, 'src/main/java/com/demo/client/OverlayClient.java'), [
      'package com.demo.client;',
      'public class OverlayClient {',
      '  void init() { HudRenderCallback.EVENT.register((c,t)->{}); ClientCommandRegistrationCallback.EVENT.register((d,r)->d.register(ClientCommandManager.literal("demo"))); }',
      '}'
    ].join('\n'))
    writeFileSync(path.join(dir, 'src/main/resources/assets/demo/sounds.json'), JSON.stringify({
      hero_chord: { subtitle: 'subtitles.demo.hero_chord', sounds: ['demo:hero_chord'] }
    }))
    writeFileSync(path.join(dir, 'src/main/resources/assets/demo/sounds/hero_chord.ogg'), Buffer.from('OggS-mock'))
    writeFileSync(path.join(dir, 'src/main/resources/assets/demo/lang/zh_cn.json'), JSON.stringify({
      'subtitles.demo.hero_chord': '史诗和弦'
    }))
    writeFileSync(path.join(dir, 'src/main/resources/assets/demo/icon.png'), Buffer.from([137, 80, 78, 71]))
    writeFileSync(path.join(dir, 'docs/screenshots/hero.png'), Buffer.from([137, 80, 78, 71]))

    const index = scanModProject(dir)
    assert.equal(index.archetype, 'client_visual')
    assert.equal(index.mixins.length, 1)
    assert.deepEqual(index.mixins[0].targets, ['Camera'])
    assert.ok(index.mixins[0].hooks.some((h) => h.includes('Inject')))
    assert.equal(index.assets.sounds.length, 1)
    assert.equal(index.clientHooks.hudRenderers.length, 1)
    assert.equal(index.clientHooks.commands.length, 1)
    assert.ok(index.assets.icon?.endsWith('icon.png'))
    assert.equal(index.docsScreenshots.length, 1)

    const { sounds } = listNativeSounds(dir)
    assert.equal(sounds.length, 1)
    assert.equal(sounds[0].subtitleZh, '史诗和弦')
  })
})

test('scaffoldCodeFirstMod allows directories containing only workspace metadata (.modcrafting/README) but still rejects real files', async () => {
  await withTempDir(async (dir) => {
    const safeDir = path.join(dir, 'planned-mod')
    mkdirSync(path.join(safeDir, '.modcrafting'), { recursive: true })
    writeFileSync(path.join(safeDir, '.modcrafting/plan.md'), '# Planned Mod')
    writeFileSync(path.join(safeDir, 'README.md'), '# Planned Mod')

    const created = await scaffoldCodeFirstMod({
      projectPath: safeDir,
      modId: 'planned_mod',
      modName: 'Planned Mod'
    })
    assert.equal(created.project.modId, 'planned_mod')

    const dirtyDir = path.join(dir, 'dirty-mod')
    mkdirSync(dirtyDir, { recursive: true })
    writeFileSync(path.join(dirtyDir, 'existing.java'), 'class Existing {}')
    await assert.rejects(
      () => scaffoldCodeFirstMod({ projectPath: dirtyDir, modId: 'dirty_mod', modName: 'Dirty Mod' }),
      /non-empty|not empty|不是空目录/i
    )
  })
})

test('browser server serves plan actions, feedback deletion, reports catalog, and confines /api/media', async () => {
  await withTempDir(async (dir) => {
    const runtimeRoot = path.join(dir, 'runtime')
    const projectDir = path.join(dir, 'mod')
    mkdirSync(path.join(projectDir, 'src/main/resources/assets/demo/sounds'), { recursive: true })
    mkdirSync(path.join(projectDir, 'docs/screenshots'), { recursive: true })
    writeFileSync(path.join(projectDir, 'src/main/resources/fabric.mod.json'), JSON.stringify({
      schemaVersion: 1,
      id: 'demo',
      version: '0.1.0',
      name: 'Demo'
    }))
    writeFileSync(path.join(projectDir, 'src/main/resources/assets/demo/sounds.json'), JSON.stringify({
      ping: { sounds: ['demo:ping'] }
    }))
    writeFileSync(path.join(projectDir, 'src/main/resources/assets/demo/sounds/ping.ogg'), Buffer.from('OggS-test-audio'))
    writeFileSync(path.join(projectDir, 'docs/screenshots/shot.png'), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    const outsideSecret = path.join(dir, 'secret.png')
    writeFileSync(outsideSecret, Buffer.from([137, 80, 78, 71]))

    const runtime = new FabricRuntime({ paths: createRuntimePaths(runtimeRoot), version: 'plan-studio-fixture' })
    const session = runtime.createSession({
      name: 'plan-studio-test',
      workspacePath: projectDir,
      projectPath: projectDir
    })
    const server = await startBrowserView(runtime, {
      html: '<!doctype html><title>plan-studio</title>',
      js: '',
      css: '',
      cwd: projectDir
    })
    try {
      const parsed = new URL(server.url)
      const token = new URLSearchParams(parsed.hash.slice(1)).get('token')!
      const base = parsed.origin
      const post = async (body: Record<string, unknown>) => {
        const res = await fetch(`${base}/api/action`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${token}`,
            'x-modcrafting-session': session.sessionId,
            'x-modcrafting-backend': runtime.backendId
          },
          body: JSON.stringify(body)
        })
        return { status: res.status, json: await res.json() as Record<string, unknown> }
      }

      const planSave = await post({ operation: 'plan_save', projectPath: projectDir, doc: 'user', content: '# Title\n- [ ] Task A\n' })
      assert.equal(planSave.status, 200)
      assert.equal(planSave.json.ok, true)

      const planRead = await post({ operation: 'plan_read', projectPath: projectDir })
      assert.equal(planRead.status, 200)
      assert.equal(planRead.json.hasUserPlan, true)

      const soundsRes = await post({ operation: 'native_sounds', projectPath: projectDir })
      assert.equal(soundsRes.status, 200)
      assert.equal((soundsRes.json.sounds as unknown[]).length, 1)

      const fbAdd = await post({ operation: 'feedback_add', kind: 'issue_pin', panel: 'plan', summary: 'test note' })
      assert.equal(fbAdd.status, 200)
      const fbId = (fbAdd.json.item as { id: string }).id
      const fbDel = await post({ operation: 'feedback_delete', ids: [fbId] })
      assert.equal(fbDel.status, 200)
      assert.equal((fbDel.json.removed as string[]).length, 1)

      const catalog = await post({ operation: 'reports_catalog', projectPath: projectDir })
      assert.equal(catalog.status, 200)
      assert.equal((catalog.json.screenshots as unknown[]).length, 1)

      // Allowed media file inside project
      const allowedMedia = await fetch(`${base}/api/media?token=${encodeURIComponent(token)}&sessionId=${encodeURIComponent(session.sessionId)}&backendId=${encodeURIComponent(runtime.backendId)}&path=${encodeURIComponent(path.join(projectDir, 'docs/screenshots/shot.png'))}`)
      assert.equal(allowedMedia.status, 200)
      assert.equal(allowedMedia.headers.get('content-type'), 'image/png')

      // Blocked media file outside session roots
      const blockedMedia = await fetch(`${base}/api/media?token=${encodeURIComponent(token)}&sessionId=${encodeURIComponent(session.sessionId)}&backendId=${encodeURIComponent(runtime.backendId)}&path=${encodeURIComponent(outsideSecret)}`)
      assert.equal(blockedMedia.status, 403)
    } finally {
      runtime.close()
      await server.close()
    }
  })
})
