/**
 * The capability surface: what this plugin can actually do for a given target.
 *
 * This is the one source of truth that every gate derives from — the content
 * generator's refusals, project materialization, the build probe and the MCP tool
 * descriptions all read the same table. Before it existed, "can I do X on target Y"
 * was answered by four different hardcoded checks, so an Agent had to hit four
 * different walls to learn the same boundary.
 *
 * `state` is deliberately two-valued and honest: `blocked` always carries a reason
 * plus the requirement that would unblock it. Generality of the architecture does
 * not mean pretending coverage — an Agent that gets a precise "no, because…, and
 * here is what would change it" is far more capable than one that guesses.
 */
import type { ContentKind } from '../content-model.ts'
import { contentKinds } from '../content-model.ts'
import { deriveJavaApiProfile, type JavaApiProfile } from './java-profile.ts'
import { getRegistry } from './registry.ts'
import { loaderLabels, mappingKinds, type LoaderId, type MappingKind } from './schema.ts'

export type CapabilityState = 'available' | 'blocked'

export interface Capability {
  state: CapabilityState
  reason?: string
  /** What would unblock it, in terms an Agent can act on or report to the user. */
  requirement?: string
}

export interface TargetCapabilities {
  createProject: Capability
  content: Record<ContentKind, Capability>
  recipes: Capability
  gui: Capability
  build: Capability & { evidence: 'probed' | 'declared'; requires: string[]; probeRequired: boolean }
  runtimeTest: Capability
}

export interface CapabilityInput {
  loader: LoaderId
  minecraft: string
  release?: { javaTarget?: number; mappings?: { kind?: string }; evidence?: string; build?: { evidence?: string; gradle?: string; pluginId?: string; pluginVersion?: string } }
  runtimeObserver?: boolean
}

const available = (): Capability => ({ state: 'available' })
const blocked = (reason: string, requirement?: string): Capability => ({ state: 'blocked', reason, ...(requirement ? { requirement } : {}) })

export function capabilitiesFor(input: CapabilityInput, api?: JavaApiProfile): TargetCapabilities {
  const registry = getRegistry()
  // Callers may pass only loader + Minecraft; resolve the rest from the same
  // catalog cell, so a bare lookup and resolveTarget can never disagree.
  const catalogCell = registry.cell(input.loader, input.minecraft)
  const release = input.release ?? catalogCell?.release ?? undefined
  const catalogMapping = release?.mappings?.kind
  const mapping: MappingKind = catalogMapping && (mappingKinds as readonly string[]).includes(catalogMapping)
    ? catalogMapping as MappingKind
    : input.loader === 'fabric' ? 'yarn' : 'mojmap'
  const profile = api ?? deriveJavaApiProfile(input.minecraft, mapping, registry)
  // Scaffolding (build files + platform metadata) is per-loader; the Java *content*
  // emitter is Yarn-only today, so non-Fabric targets can be created but not filled.
  // NeoForge 1.20.1 is the Forge-compatible 47.x line: its metadata and packages are
  // Forge's, so the NeoForge scaffold/emitter would produce a jar FML cannot load.
  const neoForgeLegacy = input.loader === 'neoforge' && registry.compare(input.minecraft, '1.20.2') < 0
  const scaffoldReady = !neoForgeLegacy && (input.loader === 'fabric' || input.loader === 'neoforge' || input.loader === 'forge')
  const javaEmitterReady = input.loader === 'fabric'
  // The Java emitter is Yarn-structural: 26.x switched to Mojang official mappings
  // (yarn has no 26.x builds), so its content needs a Mojmap emitter first.
  const mappingKind = release?.mappings?.kind ?? profile.mapping
  const modernRegistration = profile.registration === 'registry-key' && mappingKind === 'yarn'
  // Tool/armor/entity Java uses the 1.21.2+ material and render APIs.
  const modernMaterial = modernRegistration && profile.entity.renderState === 'shared-state'
  const createProject = scaffoldReady
    ? available()
    : neoForgeLegacy
      ? blocked('NeoForge 1.20.1 使用 Forge 兼容的 47.x 坐标与包名；NeoForge 生成器产出的是 net.neoforged 结构', '请改用 forge@1.20.1，或选择 NeoForge 1.20.4+')
      : blocked(`${input.loader} 的平台适配尚未实现`, `P4 平台层：loaders/${input.loader}`)

  const content = Object.fromEntries(contentKinds.map((kind): [ContentKind, Capability] => {
    if (input.loader === 'forge') {
      // Same Mojmap API, different registry layer (ForgeRegistries + RegistryObject).
      return [kind, ['item', 'block', 'food'].includes(kind)
        ? available()
        : blocked(`${kind} 的 Forge 发射器尚未实现（item/block/food 已落地）`, '按类型逐个落地，并用 probe:target 在 CI 验证')]
    }
    if (input.loader === 'neoforge') {
      // The NeoForge emitter covers item/block/food; each kind is flipped only once
      // its emitter exists and its shape is pinned by tests. The 1.20.1 line uses
      // Forge's package layer, so it must be scaffolded through forge@1.20.1.
      if (neoForgeLegacy) return [kind, blocked('NeoForge 1.20.1 使用 Forge 兼容的 47.x 包名；请改用 forge@1.20.1，NeoForge 发射器不适用于该版本', '请改用 forge@1.20.1，或选择 NeoForge 1.20.4+')]
      return [kind, ['item', 'block', 'food'].includes(kind)
        ? available()
        : blocked(`${kind} 的 NeoForge 发射器尚未实现（item/block/food 已落地）`, '按类型逐个落地，并用 probe:target 在 CI 验证')]
    }
    if (!javaEmitterReady) return [kind, blocked(`生成器尚未产出 ${input.loader} 的 Java`, 'P4 内容层：Mojmap 注册与 DeferredRegister 对接')]
    if (mappingKind !== 'yarn') return [kind, blocked(`Mojmap 内容发射器尚未实现（${input.minecraft} 使用官方映射，yarn 未发布 26.x）`, 'P4 内容层：Mojmap 结构发射器')]
    if (kind === 'tool' || kind === 'armor' || kind === 'entity') {
      return [kind, modernMaterial ? available() : blocked(`${kind} 的 Java 使用 1.21.2+ 的材质/渲染 API`, '该目标需要 1.21.2+，或交由 Agent 手写')]
    }
    return [kind, available()]
  })) as Record<ContentKind, Capability>

  // Both draw-call generations are implemented and compile-proven (2026-11-16:
  // fabric@1.20.1 and fabric@1.21.4 build generated item/block/food/GUI Java).
  const gui = javaEmitterReady && mappingKind === 'yarn'
    ? available()
    : blocked(javaEmitterReady ? `GUI 的客户端 Java 尚未适配 ${mappingKind} 映射` : `GUI 的客户端 Java 尚未适配 ${input.loader}`, 'P4 内容层：Mojmap 结构发射器')

  // A version sync can rebuild the build tuple without touching release.evidence,
  // so inherit the release-level proof only while the tuple itself has no verdict.
  // An explicit `declared` on the tuple always wins: the toolchain changed and the
  // old proof no longer applies.
  const tupleEvidence = release?.build?.evidence
  const evidence = tupleEvidence === 'probed' || (tupleEvidence === undefined && release?.evidence === 'probed')
    ? 'probed'
    : 'declared'
  // Once a real build succeeded, the toolchain it used is part of the proof — the
  // second toolchain (JDK 25 + Gradle 9.8) is then a fact, not a missing requirement.
  // A `declared` cell is a scaffold that has never compiled: no amount of local
  // toolchain guessing turns that into "available", so probing is its own requirement.
  const javaTarget = release?.javaTarget ?? 0
  // Concrete blockers only. The probe invitation is separate: it is this table's
  // next step, not a missing precondition. A declared cell with no concrete
  // blocker must fail the probe loudly instead of being excused as "expected".
  const concrete = javaTarget > 21
    ? [
      `JDK ${javaTarget}`,
      ...(input.loader === 'fabric'
        ? [
          // Probed 2026-11-16 (fabric@26.x): yarn has no 26.x builds AND loom's
          // officialMojangMappings cannot find 26.3 — the ecosystem mapping story for
          // 26.x is not settled yet. The second toolchain is implemented, so it is not
          // listed as a missing prerequisite.
          '26.x 映射方案待定（yarn 未发布、loom 官方映射未覆盖）'
        ]
        : input.loader === 'neoforge'
          // NeoForge 26.x has no known structural blocker; it simply lacks a probe.
          ? []
          // ForgeGradle 6 runs on Gradle 8.x only, while 26.x requires JDK 25. That is
          // a real missing combination, not merely absent evidence.
          : ['ForgeGradle 6 只支持 Gradle 8.x，无法在 JDK 25 下构建'])
    ]
    : []
  const requires = evidence === 'probed' ? [] : concrete
  const probeRequired = evidence !== 'probed'
  const requirement = [...requires, ...(probeRequired ? ['运行 probe:target 在 CI 取得真实构建证据'] : [])].join('；')
  const base = requires.length === 0 && !probeRequired
    ? available()
    : blocked(
      evidence === 'probed' ? `${input.minecraft} 需要尚未就绪的工具链` : `${input.minecraft} 尚未经过真实构建验证（declared）`,
      requirement
    )
  const build: TargetCapabilities['build'] = { ...base, evidence, requires, probeRequired }

  return {
    createProject,
    content,
    recipes: available(),
    gui,
    build,
    runtimeTest: (input.runtimeObserver ?? catalogCell?.runtimeObserver ?? false)
      ? available()
      : blocked(
        `${loaderLabels[input.loader]} ${input.minecraft} 没有对应的 Observer 游戏测试运行时`,
        '游戏内自动测试仅支持 fabric@1.21.4（插件内置 Observer）；其他目标请构建后用 minecraft_screenshot 人工验收，或先用 fabric@1.21.4 验证行为'
      )
  }
}
