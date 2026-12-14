export type WorkflowNodeKind =
  | 'video'
  | 'image'
  | 'text'
  | 'audio'
  | 'file'
  | 'url'
  | 'analysis'
  | 'prompt'
  | 'script'
  | 'shot'
  | 'tag'
  | 'summary'
  | 'translate'
  | 'image-gen'
  | 'video-gen'
  | 'voice-gen'
  | 'subtitle'
  | 'export'
  | 'publish'
  | 'save-to-library'
  | 'merge'
  | 'branch'
  | 'condition'
  | 'delay'
  | 'loop'

export type WorkflowPortType =
  | 'video'
  | 'image'
  | 'text'
  | 'json'
  | 'prompt'
  | 'script'
  | 'shots'
  | 'audio'
  | 'asset'
  | 'any'

export type WorkflowPortDirection = 'input' | 'output'

export type WorkflowNodePort = {
  id: string
  name: string
  type: WorkflowPortType
  required?: boolean
  multiple?: boolean
}

export type WorkflowNode = {
  id: string
  kind: WorkflowNodeKind
  title?: string
  config: Record<string, unknown>
  inputs?: WorkflowNodePort[]
  outputs?: WorkflowNodePort[]
  ui?: {
    position?: { x: number; y: number }
    width?: number
    height?: number
  }
  metadata?: Record<string, unknown>
}

export type WorkflowEdge = {
  id: string
  sourceNodeId: string
  sourcePortId: string
  targetNodeId: string
  targetPortId: string
}

export type WorkflowDocument = {
  id: string
  version: number
  nodesById: Record<string, WorkflowNode>
  edgesById: Record<string, WorkflowEdge>
}

export type ValidationSeverity = 'error' | 'warning'

export type ValidationIssue = {
  code:
    | 'missing-node'
    | 'missing-port'
    | 'port-type-mismatch'
    | 'duplicate-input'
    | 'missing-required-input'
    | 'cycle-detected'
    | 'missing-handler'
    | 'invalid-config'
    | 'missing-upstream-output'
    | 'unknown'
  severity: ValidationSeverity
  message: string
  nodeId?: string
  edgeId?: string
  portId?: string
  details?: unknown
}

export type RuntimeGraph = {
  documentId: string
  nodesById: Record<string, WorkflowNode>
  edgesById: Record<string, WorkflowEdge>
  upstreamByNodeId: Record<string, string[]>
  downstreamByNodeId: Record<string, string[]>
  incomingEdgesByNodeId: Record<string, WorkflowEdge[]>
  outgoingEdgesByNodeId: Record<string, WorkflowEdge[]>
  validationIssues: ValidationIssue[]
  cycles: string[][]
}

export type InputResolution = {
  inputs: Record<string, unknown>
  issues: ValidationIssue[]
}

export type ExecutionPlan = {
  startNodeId: string
  nodeIds: string[]
  orderedNodeIds: string[]
  parallelGroups: string[][]
  issues: ValidationIssue[]
}

export type NodeRuntimeStatus =
  | 'idle'
  | 'queued'
  | 'waiting-input'
  | 'waiting-upstream'
  | 'running'
  | 'success'
  | 'cached'
  | 'error'
  | 'cancelled'

export type RuntimeErrorState = {
  message: string
  code?: string
  details?: unknown
}

export type RuntimeNodeState = {
  nodeId: string
  status: NodeRuntimeStatus
  runId?: string
  startedAt?: number
  finishedAt?: number
  inputSnapshot?: Record<string, unknown>
  error?: RuntimeErrorState
  cacheKey?: string
  cacheHit?: boolean
  attempts: number
  taskId?: string
  meta?: Record<string, unknown>
}

export type RuntimeLogLevel = 'debug' | 'info' | 'warn' | 'error'

export type RuntimeLogEntry = {
  id: string
  timestamp: number
  level: RuntimeLogLevel
  runId?: string
  nodeId?: string
  event:
    | 'run-start'
    | 'run-finish'
    | 'run-error'
    | 'node-queued'
    | 'node-start'
    | 'node-success'
    | 'node-cached'
    | 'node-error'
    | 'node-cancelled'
    | 'validation'
    | 'cache'
    | 'diagnostic'
  message: string
  data?: unknown
}

export type RuntimeRunStatus = 'idle' | 'running' | 'success' | 'error' | 'cancelled'

export type RuntimeRunState = {
  runId?: string
  rootNodeId?: string
  status: RuntimeRunStatus
  startedAt?: number
  finishedAt?: number
  nodeIds: string[]
}

export type RuntimeSnapshot = {
  runState: RuntimeRunState
  nodeStates: Record<string, RuntimeNodeState>
  outputsByNodeId: Record<string, unknown>
  logsByNodeId: Record<string, RuntimeLogEntry[]>
  diagnostics: ValidationIssue[]
}

export type ExecutionQueueSnapshot = {
  queuedNodeIds: string[]
  runningNodeIds: string[]
  maxConcurrency: number
}

export type AssetRef = {
  id: string
  kind: 'image' | 'video' | 'audio' | 'file'
  url?: string
  mimeType?: string
  width?: number
  height?: number
  duration?: number
  metadata?: Record<string, unknown>
}

export type GenerateTextInput = {
  prompt: string
  model?: string
  context?: Record<string, unknown>
}

export type GenerateTextOutput = {
  text: string
  usage?: Record<string, number>
  metadata?: Record<string, unknown>
}

export type AnalyzeVideoInput = {
  asset?: AssetRef
  prompt?: string
  metadata?: Record<string, unknown>
}

export type AnalyzeVideoOutput = {
  summary: string
  keywords: string[]
  scenes?: unknown[]
  metadata?: Record<string, unknown>
}

export type GenerateImageInput = {
  prompt: string
  model?: string
  size?: string
  metadata?: Record<string, unknown>
}

export type GenerateImageOutput = {
  asset: AssetRef
  revisedPrompt?: string
  metadata?: Record<string, unknown>
}

export type GenerateVideoInput = {
  prompt: string
  model?: string
  metadata?: Record<string, unknown>
}

export type GenerateVideoOutput = {
  asset: AssetRef
  metadata?: Record<string, unknown>
}

export type TranscribeAudioInput = {
  asset?: AssetRef
  prompt?: string
  metadata?: Record<string, unknown>
}

export type TranscribeAudioOutput = {
  text: string
  metadata?: Record<string, unknown>
}

export type AIProvider = {
  id: string
  label?: string
  generateText?: (input: GenerateTextInput, signal?: AbortSignal) => Promise<GenerateTextOutput>
  analyzeVideo?: (input: AnalyzeVideoInput, signal?: AbortSignal) => Promise<AnalyzeVideoOutput>
  generateImage?: (input: GenerateImageInput, signal?: AbortSignal) => Promise<GenerateImageOutput>
  generateVideo?: (input: GenerateVideoInput, signal?: AbortSignal) => Promise<GenerateVideoOutput>
  transcribeAudio?: (input: TranscribeAudioInput, signal?: AbortSignal) => Promise<TranscribeAudioOutput>
}

export type NodeExecutionResult = {
  output: Record<string, unknown>
  preview?: unknown
  meta?: Record<string, unknown>
}

export type RuntimeServices = {
  runId: string
  log: (entry: Omit<RuntimeLogEntry, 'id' | 'timestamp' | 'runId' | 'nodeId'> & { nodeId?: string }) => void
  getProvider: (providerId?: string) => AIProvider | null
  getAsset: (assetId?: string) => AssetRef | null
}

export type NodeExecutionContext = {
  node: WorkflowNode
  inputs: Record<string, unknown>
  runtime: RuntimeServices
  signal: AbortSignal
}

export type NodeHandler = {
  kind: WorkflowNodeKind
  validate?: (node: WorkflowNode) => ValidationIssue[]
  execute: (context: NodeExecutionContext) => Promise<NodeExecutionResult>
}

export type ExecutionCacheEntry = {
  key: string
  nodeId: string
  createdAt: number
  output: Record<string, unknown>
  meta?: Record<string, unknown>
}
