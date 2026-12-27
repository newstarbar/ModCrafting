import React from 'react'

interface BoundaryState { error: Error | null }

/**
 * Keeps one broken panel from taking the whole workbench down.
 *
 * The shell stays usable: the sidebar still navigates, and switching away and
 * back remounts the panel. `key` is passed by the host so the boundary resets on
 * a session or panel change, not only on a reload.
 */
export class PanelBoundary extends React.Component<React.PropsWithChildren<{ title: string }>, BoundaryState> {
  state: BoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error }
  }

  render() {
    if (!this.state.error) return this.props.children
    return <section className="panel panel-crashed studio-card" role="alert">
      <h2>「{this.props.title}」加载遇到异常</h2>
      <p className="muted">其他面板与侧边栏不受影响。你可以直接点击下方重新加载，或切换其他面板后返回。</p>
      <div className="row" style={{ margin: '12px 0' }}>
        <button type="button" className="primary" onClick={() => this.setState({ error: null })}>重新加载面板</button>
      </div>
      <details>
        <summary>查看技术错误详情</summary>
        <pre>{this.state.error.stack || String(this.state.error)}</pre>
      </details>
    </section>
  }
}

export function PanelHost({ panelKey, title, children }: { panelKey: string; title: string; children: React.ReactNode }) {
  return <PanelBoundary key={panelKey} title={title}>{children}</PanelBoundary>
}
