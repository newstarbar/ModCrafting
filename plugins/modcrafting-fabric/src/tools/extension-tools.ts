import * as path from 'node:path'
import { z } from 'zod'
import {
  CoreError, resolveProjectPath,
  questWorkspace, questRequestSchema,
  discoverPack, packDiscoverRequestSchema,
  packBaseline, packBaselineRequestSchema,
  packWorkspaceAction, packActionRequestSchema,
  bridgeScaffold, bridgeScaffoldRequestSchema,
  transformAction, transformActionRequestSchema,
  buildWorkspace, buildRequestSchema, formatBuildFailure
} from '../../../../packages/modcrafting-core/src/index.ts'
import { discoveryReaderFor } from '../registry-reader.ts'
import { error, imageResult, metaFor, result } from '../output.ts'
import { failure, type ToolContext } from './core-tools.ts'
import { registerEnhanceTools } from './enhance-tools.ts'

/** Opt-in modpack authoring, enhancement & transformation toolset (4 tools). */
export function registerPackTools(ctx: ToolContext): void {
  const { registerTool, paths } = ctx
  registerEnhanceTools(ctx)

  registerTool('modpack_workspace', {
    ...metaFor('modpack_workspace'),
    description: 'Author modpacks (`create`, `load`, `save`, `add_entries`, `add_candidate`, `remove_entries`, `set_enabled`, `write_lock`, `solve`, `export`), search Modrinth/CurseForge (`discover` — use English capability terms), or manage shared QoL baselines (`baseline_read`, `baseline_write`, `baseline_resolve`).',
    inputSchema: z.object({
      mode: z.enum(['workspace', 'discover', 'baseline']).default('workspace'),
      request: z.record(z.string(), z.unknown())
    })
  }, async ({ mode, request }) => {
    try {
      const reader = discoveryReaderFor(paths.dataRoot)
      if (mode === 'discover') {
        const parsed = packDiscoverRequestSchema.parse(request)
        return result({ ...await discoverPack(reader, parsed) })
      }
      if (mode === 'baseline') {
        const parsed = packBaselineRequestSchema.parse(request)
        return result({ ...await packBaseline(reader, parsed) })
      }
      const parsed = packActionRequestSchema.parse(request)
      return result({ ...await packWorkspaceAction(reader, parsed) })
    } catch (cause) { return failure(cause) }
  })

  registerTool('modpack_quest', {
    ...metaFor('modpack_quest'),
    description: 'List, read, preview, and atomically save FTB Quests chapters and localized SNBT text under config/ftbquests/quests.',
    inputSchema: questRequestSchema
  }, async (request) => {
    try { return result(questWorkspace(request.workspacePath, request)) }
    catch (cause) { return failure(cause) }
  })

  registerTool('modpack_transform', {
    ...metaFor('modpack_transform'),
    description: 'Scaffold a Fabric bridge mod (`mode="bridge"`) or apply/rollback/audit licence-gated L1–L4 modpack entry transforms (`mode="transform"`).',
    inputSchema: z.object({
      mode: z.enum(['bridge', 'transform']),
      request: z.record(z.string(), z.unknown())
    })
  }, async ({ mode, request }) => {
    try {
      if (mode === 'bridge') return result({ ...await bridgeScaffold(bridgeScaffoldRequestSchema.parse(request)) })
      return result({ ...await transformAction(transformActionRequestSchema.parse(request)) })
    } catch (cause) { return failure(cause) }
  })
}

/** Opt-in offline BuildSpec compiler & in-game void Build Studio toolset (2 tools). */
export function registerBuildTools(ctx: ToolContext): void {
  const { registerTool, runtime } = ctx

  registerTool('mc_build_workspace', {
    ...metaFor('mc_build_workspace'),
    description: 'Author Minecraft structures offline using BuildSpec: `generate` architectural presets (cottage/lodge/pagoda/bridge/manor/terrain/tower/cone/wall/arch/roof with 7 material styles, roof ridge/eave/gable bands and aligned windows), `template` (returns the massing-to-detail guide and licence-checked references), `validate` (schema + design lint), `preview` PNG (iso/top/front/side/sheet), `compile`, `save` (.modcrafting/builds/<id>/structure.nbt + reveal.json), or `preview_structure`.',
    inputSchema: buildRequestSchema
  }, async (request) => {
    try {
      const value = buildWorkspace(runtime.paths, request)
      if (value.ok === false && Array.isArray(value.errors)) {
        return error(`建筑 spec 有问题：${formatBuildFailure(value.errors as Array<{ path: string; message: string }>)}`, { ...value, code: value.code })
      }
      return 'image' in value && typeof value.image === 'string' ? imageResult(value, value.image) : result(value)
    } catch (cause) { return failure(cause) }
  })

  registerTool('mc_build_studio', {
    ...metaFor('mc_build_studio'),
    description: 'Open an existing structure (`structurePath`) or blank plot (`size: { x, y, z }`, object not array) in the in-game void studio, `commit` edits back to structure.nbt, `apply` with optional `reveal: true` progressive placement, `undo`, `exit`, or `clear`.',
    inputSchema: z.object({
      action: z.enum(['status', 'open', 'commit', 'apply', 'undo', 'exit', 'clear']),
      sessionId: z.string().uuid(),
      instanceId: z.string().optional(),
      projectPath: z.string().optional(),
      buildId: z.string().regex(/^[a-z0-9_]{1,64}$/).optional(),
      structurePath: z.string().min(1).optional(),
      size: z.object({ x: z.number().int().min(1).max(192), y: z.number().int().min(1).max(192), z: z.number().int().min(1).max(192) }).optional(),
      x: z.number().int().optional(),
      y: z.number().int().optional(),
      z: z.number().int().optional(),
      force: z.boolean().default(false),
      teleport: z.boolean().default(true),
      reveal: z.boolean().default(false),
      revealMs: z.number().int().min(50).max(600_000).optional(),
      blocksPerTick: z.number().int().min(1).max(4096).optional(),
      token: z.string().min(1).optional()
    })
  }, async (request) => {
    try {
      if (request.projectPath) runtime.updateSession(request.sessionId, { projectPath: resolveProjectPath(request.projectPath) })
      switch (request.action) {
        case 'status': return result(await runtime.studioStatus(request.instanceId, request.sessionId))
        case 'open': {
          if (!request.buildId) throw new CoreError('INVALID_ARGUMENT', 'open 需要 buildId。')
          if (request.size) {
            if (request.structurePath) throw new CoreError('INVALID_ARGUMENT', 'open 的 structurePath 与 size 只能二选一。')
            return result(await runtime.studioOpen({ buildId: request.buildId, size: request.size, force: request.force }, request.instanceId, request.sessionId))
          }
          if (!request.structurePath) throw new CoreError('INVALID_ARGUMENT', 'open 需要 structurePath 或 size:{x,y,z}。')
          if (!path.isAbsolute(request.structurePath)) throw new CoreError('INVALID_ARGUMENT', 'structurePath 必须是绝对路径。')
          return result(await runtime.studioOpen({ buildId: request.buildId, structurePath: request.structurePath, force: request.force }, request.instanceId, request.sessionId))
        }
        case 'commit': {
          if (!request.buildId) throw new CoreError('INVALID_ARGUMENT', 'commit 需要 buildId。')
          return result(await runtime.studioCommit(request.buildId, request.instanceId, request.sessionId))
        }
        case 'apply': {
          if (!request.buildId || request.x === undefined || request.y === undefined || request.z === undefined) throw new CoreError('INVALID_ARGUMENT', 'apply 需要 buildId 和 x/y/z。')
          if (request.structurePath && !path.isAbsolute(request.structurePath)) throw new CoreError('INVALID_ARGUMENT', 'structurePath 必须是绝对路径。')
          return result(await runtime.studioApply({
            buildId: request.buildId, structurePath: request.structurePath, x: request.x, y: request.y, z: request.z,
            force: request.force, teleport: request.teleport,
            ...(request.reveal ? { reveal: { revealMs: request.revealMs, blocksPerTick: request.blocksPerTick } } : {})
          }, request.instanceId, request.sessionId))
        }
        case 'undo': return result(await runtime.studioUndo(request.token, request.instanceId, request.sessionId))
        case 'exit': return result(await runtime.studioExit(request.instanceId, request.sessionId))
        case 'clear': return result(await runtime.studioClear(request.buildId, request.force, request.instanceId, request.sessionId))
        default: throw new CoreError('INVALID_ARGUMENT', '未知的 studio 操作。')
      }
    } catch (cause) { return failure(cause) }
  })
}
