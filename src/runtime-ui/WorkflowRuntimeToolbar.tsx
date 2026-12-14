import { useMemo } from 'react'
import { useRuntimeSnapshot, useRuntimeRunState } from './runtimeSelectors'
import { buildRuntimeToolbarViewModel } from './runtimeViewModels'

export function WorkflowRuntimeToolbar({
  startNodeId,
  onRunGraph,
  onCancelRun,
  onRetryFailed,
}: {
  startNodeId: string | null
  onRunGraph: (startNodeId: string) => void
  onCancelRun: () => void
  onRetryFailed: () => void
}) {
  const runState = useRuntimeRunState()
  const runtimeSnapshot = useRuntimeSnapshot()
  const viewModel = useMemo(
    () => buildRuntimeToolbarViewModel(runState, runtimeSnapshot.nodeStates),
    [runState, runtimeSnapshot.nodeStates],
  )

  return (
    <section className="runtime-toolbar-panel">
      <div className="runtime-toolbar-panel__copy">
        <p className="runtime-toolbar-panel__eyebrow">Runtime</p>
        <h3 className="runtime-toolbar-panel__title">{viewModel.status}</h3>
        <p className="runtime-toolbar-panel__meta">
          Running {viewModel.runningCount} · Success {viewModel.successCount} · Error {viewModel.errorCount} · Cached {viewModel.cachedCount}
        </p>
      </div>
      <div className="runtime-toolbar-panel__actions">
        <button
          className="primary-button runtime-toolbar-panel__button"
          disabled={!startNodeId || viewModel.canCancel}
          onClick={() => {
            if (startNodeId) {
              onRunGraph(startNodeId)
            }
          }}
          type="button"
        >
          Run Graph
        </button>
        <button
          className="secondary-button runtime-toolbar-panel__button"
          disabled={!viewModel.canCancel}
          onClick={onCancelRun}
          type="button"
        >
          Cancel
        </button>
        <button
          className="secondary-button runtime-toolbar-panel__button"
          disabled={!viewModel.hasFailedNodes}
          onClick={onRetryFailed}
          type="button"
        >
          Retry Failed
        </button>
      </div>
    </section>
  )
}

