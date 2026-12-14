import type { Edge, Node } from 'reactflow'
import { createWorkflowNode, getNodePorts } from '../runtime/nodeCatalog'
import type { ValidationIssue, WorkflowDocument, WorkflowNode, WorkflowNodeKind } from '../runtime/types'
import { stripHtml } from '../runtime/utils'
import type {
  StoredAudioNodeData,
  StoredEditableNodeData,
  StoredFlowDocument,
  StoredImageNodeData,
  StoredNodeData,
  StoredVideoNodeData,
} from './flowStorage'

type ExecutableNodeType = Node<StoredNodeData>

function getWorkflowKindForStoredNode(node: ExecutableNodeType): WorkflowNodeKind | null {
  switch (node.type) {
    case 'editableText':
      return 'text'
    case 'audioNode':
      return 'audio'
    case 'imageNode':
      return 'image'
    case 'videoNode':
      return 'video'
    default:
      return null
  }
}

function toWorkflowNode(node: ExecutableNodeType): WorkflowNode | null {
  const kind = getWorkflowKindForStoredNode(node)

  if (!kind) {
    return null
  }

  if (kind === 'text') {
    const data = node.data as StoredEditableNodeData
    const text = Array.isArray(data.promptBlocks) && data.promptBlocks.length > 0
      ? data.promptBlocks.map((block) => stripHtml(block.contentHtml)).filter(Boolean).join('\n\n')
      : stripHtml(data.contentHtml)

    return createWorkflowNode({
      id: node.id,
      kind,
      title: data.title,
      config: {
        title: data.title,
        text,
        tone: data.tone,
      },
      ui: {
        position: node.position,
        width: typeof node.width === 'number' ? node.width : undefined,
        height: typeof node.height === 'number' ? node.height : undefined,
      },
    })
  }

  if (kind === 'image') {
    const data = node.data as StoredImageNodeData
    return createWorkflowNode({
      id: node.id,
      kind,
      title: data.title,
      config: {
        title: data.title,
        assetId: data.assetId,
        imageSrc: data.imageSrc,
        naturalWidth: data.naturalWidth,
        naturalHeight: data.naturalHeight,
      },
      ui: {
        position: node.position,
        width: typeof node.width === 'number' ? node.width : undefined,
        height: typeof node.height === 'number' ? node.height : undefined,
      },
    })
  }

  if (kind === 'audio') {
    const data = node.data as StoredAudioNodeData
    return createWorkflowNode({
      id: node.id,
      kind,
      title: data.title,
      config: {
        title: data.title,
        assetId: data.assetId,
        relativePath: data.relativePath,
        audioSrc: data.audioSrc,
        voiceId: data.voiceId,
        voiceOrigin: data.voiceOrigin,
        description: data.description,
        transcript: data.transcript,
        duration: data.duration,
      },
      ui: {
        position: node.position,
        width: typeof node.width === 'number' ? node.width : undefined,
        height: typeof node.height === 'number' ? node.height : undefined,
      },
    })
  }

  const data = node.data as StoredVideoNodeData
  return createWorkflowNode({
    id: node.id,
    kind: 'video',
    title: data.title,
    config: {
      title: data.title,
      assetId: data.assetId,
      posterSrc: data.posterSrc,
      naturalWidth: data.naturalWidth,
      naturalHeight: data.naturalHeight,
      duration: data.duration,
    },
    ui: {
      position: node.position,
      width: typeof node.width === 'number' ? node.width : undefined,
      height: typeof node.height === 'number' ? node.height : undefined,
    },
  })
}

function getDefaultPortId(node: WorkflowNode, direction: 'input' | 'output') {
  return getNodePorts(node, direction)[0]?.id
}

function toWorkflowEdge(
  edge: Edge,
  executableNodesById: Record<string, WorkflowNode>,
): { edge: WorkflowDocument['edgesById'][string] | null; issue?: ValidationIssue } {
  const sourceNode = executableNodesById[edge.source]
  const targetNode = executableNodesById[edge.target]

  if (!sourceNode || !targetNode) {
    return {
      edge: null,
      issue: {
        code: 'missing-node',
        severity: 'warning',
        edgeId: edge.id,
        message: `Skipped non-executable edge "${edge.id}" during workflow document conversion.`,
      },
    }
  }

  const sourcePortId = edge.sourceHandle ?? getDefaultPortId(sourceNode, 'output')
  const targetPortId = edge.targetHandle ?? getDefaultPortId(targetNode, 'input')

  if (!sourcePortId || !targetPortId) {
    return {
      edge: null,
      issue: {
        code: 'missing-port',
        severity: 'warning',
        edgeId: edge.id,
        message: `Skipped edge "${edge.id}" because one of its executable ports is missing.`,
      },
    }
  }

  return {
    edge: {
      id: edge.id,
      sourceNodeId: edge.source,
      sourcePortId,
      targetNodeId: edge.target,
      targetPortId,
    },
  }
}

export function convertStoredFlowDocumentToWorkflowDocument(document: StoredFlowDocument) {
  const nodesById = document.nodes.reduce<Record<string, WorkflowNode>>((accumulator, node) => {
    const workflowNode = toWorkflowNode(node)

    if (workflowNode) {
      accumulator[workflowNode.id] = workflowNode
    }

    return accumulator
  }, {})
  const issues: ValidationIssue[] = []
  const edgesById = document.edges.reduce<WorkflowDocument['edgesById']>((accumulator, edge) => {
    const convertedEdge = toWorkflowEdge(edge, nodesById)

    if (convertedEdge.issue) {
      issues.push(convertedEdge.issue)
    }

    if (convertedEdge.edge) {
      accumulator[convertedEdge.edge.id] = convertedEdge.edge
    }

    return accumulator
  }, {})

  return {
    document: {
      id: document.id,
      version: 1,
      nodesById,
      edgesById,
    },
    issues,
  }
}
