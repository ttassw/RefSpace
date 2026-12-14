import type {
  ValidationIssue,
  WorkflowNode,
  WorkflowNodeKind,
  WorkflowNodePort,
  WorkflowPortDirection,
  WorkflowPortType,
} from './types'

export type NodeDefinition = {
  kind: WorkflowNodeKind
  inputs: WorkflowNodePort[]
  outputs: WorkflowNodePort[]
  validateConfig?: (node: WorkflowNode) => ValidationIssue[]
}

const textDefinition: NodeDefinition = {
  kind: 'text',
  inputs: [],
  outputs: [
    { id: 'text', name: 'Text', type: 'text' },
  ],
  validateConfig(node) {
    const text = node.config.text

    if (typeof text !== 'string' || text.trim().length === 0) {
      return [
        {
          code: 'invalid-config',
          severity: 'warning',
          nodeId: node.id,
          message: 'Text node has no configured text payload.',
        },
      ]
    }

    return []
  },
}

const videoDefinition: NodeDefinition = {
  kind: 'video',
  inputs: [],
  outputs: [
    { id: 'video', name: 'Video', type: 'video' },
  ],
}

const imageDefinition: NodeDefinition = {
  kind: 'image',
  inputs: [],
  outputs: [
    { id: 'image', name: 'Image', type: 'image' },
  ],
}

const analysisDefinition: NodeDefinition = {
  kind: 'analysis',
  inputs: [
    { id: 'source', name: 'Source', type: 'any', required: true, multiple: true },
    { id: 'instructions', name: 'Instructions', type: 'text' },
  ],
  outputs: [
    { id: 'analysis', name: 'Analysis', type: 'json' },
    { id: 'summary', name: 'Summary', type: 'text' },
    { id: 'keywords', name: 'Keywords', type: 'json' },
  ],
}

const promptDefinition: NodeDefinition = {
  kind: 'prompt',
  inputs: [
    { id: 'analysis', name: 'Analysis', type: 'json', required: true },
    { id: 'instructions', name: 'Instructions', type: 'text' },
  ],
  outputs: [
    { id: 'prompt', name: 'Prompt', type: 'prompt' },
    { id: 'negativePrompt', name: 'Negative Prompt', type: 'prompt' },
  ],
}

const imageGenDefinition: NodeDefinition = {
  kind: 'image-gen',
  inputs: [
    { id: 'prompt', name: 'Prompt', type: 'prompt', required: true },
  ],
  outputs: [
    { id: 'image', name: 'Image', type: 'image' },
    { id: 'asset', name: 'Asset', type: 'asset' },
  ],
}

const exportDefinition: NodeDefinition = {
  kind: 'export',
  inputs: [
    { id: 'content', name: 'Content', type: 'any', required: true, multiple: true },
  ],
  outputs: [
    { id: 'export', name: 'Export', type: 'json' },
  ],
}

const mergeDefinition: NodeDefinition = {
  kind: 'merge',
  inputs: [
    { id: 'items', name: 'Items', type: 'any', required: true, multiple: true },
  ],
  outputs: [
    { id: 'merged', name: 'Merged', type: 'json' },
  ],
}

function createPassthroughDefinition(kind: WorkflowNodeKind, outputType: WorkflowPortType): NodeDefinition {
  return {
    kind,
    inputs: [],
    outputs: [{ id: kind, name: kind, type: outputType }],
  }
}

export const NODE_DEFINITIONS: Record<WorkflowNodeKind, NodeDefinition> = {
  video: videoDefinition,
  image: imageDefinition,
  text: textDefinition,
  audio: createPassthroughDefinition('audio', 'audio'),
  file: createPassthroughDefinition('file', 'asset'),
  url: createPassthroughDefinition('url', 'text'),
  analysis: analysisDefinition,
  prompt: promptDefinition,
  script: createPassthroughDefinition('script', 'script'),
  shot: createPassthroughDefinition('shot', 'shots'),
  tag: createPassthroughDefinition('tag', 'json'),
  summary: createPassthroughDefinition('summary', 'text'),
  translate: createPassthroughDefinition('translate', 'text'),
  'image-gen': imageGenDefinition,
  'video-gen': createPassthroughDefinition('video-gen', 'video'),
  'voice-gen': createPassthroughDefinition('voice-gen', 'audio'),
  subtitle: createPassthroughDefinition('subtitle', 'text'),
  export: exportDefinition,
  publish: createPassthroughDefinition('publish', 'json'),
  'save-to-library': createPassthroughDefinition('save-to-library', 'asset'),
  merge: mergeDefinition,
  branch: createPassthroughDefinition('branch', 'any'),
  condition: createPassthroughDefinition('condition', 'any'),
  delay: createPassthroughDefinition('delay', 'any'),
  loop: createPassthroughDefinition('loop', 'any'),
}

export function getNodeDefinition(kind: WorkflowNodeKind) {
  return NODE_DEFINITIONS[kind]
}

export function getNodePorts(node: WorkflowNode, direction: WorkflowPortDirection): WorkflowNodePort[] {
  const definition = getNodeDefinition(node.kind)

  if (direction === 'input') {
    return node.inputs ?? definition.inputs
  }

  return node.outputs ?? definition.outputs
}

export function getNodePort(node: WorkflowNode, portId: string, direction: WorkflowPortDirection) {
  return getNodePorts(node, direction).find((port) => port.id === portId)
}

export function createWorkflowNode(node: WorkflowNode): WorkflowNode {
  return {
    ...node,
    inputs: node.inputs ?? getNodeDefinition(node.kind).inputs,
    outputs: node.outputs ?? getNodeDefinition(node.kind).outputs,
  }
}
