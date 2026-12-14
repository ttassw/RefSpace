import { expect, it } from 'vitest'
import { loadProjectAssetsById, loadProjectFromDirectory } from './projectDirectoryStorage'
import { createMediaProjectFixture } from '../test/mediaProjectFixture'
import { BrowserDesktopHost } from '../platform'
import { loadProjectFromHostRoot } from './hostProjectStorage'
import { WHITEBOARD_ASSET_INDEX_FILENAME, WHITEBOARD_IMAGE_ASSET_BUNDLE_FILENAME, WHITEBOARD_VIDEO_ASSET_BUNDLE_FILENAME } from './projectManifestStorage'

it('opens only active-board media while preserving the complete board snapshot', async () => {
  const reads: string[] = []
  const fixture = await createMediaProjectFixture(32, 32, { onRead: path => reads.push(path.replaceAll('\\', '/')) })
  try {
    reads.length = 0
    const loaded = await loadProjectFromDirectory(fixture.directoryHandle, { assetScope: 'active-board' } as Parameters<typeof loadProjectFromDirectory>[1])
    expect(loaded.snapshot.boards).toHaveLength(8)
    expect(loaded.imageAssets.map(asset => asset.id)).toEqual(['image-0'])
    expect(loaded.videoAssets.map(asset => asset.id)).toEqual(['video-0'])
    expect(reads.filter(path => /assets\/(images|videos)\//.test(path))).toHaveLength(5)
    const full = await loadProjectFromDirectory(fixture.directoryHandle)
    expect(full.imageAssets).toHaveLength(9)
    expect(full.videoAssets).toHaveLength(8)
  } finally { await fixture.cleanup() }
})

it('loads explicitly selected media, including diagram references, without reading unrelated files', async () => {
  const reads: string[] = []
  const fixture = await createMediaProjectFixture(32, 32, { onRead: path => reads.push(path.replaceAll('\\', '/')) })
  try {
    reads.length = 0
    const selected = await loadProjectAssetsById(fixture.directoryHandle, { imageAssetIds: ['image-1'], videoAssetIds: ['video-1'] })
    expect(selected.imageAssets.map(asset => asset.id)).toEqual(['image-1'])
    expect(selected.videoAssets.map(asset => asset.id)).toEqual(['video-1'])
    expect(reads.filter(path => /assets\/(images|videos)\//.test(path))).toHaveLength(5)
    const preferred = await loadProjectFromDirectory(fixture.directoryHandle, { assetScope: 'active-board', preferredFlowId: 'board-2' })
    expect(preferred.imageAssets.map(asset => asset.id)).toEqual(['image-2'])
    expect(preferred.videoAssets.map(asset => asset.id)).toEqual(['video-2'])
  } finally { await fixture.cleanup() }
})

it('opens the complete project structure without eager media reads when display loading owns demand', async () => {
  const reads: string[] = []
  const fixture = await createMediaProjectFixture(32, 32, { onRead: path => reads.push(path.replaceAll('\\', '/')) })
  try {
    reads.length = 0
    const loaded = await loadProjectFromDirectory(fixture.directoryHandle, { assetScope: 'none' } as Parameters<typeof loadProjectFromDirectory>[1])
    expect(loaded.snapshot.boards).toHaveLength(8)
    expect(loaded.imageAssets).toEqual([])
    expect(loaded.videoAssets).toEqual([])
    expect(reads.filter(path => /assets\/(images|videos)\//.test(path))).toEqual([])
    const full = await loadProjectFromDirectory(fixture.directoryHandle)
    expect(full.imageAssets).toHaveLength(9)
    expect(full.imageAssets.every(asset => ['thumb', 'medium', 'full'].every(variant => !!asset.variants[variant as keyof typeof asset.variants]))).toBe(true)
  } finally { await fixture.cleanup() }
})

it('also defers legacy media bundles when no display assets are requested', async () => {
  const reads: string[] = []
  const fixture = await createMediaProjectFixture(32, 32, { onRead: path => reads.push(path) })
  try {
    const assets = await fixture.directoryHandle.getDirectoryHandle('assets')
    await assets.removeEntry(WHITEBOARD_ASSET_INDEX_FILENAME)
    for (const [name, bundle] of [[WHITEBOARD_IMAGE_ASSET_BUNDLE_FILENAME, fixture.imageAssets], [WHITEBOARD_VIDEO_ASSET_BUNDLE_FILENAME, fixture.videoAssets]] as const) {
      const writable = await (await assets.getFileHandle(name, { create: true })).createWritable()
      await writable.write(JSON.stringify(bundle)); await writable.close()
    }
    reads.length = 0
    const loaded = await loadProjectFromDirectory(fixture.directoryHandle, { assetScope: 'none' })
    expect(loaded.imageAssets).toEqual([])
    expect(loaded.videoAssets).toEqual([])
    expect(reads.some(path => path.endsWith(WHITEBOARD_IMAGE_ASSET_BUNDLE_FILENAME) || path.endsWith(WHITEBOARD_VIDEO_ASSET_BUNDLE_FILENAME))).toBe(false)
  } finally { await fixture.cleanup() }
})

it('supports deferred media through the native host contract without losing full-read originals', async () => {
  const fixture = await createMediaProjectFixture(32, 32)
  const reads: string[] = []
  // Real temporary files behind the FileHost contract; this is not a native runtime test.
  const host = new BrowserDesktopHost()
  const getFile = async (path: string) => {
    reads.push(path)
    const parts = path.split('/')
    let directory = fixture.directoryHandle
    for (const part of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(part)
    return (await directory.getFileHandle(parts.at(-1)!)).getFile()
  }
  host.readTextFile = async (_root, path) => {
    try { return { status: 'success', contents: await (await getFile(path)).text() } }
    catch { return { status: 'failed', error: { code: 'not-found', message: 'Not found' } } }
  }
  host.readBinaryFile = async (_root, path) => {
    try { return { status: 'success', contents: new Uint8Array(await (await getFile(path)).arrayBuffer()) } }
    catch { return { status: 'failed', error: { code: 'not-found', message: 'Not found' } } }
  }
  try {
    const options = { host, projectRoot: 'test', directoryName: fixture.directoryHandle.name, manifestPath: 'Media fixture.flowboard-project' }
    const loaded = await loadProjectFromHostRoot({ ...options, assetScope: 'none' })
    expect(loaded.snapshot.boards).toHaveLength(8)
    expect(loaded.imageAssets).toEqual([])
    expect(loaded.videoAssets).toEqual([])
    expect(reads.filter(path => /assets\/(images|videos)\//.test(path))).toEqual([])
    const full = await loadProjectFromHostRoot({ ...options, assetScope: 'all' })
    expect(full.imageAssets).toHaveLength(9)
    expect(full.videoAssets).toHaveLength(8)
    expect(full.imageAssets.every(asset => !!asset.variants.full)).toBe(true)
  } finally { await fixture.cleanup() }
})
