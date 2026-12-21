// Single source of truth for the packaged MCP tool count.
// Default `--toolsets=mod` registers 16 high-cohesion core mod development tools (incl. mod_plan and mod_source).
// Opt-in `--toolsets=all` adds 3 modpack tools + 1 enhancement tool + 2 build studio tools (22 total).
export const EXPECTED_TOOL_COUNT = 16
export const EXPECTED_ALL_TOOL_COUNT = 22
export const EXPECTED_LEGACY_TOOL_COUNT = 48
