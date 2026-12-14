import { Component, type ErrorInfo, type ReactNode } from 'react'

type WhiteboardErrorBoundaryProps = {
  boardId: string | null
  projectId: string
  children: ReactNode
}

type WhiteboardErrorBoundaryState = {
  error: Error | null
}

function downloadDiagnostics(props: WhiteboardErrorBoundaryProps, error: Error) {
  const payload = {
    format: 'flow-whiteboard-diagnostics-v1',
    capturedAt: new Date().toISOString(),
    projectId: props.projectId,
    boardId: props.boardId,
    operation: 'render-error',
    error: {
      name: error.name,
      message: error.message.slice(0, 500),
    },
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `whiteboard-diagnostics-${props.boardId ?? 'unknown'}.json`
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

export class WhiteboardErrorBoundary extends Component<
  WhiteboardErrorBoundaryProps,
  WhiteboardErrorBoundaryState
> {
  state: WhiteboardErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): WhiteboardErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[flow-whiteboard] render-error', {
      projectId: this.props.projectId,
      boardId: this.props.boardId,
      operation: 'render-error',
      errorName: error.name,
      componentStackPresent: !!info.componentStack,
    })
  }

  render() {
    const { error } = this.state

    if (!error) {
      return this.props.children
    }

    return (
      <section className="whiteboard-error" role="alert">
        <div className="whiteboard-error__panel">
          <p className="whiteboard-error__eyebrow">白板渲染已停止</p>
          <h1>当前白板发生错误</h1>
          <p>最近已保存的项目不会被自动覆盖。可以重新加载白板，或先导出不含节点内容和媒体数据的诊断信息。</p>
          <div className="whiteboard-error__actions">
            <button className="primary-button" onClick={() => window.location.reload()} type="button">
              重新加载白板
            </button>
            <button className="secondary-button" onClick={() => downloadDiagnostics(this.props, error)} type="button">
              导出诊断信息
            </button>
          </div>
        </div>
      </section>
    )
  }
}
