import type { Node } from 'reactflow'

type NodeSize = { width: number; height: number }
type Position = { x: number; y: number }

export type GroupGeometryOptions<TNode extends Node<unknown>> = {
  getNodeSize: (node: TNode) => NodeSize
  canFitGroup?: (node: TNode) => boolean
  paddingX?: number
  paddingTop?: number
  paddingBottom?: number
  minWidth?: number
  minHeight?: number
}

function getGroupData(node: Node<unknown>): Record<string, unknown> {
  return node.data && typeof node.data === 'object' && !Array.isArray(node.data)
    ? node.data as Record<string, unknown>
    : {}
}

function getAbsolutePosition<TNode extends Node<unknown>>(node: TNode, nodeMap: Map<string, TNode>): Position {
  const position = { ...node.position }
  const visited = new Set([node.id])
  let parentId = node.parentNode

  while (parentId && !visited.has(parentId)) {
    visited.add(parentId)
    const parent = nodeMap.get(parentId)
    if (!parent) break
    position.x += parent.position.x
    position.y += parent.position.y
    parentId = parent.parentNode
  }

  return position
}

/** Fit affected groups after a completed edit, without moving their content in canvas space. */
export function fitGroupsAroundChildren<TNode extends Node<unknown>>(
  sourceNodes: TNode[],
  groupIds: Iterable<string>,
  options: GroupGeometryOptions<TNode>,
): TNode[] {
  const requestedGroupIds = [...groupIds]
  if (requestedGroupIds.length === 0) return sourceNodes

  const paddingX = options.paddingX ?? 28
  const paddingTop = options.paddingTop ?? 108
  const paddingBottom = options.paddingBottom ?? 28
  const minWidth = options.minWidth ?? 220
  const minHeight = options.minHeight ?? 180
  const nodeMap = new Map(sourceNodes.map((node) => [node.id, node]))
  const targetGroups = new Map<string, number>()

  for (const id of requestedGroupIds) {
    const visited = new Set<string>()
    let current = nodeMap.get(id)

    while (current && !visited.has(current.id)) {
      visited.add(current.id)
      if (current.type === 'groupFrame' && (options.canFitGroup?.(current) ?? true)) targetGroups.set(current.id, 0)
      current = current.parentNode ? nodeMap.get(current.parentNode) : undefined
    }
  }

  for (const id of targetGroups.keys()) {
    const visited = new Set([id])
    let parentId = nodeMap.get(id)?.parentNode
    let depth = 0
    while (parentId && !visited.has(parentId)) {
      visited.add(parentId)
      const parent = nodeMap.get(parentId)
      if (!parent) break
      depth += 1
      parentId = parent.parentNode
    }
    targetGroups.set(id, depth)
  }

  const orderedIds = [...targetGroups].sort((left, right) => right[1] - left[1]).map(([id]) => id)
  for (const id of orderedIds) {
    const group = nodeMap.get(id)!
    const groupData = getGroupData(group)
    const children = [...nodeMap.values()].filter((node) => node.parentNode === id)
    const childPositions = new Map(children.map((node) => [node.id, getAbsolutePosition(node, nodeMap)]))
    let nextPosition = { ...group.position }
    let width = minWidth
    let height = minHeight

    if (children.length > 0) {
      let minX = Number.POSITIVE_INFINITY
      let minY = Number.POSITIVE_INFINITY
      let maxX = Number.NEGATIVE_INFINITY
      let maxY = Number.NEGATIVE_INFINITY
      for (const child of children) {
        const position = childPositions.get(child.id)!
        const size = options.getNodeSize(child)
        minX = Math.min(minX, position.x)
        minY = Math.min(minY, position.y)
        maxX = Math.max(maxX, position.x + size.width)
        maxY = Math.max(maxY, position.y + size.height)
      }
      width = Math.max(minWidth, maxX - minX + paddingX * 2)
      height = Math.max(minHeight, maxY - minY + paddingTop + paddingBottom)
      const parent = group.parentNode ? nodeMap.get(group.parentNode) : undefined
      const parentPosition = parent ? getAbsolutePosition(parent, nodeMap) : { x: 0, y: 0 }
      nextPosition = { x: minX - paddingX - parentPosition.x, y: minY - paddingTop - parentPosition.y }
    }

    const data = groupData.expandedWidth === width && groupData.expandedHeight === height
      ? group.data
      : { ...groupData, expandedWidth: width, expandedHeight: height }
    if (groupData.collapsed) {
      // Refit on expansion; moving the collapsed card would also move its hidden content.
      if (data !== group.data) nodeMap.set(id, { ...group, data } as TNode)
      continue
    }

    const position = nextPosition.x === group.position.x && nextPosition.y === group.position.y
      ? group.position
      : nextPosition
    const style = group.style?.width === width && group.style.height === height
      ? group.style
      : { ...group.style, width, height }
    const nextGroup = position === group.position && style === group.style
      && data === group.data && width === group.width && height === group.height
      ? group
      : { ...group, position, style, width, height, data } as TNode
    nodeMap.set(id, nextGroup)
    const groupPosition = getAbsolutePosition(nextGroup, nodeMap)
    for (const child of children) {
      const absolutePosition = childPositions.get(child.id)!
      const childPosition = { x: absolutePosition.x - groupPosition.x, y: absolutePosition.y - groupPosition.y }
      if (childPosition.x !== child.position.x || childPosition.y !== child.position.y) {
        nodeMap.set(child.id, { ...child, position: childPosition })
      }
    }
  }

  const nextNodes = sourceNodes.map((node) => nodeMap.get(node.id)!)
  return nextNodes.some((node, index) => node !== sourceNodes[index]) ? nextNodes : sourceNodes
}
