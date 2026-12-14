import { act } from 'react'
import type { Node } from 'reactflow'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mountHook } from '../test/mountHook'
import { BrowserDesktopHost } from '../platform'
import { WebRuntimeKernel } from '../runtime/webRuntimeKernel'
import { clearProjectAssetStaging, stageProjectAssets } from '../lib/projectAssetStaging'
import { getImageAssets, importImageAssetBundle, type StoredImageAssetRecord } from '../lib/imageAssetStorage'
import { getVideoAssets, importVideoAssetBundle, type PortableVideoAssetRecord, type StoredVideoAssetRecord } from '../lib/videoAssetStorage'
import { loadProjectAssetsById } from '../lib/projectDirectoryStorage'
import { loadHostProjectAssetsById } from '../lib/hostProjectStorage'
import { useBoardMediaLoading, useBoardMediaState } from './useBoardMedia'
import type { BoardMediaDemandOptions } from '../lib/boardMediaDemand'

// Lifecycle tests control I/O completion. Actual directory reads are covered by App.media-loading.
vi.mock('../lib/projectDirectoryStorage', () => ({ loadProjectAssetsById: vi.fn() }))
vi.mock('../lib/hostProjectStorage', () => ({ loadHostProjectAssetsById: vi.fn() }))
vi.mock('../lib/imageAssetStorage', () => ({ getImageAssets: vi.fn(), importImageAssetBundle: vi.fn() }))
vi.mock('../lib/videoAssetStorage', () => ({ getVideoAssets: vi.fn(), importVideoAssetBundle: vi.fn() }))

const image: StoredImageAssetRecord = {
  id: 'image', mimeType: 'image/png', naturalWidth: 32, naturalHeight: 32,
  createdAt: 'now', updatedAt: 'now', variants: { thumb: 'thumb', medium: 'medium', full: 'full' },
}
const video: PortableVideoAssetRecord = {
  id: 'video', mimeType: 'video/mp4', naturalWidth: 32, naturalHeight: 32, duration: 2,
  createdAt: 'now', updatedAt: 'now', posterSrc: 'poster', dataUrl: 'data:video/mp4;base64,AA==',
}
const emptyAssets = { imageAssets: [], videoAssets: [], binaryAssets: [] }
const cleanups: Array<() => Promise<void>> = []
beforeEach(() => {
  vi.mocked(loadProjectAssetsById).mockReset().mockResolvedValue(emptyAssets)
  vi.mocked(loadHostProjectAssetsById).mockReset().mockResolvedValue(emptyAssets)
  vi.mocked(getImageAssets).mockReset().mockResolvedValue({})
  vi.mocked(getVideoAssets).mockReset().mockResolvedValue({})
  vi.mocked(importImageAssetBundle).mockReset()
  vi.mocked(importVideoAssetBundle).mockReset()
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
  clearProjectAssetStaging('media-test')
  vi.restoreAllMocks()
})

async function mountMedia(nodes: Node[], host = false, demand: BoardMediaDemandOptions = {}) {
  const kernelRef = { current: new WebRuntimeKernel() }
  const projectIdRef = { current: 'media-test' }
  const persistedImageAssetIdsRef = { current: new Set<string>() }
  const persistedVideoAssetIdsRef = { current: new Set<string>() }
  const desktopHost = new BrowserDesktopHost()
  if (host) Object.defineProperty(desktopHost, 'runtime', { value: 'tauri' })
  const directoryHandle = { name: 'shared' } as FileSystemDirectoryHandle
  let currentNodes = nodes
  let currentDemand = demand
  let mediaScopeKey = 'board'
  const hook = await mountHook(() => {
    const media = useBoardMediaState(kernelRef)
    const loading = useBoardMediaLoading({
      nodes: currentNodes, ...currentDemand, desktopHost, projectIdRef, persistedImageAssetIdsRef, persistedVideoAssetIdsRef, media,
      mediaScopeKey,
      workspaceDirectoryHandle: host ? null : directoryHandle, workspaceProjectRoot: host ? 'root' : null,
    })
    return { ...media, ...loading }
  })
  cleanups.push(hook.unmount)
  return { hook, persistedImageAssetIdsRef, persistedVideoAssetIdsRef,
    async setNodes(next: Node[]) { currentNodes = next; await hook.render() },
    async setDemand(next: BoardMediaDemandOptions) { currentDemand = next; await hook.render() },
    async setScope(next: string) { mediaScopeKey = next; await hook.render() },
  }
}

it.each([
  { host: false, kind: 'image' }, { host: false, kind: 'video' },
  { host: true, kind: 'image' }, { host: true, kind: 'video' },
])('discards late $kind directory results after board teardown (host=$host)', async ({ host, kind }) => {
  let resolve!: (assets: { imageAssets: StoredImageAssetRecord[]; videoAssets: PortableVideoAssetRecord[]; binaryAssets: [] }) => void
  const pending = new Promise<{ imageAssets: StoredImageAssetRecord[]; videoAssets: PortableVideoAssetRecord[]; binaryAssets: [] }>(done => { resolve = done })
  if (host) vi.mocked(loadHostProjectAssetsById).mockReturnValue(pending)
  else vi.mocked(loadProjectAssetsById).mockReturnValue(pending)
  const ui = await mountMedia([{ id: 'node', type: kind === 'image' ? 'imageNode' : 'videoNode', position: { x: 0, y: 0 }, data: { assetId: kind } }], host)
  expect(host ? loadHostProjectAssetsById : loadProjectAssetsById).toHaveBeenCalled()
  await ui.hook.unmount(); cleanups.pop()
  await act(async () => resolve({ imageAssets: kind === 'image' ? [image] : [], videoAssets: kind === 'video' ? [video] : [], binaryAssets: [] }))
  expect(importImageAssetBundle).not.toHaveBeenCalled()
  expect(importVideoAssetBundle).not.toHaveBeenCalled()
  expect(ui.persistedImageAssetIdsRef.current.size).toBe(0)
  expect(ui.persistedVideoAssetIdsRef.current.size).toBe(0)
})

it('defers offscreen media and closed document images until they have a consumer', async () => {
  const other = { ...image, id: 'other' }
  vi.mocked(getImageAssets).mockImplementation(async ids => Object.fromEntries(ids.map(id => [id, id === 'image' ? image : other])))
  const ui = await mountMedia([
    { id: 'shown', type: 'imageNode', position: { x: 0, y: 0 }, data: { assetId: 'image' } },
    { id: 'doc', type: 'diagramNode', position: { x: 0, y: 0 }, data: { document: { blocks: [{ type: 'image', id: 'block', assetId: 'other' }] } } },
    { id: 'offscreen', type: 'videoNode', position: { x: 4000, y: 0 }, data: { assetId: 'video' } },
  ], false, { visibleNodeIds: new Set(['shown', 'doc']) })
  expect(getImageAssets).toHaveBeenCalledWith(['image'])
  expect(getVideoAssets).not.toHaveBeenCalled()
  expect(ui.hook.current.imageAssetMap.other).toBeUndefined()
  await ui.setDemand({ visibleNodeIds: new Set(['doc']), openedDocumentNodeId: 'doc' })
  expect(ui.hook.current.imageAssetMap).toEqual({ image, other })
  await ui.setDemand({ visibleNodeIds: new Set(), requiredImageAssetIds: ['image'] })
  expect(ui.hook.current.imageAssetMap).toEqual({ image, other })
})

it('explicitly ensures a hidden reference as a complete asset for original export or AI reading', async () => {
  vi.mocked(loadProjectAssetsById).mockResolvedValue({ ...emptyAssets, imageAssets: [image] })
  vi.mocked(getImageAssets).mockResolvedValue({ image })
  const ui = await mountMedia([{ id: 'hidden', type: 'imageNode', hidden: true, position: { x: 0, y: 0 }, data: { assetId: 'image' } }], false, { visibleNodeIds: new Set() })
  expect(loadProjectAssetsById).not.toHaveBeenCalled()
  let records: StoredImageAssetRecord[] = []
  await act(async () => { records = await ui.hook.current.ensureImageAssets(['image']) })
  expect(records).toEqual([image])
  expect(records[0].variants.full).toBe('full')
  expect(ui.hook.current.imageAssetMap.image).toEqual(image)
  expect(ui.persistedImageAssetIdsRef.current.has('image')).toBe(true)
})

it('rejects explicit loading after its board/source scope changes without importing or publishing the old result', async () => {
  let resolve!: (assets: { imageAssets: StoredImageAssetRecord[]; videoAssets: []; binaryAssets: [] }) => void
  vi.mocked(loadProjectAssetsById).mockReturnValue(new Promise(done => { resolve = done }))
  const ui = await mountMedia([], false, { visibleNodeIds: new Set() })
  const request = ui.hook.current.ensureImageAssets(['image'])
  const rejection = expect(request).rejects.toThrow('素材来源已切换')
  await ui.setScope('another-board')
  await act(async () => resolve({ imageAssets: [image], videoAssets: [], binaryAssets: [] }))
  await rejection
  expect(importImageAssetBundle).not.toHaveBeenCalled()
  expect(ui.hook.current.imageAssetMap).toEqual({})
  expect(ui.persistedImageAssetIdsRef.current.size).toBe(0)
})

it.each([false, true])('discards a same-id delayed video result after a source epoch change (host=%s)', async host => {
  let resolveOld!: (assets: { imageAssets: []; videoAssets: PortableVideoAssetRecord[]; binaryAssets: [] }) => void
  const pending = new Promise<{ imageAssets: []; videoAssets: PortableVideoAssetRecord[]; binaryAssets: [] }>(resolve => { resolveOld = resolve })
  const updatedVideo = { ...video, updatedAt: 'new-source-epoch', duration: 7 }
  const stored: StoredVideoAssetRecord = { ...updatedVideo, blob: new Blob(['new epoch bytes']) }
  const loader = host ? vi.mocked(loadHostProjectAssetsById) : vi.mocked(loadProjectAssetsById)
  loader.mockReturnValueOnce(pending).mockResolvedValue({ ...emptyAssets, videoAssets: [updatedVideo] })
  vi.mocked(getVideoAssets).mockResolvedValue({ video: stored })
  const ui = await mountMedia([{ id: 'same-node', type: 'videoNode', position: { x: 0, y: 0 }, data: { assetId: 'video' } }], host)
  expect(loader).toHaveBeenCalledTimes(1)
  await ui.setScope('same-board:new-source-epoch')
  expect(loader).toHaveBeenCalledTimes(2)
  expect(ui.hook.current.videoAssetMap.video).toEqual(stored)
  expect(importVideoAssetBundle).toHaveBeenCalledWith([updatedVideo])
  await act(async () => resolveOld({ imageAssets: [], videoAssets: [video], binaryAssets: [] }))
  expect(importVideoAssetBundle).toHaveBeenCalledTimes(1)
  expect(ui.hook.current.videoAssetMap.video).toEqual(stored)
  expect(ui.persistedVideoAssetIdsRef.current).toEqual(new Set(['video']))
})

it('does not restart pending reads when node positions change without changing media demand', async () => {
  let resolve!: (assets: typeof emptyAssets) => void
  const pending = new Promise<typeof emptyAssets>(done => { resolve = done })
  vi.mocked(loadProjectAssetsById).mockReturnValue(pending)
  vi.mocked(getImageAssets).mockResolvedValue({ image })
  const node: Node = { id: 'node', type: 'imageNode', position: { x: 0, y: 0 }, data: { assetId: 'image' } }
  const ui = await mountMedia([node], false, { visibleNodeIds: new Set(['node']) })
  await ui.setNodes([{ ...node, position: { x: 100, y: 300 } }])
  expect(loadProjectAssetsById).toHaveBeenCalledTimes(1)
  await act(async () => resolve(emptyAssets))
  expect(ui.hook.current.imageAssetMap.image).toEqual(image)
})

it('reports a failed read and retries the same referenced image without losing the node', async () => {
  vi.mocked(loadProjectAssetsById).mockRejectedValueOnce(new Error('offline'))
  const ui = await mountMedia([{ id: 'node', type: 'imageNode', position: { x: 0, y: 0 }, data: { assetId: 'image' } }])
  expect(ui.hook.current.mediaLoadError).toContain('offline')
  vi.mocked(loadProjectAssetsById).mockResolvedValue({ ...emptyAssets, imageAssets: [image] })
  vi.mocked(getImageAssets).mockResolvedValue({ image })
  await act(async () => ui.hook.current.retryMediaLoad())
  expect(ui.hook.current.mediaLoadError).toBe('')
  expect(ui.hook.current.imageAssetMap.image).toEqual(image)
  expect(ui.persistedImageAssetIdsRef.current.has('image')).toBe(true)
})

it('keeps an unsaved staged image ahead of its directory version', async () => {
  stageProjectAssets({ projectId: 'media-test', imageAssetIds: ['image'] })
  vi.mocked(getImageAssets).mockResolvedValue({ image })
  const ui = await mountMedia([{ id: 'node', type: 'imageNode', position: { x: 0, y: 0 }, data: { assetId: 'image' } }])
  expect(loadProjectAssetsById).toHaveBeenCalledWith(expect.anything(), { imageAssetIds: [], videoAssetIds: [] })
  expect(ui.hook.current.imageAssetMap.image).toEqual(image)
  expect(ui.persistedImageAssetIdsRef.current.has('image')).toBe(false)
})

it('reuses video URLs across renders and revokes them on reference removal and reset', async () => {
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second')
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  const stored: StoredVideoAssetRecord = { ...video, blob: new Blob(['bytes']) }
  vi.mocked(getVideoAssets).mockResolvedValue({ video: stored })
  const nodes: Node[] = [{ id: 'node', type: 'videoNode', position: { x: 0, y: 0 }, data: { assetId: 'video' } }]
  const ui = await mountMedia(nodes)
  expect(ui.hook.current.videoObjectUrlMap.video).toBe('blob:first')
  await ui.hook.render()
  expect(create).toHaveBeenCalledTimes(1)
  await ui.setNodes([])
  expect(revoke).toHaveBeenCalledWith('blob:first')
  expect(ui.hook.current.videoAssetMap).toEqual({})
  await ui.setNodes(nodes)
  expect(ui.hook.current.videoObjectUrlMap.video).toBe('blob:second')
  await act(async () => ui.hook.current.resetMedia())
  expect(revoke).toHaveBeenCalledWith('blob:second')
})
