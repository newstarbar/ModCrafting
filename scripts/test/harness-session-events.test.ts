import test from 'node:test'
import assert from 'node:assert/strict'
import { recordAgentEvent } from '../../plugins/modcrafting-fabric/src/session-events.ts'
import type { SessionEventSource } from '../../packages/modcrafting-core/src/contracts.ts'

type Input = { source: SessionEventSource; kind: string; summary: string; operation?: string }

function harness() {
  const calls: Array<{ sessionId: string; input: Input }> = []
  return {
    calls,
    runtime: {
      sessionIdForPath(target?: string): string | undefined {
        if (!target) return undefined
        if (target.includes('pack')) return 'pack-session'
        if (target.includes('project')) return 'project-session'
        return undefined
      },
      recordEvent(sessionId: string, input: Input): Input {
        calls.push({ sessionId, input })
        return input
      }
    }
  }
}

test('Agent saves are recorded against the session that owns the project path', () => {
  const h = harness()
  recordAgentEvent(h.runtime, 'fabric_content_workspace', {
    action: 'save',
    projectPath: 'C:/work/project',
    value: { id: 'example:ruby' }
  }, { structuredContent: { ok: true } })
  assert.equal(h.calls.length, 1)
  assert.equal(h.calls[0].sessionId, 'project-session')
  assert.equal(h.calls[0].input.source, 'agent')
  assert.equal(h.calls[0].input.kind, 'fabric_content_workspace')
  assert.equal(h.calls[0].input.operation, 'save')
  assert.match(h.calls[0].input.summary, /Agent 保存了内容/)
  assert.match(h.calls[0].input.summary, /example:ruby/)

  recordAgentEvent(h.runtime, 'fabric_content_workspace', { action: 'list', projectPath: 'C:/work/project' }, { structuredContent: {} })
  recordAgentEvent(h.runtime, 'fabric_content_workspace', { action: 'save', projectPath: 'C:/work/project' }, { isError: true })
  assert.equal(h.calls.length, 1, 'reads and failed calls stay out of the feed')
})

test('A member switch through the session tool names the member in the feed', () => {
  const h = harness()
  recordAgentEvent(h.runtime, 'modcrafting_session', { action: 'update', sessionId: 'pack-session', activeMemberId: 'bridge' }, { structuredContent: {} })
  assert.equal(h.calls.length, 1)
  assert.equal(h.calls[0].sessionId, 'pack-session')
  assert.equal(h.calls[0].input.operation, 'update')
  assert.match(h.calls[0].input.summary, /bridge/)
})

test('Agent takeover changes are recorded while status reads stay out of the feed', () => {
  const h = harness()
  recordAgentEvent(h.runtime, 'minecraft_control', { sessionId: 'project-session', action: 'take' }, { structuredContent: { ok: true } })
  recordAgentEvent(h.runtime, 'minecraft_control', { sessionId: 'project-session', action: 'status' }, { structuredContent: { ok: true } })
  recordAgentEvent(h.runtime, 'minecraft_control', { sessionId: 'project-session', action: 'release' }, { structuredContent: { ok: true } })
  assert.equal(h.calls.length, 2)
  assert.deepEqual(h.calls.map((call) => call.input.operation), ['take', 'release'])
  assert.match(h.calls[0].input.summary, /控制权/)
})

test('Session creation uses the returned id, and nested pack paths resolve to the pack session', () => {
  const h = harness()
  recordAgentEvent(h.runtime, 'modcrafting_session', { action: 'create' }, { structuredContent: { session: { sessionId: 'created-session' } } })
  assert.equal(h.calls[0].sessionId, 'created-session')
  assert.equal(h.calls[0].input.operation, 'create')

  recordAgentEvent(h.runtime, 'modcrafting_pack_workspace', { action: 'solve', request: { workspacePath: 'C:/work/pack' } }, { structuredContent: {} })
  assert.equal(h.calls[1].sessionId, 'pack-session')
  assert.equal(h.calls[1].input.operation, 'solve')
  assert.match(h.calls[1].input.summary, /整合包/)

  recordAgentEvent(h.runtime, 'modcrafting_transform', {
    action: 'apply', level: 'L2', entryId: 'examplemod', workspacePath: 'C:/work/pack'
  }, { structuredContent: {} })
  assert.equal(h.calls[2].sessionId, 'pack-session')
  assert.match(h.calls[2].input.summary, /L2/)
  assert.match(h.calls[2].input.summary, /examplemod/)

  recordAgentEvent(h.runtime, 'minecraft_snapshot', { sessionId: 'project-session' }, { structuredContent: {} })
  assert.equal(h.calls.length, 3, 'unlisted tools never enter the collaboration feed')
})
