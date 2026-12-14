import { buildRuntimeBadgeViewModel } from './runtimeViewModels'
import { useInteractionSimplified, useNodeRuntimeState, useWorkflowNode } from './runtimeSelectors'

export function NodeRuntimeBadge({ nodeId }: { nodeId: string }) {
  const workflowNode = useWorkflowNode(nodeId)
  const nodeState = useNodeRuntimeState(workflowNode ? nodeId : null)
  const interactionSimplified = useInteractionSimplified()

  if (!workflowNode) {
    return null
  }

  const badge = buildRuntimeBadgeViewModel(nodeState)

  return (
    <div
      aria-hidden={interactionSimplified}
      className={`node-runtime-badge node-runtime-badge--${badge.tone}${interactionSimplified ? ' node-runtime-badge--hidden' : ''}`}
      title={badge.label}
    >
      <span className="node-runtime-badge__dot" />
      <span className="node-runtime-badge__label">{badge.label}</span>
    </div>
  )
}

