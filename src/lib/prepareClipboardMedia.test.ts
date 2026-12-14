import type { Node } from 'reactflow'
import { describe, expect, it, vi } from 'vitest'
import { normalizeVideoGeneration } from './jimengGeneration'
import type { StoredImageAssetRecord } from './imageAssetStorage'
import type { StoredVideoAssetRecord } from './videoAssetStorage'
import { prepareClipboardMedia } from './prepareClipboardMedia'

const image = (id: string): StoredImageAssetRecord => ({
  id, mimeType: 'image/png', naturalWidth: 100, naturalHeight: 60,
  createdAt: '2026-11-04', updatedAt: '2026-11-04',
  variants: { thumb: `thumb-${id}`, medium: `medium-${id}`, full: `full-${id}` },
})
const video = (id: string): StoredVideoAssetRecord => ({
  id, mimeType: 'video/mp4', naturalWidth: 100, naturalHeight: 60, duration: 1,
  createdAt: '2026-11-04', updatedAt: '2026-11-04', posterSrc: 'poster', blob: new Blob(['video']),
})
const mediaNodes: Node[] = [
  { id: 'group', type: 'groupFrame', position: { x: 0, y: 0 }, data: { collapsed: true } },
  { id: 'image', type: 'imageNode', parentNode: 'group', hidden: true, position: { x: 30000, y: 0 }, data: { assetId: 'image-a' } },
  { id: 'video', type: 'videoNode', parentNode: 'group', hidden: true, position: { x: 30000, y: 0 }, data: { assetId: 'video-a' } },
  { id: 'document', type: 'diagramNode', parentNode: 'group', hidden: true, position: { x: 30000, y: 0 },
    data: { document: { blocks: [{ type: 'image', id: 'body-a', assetId: 'body-image' }, { type: 'image', id: 'body-b', assetId: 'image-a' }] } } },
]

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(yes => { resolve = yes })
  return { promise, resolve }
}

describe('complete clipboard media preparation', () => {
  it('loads all cold collapsed descendants, body images and generation snapshots exactly once per asset', async () => {
    const generation = normalizeVideoGeneration({
      parts: [{ type: 'image', id: 'mention', nodeId: 'image', assetId: 'image-a' }],
      jobs: [{ jobId: 'job', submitId: 'submit', state: 'unknown', draftKey: 'draft', inputSnapshot: {
        parts: [], settings: normalizeVideoGeneration(null).settings,
        images: [{ nodeId: 'old-image', assetId: 'snapshot-image', title: 'Old reference' }],
      } }],
    })
    const nodes: readonly Node[] = Object.freeze([...mediaNodes,
      { id: 'generation', type: 'videoGeneration', position: { x: 30000, y: 0 }, data: generation },
      { ...mediaNodes[2], id: 'same-video' },
    ])
    const before = structuredClone(nodes)
    const ensureImageAssets = vi.fn(async (ids: readonly string[]) => ids.map(image))
    const ensureVideoAssets = vi.fn(async (ids: readonly string[]) => ids.map(video))
    const assertCurrent = vi.fn()
    await expect(prepareClipboardMedia(nodes, { ensureImageAssets, ensureVideoAssets, assertCurrent })).resolves.toBeUndefined()
    expect(ensureImageAssets).toHaveBeenCalledExactlyOnceWith(['image-a', 'body-image', 'snapshot-image'])
    expect(ensureVideoAssets).toHaveBeenCalledExactlyOnceWith(['video-a'])
    expect(assertCurrent).toHaveBeenCalledTimes(4)
    expect(nodes).toEqual(before)
  })

  it('reports all missing image and video references instead of accepting partial records', async () => {
    await expect(prepareClipboardMedia(mediaNodes, {
      ensureImageAssets: async () => [image('image-a'), image('unrelated')],
      ensureVideoAssets: async () => [video('unrelated')],
      assertCurrent: () => undefined,
    })).rejects.toThrow('素材读取不完整：图片 body-image；视频 video-a')
  })

  it.each(['image', 'video'] as const)('rejects late %s records after the source changes', async kind => {
    const images = deferred<StoredImageAssetRecord[]>(), videos = deferred<StoredVideoAssetRecord[]>()
    let current = true
    const assertCurrent = () => { if (!current) throw new Error('source changed') }
    const prepare = prepareClipboardMedia(mediaNodes, {
      ensureImageAssets: () => kind === 'image' ? images.promise : Promise.resolve([image('image-a'), image('body-image')]),
      ensureVideoAssets: () => kind === 'video' ? videos.promise : Promise.resolve([video('video-a')]),
      assertCurrent,
    })
    const rejected = expect(prepare).rejects.toThrow('source changed')
    await Promise.resolve()
    current = false
    if (kind === 'image') images.resolve([image('image-a'), image('body-image')])
    else videos.resolve([video('video-a')])
    await rejected
  })

  it('does not start media reads when the source is already stale', async () => {
    const ensureImageAssets = vi.fn(async () => []), ensureVideoAssets = vi.fn(async () => [])
    await expect(prepareClipboardMedia(mediaNodes, {
      ensureImageAssets, ensureVideoAssets, assertCurrent: () => { throw new Error('source changed') },
    })).rejects.toThrow('source changed')
    expect(ensureImageAssets).not.toHaveBeenCalled()
    expect(ensureVideoAssets).not.toHaveBeenCalled()
  })

  it('propagates source read failures and skips unused readers for image-only content', async () => {
    const ensureVideoAssets = vi.fn(async () => [])
    await expect(prepareClipboardMedia([mediaNodes[1]], {
      ensureImageAssets: async () => { throw new Error('disk read failed') }, ensureVideoAssets,
      assertCurrent: () => undefined,
    })).rejects.toThrow('disk read failed')
    expect(ensureVideoAssets).not.toHaveBeenCalled()
  })

  it('does no media work for plain text, links and empty legacy asset identifiers', async () => {
    const ensureImageAssets = vi.fn(async () => []), ensureVideoAssets = vi.fn(async () => [])
    await prepareClipboardMedia([
      { id: 'text', type: 'editableText', position: { x: 0, y: 0 }, data: { contentHtml: 'https://example.com' } },
      { ...mediaNodes[1], data: { assetId: ' ', imageSrc: 'legacy-inline-image' } },
      { ...mediaNodes[2], data: { assetId: '' } },
    ], { ensureImageAssets, ensureVideoAssets, assertCurrent: () => undefined })
    expect(ensureImageAssets).not.toHaveBeenCalled()
    expect(ensureVideoAssets).not.toHaveBeenCalled()
  })
})
