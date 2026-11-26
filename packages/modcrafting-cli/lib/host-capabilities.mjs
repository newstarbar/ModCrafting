/**
 * Canonical capability view over the host registry.
 *
 * Existing hosts keep their legacy `config` / `skills` fields so the first
 * migration step cannot regress any working host. New hosts may declare
 * `capabilities` directly. Every reader uses this module instead of branching
 * on host ids.
 */

export const HOST_STATUSES = new Set(['verified', 'documented', 'delegated'])

export function statusOf(host) {
  if (host.status) return host.status
  if (host.capabilities?.mcp?.kind === 'cli' || host.config?.kind === 'cli') return 'delegated'
  return host.verified === 'yes' ? 'verified' : 'documented'
}

export function capabilitiesOf(host) {
  if (host.capabilities) return host.capabilities
  return {
    mcp: host.config ?? { kind: 'none' },
    skills: host.skills ?? { global: () => [], project: () => null },
    rules: null,
    commands: null,
    hooks: null,
    native: host.plugin ? { kind: 'legacy-plugin', install: host.plugin.install } : null
  }
}
