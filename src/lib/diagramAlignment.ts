import type { Node, NodeChange, XYPosition } from 'reactflow'

export type DiagramGuide = { axis: 'x' | 'y'; value: number; start: number; end: number }
type Rect = { x: number; y: number; width: number; height: number }

function size(node: Node) {
  return {
    width: node.width ?? 190,
    height: node.height ?? (node.data.kind === 'decision' ? 118 : 86),
  }
}

function bounds(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((rect) => rect.x))
  const y = Math.min(...rects.map((rect) => rect.y))
  return { x, y, width: Math.max(...rects.map((rect) => rect.x + rect.width)) - x,
    height: Math.max(...rects.map((rect) => rect.y + rect.height)) - y }
}

export function alignDiagramChanges(options: {
  nodes: Node[]; changes: NodeChange[]; draggedIds: string[]; zoom: number
}): { changes: NodeChange[]; positions: Record<string, XYPosition>; guides: DiagramGuide[] } {
  const { nodes, changes, draggedIds, zoom } = options
  const unchanged = { changes, positions: {}, guides: [] }
  if (!draggedIds.length) return unchanged
  const draggedIdSet = new Set(draggedIds)
  const changedPositions = new Map(changes.flatMap((change) => change.type === 'position' && change.position && draggedIdSet.has(change.id) ? [[change.id, change.position] as const] : []))
  if (!changedPositions.size) return unchanged

  const draggedNodeMap = new Map<string, Node>()
  for (const node of nodes) {
    if (!draggedIdSet.has(node.id)) continue
    if (node.type !== 'diagramNode' || !node.parentNode) return unchanged
    draggedNodeMap.set(node.id, node)
    if (draggedNodeMap.size === draggedIdSet.size) break
  }
  const dragged = draggedIds.map((id) => draggedNodeMap.get(id)).filter((node): node is Node => !!node)
  const parentId = dragged[0]?.parentNode
  if (!parentId || dragged.some((node) => node.parentNode !== parentId)) return unchanged
  const anchor = dragged.find((node) => changedPositions.has(node.id))
  if (!anchor) return unchanged
  const nodeMap = new Map(nodes.map((node) => [node.id, node]))
  const anchorPosition = changedPositions.get(anchor.id)!
  const delta = { x: anchorPosition.x - anchor.position.x, y: anchorPosition.y - anchor.position.y }
  const proposed = dragged.map((node) => ({ ...size(node), x: node.position.x + delta.x, y: node.position.y + delta.y }))
  const moving = bounds(proposed)
  const candidates = nodes.filter((node) => node.type === 'diagramNode' && node.parentNode === parentId && !node.hidden && !draggedIds.includes(node.id))
  const threshold = 8 / Math.max(zoom, 0.01)
  const corrections = { x: 0, y: 0 }
  const guides: DiagramGuide[] = []
  let parentOffset = { x: 0, y: 0 }
  let parent = nodeMap.get(parentId)
  const visited = new Set<string>()
  while (parent && !visited.has(parent.id)) {
    visited.add(parent.id)
    parentOffset = { x: parentOffset.x + parent.position.x, y: parentOffset.y + parent.position.y }
    parent = parent.parentNode ? nodeMap.get(parent.parentNode) : undefined
  }
  for (const axis of ['x', 'y'] as const) {
    const dimension = axis === 'x' ? 'width' : 'height'
    const cross = axis === 'x' ? 'y' : 'x'
    const crossDimension = axis === 'x' ? 'height' : 'width'
    let best: { correction: number; value: number; rect: Rect } | undefined
    for (const candidate of candidates) {
      const rect = { x: candidate.position.x, y: candidate.position.y, ...size(candidate) }
      // Match like anchors: left-to-left, center-to-center, right-to-right.
      for (const ratio of [0, 0.5, 1]) {
        const value = rect[axis] + rect[dimension] * ratio
        const correction = value - (moving[axis] + moving[dimension] * ratio)
        if (Math.abs(correction) <= threshold && (!best || Math.abs(correction) < Math.abs(best.correction))) best = { correction, value, rect }
      }
    }
    if (best) {
      const parentNode = nodeMap.get(parentId)
      const limit = axis === 'x' ? parentNode?.width : parentNode?.height
      const next = moving[axis] + best.correction
      if (next < 0 || (limit && next + moving[dimension] > limit)) continue
      corrections[axis] = best.correction
      guides.push({ axis, value: best.value + parentOffset[axis],
        start: Math.min(moving[cross], best.rect[cross]) + parentOffset[cross] - 16,
        end: Math.max(moving[cross] + moving[crossDimension], best.rect[cross] + best.rect[crossDimension]) + parentOffset[cross] + 16 })
    }
  }
  const positions = Object.fromEntries(dragged.map((node, index) => [node.id, {
    x: proposed[index].x + corrections.x, y: proposed[index].y + corrections.y,
  }]))
  return { positions, guides, changes: changes.map((change) => change.type === 'position' && positions[change.id]
    ? { ...change, position: positions[change.id] } : change) }
}
