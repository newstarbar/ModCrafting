import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export type PlanStatus = 'draft' | 'reviewing' | 'approved' | 'executing' | 'completed'

export interface PlanSection {
  id: string
  level: number
  title: string
  line: number
}

export interface PlanMilestone {
  id: string
  title: string
  done: boolean
  phase?: string
  source: 'markdown' | 'custom'
  line?: number
}

export interface PlanDecision {
  topic: string
  value: string
  notes?: string
}

export interface PlanComment {
  id: string
  sectionId?: string
  sectionTitle?: string
  doc: 'user' | 'agent'
  author: 'user' | 'agent'
  body: string
  createdAt: string
  resolvedAt?: string
}

export interface PlanRevisionEntry {
  revision: string
  doc: 'user' | 'agent'
  at: string
  summary: string
  bytes: number
}

export interface PlanMeta {
  schemaVersion: 1
  status: PlanStatus
  updatedAt: string
  approvedAt?: string
  approvedRevision?: string
  customMilestones: Array<{ id: string; title: string; done: boolean; phase?: string }>
  milestoneOverrides: Record<string, boolean>
  comments: PlanComment[]
  history: PlanRevisionEntry[]
}

export interface PlanWorkspaceState {
  ok: true
  rootPath: string
  hasUserPlan: boolean
  hasAgentPlan: boolean
  userPlan: string
  agentPlan: string
  userRevision: string | null
  agentRevision: string | null
  meta: PlanMeta
  sections: {
    user: PlanSection[]
    agent: PlanSection[]
  }
  milestones: PlanMilestone[]
  decisions: PlanDecision[]
  stats: {
    totalMilestones: number
    completedMilestones: number
    openComments: number
    totalComments: number
    approvedCurrent: boolean
  }
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function atomicWrite(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
  writeFileSync(tmp, content, 'utf8')
  renameSync(tmp, file)
}

function slugifyHeading(title: string, idx: number): string {
  const base = title
    .toLowerCase()
    .replace(/[`*_~[\]()]/g, '')
    .replace(/[^\p{L}\p{N}\s-]+/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48)
  return base ? `${base}-${idx}` : `section-${idx}`
}

function parseSections(markdown: string): PlanSection[] {
  const sections: PlanSection[] = []
  const lines = markdown.split(/\r?\n/)
  let inFence = false
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (/^\s*```/.test(line)) { inFence = !inFence; continue }
    if (inFence) continue
    const match = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line)
    if (!match) continue
    sections.push({
      id: slugifyHeading(match[2], sections.length + 1),
      level: match[1].length,
      title: match[2].trim(),
      line: i + 1
    })
  }
  return sections
}

function parseMarkdownMilestones(markdown: string, overrides: Record<string, boolean>): PlanMilestone[] {
  const out: PlanMilestone[] = []
  const lines = markdown.split(/\r?\n/)
  let inFence = false
  let currentHeading = ''
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (/^\s*```/.test(line)) { inFence = !inFence; continue }
    if (inFence) continue
    const headingMatch = /^#{1,4}\s+(.+)$/.exec(line)
    if (headingMatch) { currentHeading = headingMatch[1].trim(); continue }

    // Standard markdown task checklist: `- [ ] ...` or `- [x] ...`
    const checkMatch = /^\s*[-*]\s+\[([ xX])\]\s+(.+)$/.exec(line)
    if (checkMatch) {
      const id = `md-check-${i + 1}`
      out.push({
        id,
        title: checkMatch[2].trim(),
        done: checkMatch[1].toLowerCase() === 'x',
        phase: currentHeading || undefined,
        source: 'markdown',
        line: i + 1
      })
      continue
    }

    // Bullet phase items under roadmap / stage / acceptance sections (e.g. `- 阶段 2：...`)
    if (/阶段|里程碑|验收|roadmap|milestone|怎么长|下一步/i.test(currentHeading)) {
      const bulletMatch = /^\s*[-*]\s+(?!\[[ xX]\])(.{4,180})$/.exec(line)
      if (bulletMatch) {
        const cleanTitle = bulletMatch[1].replace(/\*\*/g, '').trim()
        const id = `md-item-${sha256(`${currentHeading}:${cleanTitle}`).slice(0, 10)}`
        const inferredDone = /已完成|已验收|已实现|通过|done|passed/i.test(currentHeading) || /已完成|已内置|已通过/.test(cleanTitle)
        out.push({
          id,
          title: cleanTitle,
          done: overrides[id] ?? inferredDone,
          phase: currentHeading,
          source: 'markdown',
          line: i + 1
        })
      }
    }
  }
  return out
}

function parseDecisions(markdown: string): PlanDecision[] {
  const decisions: PlanDecision[] = []
  const lines = markdown.split(/\r?\n/)
  let inDecisionSection = false
  let inFence = false
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (/^\s*```/.test(line)) { inFence = !inFence; continue }
    if (inFence) continue
    if (/^#{1,4}\s+/.test(line)) {
      inDecisionSection = /默认|拍板|决策|decision|config|配置|参数/i.test(line)
      continue
    }
    if (!inDecisionSection) continue
    if (/^\s*\|/.test(line)) {
      const nextLine = lines[i + 1] ?? ''
      const nextCells = /^\s*\|/.test(nextLine)
        ? nextLine.split('|').map((c) => c.trim()).filter((_, idx, arr) => idx > 0 && idx < arr.length - 1)
        : []
      if (nextCells.length > 0 && nextCells.every((c) => /^:?-+:?$/.test(c))) continue
      const cells = line.split('|').map((c) => c.trim()).filter((_, idx, arr) => idx > 0 && idx < arr.length - 1)
      if (cells.length >= 2 && !cells.every((c) => /^:?-+:?$/.test(c)) && !/^(事项|项|项目|名称|维度|字段|option|key|topic)$/i.test(cells[0])) {
        decisions.push({
          topic: cells[0].replace(/\*\*/g, ''),
          value: cells[1].replace(/\*\*/g, ''),
          ...(cells[2] ? { notes: cells[2].replace(/\*\*/g, '') } : {})
        })
      }
    }
  }
  return decisions.slice(0, 24)
}

function defaultMeta(hasAnyPlan: boolean, userPlan: string): PlanMeta {
  const inferredStatus: PlanStatus = !hasAnyPlan
    ? 'draft'
    : /已完成实机验收|已实现并完成/.test(userPlan)
      ? 'completed'
      : /执行中|开发中|实施中/.test(userPlan)
        ? 'executing'
        : 'reviewing'
  return {
    schemaVersion: 1,
    status: inferredStatus,
    updatedAt: new Date().toISOString(),
    customMilestones: [],
    milestoneOverrides: {},
    comments: [],
    history: []
  }
}

function readMeta(metaPath: string, hasAnyPlan: boolean, userPlan: string): PlanMeta {
  if (!existsSync(metaPath)) return defaultMeta(hasAnyPlan, userPlan)
  try {
    const parsed = JSON.parse(readFileSync(metaPath, 'utf8')) as Partial<PlanMeta>
    const base = defaultMeta(hasAnyPlan, userPlan)
    return {
      schemaVersion: 1,
      status: parsed.status && ['draft', 'reviewing', 'approved', 'executing', 'completed'].includes(parsed.status) ? parsed.status : base.status,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : base.updatedAt,
      ...(typeof parsed.approvedAt === 'string' ? { approvedAt: parsed.approvedAt } : {}),
      ...(typeof parsed.approvedRevision === 'string' ? { approvedRevision: parsed.approvedRevision } : {}),
      customMilestones: Array.isArray(parsed.customMilestones) ? parsed.customMilestones : [],
      milestoneOverrides: parsed.milestoneOverrides && typeof parsed.milestoneOverrides === 'object' ? parsed.milestoneOverrides : {},
      comments: Array.isArray(parsed.comments) ? parsed.comments : [],
      history: Array.isArray(parsed.history) ? parsed.history.slice(-15) : []
    }
  } catch {
    return defaultMeta(hasAnyPlan, userPlan)
  }
}

function planPaths(rootPath: string) {
  const root = path.resolve(rootPath)
  const dir = path.join(root, '.modcrafting')
  return {
    root,
    dir,
    userFile: path.join(dir, 'plan.md'),
    agentFile: path.join(dir, 'plan.agent.md'),
    metaFile: path.join(dir, 'plan-meta.json')
  }
}

/**
 * Read the plugin-exclusive Plan Mode workspace for ANY directory
 * (empty dir, modpack workspace, or existing mod project).
 */
export function readPlanWorkspace(rootPath: string): PlanWorkspaceState {
  const { root, userFile, agentFile, metaFile } = planPaths(rootPath)
  const hasUserPlan = existsSync(userFile)
  const hasAgentPlan = existsSync(agentFile)
  const userPlan = hasUserPlan ? readFileSync(userFile, 'utf8') : ''
  const agentPlan = hasAgentPlan ? readFileSync(agentFile, 'utf8') : ''
  const userRevision = hasUserPlan ? sha256(userPlan) : null
  const agentRevision = hasAgentPlan ? sha256(agentPlan) : null
  const meta = readMeta(metaFile, hasUserPlan || hasAgentPlan, userPlan)

  const mdMilestones = parseMarkdownMilestones(userPlan || agentPlan, meta.milestoneOverrides)
  const customMilestones: PlanMilestone[] = meta.customMilestones.map((m) => ({ ...m, source: 'custom' }))
  const milestones = [...mdMilestones, ...customMilestones]
  const decisions = parseDecisions(userPlan || agentPlan)
  const completedMilestones = milestones.filter((m) => m.done).length
  const openComments = meta.comments.filter((c) => !c.resolvedAt).length

  return {
    ok: true,
    rootPath: root,
    hasUserPlan,
    hasAgentPlan,
    userPlan,
    agentPlan,
    userRevision,
    agentRevision,
    meta,
    sections: {
      user: parseSections(userPlan),
      agent: parseSections(agentPlan)
    },
    milestones,
    decisions,
    stats: {
      totalMilestones: milestones.length,
      completedMilestones,
      openComments,
      totalComments: meta.comments.length,
      approvedCurrent: Boolean(meta.status === 'approved' || (meta.approvedRevision && meta.approvedRevision === userRevision))
    }
  }
}

export function savePlanDocument(input: {
  rootPath: string
  doc: 'user' | 'agent'
  content: string
  expectedRevision?: string | null
  summary?: string
}): PlanWorkspaceState {
  const { userFile, agentFile, metaFile } = planPaths(input.rootPath)
  const targetFile = input.doc === 'user' ? userFile : agentFile
  const currentText = existsSync(targetFile) ? readFileSync(targetFile, 'utf8') : null
  const currentRev = currentText !== null ? sha256(currentText) : null
  if (input.expectedRevision !== undefined && input.expectedRevision !== currentRev) {
    throw Object.assign(new Error('规划文档已被外部更新，请刷新后再保存。'), { code: 'PLAN_CONFLICT', currentRevision: currentRev })
  }
  const normalized = input.content.replace(/\r\n/g, '\n')
  atomicWrite(targetFile, normalized)
  const nextRev = sha256(normalized)

  const currentUser = input.doc === 'user' ? normalized : (existsSync(userFile) ? readFileSync(userFile, 'utf8') : '')
  const meta = readMeta(metaFile, true, currentUser)
  meta.updatedAt = new Date().toISOString()
  if (input.doc === 'user' && meta.status === 'draft' && normalized.trim().length > 0) {
    meta.status = 'reviewing'
  }
  meta.history = [
    ...meta.history.slice(-14),
    {
      revision: nextRev,
      doc: input.doc,
      at: meta.updatedAt,
      summary: input.summary?.trim() || (input.doc === 'user' ? '更新用户规划文档' : '更新技术实施规划'),
      bytes: Buffer.byteLength(normalized, 'utf8')
    }
  ]
  atomicWrite(metaFile, `${JSON.stringify(meta, null, 2)}\n`)
  return readPlanWorkspace(input.rootPath)
}

export function updatePlanMeta(input: {
  rootPath: string
  status?: PlanStatus
  approve?: boolean
  requestChanges?: boolean
  toggleMilestoneId?: string
  addMilestone?: { title: string; phase?: string }
  removeMilestoneId?: string
  addComment?: { sectionId?: string; sectionTitle?: string; doc?: 'user' | 'agent'; author?: 'user' | 'agent'; body: string }
  resolveCommentId?: string
  reopenCommentId?: string
  deleteCommentId?: string
}): { state: PlanWorkspaceState; createdComment?: PlanComment } {
  const { userFile, agentFile, metaFile } = planPaths(input.rootPath)
  const userPlan = existsSync(userFile) ? readFileSync(userFile, 'utf8') : ''
  const hasAny = existsSync(userFile) || existsSync(agentFile)
  const meta = readMeta(metaFile, hasAny, userPlan)
  const now = new Date().toISOString()
  let createdComment: PlanComment | undefined

  if (input.status) meta.status = input.status
  if (input.approve) {
    meta.status = 'approved'
    meta.approvedAt = now
    meta.approvedRevision = userPlan ? sha256(userPlan) : undefined
  }
  if (input.requestChanges) {
    meta.status = 'reviewing'
  }

  if (input.toggleMilestoneId) {
    const id = input.toggleMilestoneId
    const customIdx = meta.customMilestones.findIndex((m) => m.id === id)
    if (customIdx >= 0) {
      meta.customMilestones[customIdx] = { ...meta.customMilestones[customIdx], done: !meta.customMilestones[customIdx].done }
    } else if (id.startsWith('md-check-') && existsSync(userFile)) {
      const lineIdx = Number(id.slice('md-check-'.length)) - 1
      const lines = userPlan.split(/\r?\n/)
      if (lineIdx >= 0 && lineIdx < lines.length) {
        lines[lineIdx] = lines[lineIdx].replace(/^(\s*[-*]\s+\[)([ xX])(\]\s+)/, (_, pre, mark, post) => `${pre}${mark.toLowerCase() === 'x' ? ' ' : 'x'}${post}`)
        atomicWrite(userFile, lines.join('\n'))
      }
    } else {
      const current = readPlanWorkspace(input.rootPath).milestones.find((m) => m.id === id)
      meta.milestoneOverrides[id] = current ? !current.done : !meta.milestoneOverrides[id]
    }
  }

  if (input.addMilestone && input.addMilestone.title.trim()) {
    meta.customMilestones.push({
      id: `custom-${randomUUID().slice(0, 8)}`,
      title: input.addMilestone.title.trim().slice(0, 200),
      done: false,
      ...(input.addMilestone.phase?.trim() ? { phase: input.addMilestone.phase.trim().slice(0, 60) } : {})
    })
  }

  if (input.removeMilestoneId) {
    meta.customMilestones = meta.customMilestones.filter((m) => m.id !== input.removeMilestoneId)
  }

  if (input.addComment && input.addComment.body.trim()) {
    createdComment = {
      id: randomUUID(),
      ...(input.addComment.sectionId ? { sectionId: input.addComment.sectionId } : {}),
      ...(input.addComment.sectionTitle ? { sectionTitle: input.addComment.sectionTitle } : {}),
      doc: input.addComment.doc ?? 'user',
      author: input.addComment.author ?? 'user',
      body: input.addComment.body.trim().slice(0, 2000),
      createdAt: now
    }
    meta.comments = [...meta.comments.slice(-79), createdComment]
  }

  if (input.resolveCommentId) {
    meta.comments = meta.comments.map((c) => c.id === input.resolveCommentId ? { ...c, resolvedAt: now } : c)
  }
  if (input.reopenCommentId) {
    meta.comments = meta.comments.map((c) => c.id === input.reopenCommentId ? { ...c, resolvedAt: undefined } : c)
  }
  if (input.deleteCommentId) {
    meta.comments = meta.comments.filter((c) => c.id !== input.deleteCommentId)
  }

  meta.updatedAt = now
  atomicWrite(metaFile, `${JSON.stringify(meta, null, 2)}\n`)
  return { state: readPlanWorkspace(input.rootPath), createdComment }
}
