import { getNodePort, getNodePorts } from './nodeCatalog'
import type { InputResolution, RuntimeGraph, RuntimeSnapshot, ValidationIssue, WorkflowEdge } from './types'
import { isRecord } from './utils'

function readPortOutputValue(output: unknown, sourcePortId: string) {
  if (isRecord(output)) {
    if (sourcePortId in output) {
      return output[sourcePortId]
    }

    if ('output' in output) {
      return output.output
    }
  }

  return output
}

function coercePortValue(value: unknown, sourceType: string, targetType: string) {
  if (value === undefined || value === null || sourceType === targetType || sourceType === 'any' || targetType === 'any') {
    return value
  }

  if (targetType === 'prompt' || targetType === 'text') {
    return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  }

  if (targetType === 'json' && typeof value === 'string') {
    try {
      return JSON.parse(value) as unknown
    } catch {
      return { value }
    }
  }

  return value
}

function resolveIncomingEdgeValue(edge: WorkflowEdge, graph: RuntimeGraph, runtimeSnapshot: RuntimeSnapshot) {
  const sourceNode = graph.nodesById[edge.sourceNodeId]
  const targetNode = graph.nodesById[edge.targetNodeId]

  if (!sourceNode || !targetNode) {
    return {
      value: undefined,
      issues: [
        {
          code: 'missing-node',
          severity: 'error',
          edgeId: edge.id,
          message: 'Cannot resolve input because the source or target node is missing.',
        } satisfies ValidationIssue,
      ],
    }
  }

  const sourcePort = getNodePort(sourceNode, edge.sourcePortId, 'output')
  const targetPort = getNodePort(targetNode, edge.targetPortId, 'input')

  if (!sourcePort || !targetPort) {
    return {
      value: undefined,
      issues: [
        {
          code: 'missing-port',
          severity: 'error',
          edgeId: edge.id,
          nodeId: targetNode.id,
          message: 'Cannot resolve input because the source or target port is missing.',
        } satisfies ValidationIssue,
      ],
    }
  }

  if (!(edge.sourceNodeId in runtimeSnapshot.outputsByNodeId)) {
    return {
      value: undefined,
      issues: [
        {
          code: 'missing-upstream-output',
          severity: 'warning',
          edgeId: edge.id,
          nodeId: targetNode.id,
          portId: targetPort.id,
          message: `Upstream node "${edge.sourceNodeId}" has not produced output for "${targetPort.id}" yet.`,
        } satisfies ValidationIssue,
      ],
    }
  }

  const upstreamOutput = runtimeSnapshot.outputsByNodeId[edge.sourceNodeId]
  const rawValue = readPortOutputValue(upstreamOutput, edge.sourcePortId)
  return {
    value: coercePortValue(rawValue, sourcePort.type, targetPort.type),
    issues: [],
  }
}

export function resolveNodeInputs(nodeId: string, runtimeGraph: RuntimeGraph, runtimeSnapshot: RuntimeSnapshot): InputResolution {
  const node = runtimeGraph.nodesById[nodeId]

  if (!node) {
    return {
      inputs: {},
      issues: [
        {
          code: 'missing-node',
          severity: 'error',
          nodeId,
          message: `Cannot resolve inputs for missing node "${nodeId}".`,
        },
      ],
    }
  }

  const inputs: Record<string, unknown> = {}
  const issues: ValidationIssue[] = []
  const inputPorts = getNodePorts(node, 'input')
  const incomingEdges = runtimeGraph.incomingEdgesByNodeId[nodeId] ?? []

  for (const inputPort of inputPorts) {
    const connectedEdges = incomingEdges.filter((edge) => edge.targetPortId === inputPort.id)
    const resolvedValues: unknown[] = []

    for (const edge of connectedEdges) {
      const resolvedEdge = resolveIncomingEdgeValue(edge, runtimeGraph, runtimeSnapshot)
      issues.push(...resolvedEdge.issues)

      if (resolvedEdge.value !== undefined) {
        resolvedValues.push(resolvedEdge.value)
      }
    }

    if (inputPort.multiple) {
      inputs[inputPort.id] = resolvedValues
    } else if (resolvedValues.length > 0) {
      inputs[inputPort.id] = resolvedValues[0]
    }

    if (inputPort.required && resolvedValues.length === 0) {
      issues.push({
        code: 'missing-required-input',
        severity: 'error',
        nodeId,
        portId: inputPort.id,
        message: `Required input "${inputPort.id}" has no resolved value.`,
      })
    }
  }

  return {
    inputs,
    issues,
  }
}
