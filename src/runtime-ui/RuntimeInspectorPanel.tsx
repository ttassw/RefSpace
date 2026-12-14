import { useMemo } from 'react'
import { useNodeRuntimeDetails, useNodeRuntimeState, useWorkflowNode } from './runtimeSelectors'
import { buildRuntimeInspectorViewModel } from './runtimeViewModels'

export function RuntimeInspectorPanel({
  selectedNodeId,
  onRunNode,
  onRetryNode,
  onCancelNode,
}: {
  selectedNodeId: string | null
  onRunNode: (nodeId: string) => void
  onRetryNode: (nodeId: string) => void
  onCancelNode: (nodeId: string) => void
}) {
  const workflowNode = useWorkflowNode(selectedNodeId)
  const nodeState = useNodeRuntimeState(selectedNodeId)
  const details = useNodeRuntimeDetails(selectedNodeId)
  const viewModel = useMemo(
    () =>
      buildRuntimeInspectorViewModel({
        workflowNode,
        nodeState,
        output: details.output,
        logs: details.logs,
        diagnostics: details.diagnostics,
      }),
    [details.diagnostics, details.logs, details.output, nodeState, workflowNode],
  )

  if (!selectedNodeId) {
    return null
  }

  return (
    <aside className="runtime-inspector-panel">
      <div className="runtime-inspector-panel__header">
        <p className="runtime-inspector-panel__eyebrow">Runtime Inspector</p>
        <h3 className="runtime-inspector-panel__title">{viewModel.title}</h3>
        <p className="runtime-inspector-panel__meta">
          {viewModel.kind} 路 {viewModel.status}
        </p>
      </div>

      {!viewModel.isExecutable ? (
        <p className="runtime-inspector-panel__empty">
          This selected canvas node is not part of the executable workflow document yet.
        </p>
      ) : (
        <>
          <div className="runtime-inspector-panel__actions">
            <button
              className="primary-button runtime-inspector-panel__button"
              onClick={() => onRunNode(selectedNodeId)}
              type="button"
            >
              Run Node
            </button>
            <button
              className="secondary-button runtime-inspector-panel__button"
              disabled={nodeState.status !== 'error'}
              onClick={() => onRetryNode(selectedNodeId)}
              type="button"
            >
              Retry
            </button>
            <button
              className="secondary-button runtime-inspector-panel__button"
              disabled={nodeState.status !== 'running' && nodeState.status !== 'queued'}
              onClick={() => onCancelNode(selectedNodeId)}
              type="button"
            >
              Cancel
            </button>
          </div>

          <div className="runtime-inspector-panel__section">
            <span className="runtime-inspector-panel__label">Input</span>
            <pre className="runtime-inspector-panel__code">{viewModel.inputSummary}</pre>
          </div>
          <div className="runtime-inspector-panel__section">
            <span className="runtime-inspector-panel__label">Output</span>
            <pre className="runtime-inspector-panel__code">{viewModel.outputSummary}</pre>
          </div>
          {viewModel.errorSummary ? (
            <div className="runtime-inspector-panel__section">
              <span className="runtime-inspector-panel__label">Error</span>
              <pre className="runtime-inspector-panel__code runtime-inspector-panel__code--error">{viewModel.errorSummary}</pre>
            </div>
          ) : null}
          {viewModel.diagnosticsSummary ? (
            <div className="runtime-inspector-panel__section">
              <span className="runtime-inspector-panel__label">Diagnostics</span>
              <pre className="runtime-inspector-panel__code">{viewModel.diagnosticsSummary}</pre>
            </div>
          ) : null}
          {viewModel.logSummary ? (
            <div className="runtime-inspector-panel__section">
              <span className="runtime-inspector-panel__label">Latest log</span>
              <pre className="runtime-inspector-panel__code">{viewModel.logSummary}</pre>
            </div>
          ) : null}
        </>
      )}
    </aside>
  )
}
