/**
 * Workbench panel ids: the single source of truth for "which tabs exist".
 *
 * This list used to be copy-pasted into three places — `App.tsx`'s `modules[]`,
 * the session tool's `currentModule` / `recommendedModules` enums, and
 * `open_workbench`'s `view` enum. Adding a tab meant editing all three, and a
 * missed edit silently made the panel unreachable for the Agent (it could not
 * recommend or deep-link what the schema rejected).
 *
 * Growth is deliberate, not speculative: an id belongs here only when a caller
 * can actually mount it. The browser registry asserts one definition per id, and
 * its harness fails if the two drift apart.
 */

import { z } from 'zod'

export const PANEL_IDS = [
  'overview',
  /** Guided Minecraft source stories plus a live view of what the Agent reported reading and changing. */
  'source',
  /** Nested cards over the real Minecraft game jar and the project's Java, with the Agent's live position. */
  'atlas',
  /** Interactive plugin-exclusive Plan Mode: dual user/agent plans, milestones, decisions & section comments. */
  'plan',
  'content',
  'textures',
  'paint',
  'recipe',
  'gui',
  'model',
  'build',
  /** Watch a saved BuildSpec go up block by block in the compiler's own op order. */
  'replay',
  'game',
  'tests',
  'reports',
  /** Chronological development reel: code, source, texture/model/build creation, game clips, report skim. */
  'film',
  /** Shared Agent/browser write feed for the current task session. */
  'activity',
  /** FTB Quests book: chapter tree + dependency graph + per-quest inspector. */
  'quest',
  /** Pack manifest, lockfile, solver findings and export. */
  'pack',
  /** Community search: intent -> candidates -> coverage and gaps. */
  'discover',
  /** Shared quality-of-life base: group selection, availability, assembly. */
  'baseline',
  /** Generated Fabric bridge project between two mods. */
  'bridge',
  /** Licence-gated L1–L4 transform: overlay, companion, plan, analysis, audit. */
  'transform'
] as const

export type PanelId = (typeof PANEL_IDS)[number]

export const panelIdSchema = z.enum(PANEL_IDS)

export function isPanelId(value: unknown): value is PanelId {
  return typeof value === 'string' && (PANEL_IDS as readonly string[]).includes(value)
}
