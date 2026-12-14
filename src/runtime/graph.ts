import { getNodePort, getNodePorts } from './nodeCatalog'
import type {
  ExecutionPlan,
  RuntimeGraph,
  ValidationIssue,
  WorkflowDocument,
  WorkflowEdge,
  WorkflowNode,
  WorkflowPortType,
} from './types'

function createNodeIdMap(nodesById: Record<string, WorkflowNode>) {
  return Object.keys(nodesById).reduce<Record<string, string[]>>((accumulator, nodeId) => {
    accumulator[nodeId] = []
    return accumulator
  }, {})
}

function createEdgeMap(nodesById: Record<string, WorkflowNode>) {
  return Object.keys(nodesById).reduce<Record<string, WorkflowEdge[]>>((accumulator, nodeId) => {
    accumulator[nodeId] = []
    return accumulator
  }, {})
}

function isCompatiblePortType(sourceType: WorkflowPortType, targetType: WorkflowPortType) {
  if (sourceType === targetType || sourceType === 'any' || targetType === 'any') {
    return true
  }

  if (targetType === 'prompt') {
    return sourceType === 'text' || sourceType === 'json'
  }

  if (targetType === 'text') {
    return sourceType === 'prompt' || sourceType === 'json'
  }

  return false
}

function validateEdgeConnection(
  edge: WorkflowEdge,
  sourceNode: WorkflowNode,
  targetNode: WorkflowNode,
): ValidationIssue[] {
  const sourcePort = getNodePort(sourceNode, edge.sourcePortId, 'output')
  const targetPort = getNodePort(targetNode, edge.targetPortId, 'input')
  const issues: ValidationIssue[] = []

  if (!sourcePort) {
    issues.push({
      code: 'missing-port',
      severity: 'error',
      edgeId: edge.id,
      nodeId: sourceNode.id,
      portId: edge.sourcePortId,
      message: `Source port "${edge.sourcePortId}" does not exist on node "${sourceNode.id}".`,
    })
  }

  if (!targetPort) {
    issues.push({
      code: 'missing-port',
      severity: 'error',
      edgeId: edge.id,
      nodeId: targetNode.id,
      portId: edge.targetPortId,
      message: `Target port "${edge.targetPortId}" does not exist on node "${targetNode.id}".`,
    })
  }

  if (sourcePort && targetPort && !isCompatiblePortType(sourcePort.type, targetPort.type)) {
    issues.push({
      code: 'port-type-mismatch',
      severity: 'error',
      edgeId: edge.id,
      nodeId: targetNode.id,
      portId: edge.targetPortId,
      message: `Cannot connect ${sourcePort.type} output to ${targetPort.type} input.`,
      details: {
        sourceNodeId: sourceNode.id,
        sourcePortId: sourcePort.id,
        targetNodeId: targetNode.id,
        targetPortId: targetPort.id,
      },
    })
  }

  return issues
}

function detectCycles(nodesById: Record<string, WorkflowNode>, downstreamByNodeId: Record<string, string[]>) {
  const visited = new Set<string>()
  const active = new Set<string>()
  const cycles: string[][] = []

  function dfs(nodeId: string, path: string[]) {
    if (active.has(nodeId)) {
      const cycleStart = path.indexOf(nodeId)
      cycles.push(path.slice(cycleStart).concat(nodeId))
      return
    }

    if (visited.has(nodeId)) {
      return
    }

    visited.add(nodeId)
    active.add(nodeId)

    for (const nextNodeId of downstreamByNodeId[nodeId] ?? []) {
      dfs(nextNodeId, [...path, nextNodeId])
    }

    active.delete(nodeId)
  }

  for (const nodeId of Object.keys(nodesById)) {
    dfs(nodeId, [nodeId])
  }

  return cycles
}

function validateRequiredInputs(graph: RuntimeGraph) {
  const issues: ValidationIssue[] = []

  for (const node of Object.values(graph.nodesById)) {
    const inputPorts = getNodePorts(node, 'input')
    const incomingEdges = graph.incomingEdgesByNodeId[node.id] ?? []

    for (const inputPort of inputPorts) {
      const connectedEdges = incomingEdges.filter((edge) => edge.targetPortId === inputPort.id)

      if (connectedEdges.length > 1 && !inputPort.multiple) {
        issues.push({
          code: 'duplicate-input',
          severity: 'error',
          nodeId: node.id,
          portId: inputPort.id,
          message: `Input port "${inputPort.id}" does not allow multiple connections.`,
        })
      }

      if (inputPort.required && connectedEdges.length === 0) {
        issues.push({
          code: 'missing-required-input',
          severity: 'warning',
          nodeId: node.id,
          portId: inputPort.id,
          message: `Required input "${inputPort.id}" is not connected.`,
        })
      }
    }
  }

  return issues
}

export function buildRuntimeGraph(document: WorkflowDocument): RuntimeGraph {
  const upstreamByNodeId = createNodeIdMap(document.nodesById)
  const downstreamByNodeId = createNodeIdMap(document.nodesById)
  const incomingEdgesByNodeId = createEdgeMap(document.nodesById)
  const outgoingEdgesByNodeId = createEdgeMap(document.nodesById)
  const validationIssues: ValidationIssue[] = []

  for (const edge of Object.values(document.edgesById)) {
    const sourceNode = document.nodesById[edge.sourceNodeId]
    const targetNode = document.nodesById[edge.targetNodeId]

    if (!sourceNode || !targetNode) {
      validationIssues.push({
        code: 'missing-node',
        severity: 'error',
        edgeId: edge.id,
        message: `Edge "${edge.id}" references a node that does not exist.`,
        details: edge,
      })
      continue
    }

    validationIssues.push(...validateEdgeConnection(edge, sourceNode, targetNode))
    upstreamByNodeId[targetNode.id].push(sourceNode.id)
    downstreamByNodeId[sourceNode.id].push(targetNode.id)
    incomingEdgesByNodeId[targetNode.id].push(edge)
    outgoingEdgesByNodeId[sourceNode.id].push(edge)
  }

  const cycles = detectCycles(document.nodesById, downstreamByNodeId)
  const cycleIssues = cycles.map<ValidationIssue>((cycle) => ({
    code: 'cycle-detected',
    severity: 'error',
    message: `Cycle detected: ${cycle.join(' -> ')}`,
    details: cycle,
  }))

  return {
    documentId: document.id,
    nodesById: document.nodesById,
    edgesById: document.edgesById,
    upstreamByNodeId,
    downstreamByNodeId,
    incomingEdgesByNodeId,
    outgoingEdgesByNodeId,
    validationIssues: [...validationIssues, ...validateRequiredInputs({
      documentId: document.id,
      nodesById: document.nodesById,
      edgesById: document.edgesById,
      upstreamByNodeId,
      downstreamByNodeId,
      incomingEdgesByNodeId,
      outgoingEdgesByNodeId,
      validationIssues: [],
      cycles,
    }), ...cycleIssues],
    cycles,
  }
}

export function getReachableDownstreamNodeIds(graph: RuntimeGraph, startNodeId: string) {
  const visited = new Set<string>()
  const queue = [startNodeId]

  while (queue.length > 0) {
    const nodeId = queue.shift()

    if (!nodeId || visited.has(nodeId)) {
      continue
    }

    visited.add(nodeId)

    for (const nextNodeId of graph.downstreamByNodeId[nodeId] ?? []) {
      if (!visited.has(nextNodeId)) {
        queue.push(nextNodeId)
      }
    }
  }

  return Array.from(visited)
}

export function buildExecutionPlan(graph: RuntimeGraph, startNodeId: string): ExecutionPlan {
  const issues: ValidationIssue[] = []
  const nodeIds = getReachableDownstreamNodeIds(graph, startNodeId)

  if (nodeIds.length === 0 || !graph.nodesById[startNodeId]) {
    return {
      startNodeId,
      nodeIds: [],
      orderedNodeIds: [],
      parallelGroups: [],
      issues: [
        {
          code: 'missing-node',
          severity: 'error',
          nodeId: startNodeId,
          message: `Start node "${startNodeId}" does not exist in the runtime graph.`,
        },
      ],
    }
  }

  const nodeIdSet = new Set(nodeIds)
  const inDegreeByNodeId = nodeIds.reduce<Record<string, number>>((accumulator, nodeId) => {
    accumulator[nodeId] = (graph.upstreamByNodeId[nodeId] ?? []).filter((upstreamNodeId) => nodeIdSet.has(upstreamNodeId)).length
    return accumulator
  }, {})
  const ready = nodeIds.filter((nodeId) => inDegreeByNodeId[nodeId] === 0).sort()
  const orderedNodeIds: string[] = []
  const parallelGroups: string[][] = []

  while (ready.length > 0) {
    const currentGroup = [...ready]
    ready.length = 0
    parallelGroups.push(currentGroup)

    for (const nodeId of currentGroup) {
      orderedNodeIds.push(nodeId)

      for (const nextNodeId of graph.downstreamByNodeId[nodeId] ?? []) {
        if (!nodeIdSet.has(nextNodeId)) {
          continue
        }

        inDegreeByNodeId[nextNodeId] -= 1

        if (inDegreeByNodeId[nextNodeId] === 0) {
          ready.push(nextNodeId)
        }
      }
    }

    ready.sort()
  }

  if (orderedNodeIds.length !== nodeIds.length) {
    issues.push({
      code: 'cycle-detected',
      severity: 'error',
      nodeId: startNodeId,
      message: 'Execution plan could not be completed because the graph still contains a cycle.',
    })
  }

  issues.push(...graph.validationIssues.filter((issue) => {
    if (!issue.nodeId) {
      return issue.code === 'cycle-detected'
    }

    return nodeIdSet.has(issue.nodeId)
  }))

  return {
    startNodeId,
    nodeIds,
    orderedNodeIds,
    parallelGroups,
    issues,
  }
}
