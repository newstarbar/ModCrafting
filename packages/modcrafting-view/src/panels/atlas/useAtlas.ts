import { useCallback, useEffect, useRef, useState } from 'react'
import { action } from '../../client.ts'
import {
  CHILD_PAGE,
  humanError,
  type AtlasHit,
  type AtlasLive,
  type AtlasLiveResponse,
  type AtlasNodeDetail,
  type AtlasNodeResponse,
  type AtlasOverviewResponse,
  type AtlasRelationView,
  type AtlasRelationsResponse,
  type AtlasSearchResponse,
  type AtlasStatus
} from './types.ts'

const EMPTY_LIVE: AtlasLive = { looks: [], changes: [] }

export interface AtlasData {
  status?: AtlasStatus
  live: AtlasLive
  revision: string
  /** True only for the first load of a project. */
  loading: boolean
  error: string
  /** Bumped whenever a cached node changes, so readers re-read it. */
  version: number
  reload: () => void
  cached: (id: string) => AtlasNodeDetail | undefined
  node: (id: string) => Promise<AtlasNodeDetail | undefined>
  loadMore: (id: string) => Promise<void>
  relations: (id: string) => Promise<AtlasRelationView[] | undefined>
  search: (query: string) => Promise<AtlasHit[]>
  refreshLive: () => void
}

/**
 * Loads the atlas for one project.
 *
 * Cards are fetched one level at a time and kept in a cache keyed by id; the
 * cache is dropped when the server reports a new revision (a mod file changed),
 * so a stale card can never stay on screen.
 */
export function useAtlas(sessionId: string, projectPath: string | undefined, liveRevision: number | undefined): AtlasData {
  const [status, setStatus] = useState<AtlasStatus>()
  const [live, setLive] = useState<AtlasLive>(EMPTY_LIVE)
  const [revision, setRevision] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const [reloadKey, setReloadKey] = useState(0)
  const nodes = useRef(new Map<string, AtlasNodeDetail>())
  const edges = useRef(new Map<string, AtlasRelationView[]>())
  const revisionRef = useRef('')
  const sessionRef = useRef(sessionId)
  sessionRef.current = sessionId

  const project = projectPath || undefined

  useEffect(() => {
    let active = true
    nodes.current.clear()
    edges.current.clear()
    revisionRef.current = ''
    setStatus(undefined)
    setLive(EMPTY_LIVE)
    setRevision('')
    setLoading(true)
    setError('')
    setVersion((value) => value + 1)
    void (async () => {
      try {
        const overview = await action<AtlasOverviewResponse>({ operation: 'atlas_overview', ...(project ? { projectPath: project } : {}) })
        if (!active) return
        revisionRef.current = overview.revision
        setRevision(overview.revision)
        setStatus(overview.status)
        setLive(overview.live)
        nodes.current.set('root', overview.root)
        setVersion((value) => value + 1)
      } catch (cause) {
        if (active) setError(humanError(cause))
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [sessionId, project, reloadKey])

  // The Agent reported something new: pull the mapped positions.
  useEffect(() => {
    if (liveRevision === undefined || loading) return
    let active = true
    const timer = window.setTimeout(() => {
      void action<AtlasLiveResponse>({ operation: 'atlas_live', ...(project ? { projectPath: project } : {}) })
        .then((response) => {
          if (!active || sessionRef.current !== sessionId) return
          if (response.revision !== revisionRef.current) {
            // The project changed under us; the next navigation refetches the card.
            nodes.current.clear()
            edges.current.clear()
            revisionRef.current = response.revision
            setRevision(response.revision)
            setVersion((value) => value + 1)
          }
          setLive(response.live)
        })
        .catch(() => { /* a missed live update is not worth an error banner */ })
    }, 150)
    return () => { active = false; window.clearTimeout(timer) }
  }, [liveRevision, sessionId, project, loading])

  const cached = useCallback((id: string) => nodes.current.get(id), [])

  const node = useCallback(async (id: string): Promise<AtlasNodeDetail | undefined> => {
    const hit = nodes.current.get(id)
    if (hit) return hit
    const response = await action<AtlasNodeResponse>({ operation: 'atlas_node', ...(project ? { projectPath: project } : {}), nodeId: id, limit: CHILD_PAGE })
    if (sessionRef.current !== sessionId) return undefined
    if (response.revision !== revisionRef.current) {
      nodes.current.clear()
      edges.current.clear()
      revisionRef.current = response.revision
      setRevision(response.revision)
      setVersion((value) => value + 1)
    }
    nodes.current.set(id, response.node)
    setVersion((value) => value + 1)
    return response.node
  }, [project, sessionId])

  const loadMore = useCallback(async (id: string): Promise<void> => {
    const current = nodes.current.get(id)
    if (!current || current.children.length >= current.childTotal) return
    const response = await action<AtlasNodeResponse>({ operation: 'atlas_node', ...(project ? { projectPath: project } : {}), nodeId: id, limit: CHILD_PAGE, offset: current.children.length })
    if (sessionRef.current !== sessionId || response.revision !== revisionRef.current) return
    const seen = new Set(current.children.map((child) => child.id))
    nodes.current.set(id, { ...current, children: [...current.children, ...response.node.children.filter((child) => !seen.has(child.id))] })
    setVersion((value) => value + 1)
  }, [project, sessionId])

  const relations = useCallback(async (id: string): Promise<AtlasRelationView[] | undefined> => {
    const hit = edges.current.get(id)
    if (hit) return hit
    const response = await action<AtlasRelationsResponse>({ operation: 'atlas_relations', ...(project ? { projectPath: project } : {}), nodeId: id })
    if (sessionRef.current !== sessionId) return undefined
    edges.current.set(id, response.relations)
    return response.relations
  }, [project, sessionId])

  const search = useCallback(async (query: string): Promise<AtlasHit[]> => {
    const response = await action<AtlasSearchResponse>({ operation: 'atlas_search', ...(project ? { projectPath: project } : {}), query })
    return sessionRef.current === sessionId ? response.hits : []
  }, [project, sessionId])

  return {
    status,
    live,
    revision,
    loading,
    error,
    version,
    reload: () => setReloadKey((value) => value + 1),
    cached,
    node,
    loadMore,
    relations,
    search,
    refreshLive: () => setVersion((value) => value + 1)
  }
}
