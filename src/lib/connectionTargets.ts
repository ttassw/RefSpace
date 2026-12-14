import type { Node, XYPosition } from 'reactflow'

type Bounds = XYPosition & { width: number; height: number }
type TargetMatch = { nodeId: string; targetHandle: string; distance: number }

const connectionSnapPixels = 24
const ordinaryTargetHandles = ['left-target', 'right-target', 'top-target', 'bottom-target']

function targetHandles(node: Node) {
  if (node.type === 'diagramNode') return ['left-target', 'top-target']
  if (node.type === 'audioProduction' || node.type === 'videoGeneration') return ['left-target']
  return ordinaryTargetHandles
}

/** Only return handles rendered by this node type, including source-side drops. */
export function getConnectionTargetHandle(
  node: Node,
  point: XYPosition,
  bounds: Bounds,
  preferredHandleId?: string | null,
): string {
  const allowed = targetHandles(node)
  const preferredTarget = preferredHandleId?.replace(/-source$/, '-target')
  if (preferredTarget && allowed.includes(preferredTarget)) return preferredTarget

  const positions: Record<string, XYPosition> = {
    'left-target': { x: bounds.x, y: bounds.y + bounds.height / 2 },
    'right-target': { x: bounds.x + bounds.width, y: bounds.y + bounds.height / 2 },
    'top-target': { x: bounds.x + bounds.width / 2, y: bounds.y },
    'bottom-target': { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height },
  }
  let nearest = allowed[0]
  let nearestDistance = Infinity
  for (const handle of allowed) {
    const position = positions[handle]
    const distance = Math.hypot(point.x - position.x, point.y - position.y)
    if (distance < nearestDistance) {
      nearest = handle
      nearestDistance = distance
    }
  }
  return nearest
}

function finitePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function zIndex(node: Node) {
  return (typeof node.zIndex === 'number' && Number.isFinite(node.zIndex) ? node.zIndex : 0)
    + (node.selected ? 1000 : 0)
}

function absolutePlacement(node: Node, nodeMap: Map<string, Node>) {
  let x = node.position.x
  let y = node.position.y
  let z = zIndex(node)
  let parentId = node.parentNode ?? node.parentId
  const visited = new Set([node.id])
  while (parentId) {
    if (visited.has(parentId)) return null
    visited.add(parentId)
    const parent = nodeMap.get(parentId)
    // An incomplete hierarchy cannot establish a reliable visible hit region.
    if (!parent || parent.hidden || parent.data?.collapsed === true) return null
    x += parent.position.x
    y += parent.position.y
    z = Math.max(z, zIndex(parent))
    parentId = parent.parentNode ?? parent.parentId
  }
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y, z } : null
}

/** Resolve release/hover targets in canvas coordinates with screen-pixel tolerance. */
export function getNearbyConnectionTarget<TNode extends Node>({
  point,
  nodes,
  sourceNodeId,
  zoom = 1,
  preferredNodeId,
  getSize,
}: {
  point: XYPosition
  nodes: TNode[]
  sourceNodeId: string
  zoom?: number
  preferredNodeId?: string | null
  getSize: (node: TNode) => { width: number; height: number }
}): TargetMatch | null {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null
  const padding = connectionSnapPixels / (finitePositive(zoom) ? zoom : 1)
  const nodeMap = new Map<string, Node>(nodes.map(node => [node.id, node]))
  let best: (TargetMatch & { z: number; order: number }) | null = null

  for (const [order, node] of nodes.entries()) {
    if (node.id === sourceNodeId || node.type === 'groupFrame' || node.type === 'group'
      || node.hidden || node.connectable === false) continue
    const placement = absolutePlacement(node, nodeMap)
    if (!placement) continue
    let width = finitePositive(node.width) ? node.width : node.style?.width
    let height = finitePositive(node.height) ? node.height : node.style?.height
    if (!finitePositive(width) || !finitePositive(height)) {
      const fallback = getSize(node)
      if (!finitePositive(width)) width = fallback.width
      if (!finitePositive(height)) height = fallback.height
    }
    if (!finitePositive(width) || !finitePositive(height)) continue

    const right = placement.x + width
    const bottom = placement.y + height
    const deltaX = Math.max(placement.x - point.x, 0, point.x - right)
    const deltaY = Math.max(placement.y - point.y, 0, point.y - bottom)
    const distance = Math.hypot(deltaX, deltaY)
    if (distance > padding) continue
    const match = {
      nodeId: node.id,
      targetHandle: getConnectionTargetHandle(node, point, { ...placement, width, height }),
      distance,
    }
    if (node.id === preferredNodeId) return match
    if (!best || distance < best.distance || (distance === best.distance
      && (placement.z > best.z || (placement.z === best.z && order > best.order)))) {
      best = { ...match, z: placement.z, order }
    }
  }
  return best ? { nodeId: best.nodeId, targetHandle: best.targetHandle, distance: best.distance } : null
}
