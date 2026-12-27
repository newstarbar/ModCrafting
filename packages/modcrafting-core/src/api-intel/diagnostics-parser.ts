import type { DetectedMapping } from '../project-index.ts'

export interface BuildDiagnostic {
  severity: 'error' | 'warning'
  category: 'javac' | 'mixin' | 'gradle' | 'resource' | 'runtime_crash'
  file?: string
  line?: number
  column?: number
  symbol?: string
  message: string
  hint?: string
}

const YARN_TO_MOJMAP_HINTS: ReadonlyArray<[RegExp, string]> = [
  [/\bnet\.minecraft\.util\.Identifier\b|\bclass Identifier\b/i, '当前工程为 Mojmap：Identifier 对应 net.minecraft.resources.ResourceLocation（1.21.4 使用 ResourceLocation.fromNamespaceAndPath(ns, path)）。'],
  [/\bnet\.minecraft\.registry\.Registries\b|\bRegistries\.ITEM\b.*Registry\.register/i, '当前工程为 Mojmap：静态注册表类是 net.minecraft.core.registries.BuiltInRegistries（键在 net.minecraft.core.registries.Registries）。'],
  [/\bItem\.Settings\b/i, '当前工程为 Mojmap：Item.Settings 对应 Item.Properties（net.minecraft.world.item.Item.Properties），设置键用 .setId(key)。'],
  [/\b(?:AbstractBlock|Block)\.Settings\b/i, '当前工程为 Mojmap：Block.Settings 对应 BlockBehaviour.Properties.of()（net.minecraft.world.level.block.state.BlockBehaviour）。'],
  [/\bServerWorld\b/i, '当前工程为 Mojmap：ServerWorld 对应 net.minecraft.server.level.ServerLevel。'],
  [/\bWorld\b.*net\.minecraft\.world\.World/i, '当前工程为 Mojmap：World 对应 net.minecraft.world.level.Level。'],
  [/\bFoodComponent\b/i, '当前工程为 Mojmap：FoodComponent 对应 net.minecraft.world.food.FoodProperties。'],
  [/\bActionResult\b/i, '当前工程为 Mojmap：ActionResult 对应 net.minecraft.world.InteractionResult。'],
  [/\bText\b.*net\.minecraft\.text\.Text/i, '当前工程为 Mojmap：Text 对应 net.minecraft.network.chat.Component（Component.translatable / Component.literal）。'],
  [/\bPlayerEntity\b/i, '当前工程为 Mojmap：PlayerEntity 对应 net.minecraft.world.entity.player.Player。'],
  [/\bItemGroup\b/i, '当前工程为 Mojmap：ItemGroup 对应 net.minecraft.world.item.CreativeModeTab。']
]

const MOJMAP_TO_YARN_HINTS: ReadonlyArray<[RegExp, string]> = [
  [/\bResourceLocation\b/i, '当前工程为 Yarn 映射：ResourceLocation 对应 net.minecraft.util.Identifier（Identifier.of(ns, path)）。'],
  [/\bBuiltInRegistries\b/i, '当前工程为 Yarn 映射：BuiltInRegistries 对应 net.minecraft.registry.Registries。'],
  [/\bItem\.Properties\b/i, '当前工程为 Yarn 映射：Item.Properties 对应 Item.Settings（设置键用 .registryKey(key)）。'],
  [/\bBlockBehaviour\.Properties\b/i, '当前工程为 Yarn 映射：BlockBehaviour.Properties 对应 AbstractBlock.Settings.create()。'],
  [/\bServerLevel\b/i, '当前工程为 Yarn 映射：ServerLevel 对应 net.minecraft.server.world.ServerWorld。'],
  [/\bFoodProperties\b/i, '当前工程为 Yarn 映射：FoodProperties 对应 net.minecraft.component.type.FoodComponent。'],
  [/\bInteractionResult\b/i, '当前工程为 Yarn 映射：InteractionResult 对应 net.minecraft.util.ActionResult。'],
  [/\bComponent\b.*net\.minecraft\.network\.chat/i, '当前工程为 Yarn 映射：Component 对应 net.minecraft.text.Text。']
]

function inferHint(text: string, mapping?: DetectedMapping): string | undefined {
  if (mapping === 'mojmap') {
    for (const [pattern, hint] of YARN_TO_MOJMAP_HINTS) {
      if (pattern.test(text)) return hint
    }
  } else if (mapping === 'yarn') {
    for (const [pattern, hint] of MOJMAP_TO_YARN_HINTS) {
      if (pattern.test(text)) return hint
    }
  }
  if (/cannot find symbol/i.test(text)) {
    return '使用 mod_api_lookup（action=search_symbols / inspect_class）直接查询当前工程真实 classpath 中的类名与方法签名，不要凭记忆猜测。'
  }
  if (/incompatible types|no suitable constructor|method .* cannot be applied/i.test(text)) {
    return '1.21.4 API 签名有变化（如 Item/Block 构造需带 setId/registryKey、ToolMaterial/EntityRenderState）；请用 mod_api_lookup action=inspect_class 查看该类的精确构造器与方法签名。'
  }
  if (/Mixin|@Inject|@Redirect|@Modify|Unable to locate obfuscation mapping/i.test(text)) {
    return '请用 mod_api_lookup action=inspect_class 且 includeDescriptors=true 获取目标类的精确 JVM 方法描述符（javap -s）。'
  }
  return undefined
}

/**
 * Parse raw Gradle / javac / Mixin / runtime crash output into structured, actionable diagnostics.
 */
export function parseBuildDiagnostics(
  rawLines: readonly string[],
  options: { mapping?: DetectedMapping; projectRoot?: string } = {}
): {
  diagnostics: BuildDiagnostic[]
  errorCount: number
  warningCount: number
  summary: string
} {
  const hasNewlines = rawLines.some((chunk) => /[\r\n]/.test(chunk))
  const lines = hasNewlines
    ? rawLines.join('').split(/\r?\n/)
    : rawLines.flatMap((chunk) => chunk.split(/\r?\n/))
  const diagnostics: BuildDiagnostic[] = []
  const seen = new Set<string>()
  const rootNorm = options.projectRoot ? options.projectRoot.replaceAll('\\', '/').replace(/\/$/, '') : undefined

  const normalizeFile = (rawFile: string): string => {
    const clean = rawFile.replaceAll('\\', '/')
    if (rootNorm && clean.toLowerCase().startsWith(`${rootNorm.toLowerCase()}/`)) {
      return clean.slice(rootNorm.length + 1)
    }
    return clean
  }

  const pushUnique = (diag: BuildDiagnostic) => {
    const key = `${diag.category}:${diag.file ?? ''}:${diag.line ?? 0}:${diag.message}`
    if (seen.has(key) || diagnostics.length >= 60) return
    seen.add(key)
    diagnostics.push(diag)
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]

    // 1. javac diagnostic: Path/To/File.java:42: error: cannot find symbol
    const javacMatch = /^([A-Za-z]:[^:\n]+\.java|[^:\n]+\.java):(\d+)(?::(\d+))?:\s*(error|warning):\s*(.+)$/.exec(line.trim())
    if (javacMatch) {
      const file = normalizeFile(javacMatch[1])
      const lineNo = Number(javacMatch[2])
      const colNo = javacMatch[3] ? Number(javacMatch[3]) : undefined
      const severity = javacMatch[4] === 'warning' ? 'warning' : 'error'
      let message = javacMatch[5].trim()
      let symbol: string | undefined
      const contextLines: string[] = [message]
      // Look ahead up to 4 lines for `symbol:` and `location:` details
      for (let j = i + 1; j < Math.min(lines.length, i + 5); j += 1) {
        const next = lines[j].trim()
        if (/^([A-Za-z]:[^:\n]+\.java|[^:\n]+\.java):\d+:/.test(next)) break
        const symMatch = /^symbol:\s*(.+)$/.exec(next)
        if (symMatch) {
          symbol = symMatch[1].trim()
          contextLines.push(next)
        } else if (/^(location|reason|found|required):/.test(next)) {
          contextLines.push(next)
        }
      }
      if (symbol) message = `${message} (${symbol})`
      const hint = inferHint(contextLines.join('\n'), options.mapping)
      pushUnique({ severity, category: 'javac', file, line: lineNo, ...(colNo ? { column: colNo } : {}), ...(symbol ? { symbol } : {}), message, ...(hint ? { hint } : {}) })
      continue
    }

    // 2. Mixin annotation processor or runtime mixin error
    if (/MixinApplyError|InvalidMixinException|Unable to locate obfuscation mapping|Critical injection failure/i.test(line)) {
      const hint = inferHint(line, options.mapping)
      pushUnique({ severity: 'error', category: 'mixin', message: line.trim(), ...(hint ? { hint } : {}) })
      continue
    }

    // 3. Gradle failure block (`> Could not resolve ...`, `> Execution failed for task ...`)
    const gradleReason = /^\s*>\s*(Could not resolve .+|Could not find .+|Execution failed for task .+|No matching variant .+|Unsupported class file major version .+)$/.exec(line)
    if (gradleReason) {
      const msg = gradleReason[1].trim()
      const hint = /Unsupported class file major version/i.test(msg)
        ? 'JDK 版本与目标 Gradle/Minecraft 不匹配；请用 mod_environment 检查并切换正确 JDK。'
        : /Could not resolve|Could not find/i.test(msg)
          ? '检查 build.gradle / gradle.properties 中的版本号和仓库配置，确认网络可达。'
          : undefined
      pushUnique({ severity: 'error', category: 'gradle', message: msg, ...(hint ? { hint } : {}) })
      continue
    }

    // 4. Runtime mod-loading / FabricLoader / NeoForge crash
    if (/ModResolutionException|Uncaught exception in thread|net\.fabricmc\.loader\.impl\.FormattedException|ModLoadingException/i.test(line)) {
      pushUnique({ severity: 'error', category: 'runtime_crash', message: line.trim() })
    }
  }

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length
  const warningCount = diagnostics.filter((d) => d.severity === 'warning').length
  const summary = errorCount > 0
    ? `发现 ${errorCount} 个错误${warningCount > 0 ? `、${warningCount} 个警告` : ''}：${diagnostics.find((d) => d.severity === 'error')?.message ?? ''}`
    : warningCount > 0
      ? `编译通过，但有 ${warningCount} 个警告`
      : '未检测到结构化编译错误'

  return { diagnostics, errorCount, warningCount, summary }
}
