import type { CSSProperties } from 'react'
import { RELATION_LABEL, relationName, shortName, type AtlasNodeDetail, type AtlasNodeView, type AtlasRelationKind, type AtlasRelationView } from './types.ts'

/** A relation as one step: what happens, and to which name. */
function stepVerb(kind: AtlasRelationKind): string {
  return RELATION_LABEL[kind].out
}

interface LeafProps {
  detail: AtlasNodeDetail
  /** The same card's relations, shown as a list so nothing depends on hovering. */
  relations?: AtlasRelationView[]
  onOpen: (id: string) => void
  /** Process-reel mode: index of the call-trace step to highlight right now. */
  activeStep?: number
}

/**
 * What a card is when it has nothing inside it: a method, a field, a file with
 * no classes, or a class with no public members.
 *
 * Methods read as a mechanism: what goes in, what happens step by step, what
 * comes out. The steps are either a curated explanation or the real order of
 * names the bytecode reaches, so every method has something true to show.
 */
export function AtlasLeaf({ detail, relations, onOpen, activeStep }: LeafProps) {
  const { node } = detail
  const incoming = (relations || []).filter((relation) => relation.dir === 'in')
  const outgoing = (relations || []).filter((relation) => relation.dir === 'out')
  // Collapse duplicate ids in trace just like the planner does, so stepIndex maps 1:1.
  const trace = (() => {
    const seen = new Set<string>()
    const out: typeof detail.trace = []
    for (const step of detail.trace || []) {
      if (seen.has(step.id)) continue
      seen.add(step.id)
      out.push(step)
    }
    return out
  })()
  const highlightStyle = (index: number): CSSProperties | undefined => activeStep === index
    ? { background: 'color-mix(in srgb, var(--source-accent, #38bdf8) 18%, transparent)', boxShadow: 'inset 0 0 0 1.5px var(--source-accent, #38bdf8)', borderRadius: '6px', padding: '5px 8px' }
    : undefined

  return (
    <article className="atlas-leaf" aria-label={`${node.name} 的机制`}>
      <header className="atlas-leaf-head">
        <span className="atlas-kind">{node.nature}{node.outer ? ` · ${node.outer} 的内部类` : ''}</span>
        <h2>{node.parentName && node.kind !== 'class' ? <><small>{node.parentName}.</small>{node.name}</> : node.name}</h2>
        <p>{node.gloss}</p>
        {node.path && <code className="atlas-path">{node.path}</code>}
        {node.signature && activeStep === undefined && <code className="atlas-signature">{node.signature}</code>}
        {node.modFiles && node.modFiles.length > 0 && (
          <p className="atlas-touched">你的模组里有 {node.modFiles.length} 个文件提到它：{node.modFiles.map((file) => file.split('/').at(-1)).join('、')}</p>
        )}
      </header>

      {node.kind === 'method' && (
        <section className="atlas-flow" aria-label="这段机制">
          {node.parameters && node.parameters.length > 0 && (
            <div className="atlas-flow-col">
              <h3>进去的</h3>
              <ul>
                {node.parameters.map((name, index) => (
                  <li key={`${name}-${index}`}>
                    <code>{name}</code>
                    {detail.typeGlosses[name] && <small>{detail.typeGlosses[name]}</small>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="atlas-flow-col is-wide">
            <h3>{node.mechanism ? '中间发生了什么' : '它依次碰到谁'}</h3>
            {node.mechanism ? (
              <ol className="atlas-stages">
                {node.mechanism.stages.map((stage, index) => (
                  <li key={stage.term} data-film-step={index} style={highlightStyle(index)}><strong>{stage.term}</strong><span>{stage.text}</span></li>
                ))}
              </ol>
            ) : trace.length > 0 ? (
              <ol className="atlas-steps" style={activeStep !== undefined ? { display: 'grid' } : undefined}>
                {trace.slice(0, activeStep !== undefined ? 6 : trace.length).map((step, index) => (
                  <li key={step.id} data-film-step={index} style={highlightStyle(index)}>
                    <span className="atlas-step-verb">{stepVerb(step.kind)}</span>
                    <button type="button" onClick={() => onOpen(step.id)}>{step.label}</button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="atlas-quiet">这段很短，没有碰到别的游戏要素；{node.returns && node.returns !== 'void' ? `直接给出 ${node.returns}。` : '直接结束。'}</p>
            )}
            {node.mechanism && trace.length > 0 && (
              <details className="atlas-evidence">
                <summary>实际调用顺序</summary>
                <ol className="atlas-steps">
                  {trace.map((step) => (
                    <li key={step.id}>
                      <span className="atlas-step-verb">{stepVerb(step.kind)}</span>
                      <button type="button" onClick={() => onOpen(step.id)}>{step.label}</button>
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </div>
          {node.returns && (
            <div className="atlas-flow-col">
              <h3>出来的</h3>
              <ul>
                <li>
                  <code>{node.returns}</code>
                  {detail.typeGlosses[node.returns] && <small>{detail.typeGlosses[node.returns]}</small>}
                </li>
              </ul>
            </div>
          )}
        </section>
      )}

      {node.mechanism && node.mechanism.rules.length > 0 && (
        <section className="atlas-rules" aria-label="要记住的">
          <h3>要记住的</h3>
          <ul>{node.mechanism.rules.map((rule) => <li key={rule}>{rule}</li>)}</ul>
        </section>
      )}

      {node.kind === 'field' && (
        <section className="atlas-rules">
          <h3>它是什么</h3>
          <ul><li>一份 {node.signature}，属于 {node.parentName}。</li></ul>
          {trace.length > 0 && (
            <ol className="atlas-steps" style={{ marginTop: 12 }}>
              {trace.slice(0, activeStep !== undefined ? 5 : trace.length).map((step, index) => (
                <li key={step.id} data-film-step={index} style={highlightStyle(index)}>
                  <span className="atlas-step-verb">{stepVerb(step.kind)}</span>
                  <button type="button" onClick={() => onOpen(step.id)}>{step.label}</button>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {node.kind === 'class' && (
        <section className="atlas-rules">
          <h3>它里面有什么</h3>
          <ul>
            {node.constants ? <li>{node.constants} 个常量（枚举取值）。</li> : null}
            {node.hidden ? <li>{node.hidden} 个内部成员没有公开名字，不会作为卡片出现。</li> : null}
            {!node.constants && !node.hidden ? <li>没有公开成员，只作为别的类的一部分存在。</li> : null}
          </ul>
          {detail.supertypes.length > 0 && <p className="atlas-quiet">继承或实现：{detail.supertypes.map(shortName).join('、')}</p>}
        </section>
      )}

      {node.kind === 'modfile' && (
        <section className="atlas-rules">
          <h3>这个文件</h3>
          <ul><li>没有声明类；它可能只放了包说明或常量。</li></ul>
        </section>
      )}

      {(incoming.length > 0 || outgoing.length > 0) && (
        <section className="atlas-links" aria-label="和谁有关">
          {incoming.length > 0 && (
            <div>
              <h3>谁会碰到它</h3>
              <ul>
                {incoming.map((relation) => <RelationRow key={relation.id} relation={relation} onOpen={onOpen} />)}
              </ul>
            </div>
          )}
          {outgoing.length > 0 && (
            <div>
              <h3>它会碰到谁</h3>
              <ul>
                {outgoing.map((relation) => <RelationRow key={relation.id} relation={relation} onOpen={onOpen} />)}
              </ul>
            </div>
          )}
        </section>
      )}
    </article>
  )
}

function RelationRow({ relation, onOpen }: { relation: AtlasRelationView; onOpen: (id: string) => void }) {
  const target: AtlasNodeView = relation.target
  return (
    <li>
      <span className={`atlas-rel-verb is-${relation.dir}`}>{RELATION_LABEL[relation.kind][relation.dir]}</span>
      <button type="button" onClick={() => onOpen(target.id)}>{relationName(target)}</button>
      {relation.count > 1 && <small>{relation.count} 处</small>}
      <span className="atlas-rel-gloss">{target.gloss}</span>
    </li>
  )
}
