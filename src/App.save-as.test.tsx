import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { createProjectInParentDirectory } from './lib/browserProjectDirectorySafety'
import { getDefaultFlowDocument } from './lib/flowStorage'
import { loadProjectFromDirectory, writeProjectAssets } from './lib/projectDirectoryStorage'
import type { StoredImageAssetRecord } from './lib/imageAssetStorage'
import type { PortableVideoAssetRecord } from './lib/videoAssetStorage'
import { createRealE2eDirectory } from './test/nodeFileSystemAccess'

// jsdom has no IndexedDB. Only the asset cache is replaced; directory loading,
// copying, transactions and readback use the production code and real temp files.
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

const timestamp = '2026-10-08T00:00:00.000Z'
const dataUrl = (mime: string, value: string) => `data:${mime};base64,${window.btoa(value)}`
const cleanups: Array<() => Promise<void>> = []
beforeEach(() => {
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
  window.localStorage.clear()
  window.history.replaceState({}, '', '/')
})

it.each(['unchanged', 'edited', 'unreadable-source'])('preserves full-copy assets and stops before writing if source files cannot be read (%s)', async (mode) => {
  const edited = mode === 'edited'
  let blockSourceRead = false
  let sourceReadRejected = false
  const temp = await createRealE2eDirectory({ faults: { onRead: (path) => {
    if (blockSourceRead && path.includes('missing-video-asset')) {
      sourceReadRejected = true
      throw new Error('Injected source file read failure')
    }
  } } })
  cleanups.push(temp.cleanup)
  const created = await createProjectInParentDirectory({
    parentDirectoryHandle: temp.handle,
    projectName: 'source',
    projectId: 'copy-source-project',
    initialDocument: { ...getDefaultFlowDocument('copy-board'), title: 'Source board', nodes: [{
      id: 'missing-video', type: 'videoNode', position: { x: 20, y: 30 },
      data: { title: 'Missing video', assetId: 'missing-video-asset', posterSrc: '', naturalWidth: 100, naturalHeight: 100, duration: 1 },
    }], edges: [] },
  })
  if (created.status !== 'success') throw new Error(created.status)
  const source = Object.assign(created.directoryHandle, {
    queryPermission: vi.fn(async () => 'granted' as const),
    requestPermission: vi.fn(async () => 'granted' as const),
  })
  const image: StoredImageAssetRecord = {
    id: 'unused-image', schemaVersion: 7, mimeType: 'image/png', naturalWidth: 100, naturalHeight: 100,
    createdAt: timestamp, updatedAt: timestamp,
    variants: { thumb: dataUrl('image/png', 'thumbnail'), medium: dataUrl('image/png', 'medium'), full: dataUrl('image/png', 'original') },
  }
  const video: PortableVideoAssetRecord = {
    id: 'unused-video', mimeType: 'video/mp4', naturalWidth: 100, naturalHeight: 100, duration: 1,
    createdAt: timestamp, updatedAt: timestamp, posterSrc: '', dataUrl: dataUrl('video/mp4', 'video-bytes'),
  }
  const placeholder = {
    id: 'missing-video-asset', kind: 'file' as const, mimeType: 'text/plain', fileName: 'missing-video.txt',
    createdAt: timestamp, updatedAt: timestamp, relativePath: 'assets/files/missing-video-asset.txt',
    dataUrl: dataUrl('text/plain', 'Intentional missing-video placeholder'),
  }
  await writeProjectAssets({ directoryHandle: source, imageAssets: [image], videoAssets: [video], binaryAssets: [placeholder] })
  const sourceBefore = await loadProjectFromDirectory(source)
  const target = Object.assign(await temp.handle.getDirectoryHandle('copy', { create: true }), {
    queryPermission: vi.fn(async () => 'granted' as const),
    requestPermission: vi.fn(async () => 'granted' as const),
  })
  const picker = vi.fn().mockResolvedValueOnce(source).mockResolvedValueOnce(target)
  vi.stubGlobal('showDirectoryPicker', picker)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const click = async (label: string) => {
    const button = [...container.querySelectorAll('button')].find(item => item.getAttribute('aria-label') === label || item.textContent?.trim() === label || item.querySelector('span')?.textContent === label)
    expect(button, `Missing button: ${label}`).toBeTruthy()
    expect(button!.disabled, `Disabled button: ${label}`).toBe(false)
    await act(async () => button!.click())
  }
  const clickItem = async (title: string) => {
    const button = [...container.querySelectorAll('button')].find(item => item.querySelector('.flow-sidebar__file-menu-title')?.textContent === title)
    expect(button, `Missing menu item: ${title}`).toBeTruthy()
    expect(button!.disabled).toBe(false)
    await act(async () => button!.click())
  }
  const waitUntil = async (predicate: () => boolean) => {
    for (let i = 0; i < 150; i++) {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
      if (predicate()) return
    }
    throw new Error(`UI did not settle: ${container.textContent?.slice(0, 1800)}`)
  }
  try {
    await act(async () => root.render(<BrowserRouter><App /></BrowserRouter>))
    await click('文件系统')
    await clickItem('选择项目目录')
    await waitUntil(() => container.querySelector<HTMLInputElement>('.flow-title-input')?.value === 'Source board')
    if (mode === 'unchanged') {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 150)) })
      const serialize = vi.spyOn(JSON, 'stringify')
      for (let i = 0; i < 3; i++) {
        await click('画布背景颜色')
        expect(container.querySelector('[aria-label="画布背景颜色"]')?.getAttribute('aria-expanded')).toBe('true')
        await click('关闭画布背景色板')
      }
      // Opening a palette changes editor UI state but must not stringify nodes/edges.
      const boardSignatures = serialize.mock.calls.filter(([value]) => value && typeof value === 'object'
        && value.id === 'copy-board' && Array.isArray(value.nodes) && Array.isArray(value.edges))
      expect(boardSignatures).toHaveLength(0)
      serialize.mockRestore()
    }
    if (edited) {
      await act(() => {
        const input = container.querySelector<HTMLInputElement>('.flow-title-input')!
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Edited board')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 150)) })
    }
    blockSourceRead = mode === 'unreadable-source'
    await click('文件系统')
    await click('保存项目')
    await clickItem('项目另存为')
    if (mode === 'unreadable-source') {
      await waitUntil(() => sourceReadRejected)
      const entries = []
      for await (const entry of (target as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) entries.push(entry)
      expect(entries).toEqual([])
      expect(container.querySelector('.flow-save-feedback--manual')).toBeNull()
      expect(container.querySelector<HTMLInputElement>('.flow-title-input')?.value).toBe('Source board')
      blockSourceRead = false
      expect((await loadProjectFromDirectory(source)).snapshot.id).toBe(sourceBefore.snapshot.id)
      return
    }
    await waitUntil(() => container.querySelector('.flow-save-feedback--manual') !== null)
    const copied = await loadProjectFromDirectory(target)
    expect(copied.snapshot.id).toBe(sourceBefore.snapshot.id)
    expect(copied.snapshot.boards[0].document.title).toBe(edited ? 'Edited board' : 'Source board')
    expect(copied.imageAssets).toEqual(sourceBefore.imageAssets)
    expect(copied.videoAssets).toEqual(sourceBefore.videoAssets)
    expect(copied.binaryAssets).toEqual(sourceBefore.binaryAssets)
    expect(copied.snapshot.boards[0].document.nodes[0].data).toMatchObject({ assetId: placeholder.id })
    const sourceAfter = await loadProjectFromDirectory(source)
    expect(sourceAfter.imageAssets).toEqual(sourceBefore.imageAssets)
    expect(sourceAfter.videoAssets).toEqual(sourceBefore.videoAssets)
    expect(sourceAfter.binaryAssets).toEqual(sourceBefore.binaryAssets)
    expect(sourceAfter.snapshot.boards[0].document.title).toBe('Source board')
    expect(picker).toHaveBeenCalledTimes(2)
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
}, 15_000)
