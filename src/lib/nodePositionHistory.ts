import type { StoredFlowDocument } from './flowStorage'

export type HistoryNodePosition = {
  x: number
  y: number
}

export type NodePositionHistoryEntry = {
  kind: 'node-positions'
  before: Record<string, HistoryNodePosition>
  after: Record<string, HistoryNodePosition>
}

export type NodePositionHistoryPlan =
  | NodePositionHistoryEntry
  | { kind: 'unchanged' }
  | { kind: 'snapshot-required' }

type PositionedHistoryNode = {
  id: string
  position: HistoryNodePosition
  [key: string]: unknown
}

function hasSameNonPositionFields(beforeNode: PositionedHistoryNode, afterNode: PositionedHistoryNode) {
  const beforeKeys = Object.keys(beforeNode).filter((key) => key !== 'position')
  const afterKeys = Object.keys(afterNode).filter((key) => key !== 'position')

  return beforeKeys.length === afterKeys.length &&
    beforeKeys.every((key) => Object.prototype.hasOwnProperty.call(afterNode, key) && beforeNode[key] === afterNode[key])
}

export function createNodePositionHistoryPlan<TNode extends PositionedHistoryNode>(
  beforeNodes: TNode[],
  afterNodes: TNode[],
): NodePositionHistoryPlan {
  if (beforeNodes.length !== afterNodes.length) {
    return { kind: 'snapshot-required' }
  }

  const afterNodeById = new Map(afterNodes.map((node) => [node.id, node] as const))
  const before: Record<string, HistoryNodePosition> = {}
  const after: Record<string, HistoryNodePosition> = {}

  for (const [index, beforeNode] of beforeNodes.entries()) {
    const afterNode = afterNodeById.get(beforeNode.id)

    if (
      !afterNode ||
      afterNodes[index]?.id !== beforeNode.id ||
      !hasSameNonPositionFields(beforeNode, afterNode)
    ) {
      return { kind: 'snapshot-required' }
    }

    if (
      beforeNode.position.x === afterNode.position.x &&
      beforeNode.position.y === afterNode.position.y
    ) {
      continue
    }

    before[beforeNode.id] = { ...beforeNode.position }
    after[beforeNode.id] = { ...afterNode.position }
  }

  return Object.keys(before).length === 0
    ? { kind: 'unchanged' }
    : { kind: 'node-positions', before, after }
}

export type NodeDragRuntimePatch = {
  positions: Record<string, HistoryNodePosition>
  resizedGroups?: StoredFlowDocument['nodes']
}

export function createNodeDragRuntimePatch(
  before: StoredFlowDocument['nodes'],
  after: StoredFlowDocument['nodes'],
  history: NodePositionHistoryPlan,
): NodeDragRuntimePatch | null {
  if (history.kind === 'node-positions') return { positions: history.after }
  if (history.kind !== 'snapshot-required' || before.length !== after.length) return null

  const positions: Record<string, HistoryNodePosition> = Object.create(null)
  const resizedGroups: StoredFlowDocument['nodes'] = []
  for (const [index, node] of after.entries()) {
    const previous = before[index]
    if (previous === node) continue
    if (node.id !== previous.id || node.type !== previous.type || node.parentNode !== previous.parentNode) return null
    if (node.type === 'groupFrame') {
      resizedGroups.push(node)
    } else {
      if (!hasSameNonPositionFields(previous, node)) return null
      positions[node.id] = node.position
    }
  }
  return resizedGroups.length ? { positions, resizedGroups } : null
}

export function applyNodePositionHistory<TNode extends PositionedHistoryNode>(
  nodes: TNode[],
  positions: Record<string, HistoryNodePosition>,
): TNode[] {
  let changed = false
  const nextNodes = nodes.map((node) => {
    const position = positions[node.id]

    if (!position || (node.position.x === position.x && node.position.y === position.y)) {
      return node
    }

    changed = true
    return {
      ...node,
      position: { ...position },
    }
  })

  return changed ? nextNodes : nodes
}
