import type { Node, Viewport, XYPosition } from 'reactflow'

const viewportCullBufferMinPx = 480
const viewportCullBufferMaxPx = 960
const viewportCullBufferRatio = 0.65
const viewportCullRetainBufferMinPx = 640
const viewportCullRetainBufferMaxPx = 1400
const viewportCullRetainBufferRatio = 0.9
const interactionVisibilityBufferMinPx = 480
const interactionVisibilityBufferMaxPx = 1280
const interactionVisibilityBufferRatio = 1.1
const interactionRenderShellBufferMinPx = 640
const interactionRenderShellBufferMaxPx = 1400
const interactionRenderShellBufferRatio = 1.0

export type ViewportSize = {
  width: number
  height: number
}

export type ViewportCullingRect = {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

type ViewportCullingResult<T> = {
  rect: ViewportCullingRect | null
  retainRect: ViewportCullingRect | null
  visibleNodeIds: Set<string>
  visibleNodes: Array<Node<T>>
  retainedNodeIds: string[]
}

export function shouldRefreshViewportShell(shell: ViewportCullingRect | null, viewport: Viewport, size: ViewportSize) {
  const inner = computeViewportRect(viewport, size, { x: Math.min(320, size.width * 0.25), y: Math.min(240, size.height * 0.25) })
  const targetWidth = size.width + 2 * Math.max(640, Math.min(1400, size.width))
  const targetHeight = size.height + 2 * Math.max(640, Math.min(1400, size.height))
  const oversized = !!shell && ((shell.maxX-shell.minX)*viewport.zoom > targetWidth*1.6 || (shell.maxY-shell.minY)*viewport.zoom > targetHeight*1.6)
  return oversized || !shell || !inner || inner.minX < shell.minX || inner.minY < shell.minY || inner.maxX > shell.maxX || inner.maxY > shell.maxY
}

export function computeViewportRect(viewport: Viewport, viewportSize: ViewportSize, buffer: {x:number;y:number}): ViewportCullingRect | null {
  if (viewportSize.width <= 0 || viewportSize.height <= 0 || !Number.isFinite(viewport.zoom) || viewport.zoom <= 0) return null
  return { minX: (-viewport.x-buffer.x)/viewport.zoom, minY: (-viewport.y-buffer.y)/viewport.zoom,
    maxX: (viewportSize.width-viewport.x+buffer.x)/viewport.zoom, maxY: (viewportSize.height-viewport.y+buffer.y)/viewport.zoom }
}

/** Pure visibility planning; the editor supplies its existing node geometry rules. */
export function createViewportCulling<TData>(geometry: {
  getNodeSize: (node: Node<TData>) => {width:number;height:number}
  getNodeAbsolutePosition: (node: Node<TData>, nodeMap: Map<string,Node<TData>>) => XYPosition
}) {
const { getNodeSize, getNodeAbsolutePosition } = geometry
function getViewportCullingBuffer(viewportSize: ViewportSize) {
  return {
    x: Math.max(viewportCullBufferMinPx, Math.min(viewportCullBufferMaxPx, viewportSize.width * viewportCullBufferRatio)),
    y: Math.max(viewportCullBufferMinPx, Math.min(viewportCullBufferMaxPx, viewportSize.height * viewportCullBufferRatio)),
  }
}

function getViewportRetainCullingBuffer(viewportSize: ViewportSize) {
  return {
    x: Math.max(
      viewportCullRetainBufferMinPx,
      Math.min(viewportCullRetainBufferMaxPx, viewportSize.width * viewportCullRetainBufferRatio),
    ),
    y: Math.max(
      viewportCullRetainBufferMinPx,
      Math.min(viewportCullRetainBufferMaxPx, viewportSize.height * viewportCullRetainBufferRatio),
    ),
  }
}

function getInteractionVisibilityBuffer(viewportSize: ViewportSize) {
  return {
    x: Math.max(
      interactionVisibilityBufferMinPx,
      Math.min(interactionVisibilityBufferMaxPx, viewportSize.width * interactionVisibilityBufferRatio),
    ),
    y: Math.max(
      interactionVisibilityBufferMinPx,
      Math.min(interactionVisibilityBufferMaxPx, viewportSize.height * interactionVisibilityBufferRatio),
    ),
  }
}

function getInteractionRenderShellBuffer(viewportSize: ViewportSize) {
  return {
    x: Math.max(
      interactionRenderShellBufferMinPx,
      Math.min(interactionRenderShellBufferMaxPx, viewportSize.width * interactionRenderShellBufferRatio),
    ),
    y: Math.max(
      interactionRenderShellBufferMinPx,
      Math.min(interactionRenderShellBufferMaxPx, viewportSize.height * interactionRenderShellBufferRatio),
    ),
  }
}

function areNodeIdSetsEqual(left: Set<string>, right: Set<string>) {
  if (left.size !== right.size) {
    return false
  }

  for (const value of left) {
    if (!right.has(value)) {
      return false
    }
  }

  return true
}

function computeViewportCullingRect(
  viewport: Viewport,
  viewportSize: ViewportSize,
  buffer: { x: number; y: number },
): ViewportCullingRect | null {
  if (
    viewportSize.width <= 0 ||
    viewportSize.height <= 0 ||
    !Number.isFinite(viewport.zoom) ||
    viewport.zoom <= 0
  ) {
    return null
  }

  return {
    minX: (-viewport.x - buffer.x) / viewport.zoom,
    minY: (-viewport.y - buffer.y) / viewport.zoom,
    maxX: (viewportSize.width - viewport.x + buffer.x) / viewport.zoom,
    maxY: (viewportSize.height - viewport.y + buffer.y) / viewport.zoom,
  }
}

function computeViewportCulling<T extends TData>({
  nodes,
  viewport,
  viewportSize,
  forcedVisibleNodeIds,
  buffer,
  retainedVisibleNodeIds,
  retainBuffer,
}: {
  nodes: Array<Node<T>>
  viewport: Viewport
  viewportSize: ViewportSize
  forcedVisibleNodeIds?: Set<string>
  buffer?: { x: number; y: number }
  retainedVisibleNodeIds?: Set<string>
  retainBuffer?: { x: number; y: number }
}): ViewportCullingResult<T> {
  const rect = computeViewportCullingRect(viewport, viewportSize, buffer ?? getViewportCullingBuffer(viewportSize))
  const retainRect = computeViewportCullingRect(
    viewport,
    viewportSize,
    retainBuffer ?? getViewportRetainCullingBuffer(viewportSize),
  )

  if (!rect) {
    return {
      rect: null,
      retainRect: null,
      visibleNodeIds: new Set(nodes.filter((node) => !node.hidden).map((node) => node.id)),
      visibleNodes: nodes.filter((node) => !node.hidden),
      retainedNodeIds: [],
    }
  }

  const nodeMap = new Map(nodes.map((node) => [node.id, node] as const))
  const visibleNodes: Array<Node<T>> = []
  const visibleNodeIds = new Set<string>()
  const retainedNodeIds: string[] = []

  function includeAncestorNodes(node: Node<T>) {
    let currentParentId = node.parentNode

    const visited = new Set([node.id])
    while (currentParentId && !visited.has(currentParentId)) {
      visited.add(currentParentId)
      const parentNode = nodeMap.get(currentParentId)

      if (!parentNode || parentNode.hidden || visibleNodeIds.has(parentNode.id)) {
        break
      }

      visibleNodeIds.add(parentNode.id)
      currentParentId = parentNode.parentNode
    }
  }

  for (const node of nodes) {
    if (node.hidden) {
      continue
    }

    if (forcedVisibleNodeIds?.has(node.id)) {
      visibleNodes.push(node)
      visibleNodeIds.add(node.id)
      continue
    }

    const absolutePosition = getNodeAbsolutePosition(node, nodeMap)
    const size = getNodeSize(node)
    const right = absolutePosition.x + size.width
    const bottom = absolutePosition.y + size.height
    const intersects =
      right >= rect.minX &&
      absolutePosition.x <= rect.maxX &&
      bottom >= rect.minY &&
      absolutePosition.y <= rect.maxY
    const intersectsRetainRect =
      !intersects &&
      !!retainRect &&
      retainedVisibleNodeIds?.has(node.id) === true &&
      right >= retainRect.minX &&
      absolutePosition.x <= retainRect.maxX &&
      bottom >= retainRect.minY &&
      absolutePosition.y <= retainRect.maxY

    if (!intersects && !intersectsRetainRect) {
      continue
    }

    visibleNodes.push(node)
    visibleNodeIds.add(node.id)

    if (intersectsRetainRect) {
      retainedNodeIds.push(node.id)
    }
  }

  if (visibleNodeIds.size > 0) {
    for (const node of visibleNodes) {
      includeAncestorNodes(node)
    }
  }

  const orderedVisibleNodes =
    visibleNodeIds.size === visibleNodes.length
      ? visibleNodes
      : nodes.filter((node) => visibleNodeIds.has(node.id))

  return {
    rect,
    retainRect,
    visibleNodeIds,
    visibleNodes: orderedVisibleNodes,
    retainedNodeIds,
  }
}

function computeInteractionVisibleNodeIds<T extends TData>({
  nodes,
  viewport,
  viewportSize,
  forcedVisibleNodeIds,
}: {
  nodes: Array<Node<T>>
  viewport: Viewport
  viewportSize: ViewportSize
  forcedVisibleNodeIds?: Set<string>
}) {
  return computeViewportCulling({
    nodes,
    viewport,
    viewportSize,
    forcedVisibleNodeIds,
    buffer: getInteractionVisibilityBuffer(viewportSize),
  }).visibleNodeIds
}

function computeRuntimeVisibleNodeIds<T extends TData>({
  nodes,
  viewport,
  viewportSize,
  forcedVisibleNodeIds,
}: {
  nodes: Array<Node<T>>
  viewport: Viewport
  viewportSize: ViewportSize
  forcedVisibleNodeIds?: Set<string>
}) {
  if (
    viewportSize.width <= 0 ||
    viewportSize.height <= 0 ||
    !Number.isFinite(viewport.zoom) ||
    viewport.zoom <= 0
  ) {
    return new Set<string>()
  }

  const minX = -viewport.x / viewport.zoom
  const minY = -viewport.y / viewport.zoom
  const maxX = (viewportSize.width - viewport.x) / viewport.zoom
  const maxY = (viewportSize.height - viewport.y) / viewport.zoom
  const nodeMap = new Map(nodes.map((node) => [node.id, node] as const))
  const visibleNodeIds = new Set<string>()

  for (const node of nodes) {
    if (node.hidden) {
      continue
    }

    if (forcedVisibleNodeIds?.has(node.id)) {
      visibleNodeIds.add(node.id)
      continue
    }

    const absolutePosition = getNodeAbsolutePosition(node, nodeMap)
    const size = getNodeSize(node)
    const right = absolutePosition.x + size.width
    const bottom = absolutePosition.y + size.height

    if (
      right >= minX &&
      absolutePosition.x <= maxX &&
      bottom >= minY &&
      absolutePosition.y <= maxY
    ) {
      visibleNodeIds.add(node.id)
    }
  }

  return visibleNodeIds
}

return { getInteractionRenderShellBuffer, computeViewportCulling, computeInteractionVisibleNodeIds, computeRuntimeVisibleNodeIds, areNodeIdSetsEqual }
}
