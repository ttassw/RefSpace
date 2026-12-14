export type DragPosition = {
  x: number
  y: number
}

export type DragInteractionState = {
  nodeIds: string[]
  nodePositions: Record<string, DragPosition>
  nodeStartPositions?: Record<string, DragPosition>
  primaryNodeId?: string
}

export type DragStopNode = {
  id: string
  position: DragPosition
}

type PositionedNode<TData = unknown> = {
  id: string
  position: DragPosition
  data: TData
}

export function applyDragOverlay<TNode extends PositionedNode>(
  sourceNodes: TNode[],
  dragInteraction: DragInteractionState | null,
): TNode[] {
  if (!dragInteraction) {
    return sourceNodes
  }

  const draggedNodeIds = dragInteraction.nodeIds

  if (draggedNodeIds.length === 0) {
    return sourceNodes
  }

  let nextNodes: TNode[] | null = null

  if (draggedNodeIds.length === 1) {
    const nodeId = draggedNodeIds[0]
    const nextPosition = dragInteraction.nodePositions[nodeId]

    if (!nextPosition) {
      return sourceNodes
    }

    const nodeIndex = sourceNodes.findIndex((node) => node.id === nodeId)
    if (nodeIndex === -1) {
      return sourceNodes
    }

    const currentNode = sourceNodes[nodeIndex]
    if (currentNode.position.x === nextPosition.x && currentNode.position.y === nextPosition.y) {
      return sourceNodes
    }

    nextNodes = sourceNodes.slice()
    nextNodes[nodeIndex] = {
      ...currentNode,
      position: nextPosition,
    }
    return nextNodes
  }

  const draggedNodeIdSet = new Set(draggedNodeIds)
  for (const [nodeIndex, currentNode] of sourceNodes.entries()) {
    if (!draggedNodeIdSet.has(currentNode.id)) {
      continue
    }

    const nextPosition = dragInteraction.nodePositions[currentNode.id]
    if (!nextPosition) {
      continue
    }

    if (currentNode.position.x === nextPosition.x && currentNode.position.y === nextPosition.y) {
      continue
    }

    if (!nextNodes) {
      nextNodes = sourceNodes.slice()
    }

    nextNodes[nodeIndex] = {
      ...currentNode,
      position: nextPosition,
    }
  }

  return nextNodes ?? sourceNodes
}

export function finalizeDragInteraction(
  dragInteraction: DragInteractionState | null,
  stopNode: DragStopNode,
): DragInteractionState | null {
  if (!dragInteraction || dragInteraction.nodeIds.length === 0) {
    return dragInteraction
  }

  const primaryNodeId = dragInteraction.primaryNodeId ?? stopNode.id
  const startPositions = dragInteraction.nodeStartPositions
  const primaryStart = startPositions?.[primaryNodeId]
  const primaryFinal = stopNode.id === primaryNodeId
    ? stopNode.position
    : dragInteraction.nodePositions[primaryNodeId]

  if (!startPositions || !primaryStart || !primaryFinal) {
    return {
      ...dragInteraction,
      nodePositions: {
        ...dragInteraction.nodePositions,
        [stopNode.id]: { ...stopNode.position },
      },
    }
  }

  const delta = {
    x: primaryFinal.x - primaryStart.x,
    y: primaryFinal.y - primaryStart.y,
  }
  const finalPositions = Object.fromEntries(
    dragInteraction.nodeIds.flatMap((nodeId) => {
      const startPosition = startPositions[nodeId]

      return startPosition
        ? [[nodeId, {
            x: startPosition.x + delta.x,
            y: startPosition.y + delta.y,
          }] as const]
        : []
    }),
  )

  return {
    ...dragInteraction,
    nodePositions: finalPositions,
  }
}

export function mergeDragInteractionNodePositions<TNode extends PositionedNode>(
  dragInteraction: DragInteractionState | null,
  liveNodes: TNode[],
): DragInteractionState | null {
  if (!dragInteraction || dragInteraction.nodeIds.length === 0) {
    return dragInteraction
  }

  const trackedNodeIds = new Set(dragInteraction.nodeIds)
  const liveNodePositions = new Map(
    liveNodes
      .filter((liveNode) => trackedNodeIds.has(liveNode.id))
      .map((liveNode) => [liveNode.id, liveNode.position] as const),
  )
  let nextNodePositions = dragInteraction.nodePositions
  let changed = false

  const setMissingPosition = (nodeId: string, position: DragPosition) => {
    if (nextNodePositions[nodeId]) {
      return
    }

    if (nextNodePositions === dragInteraction.nodePositions) {
      nextNodePositions = { ...dragInteraction.nodePositions }
    }

    nextNodePositions[nodeId] = {
      x: position.x,
      y: position.y,
    }
    changed = true
  }

  const startPositions = dragInteraction.nodeStartPositions
  const anchorId = startPositions
    ? [
        dragInteraction.primaryNodeId,
        ...dragInteraction.nodeIds,
      ].find((nodeId): nodeId is string =>
        !!nodeId &&
        !!startPositions[nodeId] &&
        !!(nextNodePositions[nodeId] ?? liveNodePositions.get(nodeId)),
      )
    : undefined

  if (anchorId && startPositions) {
    const anchorStartPosition = startPositions[anchorId]
    const anchorCurrentPosition = nextNodePositions[anchorId] ?? liveNodePositions.get(anchorId)

    if (anchorCurrentPosition) {
      const delta = {
        x: anchorCurrentPosition.x - anchorStartPosition.x,
        y: anchorCurrentPosition.y - anchorStartPosition.y,
      }

      for (const nodeId of dragInteraction.nodeIds) {
        const startPosition = startPositions[nodeId]

        if (!startPosition) {
          continue
        }

        setMissingPosition(nodeId, {
          x: startPosition.x + delta.x,
          y: startPosition.y + delta.y,
        })
      }
    }
  }

  for (const liveNode of liveNodes) {
    if (!trackedNodeIds.has(liveNode.id)) {
      continue
    }

    setMissingPosition(liveNode.id, liveNode.position)
  }

  return changed
    ? {
        ...dragInteraction,
        nodePositions: nextNodePositions,
      }
    : dragInteraction
}
