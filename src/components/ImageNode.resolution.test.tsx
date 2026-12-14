import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { NodeProps } from 'reactflow'
import { afterEach, expect, it, vi } from 'vitest'
import { ImageNode, type ImageNodeData } from './ImageNode'
import { createMediaRuntimeStore, MediaRuntimeStoreProvider } from './mediaRuntimeStore'
import { createNodeVisualInteractionStore, NodeVisualInteractionStoreProvider } from './nodeVisualInteractionStore'
import type { StoredImageAssetRecord } from '../lib/imageAssetStorage'
import type { ImageAnnotations } from '../lib/imageAnnotations'

vi.mock('reactflow', async importOriginal => ({ ...await importOriginal<typeof import('reactflow')>(), Handle: () => null }))

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
  vi.unstubAllGlobals()
})

async function mountImage(devicePixelRatio: number) {
  vi.stubGlobal('devicePixelRatio', devicePixelRatio)
  const preloads: Array<{ src: string; onload: (() => void) | null; onerror: (() => void) | null; complete: boolean }> = []
  class PreloadImage {
    src = ''; onload: (() => void) | null = null; onerror: (() => void) | null = null; complete = false
    constructor() { preloads.push(this) }
  }
  vi.stubGlobal('Image', PreloadImage)
  const asset: StoredImageAssetRecord = { id: 'asset', mimeType: 'image/png', naturalWidth: 2000, naturalHeight: 2000,
    createdAt: 'now', updatedAt: 'now', variants: { thumb: 'thumb-image', medium: 'medium-image', full: 'full-image' } }
  const media = createMediaRuntimeStore()
  media.setImageAssetMap({ asset })
  const visual = createNodeVisualInteractionStore()
  visual.setSnapshot({ previewTargetId: null, activeImageTool: null, autoplayVideoNodeIds: new Set(),
    renderMountedNodeIds: new Set(['node']), runtimeVisibleNodeIds: new Set(['node']) })
  const container = document.createElement('div'); document.body.append(container)
  const root = createRoot(container)
  const data: ImageNodeData = { title: 'Image', assetId: asset.id, naturalWidth: 2000, naturalHeight: 2000, overlayStrokes: [],
    onTitleChange: vi.fn(), onOverlayChange: vi.fn() }
  const render = (imageAnnotations?: ImageAnnotations) => act(async () => root.render(<MediaRuntimeStoreProvider store={media}><NodeVisualInteractionStoreProvider store={visual}>
    <ImageNode {...({ id: 'node', data: { ...data, imageAnnotations } } as NodeProps<ImageNodeData>)} />
  </NodeVisualInteractionStoreProvider></MediaRuntimeStoreProvider>))
  await render()
  cleanups.push(async () => { await act(async () => root.unmount()); container.remove() })
  return { preloads, media, render,
    src: () => container.querySelector<HTMLImageElement>('.image-node__media')?.getAttribute('src'),
    node: () => container.querySelector<HTMLElement>('.image-node'),
  }
}

it.each([[1, 'thumb-image'], [2, 'medium-image']])('uses the display pixel density at mount (DPR %s)', async (ratio, expected) => {
  const ui = await mountImage(Number(ratio))
  expect(ui.src()).toBe(expected)
})

it('upgrades medium to full after zoom settles, keeps the ready image until load, and avoids downgrading it', async () => {
  const ui = await mountImage(2)
  expect(ui.src()).toBe('medium-image')
  await act(async () => ui.media.setPerformanceSnapshot({ phase: 'interactive', viewportZoom: 3 }))
  expect(ui.preloads.some(image => image.src === 'full-image')).toBe(false)
  await act(async () => ui.media.setPerformanceSnapshot({ phase: 'idle', viewportZoom: 3 }))
  const upgrade = ui.preloads.find(image => image.src === 'full-image')
  expect(upgrade).toBeDefined()
  expect(ui.src()).toBe('medium-image')
  await act(async () => upgrade!.onload?.())
  expect(ui.src()).toBe('full-image')
  const preloadCount = ui.preloads.length
  await act(async () => ui.media.setPerformanceSnapshot({ phase: 'idle', viewportZoom: 0.2 }))
  expect(ui.src()).toBe('full-image')
  expect(ui.preloads).toHaveLength(preloadCount)
})

it('shows a colored border for a note-only image and removes it after deleting the last note', async () => {
  const ui = await mountImage(1)
  expect(ui.node()?.style.borderColor).toBe('')

  const annotations: ImageAnnotations = { borderColor: '#4b85ec', marks: [], notes: [
    { id: 'review', text: '加一个确认按钮。', x: 0.25, y: 0.5, width: 0, height: 0 },
  ] }
  await ui.render(annotations)
  expect(ui.node()?.style.borderColor).toBe('rgb(75, 133, 236)')

  await ui.render({ ...annotations, notes: [] })
  expect(ui.node()?.style.borderColor).toBe('')
})
