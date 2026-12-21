/**
 * What an artifact says about itself. These readers trust only the metadata
 * shipped inside the artifact; code-defined registrations and runtime behaviour
 * are deliberately outside what they report.
 */

import { readBufferZipDirectory, readBufferZipEntry, type Artifact } from './artifact.ts'

export interface MixinConfigRef {
  config: string
  environment?: string
}

export interface ModMetadata {
  ecosystem: 'fabric' | 'neoforge' | 'forge' | 'unknown'
  id: string
  version?: string
  environment?: string
  license?: string
  loaders: string[]
  depends: Record<string, string | string[]>
  /** IDs this mod declares it also provides (Fabric `provides`). */
  provides: string[]
  mixinConfigs: MixinConfigRef[]
  /** Parsed in enough detail for dependency checks. Other loaders report why not. */
  dependenciesRead: boolean
  reason?: string
}

export interface PackMeta {
  format?: number | { min?: number; max?: number }
  supportedFormats?: number | { min?: number; max?: number } | number[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function dependencyRecord(value: unknown): Record<string, string | string[]> {
  if (!isRecord(value)) return {}
  const result: Record<string, string | string[]> = {}
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string') result[key] = item
    else if (Array.isArray(item) && item.every((part) => typeof part === 'string')) result[key] = item as string[]
  }
  return result
}

function readFabric(artifact: Artifact): ModMetadata | undefined {
  const text = artifact.readText('fabric.mod.json')
  if (!text) return undefined
  let raw: unknown
  try { raw = JSON.parse(text) } catch { return undefined }
  if (!isRecord(raw) || typeof raw.id !== 'string') return undefined
  const mixins: MixinConfigRef[] = []
  if (Array.isArray(raw.mixins)) {
    for (const item of raw.mixins) {
      if (typeof item === 'string') mixins.push({ config: item })
      else if (isRecord(item) && typeof item.config === 'string') {
        mixins.push({ config: item.config, ...(typeof item.environment === 'string' ? { environment: item.environment } : {}) })
      }
    }
  }
  return {
    ecosystem: 'fabric',
    id: raw.id,
    ...(typeof raw.version === 'string' ? { version: raw.version } : {}),
    ...(typeof raw.environment === 'string' ? { environment: raw.environment } : {}),
    ...(typeof raw.license === 'string' ? { license: raw.license } : {}),
    loaders: ['fabric'],
    depends: dependencyRecord(raw.depends),
    provides: Array.isArray(raw.provides) ? raw.provides.filter((item): item is string => typeof item === 'string') : [],
    mixinConfigs: mixins,
    dependenciesRead: true
  }
}

const TOML_MOD_ID = /^\s*modId\s*=\s*"([^"]+)"/m
const TOML_VERSION = /^\s*version\s*=\s*"([^"]+)"/m

function readForgeLike(artifact: Artifact, ecosystem: 'neoforge' | 'forge'): ModMetadata | undefined {
  const name = ecosystem === 'neoforge' ? 'META-INF/neoforge.mods.toml' : 'META-INF/mods.toml'
  const text = artifact.readText(name)
  if (!text) return undefined
  const id = TOML_MOD_ID.exec(text)?.[1]
  if (!id) return undefined
  return {
    ecosystem,
    id,
    ...(TOML_VERSION.exec(text)?.[1] ? { version: TOML_VERSION.exec(text)?.[1] as string } : {}),
    loaders: [ecosystem],
    depends: {},
    provides: [],
    mixinConfigs: [],
    dependenciesRead: false,
    reason: `${name} 的依赖声明尚未离线解析，只有加载器与模组 id 已核对`
  }
}

export function readModMetadata(artifact: Artifact): ModMetadata | undefined {
  const fabric = readFabric(artifact)
  if (fabric) return fabric
  const neoforge = readForgeLike(artifact, 'neoforge')
  if (neoforge) return neoforge
  const forge = readForgeLike(artifact, 'forge')
  if (forge) return forge
  if (artifact.entry('META-INF/neoforge.mods.toml') || artifact.entry('META-INF/mods.toml')) {
    return {
      ecosystem: 'unknown',
      id: artifact.name.replace(/\.jar$/i, ''),
      loaders: [],
      depends: {},
      provides: [],
      mixinConfigs: [],
      dependenciesRead: false,
      reason: '找到 Forge 系模组清单，但没读出 modId'
    }
  }
  return undefined
}

function isZipArtifact(artifact: Artifact): boolean {
  return artifact.type === 'file' && artifact.entries.some((entry) => entry.name === 'fabric.mod.json' || entry.name === 'pack.mcmeta' || entry.name === 'META-INF/mods.toml' || entry.name === 'META-INF/neoforge.mods.toml' || entry.name.startsWith('assets/') || entry.name.startsWith('data/') || entry.name.startsWith('shaders/'))
}

/** A jar/zip is recognized as a mod when it carries a mod manifest; folders are never mods. */
export function isModArtifact(artifact: Artifact): boolean {
  if (!isZipArtifact(artifact)) return false
  return Boolean(artifact.entry('fabric.mod.json') || artifact.entry('META-INF/neoforge.mods.toml') || artifact.entry('META-INF/mods.toml'))
}

export function readPackMeta(artifact: Artifact): PackMeta | undefined {
  const text = artifact.readText('pack.mcmeta') ?? artifact.entries
    .filter((entry) => /^[^/]+\/pack\.mcmeta$/.test(entry.name))
    .map((entry) => entry.read()?.toString('utf8'))
    .find((value): value is string => Boolean(value))
  if (!text) return undefined
  let raw: unknown
  try { raw = JSON.parse(text) } catch { return undefined }
  if (!isRecord(raw) || !isRecord(raw.pack)) return undefined
  const pack = raw.pack
  const normalizeFormat = (value: unknown): number | { min?: number; max?: number } | undefined => {
    if (typeof value === 'number' && Number.isInteger(value)) return value
    if (isRecord(value)) {
      return {
        ...(typeof value.min_inclusive === 'number' ? { min: value.min_inclusive } : {}),
        ...(typeof value.max_inclusive === 'number' ? { max: value.max_inclusive } : {})
      }
    }
    return undefined
  }
  let supportedFormats: PackMeta['supportedFormats']
  if (Array.isArray(pack.supported_formats)) supportedFormats = pack.supported_formats.filter((item): item is number => typeof item === 'number')
  else if (typeof pack.supported_formats === 'number') supportedFormats = pack.supported_formats
  else supportedFormats = normalizeFormat(pack.supported_formats)
  return {
    ...(normalizeFormat(pack.pack_format) !== undefined ? { format: normalizeFormat(pack.pack_format) } : {}),
    ...(supportedFormats !== undefined ? { supportedFormats } : {})
  }
}

/** Shader packs have no single metadata standard; a `shaders/` tree is the one structural fact we can check. */
export function findShaderRoots(artifact: Artifact): string[] {
  const roots = new Set<string>()
  for (const entry of artifact.entries) {
    const match = /^(.*?)(?:^|\/)shaders\//.exec(entry.name)
    if (match) roots.add(match[1] ?? '')
  }
  return [...roots].sort()
}

export function readIconReference(artifact: Artifact): string | undefined {
  const text = artifact.readText('fabric.mod.json')
  if (!text) return undefined
  try {
    const raw = JSON.parse(text) as unknown
    if (!isRecord(raw)) return undefined
    if (typeof raw.icon === 'string') return raw.icon
    if (isRecord(raw.icon)) {
      const first = Object.values(raw.icon).find((value): value is string => typeof value === 'string')
      return first
    }
    return undefined
  } catch {
    return undefined
  }
}


/**
 * Mods bundled inside this artifact's `META-INF/jars/*.jar`.
 * Fabric API ships its modules this way; their IDs satisfy dependencies just
 * like a standalone jar, so dependency checks must see them.
 */
export function readBundledModIds(artifact: Artifact): { ids: string[]; unreadable: number } {
  const ids: string[] = []
  let unreadable = 0
  let count = 0
  for (const entry of artifact.entries) {
    if (!/^META-INF\/jars\/[^/]+\.jar$/i.test(entry.name)) continue
    count += 1
    if (count > 128) { unreadable += 1; break }
    const bytes = entry.read(8 * 1024 * 1024)
    if (!bytes) { unreadable += 1; continue }
    const nestedEntries = readBufferZipDirectory(bytes)
    const metaEntry = nestedEntries.find((item) => item.name === 'fabric.mod.json')
    if (!metaEntry) continue
    const metaBytes = readBufferZipEntry(bytes, metaEntry, 1 * 1024 * 1024)
    if (!metaBytes) { unreadable += 1; continue }
    try {
      const raw = JSON.parse(metaBytes.toString('utf8')) as unknown
      if (!isRecord(raw)) { unreadable += 1; continue }
      if (typeof raw.id === 'string') ids.push(raw.id)
      if (Array.isArray(raw.provides)) for (const value of raw.provides) if (typeof value === 'string') ids.push(value)
    } catch { unreadable += 1 }
  }
  return { ids, unreadable }
}
