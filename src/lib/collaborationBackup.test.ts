// @vitest-environment node
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRealE2eDirectory, type NodeFileSystemFaults } from '../test/nodeFileSystemAccess'
import type { StoredFlowProjectSnapshot, StoredNodeData } from './flowStorage'
import {
  COLLABORATION_BACKUP_DIRECTORY, assertIndependentCollaborationBackupDirectory,
  getCollaborationBackupDirectory, setCollaborationBackupDirectory,
  queryCollaborationBackupPermission, requestCollaborationBackupPermission,
  listCollaborationBackups, readCollaborationBackup, writeCollaborationBackup,
  type CollaborationBackupBundle,
} from './collaborationBackup'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => { vi.restoreAllMocks(); vi.unstubAllGlobals(); await Promise.all(cleanups.splice(0).map(cleanup => cleanup())) })
async function directory(faults?: NodeFileSystemFaults) {
  const result = await createRealE2eDirectory({ faults })
  cleanups.push(result.cleanup)
  Object.assign(result.handle, {
    isSameEntry: async (other: FileSystemDirectoryHandle) => await realpath(result.path) === await realpath((other as unknown as { path: string }).path),
    resolve: async (other: FileSystemDirectoryHandle) => {
      const child = relative(await realpath(result.path), await realpath((other as unknown as { path: string }).path))
      return child === '' ? [] : child.startsWith('..') || isAbsolute(child) ? null : child.split(sep)
    },
  })
  return result
}
const url = (mime: string, source: string | Buffer) => `data:${mime};base64,${Buffer.from(source).toString('base64')}`
function bundle(projectId = 'project'): CollaborationBackupBundle {
  const nodes = [
    { id: 'image-node', type: 'imageNode', data: { assetId: 'image' } },
    { id: 'video-node', type: 'videoNode', data: { assetId: 'video' } },
    { id: 'audio-node', type: 'audioNode', data: { assetId: 'audio' } },
    { id: 'file-node', type: 'fileNode', data: { assetId: 'file' } },
    { id: 'diagram', type: 'diagramNode', data: { document: { blocks: [{ id: 'block', type: 'image', assetId: 'image', alt: 'reference' }] } } },
    { id: 'production', type: 'audioProduction', data: { candidates: [{ id: 'candidate', assetId: 'audio' }] } },
    { id: 'generation', type: 'videoGeneration', data: { parts: [{ type: 'image', assetId: 'image' }], jobs: [{ inputSnapshot: { images: [{ assetId: 'image' }], parts: [{ type: 'image', assetId: 'image' }] } }] } },
  ].map(node => ({ ...node, position: { x: 0, y: 0 }, data: node.data as StoredNodeData }))
  const snapshot: StoredFlowProjectSnapshot = {
    id: projectId, title: '完整项目', updatedAt: '2026-11-04T01:00:00.000Z', lastFlowId: 'board',
    folders: [{ id: 'folder', name: '参考', order: 0 }], boards: [{
      summary: { id: 'board', title: '白板', updatedAt: '', pinned: false, order: 0, folderId: 'folder', nodeCount: nodes.length, edgeCount: 0, previewNodes: [] },
      document: { id: 'board', title: '白板', updatedAt: '', nodes, edges: [], viewport: { x: 10, y: 20, zoom: 1.3 } },
    }],
  }
  return { snapshot,
    imageAssets: [{ id: 'image', mimeType: 'image/png', naturalWidth: 2, naturalHeight: 3, createdAt: '', updatedAt: '', variants: { thumb: url('image/png', 'shared-image'), medium: url('image/png', 'shared-image'), full: url('image/png', 'shared-image') } }],
    videoAssets: [{ id: 'video', mimeType: 'video/mp4', naturalWidth: 4, naturalHeight: 5, duration: 6, createdAt: '', updatedAt: '', dataUrl: url('video/mp4', 'video-content'), posterSrc: url('image/png', 'shared-image') }],
    binaryAssets: [
      { id: 'audio', kind: 'audio', mimeType: 'audio/wav', fileName: '声音.wav', relativePath: 'assets/files/audio.wav', createdAt: '', updatedAt: '', dataUrl: url('audio/wav', 'audio-content') },
      { id: 'file', kind: 'file', mimeType: 'application/octet-stream', fileName: '全部字节.bin', createdAt: '', updatedAt: '', dataUrl: url('application/octet-stream', Buffer.from([0, 1, 127, 128, 254, 255])) },
    ],
  }
}
function archivePath(path: string, ...parts: string[]) { return join(path, COLLABORATION_BACKUP_DIRECTORY, ...parts) }
async function changeCheckpoint(path: string, id: string, change: (value: Record<string, unknown>) => void) {
  const checkpointPath = archivePath(path, 'checkpoints', `${id}.json`)
  const value = JSON.parse(await readFile(checkpointPath, 'utf8'))
  change(value)
  const raw = JSON.stringify(value)
  await writeFile(checkpointPath, raw)
  const indexPath = archivePath(path, 'index.json')
  const index = JSON.parse(await readFile(indexPath, 'utf8'))
  index.entries.find((entry: { id: string }) => entry.id === id).manifestSha256 = createHash('sha256').update(raw).digest('hex')
  await writeFile(indexPath, JSON.stringify(index))
}

describe('independent collaboration project backups on real directories', () => {
  it('recovers all boards, folders and every media byte after the original directory is deleted; reuses shared blobs', async () => {
    const source = await directory(), target = await directory()
    await writeFile(join(source.path, 'original-project.json'), 'original')
    let blobWrites = 0, blobReads = 0
    const measured = await directory({ onWrite: path => { if (path.endsWith('.bin')) blobWrites += 1 }, onRead: path => { if (path.endsWith('.bin')) blobReads += 1 } })
    const original = bundle()
    const first = await writeCollaborationBackup(measured.handle, original, { sourceDirectoryHandle: source.handle, label: '首次', createdAt: '2026-11-04T01:00:00Z' })
    const second = await writeCollaborationBackup(measured.handle, original, { sourceDirectoryHandle: source.handle, createdAt: '2026-11-04T02:00:00Z' })
    expect(blobWrites).toBe(4)
    expect(blobReads).toBe(8)
    expect(await readdir(archivePath(measured.path, 'blobs'))).toHaveLength(4)
    expect(first.totalAssetBytes).toBe(Buffer.byteLength('shared-imagevideo-contentaudio-content') + 6)
    await rm(source.path, { recursive: true })
    const restored = await readCollaborationBackup(measured.handle, first.id)
    expect({ snapshot: restored.snapshot, imageAssets: restored.imageAssets, videoAssets: restored.videoAssets, binaryAssets: restored.binaryAssets }).toEqual(original)
    expect((await listCollaborationBackups(measured.handle)).map(entry => entry.id)).toEqual([second.id, first.id])
    expect(await listCollaborationBackups(target.handle)).toEqual([])
  })

  it('rejects the original project and its descendants, including a distinct handle to the same entry', async () => {
    const source = await directory(), target = await directory()
    const child = await source.handle.getDirectoryHandle('nested', { create: true })
    await expect(assertIndependentCollaborationBackupDirectory(source.handle, source.handle)).rejects.toThrow('原项目目录')
    await expect(assertIndependentCollaborationBackupDirectory(child, source.handle)).rejects.toThrow('子目录')
    const alias = Object.assign(Object.create(Object.getPrototypeOf(source.handle)), source.handle) as FileSystemDirectoryHandle
    await expect(writeCollaborationBackup(alias, bundle(), { sourceDirectoryHandle: source.handle })).rejects.toThrow('原项目目录')
    await expect(assertIndependentCollaborationBackupDirectory(target.handle, source.handle)).resolves.toBeUndefined()
    expect(await readdir(source.path)).toEqual(['nested'])
  })

  it.each(['blob', 'checkpoint', 'index'] as const)('does not publish a partial backup or change the old restore point after a %s failure', async stage => {
    let fail = false
    const target = await directory({ failWrite: path => fail && (stage === 'blob' ? path.endsWith('.bin') : stage === 'checkpoint' ? path.includes(`${sep}checkpoints${sep}`) : path.endsWith(`${sep}index.json`)) })
    const original = bundle(), old = await writeCollaborationBackup(target.handle, original)
    const oldIndex = await readFile(archivePath(target.path, 'index.json'), 'utf8')
    const changed = bundle(); changed.imageAssets[0].variants.full = url('image/png', 'new-image')
    fail = true
    await expect(writeCollaborationBackup(target.handle, changed)).rejects.toThrow('Injected write failure')
    expect(await readFile(archivePath(target.path, 'index.json'), 'utf8')).toBe(oldIndex)
    expect((await listCollaborationBackups(target.handle)).map(entry => entry.id)).toEqual([old.id])
    expect((await readCollaborationBackup(target.handle, old.id)).imageAssets).toEqual(original.imageAssets)
  })

  it('does not publish anything when a first checkpoint or the first index fails', async () => {
    for (const stage of ['checkpoint', 'index']) {
      const target = await directory({ failWrite: path => stage === 'index' ? path.endsWith(`${sep}index.json`) : path.includes(`${sep}checkpoints${sep}`) })
      await expect(writeCollaborationBackup(target.handle, bundle())).rejects.toThrow()
      expect(await listCollaborationBackups(target.handle)).toEqual([])
    }
  })

  it('keeps the previous index intact when atomic close fails and permits a later retry', async () => {
    let failClose = false
    const target = await directory({ failRename: path => failClose && path.endsWith(`${sep}index.json`) })
    const first = await writeCollaborationBackup(target.handle, bundle())
    const index = await readFile(archivePath(target.path, 'index.json'), 'utf8')
    failClose = true
    await expect(writeCollaborationBackup(target.handle, bundle())).rejects.toThrow('Injected rename failure')
    expect(await readFile(archivePath(target.path, 'index.json'), 'utf8')).toBe(index)
    expect((await listCollaborationBackups(target.handle)).map(entry => entry.id)).toEqual([first.id])
    failClose = false
    await writeCollaborationBackup(target.handle, bundle())
    expect(await listCollaborationBackups(target.handle)).toHaveLength(2)
  })

  it('includes inactive boards and their distinct image content', async () => {
    const target = await directory(), value = bundle()
    const second = structuredClone(value.snapshot.boards[0])
    second.summary.id = second.document.id = 'inactive-board'
    second.document.nodes = [{ id: 'inactive-image', type: 'imageNode', position: { x: 1, y: 2 }, data: { title: '第二张', assetId: 'second-image', naturalWidth: 2, naturalHeight: 3, overlayStrokes: [] } }]
    second.document.edges = []
    value.snapshot.boards.push(second)
    value.imageAssets.push({ ...value.imageAssets[0], id: 'second-image', variants: { thumb: url('image/png', 'second-image'), medium: url('image/png', 'second-image'), full: url('image/png', 'second-image') } })
    const entry = await writeCollaborationBackup(target.handle, value)
    const read = await readCollaborationBackup(target.handle, entry.id)
    expect(entry.boardCount).toBe(2)
    expect(read.snapshot).toEqual(value.snapshot)
    expect(read.imageAssets).toEqual(value.imageAssets)
    expect(await readdir(archivePath(target.path, 'blobs'))).toHaveLength(5)
  })

  it('serializes simultaneous projects so neither published checkpoint is lost', async () => {
    const target = await directory({ writeDelayMs: 1 })
    const entries = await Promise.all(['project-a', 'project-b'].map(id => writeCollaborationBackup(target.handle, bundle(id))))
    expect(new Set((await listCollaborationBackups(target.handle)).map(entry => entry.projectId))).toEqual(new Set(['project-a', 'project-b']))
    for (const entry of entries) expect((await readCollaborationBackup(target.handle, entry.id)).snapshot.id).toBe(entry.projectId)
  })

  it('does not replace an index that changed outside the writer while assets were being saved', async () => {
    let inject = false, externalIndex = ''
    let path = ''
    const target = await directory({ onWrite: file => {
      if (!inject || !file.includes(`${sep}checkpoints${sep}`)) return
      const index = JSON.parse(readFileSync(archivePath(path, 'index.json'), 'utf8'))
      index.entries.reverse()
      externalIndex = JSON.stringify(index)
      writeFileSync(archivePath(path, 'index.json'), externalIndex)
      inject = false
    } })
    path = target.path
    const first = await writeCollaborationBackup(target.handle, bundle())
    await writeCollaborationBackup(target.handle, bundle())
    inject = true
    await expect(writeCollaborationBackup(target.handle, bundle())).rejects.toThrow('另一窗口更新')
    expect(await readFile(archivePath(target.path, 'index.json'), 'utf8')).toBe(externalIndex)
    expect(await listCollaborationBackups(target.handle)).toHaveLength(2)
    expect((await readCollaborationBackup(target.handle, first.id)).snapshot).toEqual(bundle().snapshot)
  })

  it('keeps the detached snapshot stable while asynchronous files are written', async () => {
    const target = await directory({ writeDelayMs: 1 }), original = bundle()
    const expected = structuredClone(original)
    const pending = writeCollaborationBackup(target.handle, original)
    original.snapshot.title = 'later edit'; original.imageAssets[0].variants.full = url('image/png', 'later media')
    const entry = await pending
    const result = await readCollaborationBackup(target.handle, entry.id)
    expect(result.snapshot).toEqual(expected.snapshot)
    expect(result.imageAssets).toEqual(expected.imageAssets)
  })

  it('refuses missing referenced media, duplicate IDs, incomplete full images and external-only legacy references', async () => {
    for (const mutate of [
      (value: CollaborationBackupBundle) => { value.imageAssets = [] },
      (value: CollaborationBackupBundle) => { value.binaryAssets = value.binaryAssets.filter(asset => asset.kind !== 'audio') },
      (value: CollaborationBackupBundle) => { value.imageAssets.push(value.imageAssets[0]) },
      (value: CollaborationBackupBundle) => { value.imageAssets[0].variants.full = '' },
      (value: CollaborationBackupBundle) => { value.snapshot.boards[0].document.nodes[0].data = { title: 'external', imageSrc: 'https://example.com/image.png', naturalWidth: 2, naturalHeight: 3, overlayStrokes: [] } },
    ]) {
      const target = await directory(), value = bundle(); mutate(value)
      await expect(writeCollaborationBackup(target.handle, value)).rejects.toThrow()
      expect(await listCollaborationBackups(target.handle)).toEqual([])
    }
  })

  it('includes standalone embedded media and permits a valid empty project', async () => {
    const target = await directory(), value = bundle()
    value.snapshot.boards[0].document.nodes[0].data = { title: 'inline', imageSrc: url('image/png', 'inline-image'), naturalWidth: 2, naturalHeight: 2, overlayStrokes: [] }
    const entry = await writeCollaborationBackup(target.handle, value)
    expect((await readCollaborationBackup(target.handle, entry.id)).snapshot).toEqual(value.snapshot)
    value.snapshot.boards = []; delete value.snapshot.lastFlowId
    value.imageAssets = []; value.videoAssets = []; value.binaryAssets = []
    const empty = await writeCollaborationBackup(target.handle, value)
    expect((await readCollaborationBackup(target.handle, empty.id)).snapshot).toEqual(value.snapshot)
  })

  it('refuses unknown archive formats and preserves their existing contents', async () => {
    const target = await directory()
    await mkdir(archivePath(target.path))
    await writeFile(archivePath(target.path, 'unrelated.txt'), 'keep')
    await expect(writeCollaborationBackup(target.handle, bundle())).rejects.toThrow('不是可识别')
    expect(await readdir(archivePath(target.path))).toEqual(['unrelated.txt'])
    await rm(archivePath(target.path, 'unrelated.txt'))
    await writeFile(archivePath(target.path, 'archive.json'), JSON.stringify({ format: 'future-or-other-application', version: 99, archiveId: '00000000-0000-4000-8000-000000000000' }))
    await expect(writeCollaborationBackup(target.handle, bundle())).rejects.toThrow('格式不兼容')
    expect(await readdir(archivePath(target.path))).toEqual(['archive.json'])
  })

  it('does not overwrite a restore point when generated checkpoint IDs collide', async () => {
    const target = await directory()
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('00000000-0000-4000-8000-000000000000')
    const first = await writeCollaborationBackup(target.handle, bundle())
    const checkpoint = await readFile(archivePath(target.path, 'checkpoints', `${first.id}.json`), 'utf8')
    await expect(writeCollaborationBackup(target.handle, bundle())).rejects.toThrow('ID 冲突')
    expect(await readFile(archivePath(target.path, 'checkpoints', `${first.id}.json`), 'utf8')).toBe(checkpoint)
    expect(await listCollaborationBackups(target.handle)).toHaveLength(1)
  })

  it('rejects damaged checkpoint manifests and detects same-length blob corruption without overwriting evidence', async () => {
    const target = await directory(), value = bundle(), first = await writeCollaborationBackup(target.handle, value)
    const blobs = await readdir(archivePath(target.path, 'blobs'))
    const imageHash = createHash('sha256').update('shared-image').digest('hex')
    const damaged = Buffer.from('shared-image'); damaged[0] ^= 0xff
    await writeFile(archivePath(target.path, 'blobs', `${imageHash}.bin`), damaged)
    await expect(readCollaborationBackup(target.handle, first.id)).rejects.toThrow('资产内容损坏')
    await expect(writeCollaborationBackup(target.handle, value)).rejects.toThrow('资产内容损坏')
    expect(await readFile(archivePath(target.path, 'blobs', `${imageHash}.bin`))).toEqual(damaged)
    expect(await readdir(archivePath(target.path, 'blobs'))).toEqual(blobs)
    await writeFile(archivePath(target.path, 'checkpoints', `${first.id}.json`), '{broken')
    await expect(readCollaborationBackup(target.handle, first.id)).rejects.toThrow('清单损坏')
  })

  it('rejects malicious IDs and archive paths even when a tampered manifest has a matching checksum', async () => {
    const target = await directory(), first = await writeCollaborationBackup(target.handle, bundle())
    await expect(readCollaborationBackup(target.handle, '../outside')).rejects.toThrow('路径无效')
    await changeCheckpoint(target.path, first.id, value => {
      const assets = value.imageAssets as Array<{ variants: { full: { sha256: string } } }>
      assets[0].variants.full.sha256 = '../../outside'
    })
    await expect(readCollaborationBackup(target.handle, first.id)).rejects.toThrow('资产引用或路径无效')
    const another = await directory(), second = await writeCollaborationBackup(another.handle, bundle())
    await changeCheckpoint(another.path, second.id, value => { (value.binaryAssets as Array<{ relativePath: string }>)[0].relativePath = '../outside.wav' })
    await expect(readCollaborationBackup(another.handle, second.id)).rejects.toThrow('媒体路径无效')
  })

  it('retains the latest 20 manifests per project and never removes shared media blobs', async () => {
    let blobRemovals = 0
    const target = await directory({ onRemove: path => { if (path.endsWith('.bin')) blobRemovals += 1 } })
    const other = await writeCollaborationBackup(target.handle, bundle('other'))
    const ids: string[] = []
    for (let i = 0; i < 22; i++) ids.push((await writeCollaborationBackup(target.handle, bundle(), { createdAt: new Date(Date.UTC(2026, 10, 4, 0, i)).toISOString() })).id)
    const entries = await listCollaborationBackups(target.handle)
    expect(entries.filter(entry => entry.projectId === 'project')).toHaveLength(20)
    expect(entries.some(entry => entry.id === other.id)).toBe(true)
    expect(entries.some(entry => entry.id === ids[0] || entry.id === ids[1])).toBe(false)
    expect(await readdir(archivePath(target.path, 'checkpoints'))).toHaveLength(21)
    expect(await readdir(archivePath(target.path, 'blobs'))).toHaveLength(4)
    expect(blobRemovals).toBe(0)
  })
})

it('permission queries never request access automatically; explicit request is separate', async () => {
  const target = await directory()
  const queryPermission = vi.fn().mockResolvedValue('prompt'), requestPermission = vi.fn().mockResolvedValue('granted')
  Object.assign(target.handle, { queryPermission, requestPermission })
  expect(await queryCollaborationBackupPermission(target.handle)).toBe('prompt')
  expect(requestPermission).not.toHaveBeenCalled()
  await expect(writeCollaborationBackup(target.handle, bundle())).rejects.toThrow('需要授权')
  expect(requestPermission).not.toHaveBeenCalled()
  expect(await requestCollaborationBackupPermission(target.handle)).toBe('granted')
  expect(requestPermission).toHaveBeenCalledOnce()
  queryPermission.mockResolvedValue('granted')
  expect(await requestCollaborationBackupPermission(target.handle)).toBe('granted')
  expect(requestPermission).toHaveBeenCalledOnce()
})

it('uses its own IndexedDB store and returns a binding without requesting permission', async () => {
  const target = await directory(), records = new Map<string, unknown>(), opened: string[] = []
  const permission = vi.fn().mockResolvedValue('granted')
  Object.assign(target.handle, { requestPermission: permission })
  let storeCreated = false
  const db = {
    objectStoreNames: { contains: () => storeCreated }, createObjectStore: () => { storeCreated = true }, close: vi.fn(),
    transaction: () => {
      const transaction: { oncomplete?: () => void; objectStore: () => unknown } = { objectStore: () => ({
        get: (key: string) => {
          const request: { result?: unknown; onsuccess?: () => void } = {}
          queueMicrotask(() => { request.result = records.get(key); request.onsuccess?.(); queueMicrotask(() => transaction.oncomplete?.()) })
          return request
        },
        put: (value: unknown, key: string) => { records.set(key, value); queueMicrotask(() => transaction.oncomplete?.()) },
      }) }
      return transaction
    },
  }
  vi.stubGlobal('indexedDB', { open: (name: string) => {
    opened.push(name)
    const request: { result: unknown; onupgradeneeded?: () => void; onsuccess?: () => void } = { result: db }
    queueMicrotask(() => { request.onupgradeneeded?.(); request.onsuccess?.() })
    return request
  } })
  await setCollaborationBackupDirectory('project', target.handle)
  expect(await getCollaborationBackupDirectory('project')).toBe(target.handle)
  expect(await getCollaborationBackupDirectory('other')).toBeNull()
  expect(new Set(opened)).toEqual(new Set(['refspace-collaboration-backup-bindings']))
  expect(permission).not.toHaveBeenCalled()
  expect(db.close).toHaveBeenCalledTimes(3)
})
