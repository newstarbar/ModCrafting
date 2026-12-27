import { z } from 'zod'
import {
  CoreError,
  SOURCE_JOURNEYS,
  readGuideStation,
  readModSource,
  readStationSource,
  readVanillaSource,
  resolveProjectPath,
  searchSource,
  sourceJourneySummary,
  sourceStatus,
  spotFromSourceRead,
  type SourceReadOutcome,
  type SourceReadResult,
  type SourceSpotRef
} from '../../../../packages/modcrafting-core/src/index.ts'
import { metaFor, result } from '../output.ts'
import { failure, type ToolContext } from './core-tools.ts'

async function cacheRootFor(ctx: ToolContext, root: string): Promise<string | undefined> {
  try { return (await ctx.runtime.environmentStatus(root)).storage?.gradleUserHome } catch { return undefined }
}

function projectFor(ctx: ToolContext, request: { projectPath?: string; sessionId?: string }): { root: string; sessionId?: string } {
  const session = request.sessionId ? ctx.runtime.readSession(request.sessionId) : undefined
  const chosen = request.projectPath || session?.projectPath
  if (!chosen) throw new CoreError('INVALID_ARGUMENT', '这个动作需要 projectPath，或一个已经绑定工程的 sessionId。')
  return { root: resolveProjectPath(chosen), ...(request.sessionId ? { sessionId: request.sessionId } : {}) }
}

function sourcePayload(read: SourceReadResult) {
  return {
    language: 'java',
    kind: read.kind,
    sourceLabel: read.sourceLabel,
    mapping: read.mapping,
    ...(read.className ? { className: read.className } : {}),
    ...(read.member ? { member: read.member } : {}),
    ...(read.memberKind ? { memberKind: read.memberKind } : {}),
    ...(read.occurrence ? { occurrence: read.occurrence } : {}),
    span: read.span,
    visible: read.visible,
    truncated: read.truncated,
    fileLineCount: read.fileLineCount,
    code: read.code,
    ...(read.members?.length ? { members: read.members.slice(0, 40) } : {})
  }
}

/**
 * Build a reference-only target for a change card. A missing source package
 * never blocks describing a change: the target keeps its names and the page can
 * offer "prepare source" later.
 */
async function changeTargetFor(ctx: ToolContext, request: {
  projectPath?: string
  className?: string
  member?: string
  memberKind?: 'method' | 'constructor'
  occurrence?: number
  path?: string
  lineStart?: number
  lineEnd?: number
  journeyId?: string
  stationId?: string
}, sessionId: string): Promise<SourceSpotRef | undefined> {
  const hasTarget = Boolean(request.className || request.path || (request.journeyId && request.stationId))
  if (!hasTarget) return undefined
  if (request.path) {
    return {
      kind: 'mod',
      path: request.path,
      ...(request.lineStart ? { lineStart: request.lineStart } : {}),
      ...(request.lineEnd ? { lineEnd: request.lineEnd } : {})
    }
  }
  const root = projectFor(ctx, { projectPath: request.projectPath, sessionId }).root
  const cacheRoot = await cacheRootFor(ctx, root)
  if (request.className) {
    const selector = {
      className: request.className,
      ...(request.member ? { member: request.member } : {}),
      ...(request.memberKind ? { memberKind: request.memberKind } : {}),
      ...(request.occurrence ? { occurrence: request.occurrence } : {})
    }
    const read = readVanillaSource(root, selector, { cacheRoot })
    const extra = { ...(request.journeyId ? { journeyId: request.journeyId } : {}), ...(request.stationId ? { stationId: request.stationId } : {}) }
    if (read.ok) return spotFromSourceRead(read.value, extra)
    return { kind: 'vanilla', ...selector, mapping: 'unknown', ...extra }
  }
  const journeyId = request.journeyId as string
  const stationId = request.stationId as string
  const guide = readGuideStation(journeyId, stationId)
  if (!guide) throw new CoreError('STATION_NOT_FOUND', '没有找到这条导览或站点。')
  const read = readStationSource(root, journeyId, stationId, { cacheRoot })
  if (read.ok) {
    return spotFromSourceRead(read.value, {
      journeyId,
      stationId,
      label: guide.station.source?.label || guide.station.title
    })
  }
  return { kind: 'concept', journeyId, stationId, label: guide.station.title }
}

const selectorFields = {
  journeyId: z.string().min(1).max(80).optional().describe('[read/change] Curated source journey ID from `status` or `search`'),
  stationId: z.string().min(1).max(80).optional().describe('[read/change] Station ID within `journeyId`'),
  className: z.string().min(1).max(300).optional().describe('[read/change] Vanilla/Fabric class name (simple or fully-qualified)'),
  member: z.string().min(1).max(160).optional().describe('[read/change] Specific method or constructor name inside `className`'),
  memberKind: z.enum(['method', 'constructor']).optional().describe('[read/change] Disambiguate method vs constructor when `member` is specified'),
  occurrence: z.number().int().min(1).max(50).optional().describe('[read/change] 1-based overload index when `member` has multiple overloads'),
  path: z.string().min(1).max(400).optional().describe('[read/change] Project-relative Java file path (e.g. "src/main/java/...")'),
  lineStart: z.number().int().min(1).optional().describe('[read/change] 1-based start line for mod Java file snippet'),
  lineEnd: z.number().int().min(1).optional().describe('[read/change] 1-based end line for mod Java file snippet')
}

export function registerSourceTools(ctx: ToolContext): void {
  ctx.registerTool('mod_source', {
    ...metaFor('mod_source'),
    description:
      'Read Minecraft/Fabric/mod Java source in plain language and stream live reading/change cards to the workbench "源码之旅" panel. ' +
      'Actions: `status` (source readiness + curated journeys), `search` (search journeys & classes), `read` (read vanilla/station/mod source — prefer over unzipping `-sources.jar`), ' +
      '`change` (declare/update a plain-language behaviour change card before editing), `prepare` (explicitly run Fabric `genSources` after informing user of first-time download/decompile time). ' +
      'Always pass `sessionId` on `read`, `change`, and `prepare` so the right workbench session tracks your activity.',
    inputSchema: z.object({
      action: z.enum(['status', 'search', 'read', 'change', 'prepare']).default('status').describe('Source journey action to perform'),
      sessionId: z.string().uuid().optional().describe('Active task session UUID (required for `change` and `prepare`; strongly recommended for `read`)'),
      projectPath: z.string().min(1).optional().describe('Absolute path to the mod project root (falls back to session projectPath when omitted)'),
      query: z.string().min(1).max(160).optional().describe('[search] Plain-language concept or class name to search'),
      ...selectorFields,
      reason: z.string().max(400).optional().describe('[read] Short plain-language explanation shown to the user explaining why you are reading this code'),
      changeId: z.string().min(1).max(80).optional().describe('[change] Existing change card ID to update; omit to create a new change card'),
      title: z.string().min(1).max(160).optional().describe('[change] Short user-facing title of the behaviour change'),
      current: z.string().min(1).max(600).optional().describe('[change] Plain-language summary of current behaviour'),
      desired: z.string().min(1).max(600).optional().describe('[change] Plain-language summary of desired behaviour'),
      modFiles: z.array(z.string().min(1).max(300)).max(20).optional().describe('[change] Mod source files touched by this change'),
      status: z.enum(['planned', 'editing', 'verifying', 'done', 'blocked']).optional().describe('[change] Current lifecycle status of the change card'),
      verificationJobId: z.string().min(1).max(120).nullable().optional().describe('[change] Real build or test jobId from this session verifying the change')
    })
  }, async (request) => {
    try {
      switch (request.action) {
        case 'status': {
          const session = request.sessionId ? ctx.runtime.readSession(request.sessionId) : undefined
          const root = request.projectPath ? resolveProjectPath(request.projectPath) : session?.projectPath ? resolveProjectPath(session.projectPath) : undefined
          const cacheRoot = root ? await cacheRootFor(ctx, root) : undefined
          const status = sourceStatus(root, { cacheRoot })
          const journey = request.sessionId ? ctx.runtime.readSourceJourney(request.sessionId) : undefined
          return result({
            ok: true,
            source: status,
            journeys: SOURCE_JOURNEYS.map((item) => ({
              ...sourceJourneySummary(item),
              stations: item.stations.map((station) => ({ id: station.id, title: station.title, hasSource: Boolean(station.source) }))
            })),
            ...(journey ? { session: { revision: journey.revision, looks: journey.looks.length, changes: journey.changes.length, current: journey.looks.at(-1)?.target } } : {}),
            next: status.ready
              ? '用 read 读取 journeyId + stationId（白话导览），或用 className (+ member) 查任意类；都会显示在源码之旅页面。'
              : '导览仍可阅读；源码位置还不存在。需要时显式调用 prepare，并告诉用户首次准备耗时。'
          })
        }
        case 'search': {
          if (!request.query) throw new CoreError('INVALID_ARGUMENT', 'search 需要 query，例如“右键方块”或 “Block”。')
          const root = request.projectPath ? resolveProjectPath(request.projectPath) : request.sessionId ? ctx.runtime.readSession(request.sessionId).projectPath : undefined
          const cacheRoot = root ? await cacheRootFor(ctx, root) : undefined
          return result({ ok: true, ...searchSource(root, request.query, { cacheRoot }) })
        }
        case 'read': {
          const { root, sessionId } = projectFor(ctx, request)
          const cacheRoot = await cacheRootFor(ctx, root)
          let guide: ReturnType<typeof readGuideStation> | undefined
          let read: SourceReadOutcome | undefined
          let target: SourceSpotRef
          let unavailable: string | undefined
          let next: string | undefined

          if (request.journeyId && request.stationId) {
            guide = readGuideStation(request.journeyId, request.stationId)
            if (!guide) throw new CoreError('STATION_NOT_FOUND', '没有找到这条导览或站点；先调用 status 查看 journeys 和 stations。')
            read = readStationSource(root, request.journeyId, request.stationId, { cacheRoot })
            if (read.ok) {
              target = spotFromSourceRead(read.value, {
                journeyId: request.journeyId,
                stationId: request.stationId,
                label: guide.station.source?.label || guide.station.title
              })
            } else {
              unavailable = read.message
              target = { kind: 'concept', journeyId: request.journeyId, stationId: request.stationId, label: guide.station.title }
              if (read.code === 'SOURCE_NOT_READY' && sourceStatus(root, { cacheRoot }).canPrepare) next = '本机还没有源码包。先向用户说明首次 genSources 可能需要几分钟，再调用 prepare。'
            }
          } else if (request.className) {
            read = readVanillaSource(root, {
              className: request.className,
              ...(request.member ? { member: request.member } : {}),
              ...(request.memberKind ? { memberKind: request.memberKind } : {}),
              ...(request.occurrence ? { occurrence: request.occurrence } : {})
            }, { cacheRoot })
            if (!read.ok) throw Object.assign(new CoreError(read.code, read.message), { code: read.code })
            target = spotFromSourceRead(read.value, { ...(request.journeyId ? { journeyId: request.journeyId } : {}), ...(request.stationId ? { stationId: request.stationId } : {}) })
          } else if (request.path) {
            const status = sourceStatus(root, { cacheRoot })
            read = readModSource(root, request.path, {
              mapping: status.mapping,
              ...(request.lineStart ? { lineStart: request.lineStart } : {}),
              ...(request.lineEnd ? { lineEnd: request.lineEnd } : {})
            })
            if (!read.ok) throw new CoreError(read.code, read.message)
            target = spotFromSourceRead(read.value, { ...(request.journeyId ? { journeyId: request.journeyId } : {}), ...(request.stationId ? { stationId: request.stationId } : {}) })
          } else {
            throw new CoreError('INVALID_ARGUMENT', 'read 需要 journeyId+stationId（读导览站点）、className（+可选 member）或工程内 Java 文件 path。')
          }

          let tracked = false
          if (sessionId) {
            ctx.runtime.recordSourceLook(sessionId, { via: 'tool', target, ...(request.reason ? { reason: request.reason } : {}) })
            tracked = true
          }
          return result({
            ok: true,
            tracked,
            target,
            ...(guide ? { guide: { journey: guide.journey, station: guide.station, stationIndex: guide.stationIndex } } : {}),
            ...(read?.ok ? { source: sourcePayload(read.value) } : {}),
            ...(unavailable ? { sourceUnavailable: unavailable } : {}),
            ...(!tracked ? { trackingNote: '没有传 sessionId，这次阅读不会出现在任何会话的源码之旅里；下次请带上 sessionId。' } : {}),
            ...(next ? { next } : {})
          })
        }
        case 'change': {
          if (!request.sessionId) throw new CoreError('INVALID_ARGUMENT', 'change 需要 sessionId，改动卡才会归到对应任务会话。')
          const sessionId = request.sessionId
          const target = await changeTargetFor(ctx, request, sessionId)
          if (request.changeId) {
            const patch = {
              ...(request.title !== undefined ? { title: request.title } : {}),
              ...(request.current !== undefined ? { current: request.current } : {}),
              ...(request.desired !== undefined ? { desired: request.desired } : {}),
              ...(target !== undefined ? { target } : {}),
              ...(request.modFiles !== undefined ? { modFiles: request.modFiles } : {}),
              ...(request.status !== undefined ? { status: request.status } : {}),
              ...(request.verificationJobId !== undefined ? { verificationJobId: request.verificationJobId } : {})
            }
            if (Object.keys(patch).length === 0) throw new CoreError('INVALID_ARGUMENT', '更新改动卡时至少提供一项要改的内容（title/current/desired/status/modFiles/verificationJobId 或目标位置）。')
            if (request.verificationJobId) {
              const job = ctx.runtime.jobStatus(request.verificationJobId, sessionId)
              if (!('status' in job)) throw new CoreError('SOURCE_JOB_NOT_FOUND', '找不到属于当前会话的这个验证作业；请传本会话真实存在的构建或测试 jobId。')
            }
            const updated = ctx.runtime.updateSourceChange(sessionId, request.changeId, patch)
            return result({ ok: true, change: updated.change, revision: updated.journey.revision, note: '改动卡已更新。工作台会把 Agent 声明的进度与实际文件改动、构建/测试结果分开展示。' })
          }
          if (!request.title || !request.current || !request.desired) throw new CoreError('INVALID_ARGUMENT', '创建改动卡需要 title（人话标题）、current（现在会怎样）和 desired（希望变成怎样）。')
          if (request.verificationJobId) {
            const job = ctx.runtime.jobStatus(request.verificationJobId, sessionId)
            if (!('status' in job)) throw new CoreError('SOURCE_JOB_NOT_FOUND', '找不到属于当前会话的这个验证作业；请传本会话真实存在的构建或测试 jobId。')
          }
          const created = ctx.runtime.createSourceChange(sessionId, {
            title: request.title,
            current: request.current,
            desired: request.desired,
            ...(target ? { target } : {}),
            ...(request.modFiles ? { modFiles: request.modFiles } : {}),
            ...(request.status ? { status: request.status } : {}),
            ...(request.verificationJobId ? { verificationJobId: request.verificationJobId } : {})
          })
          return result({
            ok: true,
            change: created.change,
            revision: created.journey.revision,
            note: '改动卡已出现在源码之旅的“现场”里。继续用同一个 changeId 更新 status；不要用它代替真实源码编辑或测试。'
          })
        }
        case 'prepare': {
          if (!request.sessionId) throw new CoreError('INVALID_ARGUMENT', 'prepare 需要 sessionId，准备作业必须属于一个任务会话。')
          const { root } = projectFor(ctx, request)
          const prepared = await ctx.runtime.startSourcePrepare(root, request.sessionId)
          return result(prepared)
        }
        default:
          throw new CoreError('INVALID_ARGUMENT', '未知的 mod_source action。')
      }
    } catch (cause) {
      return failure(cause)
    }
  })
}
