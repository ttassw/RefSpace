import { expect, it } from 'vitest'
import type { Node } from 'reactflow'
import { collectBoardMediaDemand } from './boardMediaDemand'
import { collectDiagramImageAssetIds } from './diagramDocument'

const nodes: Node[] = [
  { id: 'visible', type: 'imageNode', position: { x: 0, y: 0 }, data: { assetId: 'visible-image' } },
  { id: 'offscreen', type: 'imageNode', position: { x: 3000, y: 0 }, data: { assetId: 'offscreen-image' } },
  { id: 'hidden', type: 'videoNode', hidden: true, position: { x: 0, y: 0 }, data: { assetId: 'hidden-video' } },
  { id: 'document', type: 'diagramNode', position: { x: 0, y: 0 }, data: { document: { blocks: [{ type: 'image', id: 'block', assetId: 'body-image' }] } } },
]

it('loads visible media and opened document images without narrowing persistence references', () => {
  const demand = collectBoardMediaDemand(nodes, { visibleNodeIds: new Set(['visible', 'document']), openedDocumentNodeId: 'document' })
  expect(demand).toEqual({ imageAssetIds: ['body-image', 'visible-image'], videoAssetIds: [] })
  expect(collectDiagramImageAssetIds(nodes).sort()).toEqual(['body-image', 'offscreen-image', 'visible-image'])
})

it('keeps closed document images out of display demand and honors explicit offscreen consumers', () => {
  expect(collectBoardMediaDemand(nodes, {
    visibleNodeIds: new Set(['document']), requiredImageAssetIds: ['offscreen-image', 'offscreen-image'], requiredVideoAssetIds: ['hidden-video'],
  })).toEqual({ imageAssetIds: ['offscreen-image'], videoAssetIds: ['hidden-video'] })
})
