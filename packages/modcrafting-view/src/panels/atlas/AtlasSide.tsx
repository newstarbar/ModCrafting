import {
  CHANGE_STATUS_LABEL,
  RELATION_LABEL,
  changeTone,
  lookIsFresh,
  relationName,
  relativeTime,
  type AtlasLive,
  type AtlasNodeView,
  type AtlasRelationView,
  type JobSnapshot
} from './types.ts'

/** The card whose relations the panel explains. */
export interface AtlasInspected {
  node: AtlasNodeView
  relations: AtlasRelationView[]
  loading: boolean
}

export interface AtlasSideProps {
  live: AtlasLive
  now: number
  following: boolean
  onFollow: () => void
  onGoTo: (id: string) => void
  inspected?: AtlasInspected
  jobs: JobSnapshot[]
  /** True when the stage itself already lists the relations (a leaf view). */
  hideRelations?: boolean
}

const JOB_STATE: Record<string, string> = {
  completed: '已完成',
  failed: '失败',
  running: '进行中',
  stopped: '已停止',
  interrupted: '被中断'
}

function fileName(value: string): string {
  return value.split('/').at(-1) || value
}

function RelationList({ title, relations, onGoTo }: { title: string; relations: AtlasRelationView[]; onGoTo: (id: string) => void }) {
  if (relations.length === 0) return null
  return (
    <div className="atlas-rel-group">
      <h4>{title}</h4>
      <ul>
        {relations.map((relation) => (
          <li key={relation.id}>
            <span className={`atlas-rel-verb is-${relation.dir}`}>{RELATION_LABEL[relation.kind][relation.dir]}</span>
            <button type="button" onClick={() => onGoTo(relation.target.id)}>{relationName(relation.target)}</button>
            {relation.count > 1 && <small>{relation.count} 处</small>}
            <p>{relation.target.gloss}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * The right-hand column: what the Agent reported, and what the inspected card
 * is connected to. Both are lists with one plain line each, so nothing here
 * depends on hovering or on colour.
 */
export function AtlasSide({ live, now, following, onFollow, onGoTo, inspected, jobs, hideRelations }: AtlasSideProps) {
  const latest = live.looks.at(-1)
  const fresh = latest ? lookIsFresh(latest.at, now) : false
  const changes = [...live.changes].reverse().slice(0, 3)
  const trail = live.looks.slice(-6).reverse()
  const incoming = (inspected?.relations || []).filter((relation) => relation.dir === 'in')
  const outgoing = (inspected?.relations || []).filter((relation) => relation.dir === 'out')

  return (
    <aside className="atlas-side" aria-label="Agent 现场与关联">
      <section className="atlas-card" aria-live="polite" aria-label="Agent 现场">
        <header className="atlas-card-head">
          <span className={`atlas-dot${fresh ? ' is-live' : ''}`} aria-hidden="true" />
          <h3>Agent 现场</h3>
          {latest && <span className="atlas-card-state">{fresh ? '正在看' : `最后一次看到 · ${relativeTime(latest.at, now)}`}</span>}
        </header>

        {!latest && changes.length === 0 && (
          <p className="atlas-quiet">Agent 还没有上报它在看哪里。它用源码工具读原版或模组代码时，这里会亮起它所在的卡片。</p>
        )}

        {latest && (
          <div className="atlas-now">
            <button type="button" className="atlas-now-target" onClick={() => onGoTo(latest.nodeId || '')} disabled={!latest.nodeId}>
              <strong>{latest.label}</strong>
              {latest.via === 'api' && <small>只查过类签名，没有逐行读</small>}
            </button>
            {latest.reason && <p>{latest.reason}</p>}
            {latest.trail.length > 0 && (
              <nav className="atlas-trail" aria-label="Agent 所在位置">
                {latest.trail.map((step, index) => (
                  <button key={step.id} type="button" onClick={() => onGoTo(step.id)} aria-current={index === latest.trail.length - 1 ? 'location' : undefined}>{step.name}</button>
                ))}
              </nav>
            )}
            {!following && latest.nodeId && (
              <button type="button" className="atlas-follow" onClick={onFollow}>回到 Agent 现场</button>
            )}
            {following && <p className="atlas-quiet">正在跟随：你点任意卡片即可自己逛。</p>}
          </div>
        )}

        {changes.length > 0 && (
          <div className="atlas-changes">
            <h4>想改成什么</h4>
            {changes.map((change) => {
              const job = change.verificationJobId ? jobs.find((row) => row.id === change.verificationJobId) : undefined
              const observed = change.observedFiles.length > 0
              return (
                <article key={change.id} className={`atlas-change tone-${changeTone(change.status)}`}>
                  <header>
                    <span className="atlas-flag"><i aria-hidden="true" />{CHANGE_STATUS_LABEL[change.status]}</span>
                    <strong>{change.title}</strong>
                  </header>
                  <p className="atlas-change-now"><span>现在</span><b>{change.current}</b></p>
                  <p className="atlas-change-want"><span>希望</span><b>{change.desired}</b></p>
                  <ul className="atlas-evidence-list">
                    {change.modFiles.length > 0 && (
                      <li>
                        {observed
                          ? `工作台看到已改动：${change.observedFiles.map(fileName).join('、')}`
                          : `Agent 说要改 ${change.modFiles.map(fileName).join('、')}，还没有看到改动`}
                      </li>
                    )}
                    {change.verificationJobId && (
                      <li>{job ? `关联验证：${JOB_STATE[job.status] || job.status}` : '关联的验证作业在这台工作台上找不到'}</li>
                    )}
                  </ul>
                  {change.nodeId && <button type="button" className="atlas-link" onClick={() => onGoTo(change.nodeId as string)}>看它动的是哪里</button>}
                </article>
              )
            })}
          </div>
        )}

        {trail.length > 1 && (
          <details className="atlas-footprints">
            <summary>走过的路（最近 {trail.length} 步）</summary>
            <ol>
              {trail.map((look) => (
                <li key={look.id}>
                  <button type="button" onClick={() => onGoTo(look.nodeId || '')} disabled={!look.nodeId}>{look.label}</button>
                  <small>{relativeTime(look.at, now)}</small>
                </li>
              ))}
            </ol>
          </details>
        )}
      </section>

      {!hideRelations && (
        <section className="atlas-card" aria-label="关联">
          <header className="atlas-card-head">
            <h3>关联</h3>
            {inspected && <span className="atlas-card-state">{inspected.node.nature} · {inspected.node.name}</span>}
          </header>
          {!inspected && <p className="atlas-quiet">把鼠标停在一张卡片上，这里会说明它和谁有关。</p>}
          {inspected && inspected.loading && <p className="atlas-quiet">正在读取关联…</p>}
          {inspected && !inspected.loading && incoming.length === 0 && outgoing.length === 0 && (
            <p className="atlas-quiet">没有找到和它直接相关的游戏要素。</p>
          )}
          {inspected && !inspected.loading && (
            <>
              <RelationList title="谁会碰到它" relations={incoming} onGoTo={onGoTo} />
              <RelationList title="它会碰到谁" relations={outgoing} onGoTo={onGoTo} />
            </>
          )}
        </section>
      )}
    </aside>
  )
}
