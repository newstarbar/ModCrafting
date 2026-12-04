import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import {
  buildAsciiViews, buildLimits, buildSpecSchema, evaluateBuild, formatBuildIssues, lintBuild,
  validateBlockStates, validateBuild, type BuildSpec
} from './build-spec.ts'
import { BUILD_GUIDE, GENERATOR_HINTS } from './build-guide.ts'
import { generateBuild, generatorSchema, PALETTE_LEGEND } from './build-generators.ts'
import { renderBuildPreview, type PreviewView } from './build-preview.ts'
import { buildToStructureNbt, blockTableFromIndex, readStructureNbt, structureToBuild, STRUCTURE_DATA_VERSION } from './structure-nbt.ts'
import { inspectFabricProject } from './node.ts'
import { gateFabricProject } from './version/project-gate.ts'
import { CoreError, projectRuntimePaths, resolveProjectPath } from './runtime.ts'
import type { RuntimePaths } from './contracts.ts'

/**
 * Build workspace: the offline half of `minecraft_build_studio`.
 *
 * The studio tool could open a blank plot but nothing could fill it, so an Agent's
 * only option was `setblock`/`fill` — slow, and forbidden by the agent packs. This
 * workspace closes that loop without the game:
 *
 *   template -> write spec -> validate (schema + block states + design lint)
 *   -> compile (structure NBT + hash) -> preview (PNG the Agent can look at)
 *   -> save (revision-checked, under .modcrafting/builds)
 *   -> minecraft_build_studio open with the returned structurePath
 *
 * Everything is deterministic: the same spec compiles to byte-identical NBT, which
 * is what makes `expectedRevision` meaningful and lets a later edit know whether
 * anything actually changed.
 */

const fail = (code: string, message: string): never => { throw new CoreError(code, message) }
const BUILD_ID = /^[a-z0-9_]{1,64}$/
const revisionSchema = z.string().regex(/^[a-f0-9]{64}$/)
const previewView = z.enum(['iso', 'top', 'front', 'side', 'sheet'])

export const buildRequestSchema = z.discriminatedUnion('action', [
  /** Example spec + JSON schema + limits. No project needed, so an Agent can start immediately. */
  z.object({ action: z.literal('template') }).strict(),
  /**
   * Expand a parametric generator into a complete BuildSpec. This is the answer to
   * "an LLM cannot invent a building": it fills in a preset and then adjusts, instead
   * of starting from an empty box. Nested under `generator` so the union stays
   * discriminated on `action` (a spread of the generator union would flatten it).
   */
  z.object({ action: z.literal('generate'), generator: generatorSchema }).strict(),
  /** Pure validation: schema, block-state existence, and design lint. */
  z.object({ action: z.literal('validate'), spec: z.unknown() }).strict(),
  /** Compile to structure NBT bytes and report the hash without writing anything. */
  z.object({ action: z.literal('compile'), spec: z.unknown() }).strict(),
  /** Compile and render a PNG preview (returned inline). */
  z.object({ action: z.literal('preview'), spec: z.unknown(), view: previewView.optional(), scale: z.number().int().min(1).max(16).optional(), cutawayY: z.number().int().min(0).max(191).optional() }).strict(),
  z.object({ action: z.literal('list'), projectPath: z.string().min(1) }).strict(),
  z.object({ action: z.literal('read'), projectPath: z.string().min(1), buildId: z.string().regex(BUILD_ID) }).strict(),
  /** Persist spec + structure NBT. `expectedRevision` is the hash of the saved spec, or null for a new build. */
  z.object({ action: z.literal('save'), projectPath: z.string().min(1), buildId: z.string().regex(BUILD_ID), spec: z.unknown(), expectedRevision: revisionSchema.nullable() }).strict(),
  /** Preview a structure that already exists on disk (e.g. one committed in game). */
  z.object({ action: z.literal('preview_structure'), projectPath: z.string().min(1), structurePath: z.string().min(1), view: previewView.optional(), scale: z.number().int().min(1).max(16).optional() }).strict()
])
export type BuildRequest = z.input<typeof buildRequestSchema>

const HINT = '先用 box 定体量和底座，用 roof 收顶（gable/hip/flat，overhang 1–2），再用 box hollow 开窗、replace 做风化。validate 会同时检查方块状态是否存在和设计问题（平墙、悬空、缺屋顶）。确认后 compile 得到 structurePath，交给 minecraft_build_studio 的 open。'

/**
 * Typed as the schema *input* rather than the parsed output, because defaults are
 * applied during parsing and the hand-written example should stay readable.
 */
const EXAMPLE: z.input<typeof buildSpecSchema> = {
  version: 1,
  size: [13, 12, 13],
  name: 'cobble_cottage',
  description: '石基木墙的小屋：封闭双坡屋顶、门洞、窗洞、台基',
  palette: {
    a: 'cobblestone',
    b: 'oak_planks',
    c: 'oak_stairs[facing=north,half=bottom]',
    d: 'oak_log[axis=y]',
    e: 'spruce_planks',
    f: 'glass_pane',
    g: 'oak_door[facing=south,half=lower,hinge=left]',
    h: 'oak_door[facing=south,half=upper,hinge=left]'
  },
  ops: [
    { op: 'box', from: [0, 0, 0], to: [12, 1, 12], block: 'a' },
    { op: 'box', from: [1, 2, 1], to: [11, 5, 11], block: 'b', hollow: true },
    { op: 'box', from: [1, 2, 1], to: [11, 2, 11], block: 'd' },
    { op: 'box', from: [0, 6, 0], to: [12, 6, 12], block: 'd' },
    { op: 'roof', from: [0, 6, 0], to: [12, 6, 12], style: 'gable', block: 'c', ridgeBlock: 'e', overhang: 1 },
    { op: 'box', from: [5, 2, 11], to: [7, 4, 11], block: 'g', mask: 'solid' },
    { op: 'box', from: [2, 3, 11], to: [3, 4, 11], block: 'f' },
    { op: 'box', from: [9, 3, 11], to: [10, 4, 11], block: 'f' }
  ],
  fix: {}
}

function requireProject(projectPath: string) {
  if (!path.isAbsolute(projectPath)) fail('PROJECT_UNAVAILABLE', '需要 Fabric 工程绝对路径')
  const project = inspectFabricProject(resolveProjectPath(projectPath))
  const gate = gateFabricProject(project)
  if (!gate.ok) fail('PROJECT_UNAVAILABLE', gate.message)
  return project
}

/** Block-state table from the project's own minecraft-data, so a wrong block name is caught offline. */
function blockTable(paths: RuntimePaths, projectPath: string, minecraft: string) {
  const scoped = projectRuntimePaths(paths, projectPath)
  for (const root of [scoped.knowledgeRoot, paths.knowledgeRoot]) {
    const file = path.join(root, 'minecraft-data', minecraft, 'index.json')
    if (!existsSync(file)) continue
    try { return blockTableFromIndex(JSON.parse(readFileSync(file, 'utf8'))) } catch { /* fall through */ }
  }
  return undefined
}

function buildRoot(projectPath: string): string {
  return path.join(projectPath, '.modcrafting', 'builds')
}
function buildDirectory(projectPath: string, buildId: string): string {
  if (!BUILD_ID.test(buildId)) fail('INVALID_BUILD_ID', 'buildId 只能是小写字母、数字和下划线')
  return path.join(buildRoot(projectPath), buildId)
}
/** Refuse symlinked parents the same way the content workspace does: a build must not write through a link. */
function safe(file: string): string {
  for (let current = path.resolve(file); ; current = path.dirname(current)) {
    if (existsSync(current) && lstatSync(current).isSymbolicLink()) fail('BUILD_PATH_UNSAFE', '构建目录不能经过链接或 junction')
    if (path.dirname(current) === current) return file
  }
}

const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const specJson = (spec: BuildSpec) => JSON.stringify(spec, null, 2) + '\n'

function analyse(raw: unknown, table: ReturnType<typeof blockTable>) {
  const parsed = validateBuild(raw)
  if (!parsed.ok) return { ok: false as const, code: 'BUILD_SPEC_INVALID', errors: parsed.errors, limits: buildLimits, hint: HINT }
  const stateIssues = table ? validateBlockStates(parsed.value, table) : []
  const build = evaluateBuild(parsed.value)
  const warnings = lintBuild(parsed.value, build)
  return { ok: true as const, spec: parsed.value, build, stateIssues, warnings }
}

function summarise(spec: BuildSpec, build: ReturnType<typeof evaluateBuild>, warnings: ReturnType<typeof lintBuild>) {
  return {
    size: build.size,
    blockCount: build.blockCount,
    paletteSize: build.states.length,
    fillRatio: Number((build.blockCount / Math.max(1, build.size[0] * build.size[1] * build.size[2])).toFixed(3)),
    warnings,
    previews: buildAsciiViews(build),
    ops: spec.ops.map(op => op.op)
  }
}

export function buildWorkspace(paths: RuntimePaths, raw: BuildRequest): Record<string, unknown> {
  const request = buildRequestSchema.parse(raw)

  if (request.action === 'template') {
    return {
      ok: true,
      example: EXAMPLE,
      schema: buildSpecSchema.toJSONSchema(),
      limits: buildLimits,
      dataVersion: STRUCTURE_DATA_VERSION,
      generators: Object.entries(GENERATOR_HINTS).map(([generator, note]) => ({ generator, note })),
      paletteLegend: PALETTE_LEGEND,
      guide: BUILD_GUIDE,
      hint: HINT
    }
  }

  if (request.action === 'generate') {
    // `generate` returns a complete spec body, not a saved file: the Agent is meant
    // to edit it (move a window, change a material) and only then save.
    const generated = generateBuild(request.generator)
    return {
      ok: true,
      generator: generated.generator,
      spec: { version: 1, size: generated.size, palette: generated.palette, ops: generated.ops },
      note: generated.note,
      hint: '这份 spec 可以直接 validate/preview，也可以改完再 save。先用 preview 看图，再决定改哪里。'
    }
  }

  if (request.action === 'validate' || request.action === 'compile' || request.action === 'preview') {
    // No project means no block table: schema and design lint still run, state
    // existence is reported as unchecked rather than guessed.
    const analysed = analyse(request.spec, undefined)
    if (!analysed.ok) return analysed
    if (analysed.stateIssues.length) {
      return { ok: false, code: 'BUILD_BLOCK_INVALID', errors: analysed.stateIssues, hint: '用 minecraft_data_lookup 查方块名与属性，或先 modcrafting_prepare_assets 准备 minecraft-data。' }
    }
    const summary = summarise(analysed.spec, analysed.build, analysed.warnings)
    if (request.action === 'validate') return { ok: true, ...summary, blockStatesChecked: false, hint: HINT }
    const compiled = buildToStructureNbt(analysed.build)
    const sha256 = hash(compiled.compressed)
    if (request.action === 'compile') {
      return {
        ok: true, ...summary, sha256, bytes: compiled.bytes.length, compressedBytes: compiled.compressed.length,
        paletteSize: compiled.paletteSize, structureNbtBase64: compiled.compressed.toString('base64'),
        dataVersion: STRUCTURE_DATA_VERSION,
        hint: '保存后用 structurePath 调用 minecraft_build_studio 的 open；base64 仅在需要直接传字节时使用。'
      }
    }
    const preview = renderBuildPreview(paths, analysed.build, { view: request.view as PreviewView | undefined, scale: request.scale, cutawayY: request.cutawayY })
    return {
      ok: true, ...summary, sha256, preview: { view: preview.view, width: preview.width, height: preview.height, textured: preview.textured, version: preview.version },
      image: 'data:image/png;base64,' + preview.png.toString('base64'),
      hint: HINT
    }
  }

  const project = requireProject(request.projectPath)
  const table = blockTable(paths, request.projectPath, project.minecraftVersion)

  if (request.action === 'list') {
    const root = buildRoot(request.projectPath)
    if (!existsSync(root)) return { ok: true, builds: [] }
    const builds = readdirSync(root, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && BUILD_ID.test(entry.name))
      .map(entry => {
        const directory = path.join(root, entry.name)
        const specPath = path.join(directory, 'spec.json')
        const structurePath = path.join(directory, 'structure.nbt')
        let name: string | undefined
        let revision: string | undefined
        let blockCount: number | undefined
        try {
          const text = readFileSync(specPath, 'utf8')
          revision = hash(text)
          const stored = JSON.parse(text) as BuildSpec
          name = stored.name
        } catch { /* a build without a readable spec is still listed */ }
        try {
          const parsed = readStructureNbt(readFileSync(structurePath))
          blockCount = parsed.blocks.length
        } catch { /* structure may be missing if only the spec was saved */ }
        return {
          buildId: entry.name, name, revision, blockCount,
          structurePath: existsSync(structurePath) ? structurePath : undefined,
          size: (() => { try { return readStructureNbt(readFileSync(structurePath)).size } catch { return undefined } })()
        }
      })
      .sort((left, right) => left.buildId.localeCompare(right.buildId))
    return { ok: true, builds }
  }

  if (request.action === 'read') {
    const directory = buildDirectory(request.projectPath, request.buildId)
    const specPath = path.join(directory, 'spec.json')
    if (!existsSync(specPath)) fail('BUILD_NOT_FOUND', `没有名为 ${request.buildId} 的建筑；先用 save 保存，或 list 查看已有建筑。`)
    const text = readFileSync(specPath, 'utf8')
    const spec = JSON.parse(text) as BuildSpec
    const structurePath = path.join(directory, 'structure.nbt')
    const analysed = analyse(spec, table)
    return {
      ok: true,
      buildId: request.buildId,
      spec,
      revision: hash(text),
      structurePath: existsSync(structurePath) ? structurePath : undefined,
      structureSha256: existsSync(structurePath) ? hash(readFileSync(structurePath)) : undefined,
      ...(analysed.ok ? { summary: summarise(analysed.spec, analysed.build, analysed.warnings) } : { errors: analysed.errors })
    }
  }

  if (request.action === 'preview_structure') {
    const file = path.resolve(request.structurePath)
    if (!existsSync(file) || !lstatSync(file).isFile()) fail('STRUCTURE_MISSING', '结构文件不存在：' + file)
    const parsed = readStructureNbt(readFileSync(file))
    const build = structureToBuild(parsed)
    const preview = renderBuildPreview(paths, build, { view: request.view as PreviewView | undefined, scale: request.scale })
    return {
      ok: true, size: parsed.size, blockCount: build.blockCount, paletteSize: parsed.palette.length, dataVersion: parsed.dataVersion,
      preview: { view: preview.view, width: preview.width, height: preview.height, textured: preview.textured, version: preview.version },
      image: 'data:image/png;base64,' + preview.png.toString('base64')
    }
  }

  // save
  const analysed = analyse(request.spec, table)
  if (!analysed.ok) return analysed
  if (analysed.stateIssues.length) {
    return { ok: false, code: 'BUILD_BLOCK_INVALID', errors: analysed.stateIssues, hint: '用 minecraft_data_lookup 查方块名与属性。' }
  }
  const directory = safe(buildDirectory(request.projectPath, request.buildId))
  const specPath = path.join(directory, 'spec.json')
  const structurePath = path.join(directory, 'structure.nbt')
  if (existsSync(directory)) {
    const stat = lstatSync(directory)
    if (!stat.isDirectory()) fail('BUILD_PATH_UNSAFE', '建筑路径不是目录：' + directory)
  }
  const existing = existsSync(specPath) ? readFileSync(specPath, 'utf8') : undefined
  if (existing !== undefined) {
    const current = hash(existing)
    if (current !== request.expectedRevision) {
      fail('BUILD_CONFLICT', `建筑 ${request.buildId} 已被修改（当前 revision ${current.slice(0, 12)}…）；请先 read 再保存，草稿不会覆盖磁盘内容。`)
    }
  } else if (request.expectedRevision !== null) {
    fail('BUILD_CONFLICT', `建筑 ${request.buildId} 不存在，但传入了 expectedRevision；新建请传 null。`)
  }
  const compiled = buildToStructureNbt(analysed.build)
  mkdirSync(directory, { recursive: true })
  const text = specJson(analysed.spec)
  // Spec first, structure second, both atomic: a crash between them leaves a
  // spec whose structure is stale, which `read` reports as a hash mismatch rather
  // than silently serving the wrong geometry.
  writeAtomic(specPath, Buffer.from(text, 'utf8'))
  writeAtomic(structurePath, compiled.compressed)
  return {
    ok: true,
    buildId: request.buildId,
    revision: hash(text),
    structurePath,
    structureSha256: hash(compiled.compressed),
    ...summarise(analysed.spec, analysed.build, analysed.warnings),
    blockStatesChecked: Boolean(table),
    hint: '调用 minecraft_build_studio({ action: "open", buildId, structurePath }) 把结构导入工位；commit 后再 apply 到测试世界。'
  }
}

function writeAtomic(target: string, bytes: Buffer) {
  const temporary = target + '.tmp-' + process.pid + '-' + Math.random().toString(16).slice(2)
  try {
    writeFileSync(temporary, bytes)
    renameSync(temporary, target)
  } catch (cause) {
    try { unlinkSync(temporary) } catch { /* best effort */ }
    throw cause
  }
}

/** Human-readable one-liner for tool errors that carry issues. */
export function formatBuildFailure(errors: Array<{ path: string; message: string }>): string {
  return formatBuildIssues(errors)
}
