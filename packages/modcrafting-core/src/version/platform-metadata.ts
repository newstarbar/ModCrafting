/**
 * The platform metadata file is a loader *and* version fact, not a constant.
 *
 * NeoForge inherited Forge's `META-INF/mods.toml` for 1.20.1/1.20.4 and renamed it
 * to `META-INF/neoforge.mods.toml` in 1.20.6. Writing the modern name into a 1.20.4
 * project produces a jar FML ignores, and inspecting one at the modern path cannot
 * even see the metadata.
 */
import type { LoaderId } from './schema.ts'
import { getRegistry } from './registry.ts'

export function platformMetadataPath(loader: LoaderId, minecraft: string): string {
  if (loader === 'fabric') return 'src/main/resources/fabric.mod.json'
  if (loader === 'forge') return 'src/main/resources/META-INF/mods.toml'
  return getRegistry().atLeast(minecraft, '1.20.6')
    ? 'src/main/resources/META-INF/neoforge.mods.toml'
    : 'src/main/resources/META-INF/mods.toml'
}

/** Every metadata path a project could legally carry, for inspection. */
export const PLATFORM_METADATA_PATHS = [
  'src/main/resources/fabric.mod.json',
  'src/main/resources/META-INF/mods.toml',
  'src/main/resources/META-INF/neoforge.mods.toml'
] as const
