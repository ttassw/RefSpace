export type SelectionDragPosition = {
  x: number
  y: number
}

export type SelectionDragPositionChange = {
  id: string
  dragging?: boolean
  position?: SelectionDragPosition | null
}

export type ActiveSelectionDrag = {
  interactionId: string
  boardId: string
  selectedNodeIds: string[]
  startPositions: Record<string, SelectionDragPosition>
  anchorNodeId: string
  latestOverlayPositions: Record<string, SelectionDragPosition>
}

type PositionedNode = {
  id: string
  position: SelectionDragPosition
}

export function createActiveSelectionDrag(options: {
  interactionId: string
  boardId: string
  selectedNodeIds: string[]
  canonicalNodes: PositionedNode[]
  positionChanges: SelectionDragPositionChange[]
}): ActiveSelectionDrag | null {
  const selectedNodeIds = Array.from(new Set(options.selectedNodeIds))
  if (selectedNodeIds.length < 2) {
    return null
  }

  const canonicalNodeMap = new Map(options.canonicalNodes.map((node) => [node.id, node] as const))
  const startPositions = Object.fromEntries(selectedNodeIds.flatMap((nodeId) => {
    const position = canonicalNodeMap.get(nodeId)?.position
    return position
      ? [[nodeId, { x: position.x, y: position.y }] as const]
      : []
  }))
  if (Object.keys(startPositions).length !== selectedNodeIds.length) {
    return null
  }

  const selectedNodeIdSet = new Set(selectedNodeIds)
  const anchorChange = options.positionChanges.find((change) =>
    change.dragging === true &&
    !!change.position &&
    selectedNodeIdSet.has(change.id),
  )
  if (!anchorChange?.position) {
    return null
  }

  return {
    interactionId: options.interactionId,
    boardId: options.boardId,
    selectedNodeIds,
    startPositions,
    anchorNodeId: anchorChange.id,
    latestOverlayPositions: Object.fromEntries(options.positionChanges.flatMap((change) =>
      selectedNodeIdSet.has(change.id) && change.position
        ? [[change.id, { x: change.position.x, y: change.position.y }] as const]
        : [],
    )),
  }
}

export function updateActiveSelectionDrag(
  interaction: ActiveSelectionDrag,
  positionChanges: SelectionDragPositionChange[],
): ActiveSelectionDrag {
  const selectedNodeIdSet = new Set(interaction.selectedNodeIds)
  let changed = false
  const latestOverlayPositions = { ...interaction.latestOverlayPositions }

  for (const change of positionChanges) {
    if (!selectedNodeIdSet.has(change.id) || !change.position) {
      continue
    }

    const currentPosition = latestOverlayPositions[change.id]
    if (currentPosition?.x === change.position.x && currentPosition.y === change.position.y) {
      continue
    }

    latestOverlayPositions[change.id] = {
      x: change.position.x,
      y: change.position.y,
    }
    changed = true
  }

  return changed
    ? { ...interaction, latestOverlayPositions }
    : interaction
}

export function hasSelectionDragEndSignal(
  interaction: ActiveSelectionDrag,
  positionChanges: SelectionDragPositionChange[],
) {
  const selectedNodeIdSet = new Set(interaction.selectedNodeIds)
  return positionChanges.some((change) =>
    selectedNodeIdSet.has(change.id) &&
    change.dragging === false &&
    change.position == null,
  )
}

export function finalizeSelectionDragNodes<TNode extends PositionedNode>(options: {
  interaction: ActiveSelectionDrag
  canonicalNodes: TNode[]
  anchorFinalPosition: SelectionDragPosition
}) {
  const anchorStartPosition = options.interaction.startPositions[options.interaction.anchorNodeId]
  if (!anchorStartPosition) {
    return null
  }

  const delta = {
    x: options.anchorFinalPosition.x - anchorStartPosition.x,
    y: options.anchorFinalPosition.y - anchorStartPosition.y,
  }
  const selectedNodeIdSet = new Set(options.interaction.selectedNodeIds)
  let updatedNodeCount = 0
  const nodes = options.canonicalNodes.map((node) => {
    if (!selectedNodeIdSet.has(node.id)) {
      return node
    }

    const startPosition = options.interaction.startPositions[node.id]
    if (!startPosition) {
      return node
    }

    updatedNodeCount += 1
    return {
      ...node,
      position: {
        x: startPosition.x + delta.x,
        y: startPosition.y + delta.y,
      },
    }
  })

  return updatedNodeCount === options.interaction.selectedNodeIds.length
    ? { nodes, delta }
    : null
}
