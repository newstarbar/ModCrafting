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
    description:
      'Author and manage Minecraft modpacks. Modes: ' +
      '`workspace` (`request.action`: `create`, `load`, `save`, `add_entries`, `add_candidate`, `remove_entries`, `set_enabled`, `write_lock`, `solve`, `export`), ' +
      '`discover` (search Modrinth/CurseForge — pass top-level `targetId` and English capability terms in `request`), ' +
      '`baseline` (manage shared QoL mod baselines — `request.action`: `read`, `write`, `resolve`).',
    inputSchema: z.object({
      mode: z.enum(['workspace', 'discover', 'baseline']).default('workspace').describe('Operation domain: `workspace` (pack.json/lock/export), `discover` (mod search), or `baseline` (shared QoL baseline)'),
      request: z.record(z.string(), z.unknown()).describe('Mode-specific payload object (validated by packActionRequestSchema, packDiscoverRequestSchema, or packBaselineRequestSchema; e.g. { action: "load", packPath } or { targetId: "fabric@1.21.4", query: "minimap" })')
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
    description: 'List, read, preview, and atomically save FTB Quests chapters and localized SNBT text under config/ftbquests/quests (revision-checked; always pass `expectedRevision` from `read` on `save`).',
    inputSchema: questRequestSchema
  }, async (request) => {
    try { return result(questWorkspace(request.workspacePath, request)) }
    catch (cause) { return failure(cause) }
  })

  registerTool('modpack_transform', {
    ...metaFor('modpack_transform'),
    description: 'Scaffold a Fabric bridge mod (`mode="bridge"`) or preview/apply/rollback/audit licence-gated L1–L4 modpack entry transforms (`mode="transform"`, `request.action`: `preview`, `apply`, `rollback`, `audit`).',
    inputSchema: z.object({
      mode: z.enum(['bridge', 'transform']).describe('`bridge` to scaffold a Fabric bridge member mod; `transform` for L1–L4 licence-gated modpack transforms'),
      request: z.record(z.string(), z.unknown()).describe('Mode-specific payload object (bridgeScaffoldRequestSchema for `bridge`, transformActionRequestSchema for `transform`)')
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
    description:
      'Author Minecraft structures offline using BuildSpec (never hard-code structures with /setblock or /fill): ' +
      '`template` (design guide + licence-checked references), `generate` (architectural presets: cottage/lodge/pagoda/bridge/manor/terrain/tower/cone/wall/arch/roof with 7 material styles), ' +
      '`validate` (schema + architectural quality lint), `preview` PNG (iso/top/front/side/sheet), `compile`, `save` (.modcrafting/builds/<id>/structure.nbt + reveal.json), or `preview_structure`.',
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
    description:
      'Operate the in-game void Build Studio (requires a live Fabric 1.21.4 client with builder-mod). ' +
      'Actions: `status`, `open` (pass `structurePath` OR blank plot `size: { x, y, z }` object — never an array), `commit` (save studio edits back to structure.nbt), `apply` (place into target world at x/y/z with optional `reveal: true` progressive animation), `undo`, `exit`, `clear`.',
    inputSchema: z.object({
      action: z.enum(['status', 'open', 'commit', 'apply', 'undo', 'exit', 'clear']).describe('In-game Build Studio operation'),
      sessionId: z.string().uuid().describe('Active task session UUID owning the running Minecraft client'),
      instanceId: z.string().optional().describe('Target Minecraft instance ID (defaults to session active instance)'),
      projectPath: z.string().optional().describe('Optional mod project path to bind on this session'),
      buildId: z.string().regex(/^[a-z0-9_]{1,64}$/).optional().describe('[open/commit/apply/clear] Build identifier (lowercase letters, digits, underscores)'),
      structurePath: z.string().min(1).optional().describe('[open/apply] Absolute path to a compiled structure.nbt file (mutually exclusive with `size` on `open`)'),
      size: z.object({
        x: z.number().int().min(1).max(192).describe('Plot width along X (1–192)'),
        y: z.number().int().min(1).max(192).describe('Plot height along Y (1–192)'),
        z: z.number().int().min(1).max(192).describe('Plot depth along Z (1–192)')
      }).optional().describe('[open] Blank studio plot dimensions as `{ x, y, z }` object (for manual player building only)'),
      x: z.number().int().optional().describe('[apply] Target world X coordinate'),
      y: z.number().int().optional().describe('[apply] Target world Y coordinate'),
      z: z.number().int().optional().describe('[apply] Target world Z coordinate'),
      force: z.boolean().default(false).describe('[open/apply/clear] Overwrite occupied target blocks after explicit confirmation'),
      teleport: z.boolean().default(true).describe('[apply] Teleport player to view the applied structure'),
      reveal: z.boolean().default(false).describe('[apply] Place structure progressively tick-by-tick instead of instantaneously'),
      revealMs: z.number().int().min(50).max(600_000).optional().describe('[apply, reveal=true] Total progressive reveal duration in milliseconds'),
      blocksPerTick: z.number().int().min(1).max(4096).optional().describe('[apply, reveal=true] Explicit blocks placed per tick (overrides `revealMs`)'),
      token: z.string().min(1).optional().describe('[undo] Undo token returned by `apply` (defaults to most recent apply)')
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
