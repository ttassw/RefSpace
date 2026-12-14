import { expect, it, vi } from 'vitest'
import { readCanvasImage } from './canvasAgentMedia'
import type { CanvasAgentState } from './canvasAgent'
import type { StoredImageAssetRecord } from './imageAssetStorage'

vi.mock('./imageAssetStorage', async original => ({ ...await original<typeof import('./imageAssetStorage')>(), getImageAsset: vi.fn(async () => undefined) }))
vi.mock('./videoAssetStorage', async original => ({ ...await original<typeof import('./videoAssetStorage')>(), getVideoAsset: vi.fn(async () => undefined) }))

it('reads actual reference pixels from reopened project memory, without requiring an IndexedDB copy', async () => {
  const state: CanvasAgentState = { projectId: 'p', boardId: 'b', title: '', version: '1', readOnly: false, selectedNodeIds: [], edges: [], nodes: [
    { id: 'image', type: 'imageNode', position: { x: 0, y: 0 }, data: { title: '', assetId: 'asset', naturalWidth: 2, naturalHeight: 2, overlayStrokes: [] } },
  ] }
  const asset: StoredImageAssetRecord = { id: 'asset', mimeType: 'image/png', naturalWidth: 2, naturalHeight: 2, createdAt: '', updatedAt: '', variants: { thumb: 'data:image/png;base64,YQ==', medium: 'data:image/png;base64,YQ==', full: 'data:image/png;base64,YQ==' } }
  await expect(readCanvasImage(state, 'image', undefined, { images: { asset }, videos: {} })).resolves.toMatchObject({ imageDataUrl: asset.variants.medium })
  const genericMime = { ...asset, variants: { ...asset.variants, medium: 'data:application/octet-stream;base64,YQ==' } }
  await expect(readCanvasImage(state, 'image', undefined, { images: { asset: genericMime }, videos: {} })).resolves.toMatchObject({ imageDataUrl: 'data:image/png;base64,YQ==' })
  await expect(readCanvasImage(state, 'image', 'other', { images: { asset }, videos: {} })).rejects.toThrow('不属于')
  await expect(readCanvasImage(state, 'image')).rejects.toThrow('图片内容缺失')
})
