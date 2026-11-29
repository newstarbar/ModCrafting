/**
 * Canonical capability view over the host registry.
 *
 * Existing hosts keep their legacy `config` / `skills` fields so the first
 * migration step cannot regress any working host. New hosts may declare
 * `capabilities` directly. Every reader uses this module instead of branching
 * on host ids.
 *
 * `status` is a presentation bucket, not a quality score: `delegated` describes
 * the install channel (the host's own CLI performs the write). A previously
 * `partial` CLI host such as dsh therefore now reports verified: 'no' /
 * status: 'delegated'.
 */

export const HOST_STATUSES = new Set(['verified', 'documented', 'delegated'])

const emptySkills = () => ({ global: () => [], project: () => null })

/** Legacy two-value field (`yes` / `partial`) derived from the three statuses. */
export function legacyVerifiedOf(status) {
  return status === 'verified' ? 'yes' : status === 'documented' ? 'partial' : 'no'
}

export function statusOf(host) {
  if (host.status !== undefined && host.status !== null) {
    if (!HOST_STATUSES.has(host.status)) {
      throw Object.assign(
        new Error(`无效的宿主状态：${host.status}（宿主：${host.id ?? 'unknown'}）。可用：${[...HOST_STATUSES].join('、')}`),
        { code: 'INVALID_HOST_STATUS' }
      )
    }
    return host.status
  }
  if (capabilitiesOf(host).mcp?.kind === 'cli') return 'delegated'
  return host.verified === 'yes' ? 'verified' : 'documented'
}

export function capabilitiesOf(host) {
  if (host.capabilities) {
    return {
      mcp: { kind: 'none' },
      skills: emptySkills(),
      rules: null,
      commands: null,
      hooks: null,
      native: null,
      ...host.capabilities,
      mcp: host.capabilities.mcp ?? { kind: 'none' },
      skills: host.capabilities.skills ?? emptySkills()
    }
  }
  return {
    mcp: host.config ?? { kind: 'none' },
    skills: host.skills ?? emptySkills(),
    rules: null,
    commands: null,
    hooks: null,
    native: host.plugin ? { kind: 'legacy-plugin', install: host.plugin.install } : null
  }
}
