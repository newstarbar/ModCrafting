import path from 'node:path'
import { createRegistryClient, type RegistryReader } from '../../../packages/modcrafting-core/src/pack/registry-client.ts'

const readers = new Map<string, RegistryReader>()

/** One registry client per process/data root, so throttling and in-flight coalescing span tool calls. */
export function discoveryReaderFor(dataRoot: string): RegistryReader {
  const resolved = path.resolve(dataRoot)
  const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved
  const existing = readers.get(key)
  if (existing) return existing

  const modrinth = process.env.MODCRAFTING_MODRINTH_API
  const curseforge = process.env.MODCRAFTING_CURSEFORGE_API
  const reader = createRegistryClient({
    cacheRoot: path.join(dataRoot, 'registry-cache'),
    curseforgeApiKey: process.env.MODCRAFTING_CURSEFORGE_API_KEY || process.env.CURSEFORGE_API_KEY,
    endpoints: {
      ...(modrinth ? { modrinth } : {}),
      ...(curseforge ? { curseforge } : {})
    }
  })
  readers.set(key, reader)
  return reader
}
