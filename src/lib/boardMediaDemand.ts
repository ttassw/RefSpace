import type { Node } from 'reactflow'
import { collectDiagramImageAssetIds } from './diagramDocument'

export type BoardMediaDemandOptions = {
  visibleNodeIds?: ReadonlySet<string>
  openedDocumentNodeId?: string | null
  requiredImageAssetIds?: readonly string[]
  requiredVideoAssetIds?: readonly string[]
}

// Display demand is deliberately separate from the complete persistence references.
export function collectBoardMediaDemand(nodes: Node[], options: BoardMediaDemandOptions = {}) {
  const imageIds = new Set(options.requiredImageAssetIds ?? [])
  const videoIds = new Set(options.requiredVideoAssetIds ?? [])
  for (const node of nodes) {
    if (node.type === 'diagramNode' && node.id === options.openedDocumentNodeId) {
      for (const id of collectDiagramImageAssetIds([node])) imageIds.add(id)
    }
    if (node.hidden || (options.visibleNodeIds && !options.visibleNodeIds.has(node.id))) continue
    if (node.type === 'imageNode' && typeof node.data.assetId === 'string') imageIds.add(node.data.assetId)
    if (node.type === 'videoNode' && typeof node.data.assetId === 'string') videoIds.add(node.data.assetId)
  }
  return {
    imageAssetIds: [...imageIds].filter(id => id.trim().length > 0).sort(),
    videoAssetIds: [...videoIds].filter(id => id.trim().length > 0).sort(),
  }
}
