import { nanoid } from 'nanoid'
import type { Edge, Node } from 'reactflow'
import type { StoredImageNodeData } from './flowStorage'
import { fitImageNodeSize } from './mediaNodeBuilders'

export type CodexGeneratedImageNodeInput = {
  assetId: string
  naturalWidth: number
  naturalHeight: number
  title: string
}

export function buildCodexOutputImageNodes(params: {
  sourceNodeId: string
  sourcePosition: { x: number; y: number }
  images: CodexGeneratedImageNodeInput[]
  offset?: { x: number; y: number }
}): {
  nodes: Array<Node<StoredImageNodeData>>
  edges: Edge[]
} {
  const offset = params.offset ?? { x: 420, y: 0 }
  const nodes: Array<Node<StoredImageNodeData>> = []
  const edges: Edge[] = []

  params.images.forEach((image, index) => {
    const outputNodeId = nanoid(8)
    const size = fitImageNodeSize(image.naturalWidth, image.naturalHeight)

    nodes.push({
      id: outputNodeId,
      type: 'imageNode',
      position: {
        x: params.sourcePosition.x + offset.x + index * 36,
        y: params.sourcePosition.y + offset.y + index * 30,
      },
      selected: true,
      style: {
        width: size.width,
        height: size.height,
      },
      data: {
        title: '',
        assetId: image.assetId,
        naturalWidth: image.naturalWidth,
        naturalHeight: image.naturalHeight,
        overlayStrokes: [],
      },
    })

    edges.push({
      id: `${params.sourceNodeId}-${outputNodeId}`,
      source: params.sourceNodeId,
      sourceHandle: 'right-source',
      target: outputNodeId,
      targetHandle: 'left-target',
      type: 'default',
    })
  })

  return { nodes, edges }
}
