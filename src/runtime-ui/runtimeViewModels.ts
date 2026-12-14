import type { RuntimeLogEntry, RuntimeNodeState, RuntimeRunState, WorkflowNode } from '../runtime'

export type RuntimeBadgeViewModel = {
  status: RuntimeNodeState['status']
  tone: 'idle' | 'running' | 'success' | 'error' | 'cached'
  label: string
}

export type RuntimeInspectorViewModel = {
  isExecutable: boolean
  title: string
  kind: string
  status: string
  inputSummary: string
  outputSummary: string
  errorSummary: string | null
  diagnosticsSummary: string | null
  logSummary: string | null
}

export type RuntimeToolbarViewModel = {
  status: string
  runningCount: number
  successCount: number
  errorCount: number
  cachedCount: number
  canCancel: boolean
  hasFailedNodes: boolean
}

export function summarizeRuntimeValue(value: unknown, maxLength = 160): string {
  if (value === undefined) {
    return 'No data'
  }

  if (value === null) {
    return 'null'
  }

  const serialized = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  if (serialized.length <= maxLength) {
    return serialized
  }

  return `${serialized.slice(0, maxLength)}...`
}

export function formatRuntimeStatus(status: RuntimeNodeState['status'] | RuntimeRunState['status']) {
  switch (status) {
    case 'queued':
      return 'Queued'
    case 'waiting-input':
      return 'Waiting for input'
    case 'waiting-upstream':
      return 'Waiting for upstream'
    case 'running':
      return 'Running'
    case 'success':
      return 'Success'
    case 'cached':
      return 'Cached'
    case 'error':
      return 'Error'
    case 'cancelled':
      return 'Cancelled'
    default:
      return 'Idle'
  }
}

export function buildRuntimeBadgeViewModel(nodeState: RuntimeNodeState): RuntimeBadgeViewModel {
  if (nodeState.status === 'running' || nodeState.status === 'queued') {
    return { status: nodeState.status, tone: 'running', label: formatRuntimeStatus(nodeState.status) }
  }

  if (nodeState.status === 'success') {
    return { status: nodeState.status, tone: 'success', label: 'Success' }
  }

  if (nodeState.status === 'cached') {
    return { status: nodeState.status, tone: 'cached', label: 'Cached' }
  }

  if (nodeState.status === 'error' || nodeState.status === 'cancelled') {
    return { status: nodeState.status, tone: 'error', label: formatRuntimeStatus(nodeState.status) }
  }

  return { status: nodeState.status, tone: 'idle', label: formatRuntimeStatus(nodeState.status) }
}

export function buildRuntimeInspectorViewModel(options: {
  workflowNode: WorkflowNode | null
  nodeState: RuntimeNodeState
  output: unknown
  logs: RuntimeLogEntry[]
  diagnostics: Array<{ message: string }>
}): RuntimeInspectorViewModel {
  const latestLog = options.logs.length > 0 ? options.logs[options.logs.length - 1] : null

  return {
    isExecutable: !!options.workflowNode,
    title: options.workflowNode?.title ?? 'Non-executable node',
    kind: options.workflowNode?.kind ?? 'view-only',
    status: formatRuntimeStatus(options.nodeState.status),
    inputSummary: summarizeRuntimeValue(options.nodeState.inputSnapshot),
    outputSummary: summarizeRuntimeValue(options.output),
    errorSummary: options.nodeState.error?.message ?? null,
    diagnosticsSummary: options.diagnostics.length > 0 ? options.diagnostics.map((issue) => issue.message).join(' | ') : null,
    logSummary: latestLog ? latestLog.message : null,
  }
}

export function buildRuntimeToolbarViewModel(runState: RuntimeRunState, nodeStates: Record<string, RuntimeNodeState>): RuntimeToolbarViewModel {
  const nodeStateList = Object.values(nodeStates)

  return {
    status: formatRuntimeStatus(runState.status),
    runningCount: nodeStateList.filter((nodeState) => nodeState.status === 'running' || nodeState.status === 'queued').length,
    successCount: nodeStateList.filter((nodeState) => nodeState.status === 'success').length,
    errorCount: nodeStateList.filter((nodeState) => nodeState.status === 'error').length,
    cachedCount: nodeStateList.filter((nodeState) => nodeState.status === 'cached').length,
    canCancel: runState.status === 'running',
    hasFailedNodes: nodeStateList.some((nodeState) => nodeState.status === 'error'),
  }
}
