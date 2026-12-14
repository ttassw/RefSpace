import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { createMediaProjectFixture } from './test/mediaProjectFixture'
import { webRuntimeKernel } from './runtime/webRuntimeKernel'
import { stageProjectAssets } from './lib/projectAssetStaging'
import { loadProjectFromDirectory } from './lib/projectDirectoryStorage'
import type { StoredImageAssetRecord } from './lib/imageAssetStorage'
import type { PortableVideoAssetRecord } from './lib/videoAssetStorage'

// jsdom has no IndexedDB. Only the asset cache is replaced; directory loading,
// copying, transactions and readback use the production code and real temp files.
const pendingMedia = vi.hoisted(() => ({ gate: null as Promise<void> | null, entered: false }))
vi.mock('./lib/projectDirectoryStorage', async importOriginal => {
  const actual = await importOriginal<typeof import('./lib/projectDirectoryStorage')>()
  return { ...actual, loadProjectAssetsById: async (...args: Parameters<typeof actual.loadProjectAssetsById>) => {
    if (pendingMedia.gate && args[1].imageAssetIds.includes('image-1')) {
      const gate = pendingMedia.gate; pendingMedia.gate = null; pendingMedia.entered = true
      await gate
    }
    return actual.loadProjectAssetsById(...args)
  } }
})

const cache = vi.hoisted(() => ({
  images: new Map<string, StoredImageAssetRecord>(),
  videos: new Map<string, PortableVideoAssetRecord>(),
}))
vi.mock('./lib/imageAssetStorage', async (importOriginal) => ({
  ...await importOriginal<typeof import('./lib/imageAssetStorage')>(),
  importImageAssetBundle: async (records: StoredImageAssetRecord[]) => {
    for (const record of records) cache.images.set(record.id, record)
    return records
  },
  getImageAssets: async (ids: string[]) => Object.fromEntries(ids.flatMap(id => cache.images.has(id) ? [[id, cache.images.get(id)!]] : [])),
  exportImageAssetBundle: async (ids: string[]) => ids.flatMap(id => cache.images.has(id) ? [cache.images.get(id)!] : []),
}))
vi.mock('./lib/videoAssetStorage', async (importOriginal) => ({
  ...await importOriginal<typeof import('./lib/videoAssetStorage')>(),
  importVideoAssetBundle: async (records: PortableVideoAssetRecord[]) => {
    for (const record of records) cache.videos.set(record.id, record)
  },
  getVideoAssets: async (ids: string[]) => Object.fromEntries(ids.flatMap(id => {
    const record = cache.videos.get(id)
    if (!record) return []
    const bytes = Uint8Array.from(window.atob(record.dataUrl.split(',')[1]), char => char.charCodeAt(0))
    return [[id, { ...record, blob: new Blob([bytes], { type: record.mimeType }) }]]
  })),
  exportVideoAssetBundle: async (ids: string[]) => ids.flatMap(id => cache.videos.has(id) ? [cache.videos.get(id)!] : []),
}))
vi.mock('./lib/localFileHandleStorage', async (importOriginal) => ({
  ...await importOriginal<typeof import('./lib/localFileHandleStorage')>(),
  getRecentProjectDirectoryHandle: vi.fn(async () => ({ status: 'missing' })),
  setRecentProjectDirectoryHandle: vi.fn(async () => ({ status: 'stored' })),
}))

const cleanups: Array<() => Promise<void>> = []
beforeEach(() => {
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  window.localStorage.clear()
  window.history.replaceState({}, '', '/flow/new')
  cache.images.clear()
  cache.videos.clear()
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Bridges unavailable'))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map(cleanup => cleanup()))
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  window.localStorage.clear()
  window.history.replaceState({}, '', '/')
})


it.each(['normal', 'staged-edit', 'read-error', 'cancelled-load'])('loads board media on demand and preserves full-copy assets (%s)', async mode => {
  let failRead = false
  let releaseMedia: (() => void) | undefined
  pendingMedia.entered = false
  pendingMedia.gate = null
  const reads: string[] = []
  const fixture = await createMediaProjectFixture(32, 32, { onRead: path => {
    path = path.replaceAll('\\', '/')
    reads.push(path)
    if (failRead && path.includes('/images/image-1/')) throw new Error('Injected lazy read failure')
  } }, { closedDocumentAssetId: 'unused-image' })
  cleanups.push(fixture.cleanup)
  const source = Object.assign(fixture.directoryHandle, { queryPermission: vi.fn(async () => 'granted' as const), requestPermission: vi.fn(async () => 'granted' as const) })
  const target = Object.assign(await fixture.handle.getDirectoryHandle('copy', { create: true }), { queryPermission: vi.fn(async () => 'granted' as const), requestPermission: vi.fn(async () => 'granted' as const) })
  vi.stubGlobal('showDirectoryPicker', vi.fn().mockResolvedValueOnce(source).mockResolvedValueOnce(target))
  const container = document.createElement('div'); document.body.append(container)
  const root = createRoot(container)
  const click = async (label: string) => {
    const button = [...container.querySelectorAll('button')].find(item => item.getAttribute('aria-label') === label || item.textContent?.trim() === label || item.querySelector('.flow-sidebar__file-menu-title')?.textContent === label || item.querySelector('span')?.textContent === label)
    expect(button, `Missing ${label}`).toBeTruthy()
    await act(async () => button!.click())
  }
  const waitUntil = async (predicate: () => boolean | Promise<boolean>) => {
    for (let index = 0; index < 100; index++) {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
      if (await predicate()) return
    }
    throw new Error(`UI did not settle: ${container.textContent?.slice(-2200)}`)
  }
  try {
    await act(async () => root.render(<BrowserRouter><App /></BrowserRouter>))
    reads.length = 0
    await click('文件系统'); await click('选择项目目录')
    await waitUntil(() => container.querySelector<HTMLInputElement>('.flow-title-input')?.value === 'Board 0')
    // Opening the structure now precedes asynchronous visible-media hydration.
    await waitUntil(() => cache.images.has('image-0') && cache.videos.has('video-0'))
    expect([...cache.images.keys()]).toEqual(['image-0'])
    expect([...cache.videos.keys()]).toEqual(['video-0'])
    expect(reads.some(path => path.includes('/images/unused-image/'))).toBe(false)
    if (mode === 'normal') cache.images.set('image-1', { ...fixture.imageAssets[1], naturalWidth: 999 })
    if (mode === 'staged-edit') {
      cache.images.set('image-1', { ...fixture.imageAssets[1], updatedAt: '2026-10-09T01:00:00.000Z' })
      stageProjectAssets({ projectId: 'media-fixture-project', imageAssetIds: ['image-1'] })
    }
    failRead = mode === 'read-error'
    if (mode === 'cancelled-load') pendingMedia.gate = new Promise<void>(resolve => { releaseMedia = resolve })
    await click('Board 1')
    if (mode === 'cancelled-load') {
      await waitUntil(() => pendingMedia.entered)
      await click('Board 0')
      await act(async () => { releaseMedia!(); await new Promise(resolve => setTimeout(resolve, 50)) })
      expect(cache.images.has('image-1')).toBe(false)
      expect(container.querySelector<HTMLInputElement>('.flow-title-input')?.value).toBe('Board 0')
      await click('Board 1')
    }
    if (mode === 'read-error') {
      await waitUntil(() => container.textContent?.includes('素材读取失败') === true)
      expect(cache.images.has('image-1')).toBe(false)
      failRead = false
      await click('重试素材')
    }
    // A concurrent source save may preload the cache before the board's fresh
    // media read finishes. Wait for the source-authoritative version, not existence.
    await waitUntil(() => cache.images.has('image-1') && cache.videos.has('video-1')
      && (mode !== 'normal' || cache.images.get('image-1')?.naturalWidth === 100))
    expect(cache.images.has('image-2')).toBe(false)
    if (mode === 'normal') expect(cache.images.get('image-1')?.naturalWidth).toBe(100)
    if (mode === 'staged-edit') expect(cache.images.get('image-1')?.updatedAt).toBe('2026-10-09T01:00:00.000Z')
    await click('文件系统'); await click('保存项目'); await click('项目另存为')
    // A prior source-directory save can still show feedback while Save As is
    // copying. Join the target's readable files, not an unrelated success chip.
    let reopened: Awaited<ReturnType<typeof loadProjectFromDirectory>> | undefined
    await waitUntil(async () => {
      if (!container.querySelector('.flow-save-feedback--manual')) return false
      try {
        const candidate = await loadProjectFromDirectory(target)
        if (candidate.snapshot.boards.length !== 8 || candidate.imageAssets.length !== 9 || candidate.videoAssets.length !== 8) return false
        reopened = candidate
        return true
      } catch { return false }
    })
    expect(reopened).toBeDefined()
    expect(reopened!.snapshot.boards).toHaveLength(8)
    expect(reopened!.imageAssets).toHaveLength(9)
    expect(reopened!.videoAssets).toHaveLength(8)
    const sourceAgain = await loadProjectFromDirectory(source)
    expect(sourceAgain.imageAssets.find(asset => asset.id === 'image-1')?.variants.full.split(',')[1]).toBe(fixture.imageAssets[1].variants.full.split(',')[1])
    if (mode === 'staged-edit') expect(reopened!.imageAssets.find(asset => asset.id === 'image-1')?.updatedAt).toBe('2026-10-09T01:00:00.000Z')
  } finally { releaseMedia?.(); pendingMedia.gate = null; await act(async () => root.unmount()); container.remove() }
}, 15_000)
