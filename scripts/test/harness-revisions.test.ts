import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { workspaceRevisions } from '../../packages/modcrafting-core/src/revisions.ts'

function withRoot(run: (root: string) => void): void {
  const root = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-revisions-'))
  try {
    run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('workspace fingerprints track only the files their panel reads', () => {
  withRoot((root) => {
    const member = path.join(root, 'members', 'example')
    mkdirSync(path.join(member, 'src/main/resources/assets/example'), { recursive: true })
    mkdirSync(path.join(member, 'src/main/java/com/example'), { recursive: true })
    mkdirSync(path.join(root, 'config/ftbquests/quests/chapters'), { recursive: true })
    mkdirSync(path.join(root, '.modcrafting'), { recursive: true })
    mkdirSync(path.join(root, 'transforms'), { recursive: true })
    const resource = path.join(member, 'src/main/resources/assets/example/a.json')
    const java = path.join(member, 'src/main/java/com/example/A.java')
    writeFileSync(path.join(root, 'pack.json'), '{"name":"one"}')
    writeFileSync(path.join(root, 'pack.lock.json'), '{"lock":1}')
    writeFileSync(path.join(root, 'config/ftbquests/quests/chapters/a.snbt'), 'chapter one')
    writeFileSync(path.join(root, '.modcrafting/baseline.json'), '{"groups":[]}')
    writeFileSync(path.join(root, '.modcrafting/transform-audit.jsonl'), '{"action":"refuse"}\n')
    writeFileSync(path.join(root, 'transforms/a.json'), '{"level":"L1"}')
    writeFileSync(resource, 'one')
    writeFileSync(java, 'class A {}')

    const before = workspaceRevisions({ workspacePath: root, projectPath: member })
    for (const key of ['project', 'pack', 'quest', 'workspace'] as const) assert.match(before[key], /^[0-9a-f]{64}$/)

    // A member resource changes the project fingerprint only; the pack session's
    // other panels must not reload because a member edited one file.
    writeFileSync(resource, 'two-two')
    const afterResource = workspaceRevisions({ workspacePath: root, projectPath: member })
    assert.notEqual(afterResource.project, before.project)
    assert.equal(afterResource.pack, before.pack)
    assert.equal(afterResource.quest, before.quest)
    assert.equal(afterResource.workspace, before.workspace)

    // Editors generate Java as well as resources, so both count as project data.
    writeFileSync(java, 'class A { int value; }')
    const afterJava = workspaceRevisions({ workspacePath: root, projectPath: member })
    assert.notEqual(afterJava.project, afterResource.project)
    assert.equal(afterJava.pack, afterResource.pack)

    writeFileSync(path.join(root, 'pack.json'), '{"name":"two-two"}')
    const afterPack = workspaceRevisions({ workspacePath: root, projectPath: member })
    assert.notEqual(afterPack.pack, afterJava.pack)
    assert.equal(afterPack.quest, afterJava.quest)

    writeFileSync(path.join(root, 'config/ftbquests/quests/chapters/a.snbt'), 'chapter two two')
    const afterQuest = workspaceRevisions({ workspacePath: root, projectPath: member })
    assert.notEqual(afterQuest.quest, afterPack.quest)
    assert.equal(afterQuest.pack, afterPack.pack)

    writeFileSync(path.join(root, 'transforms/a.json'), '{"level":"L2","output":"x"}')
    const afterTransform = workspaceRevisions({ workspacePath: root, projectPath: member })
    assert.notEqual(afterTransform.workspace, afterQuest.workspace)

    writeFileSync(path.join(root, '.modcrafting/transform-audit.jsonl'), '{"action":"refuse","id":"x"}\n')
    const afterAudit = workspaceRevisions({ workspacePath: root, projectPath: member })
    assert.notEqual(afterAudit.workspace, afterTransform.workspace)
    assert.equal(afterAudit.pack, afterTransform.pack)
  })
})

test('missing roots produce stable empty fingerprints instead of throwing', () => {
  withRoot((root) => {
    const first = workspaceRevisions({ workspacePath: root, projectPath: path.join(root, 'missing') })
    const second = workspaceRevisions({ workspacePath: root, projectPath: path.join(root, 'missing') })
    assert.deepEqual(first, second)
    const unbound = workspaceRevisions({})
    assert.equal(unbound.project, first.project)
    assert.equal(unbound.pack, first.pack)
    assert.equal(unbound.quest, first.quest)
    assert.equal(unbound.workspace, first.workspace)
  })
})
