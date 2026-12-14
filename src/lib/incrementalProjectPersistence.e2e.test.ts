import { rm, stat, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Node } from 'reactflow'
import { createProjectInParentDirectory } from './browserProjectDirectorySafety'
import { loadProjectFromDirectory, writeProjectAssets } from './projectDirectoryStorage'
import {
  WHITEBOARD_ASSET_INDEX_FILENAME,
  WHITEBOARD_ASSETS_DIRECTORY,
} from './projectManifestStorage'
import { saveCurrentProject } from './projectPersistenceService'
import type {
  StoredFlowDocument,
  StoredFlowProjectSnapshot,
  StoredFlowSummary,
  StoredImageNodeData,
  StoredNodeData,
  StoredVideoNodeData,
} from './flowStorage'
import type { StoredImageAssetRecord } from './imageAssetStorage'
import type { PortableVideoAssetRecord } from './videoAssetStorage'
import { createRealE2eDirectory, type NodeFileSystemFaults } from '../test/nodeFileSystemAccess'
import { createWebRuntimeKernel } from '../runtime/webRuntimeKernel'
import { reconcileSavedProjectWithRuntime } from './saveRuntimeReconciliation'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => Promise.all(cleanups.splice(0).map((cleanup) => cleanup())))

function textNode(id: string, label: string): Node<StoredNodeData> {
  return {
    id,
    type: 'editableText',
    position: { x: 40, y: 60 },
    data: { title: label, contentHtml: `<div>${label}</div>`, promptBlocks: [], tone: 'mist' },
  }
}

function imageNode(id: string, assetId: string): Node<StoredImageNodeData> {
  return {
    id,
    type: 'imageNode',
    position: { x: 100, y: 120 },
    data: {
      title: id,
      assetId,
      naturalWidth: 16,
      naturalHeight: 16,
      overlayStrokes: [],
    },
  }
}

function videoNode(id: string, assetId: string): Node<StoredVideoNodeData> {
  return {
    id,
    type: 'videoNode',
    position: { x: 180, y: 160 },
    data: {
      title: id,
      assetId,
      posterSrc: '',
      naturalWidth: 1920,
      naturalHeight: 1080,
      duration: 60,
    },
  }
}

function document(id: string, nodes: Node<StoredNodeData>[] = []): StoredFlowDocument {
  return {
    schemaVersion: 1,
    revision: 0,
    id,
    title: `Board ${id}`,
    updatedAt: '2026-07-12T00:00:00.000Z',
    canvasColor: 'mist',
    nodes,
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
  }
}

function summary(item: StoredFlowDocument, order: number): StoredFlowSummary {
  return {
    id: item.id,
    title: item.title,
    updatedAt: item.updatedAt,
    pinned: false,
    order,
    canvasColor: item.canvasColor,
    nodeCount: item.nodes.length,
    edgeCount: item.edges.length,
    previewNodes: [],
  }
}

function dataUrl(mimeType: string, size: number, byte: number) {
  return `data:${mimeType};base64,${Buffer.alloc(size, byte).toString('base64')}`
}

function imageAsset(id: string, byte: number): StoredImageAssetRecord {
  return {
    id,
    schemaVersion: 1,
    mimeType: 'image/png',
    naturalWidth: 16,
    naturalHeight: 16,
    createdAt: '2026-07-12T00:00:00.000Z',
    updatedAt: '2026-07-12T00:00:00.000Z',
    variants: {
      thumb: dataUrl('image/png', 32, byte),
      medium: dataUrl('image/png', 64, byte),
      full: dataUrl('image/png', 128, byte),
    },
  }
}

function videoAsset(id: string, size = 8 * 1024 * 1024): PortableVideoAssetRecord {
  return {
    id,
    mimeType: 'video/mp4',
    naturalWidth: 1920,
    naturalHeight: 1080,
    duration: 60,
    createdAt: '2026-07-12T00:00:00.000Z',
    updatedAt: '2026-07-12T00:00:00.000Z',
    posterSrc: '',
    dataUrl: dataUrl('video/mp4', size, 7),
  }
}

type AssetIndex = {
  images: Array<{ id: string; variants: Record<string, string> }>
  videos: Array<{ id: string; dataPath: string; posterPath?: string }>
}

async function createThreeBoardProject(faults: NodeFileSystemFaults = {}) {
  const temp = await createRealE2eDirectory({ faults })
  cleanups.push(temp.cleanup)
  const boardA = document('board-a', [textNode('text-a', 'A'), videoNode('video-node', 'video-existing')])
  const boardB = document('board-b', [imageNode('image-b', 'image-existing-a')])
  const boardC = document('board-c', [
    imageNode('image-c1', 'image-existing-b'),
    imageNode('image-c2', 'image-existing-b'),
  ])
  const created = await createProjectInParentDirectory({
    parentDirectoryHandle: temp.handle,
    projectName: 'Incremental Project',
    projectId: 'incremental-project',
    initialDocument: boardA,
  })
  if (created.status !== 'success') throw new Error(`create failed: ${created.status}`)

  const base = await saveCurrentProject({
    directoryHandle: created.directoryHandle,
    projectId: 'incremental-project',
    projectTitle: 'Incremental Project',
    activeBoardId: boardA.id,
    activeDocument: boardA,
    allDocuments: [boardA, boardB, boardC],
    folders: [],
    boardSummaries: [boardA, boardB, boardC].map(summary),
    imageAssets: [imageAsset('image-existing-a', 1), imageAsset('image-existing-b', 2)],
    videoAssets: [videoAsset('video-existing')],
    dirtyBoardIds: [boardA.id, boardB.id, boardC.id],
    saveKind: 'full-copy',
    revision: 1,
    expectedPreviousRevision: 0,
  })
  if (base.status !== 'success') throw new Error(`base save failed: ${base.stage}`)

  return {
    temp,
    directoryHandle: created.directoryHandle,
    projectPath: join(temp.path, 'Incremental Project'),
    documents: base.documents,
    manifest: base.manifest,
  }
}

describe('incremental project persistence E2E', () => {
  it('skips an identical immutable asset and rejects a conflicting reuse of its asset id', async () => {
    const target = await createRealE2eDirectory()
    cleanups.push(target.cleanup)
    const asset = imageAsset('image-immutable', 5)
    const first = await writeProjectAssets({
      directoryHandle: target.handle,
      imageAssets: [asset],
      videoAssets: [],
      mode: 'merge',
    })
    expect(first).toMatchObject({ writtenAssetCount: 1, skippedExistingAssetCount: 0 })

    const indexPath = join(target.path, WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_ASSET_INDEX_FILENAME)
    const index = JSON.parse(await (await target.handle
      .getDirectoryHandle(WHITEBOARD_ASSETS_DIRECTORY))
      .getFileHandle(WHITEBOARD_ASSET_INDEX_FILENAME)
      .then((handle) => handle.getFile())
      .then((file) => file.text())) as AssetIndex
    const assetPaths = Object.values(index.images[0].variants).map((path) => join(target.path, path))
    const fixedTime = new Date('2026-07-12T01:00:00.000Z')
    await Promise.all([indexPath, ...assetPaths].map((path) => utimes(path, fixedTime, fixedTime)))

    const identical = await writeProjectAssets({
      directoryHandle: target.handle,
      imageAssets: [asset],
      videoAssets: [],
      mode: 'merge',
    })
    expect(identical).toMatchObject({ writtenAssetCount: 0, skippedExistingAssetCount: 1, bytesWritten: 0 })
    for (const path of [indexPath, ...assetPaths]) {
      expect((await stat(path)).mtimeMs).toBe(fixedTime.getTime())
    }

    await expect(writeProjectAssets({
      directoryHandle: target.handle,
      imageAssets: [{ ...asset, updatedAt: '2026-07-12T02:00:00.000Z' }],
      videoAssets: [],
      mode: 'merge',
    })).rejects.toThrow('Image asset id collision')
    for (const path of [indexPath, ...assetPaths]) {
      expect((await stat(path)).mtimeMs).toBe(fixedTime.getTime())
    }
  })

  it('writes one dirty board and one staged image without touching old boards or a large video', async () => {
    const reads: string[] = []
    const writes: string[] = []
    const project = await createThreeBoardProject({
      onRead: (path) => reads.push(path),
      onWrite: (path) => writes.push(path),
    })
    const indexPath = join(project.projectPath, WHITEBOARD_ASSETS_DIRECTORY, WHITEBOARD_ASSET_INDEX_FILENAME)
    const assetIndex = JSON.parse(await (await project.directoryHandle
      .getDirectoryHandle(WHITEBOARD_ASSETS_DIRECTORY))
      .getFileHandle(WHITEBOARD_ASSET_INDEX_FILENAME)
      .then((handle) => handle.getFile())
      .then((file) => file.text())) as AssetIndex
    const boardBPath = join(project.projectPath, project.manifest.boards.find((board) => board.id === 'board-b')!.path)
    const boardCPath = join(project.projectPath, project.manifest.boards.find((board) => board.id === 'board-c')!.path)
    const oldAssetPaths = [
      ...assetIndex.images.flatMap((asset) => Object.values(asset.variants)),
      ...assetIndex.videos.flatMap((asset) => [asset.dataPath, asset.posterPath].filter(Boolean) as string[]),
    ].map((path) => join(project.projectPath, path))
    const protectedPaths = [boardBPath, boardCPath, ...oldAssetPaths]
    const fixedTime = new Date('2026-07-12T01:00:00.000Z')
    await Promise.all(protectedPaths.map((path) => utimes(path, fixedTime, fixedTime)))
    const protectedMtimes = new Map(
      await Promise.all(protectedPaths.map(async (path) => [path, (await stat(path)).mtimeMs] as const)),
    )
    reads.length = 0
    writes.length = 0

    const boardA = project.documents.find((item) => item.id === 'board-a')!
    const updatedBoardA = {
      ...boardA,
      updatedAt: '2026-07-12T02:00:00.000Z',
      nodes: boardA.nodes.map((node) => node.id === 'text-a'
        ? { ...node, data: { ...node.data, contentHtml: '<div>A changed</div>' } }
        : node),
    }
    const result = await saveCurrentProject({
      directoryHandle: project.directoryHandle,
      projectId: 'incremental-project',
      projectTitle: 'Incremental Project',
      activeBoardId: updatedBoardA.id,
      activeDocument: updatedBoardA,
      allDocuments: project.documents.map((item) => item.id === updatedBoardA.id ? updatedBoardA : item),
      folders: [],
      boardSummaries: project.documents.map(summary),
      imageAssets: [imageAsset('image-new', 3)],
      videoAssets: [],
      dirtyBoardIds: ['board-a'],
      saveKind: 'incremental',
      revision: 2,
      expectedPreviousRevision: 1,
    })

    expect(result.status).toBe('success')
    if (result.status !== 'success') return
    expect(result.savedBoardIds).toEqual(['board-a'])
    expect(result.performance).toMatchObject({
      dirtyBoardCount: 1,
      writtenBoardCount: 1,
      stagedAssetCount: 1,
      writtenAssetCount: 1,
    })
    for (const [path, mtime] of protectedMtimes) {
      expect((await stat(path)).mtimeMs).toBe(mtime)
    }
    const oldVideoPath = join(project.projectPath, assetIndex.videos[0].dataPath)
    expect(reads).not.toContain(oldVideoPath)
    expect(writes).not.toContain(oldVideoPath)
    const targetBoardWrites = writes.filter((path) => path.startsWith(join(project.projectPath, 'boards')))
    expect(targetBoardWrites).toHaveLength(1)
    expect(writes.findIndex((path) => path.includes('image-new'))).toBeLessThan(
      writes.findIndex((path) => path === targetBoardWrites[0]),
    )
    expect(writes.findIndex((path) => path === targetBoardWrites[0])).toBeLessThan(
      writes.findIndex((path) => path.endsWith('.flowboard-project')),
    )
    expect(writes).toContain(indexPath)

    const reopened = await loadProjectFromDirectory(project.directoryHandle)
    expect(reopened.snapshot.boards.map((board) => board.document.revision).sort()).toEqual([1, 1, 2])

    reads.length = 0
    writes.length = 0
    const second = await saveCurrentProject({
      directoryHandle: project.directoryHandle,
      projectId: 'incremental-project',
      projectTitle: 'Incremental Project',
      activeBoardId: updatedBoardA.id,
      activeDocument: reopened.snapshot.boards.find((board) => board.document.id === updatedBoardA.id)!.document,
      allDocuments: reopened.snapshot.boards.map((board) => board.document),
      folders: [],
      boardSummaries: reopened.snapshot.boards.map((board) => board.summary),
      imageAssets: [],
      videoAssets: [],
      dirtyBoardIds: [],
      saveKind: 'incremental',
      revision: 3,
      expectedPreviousRevision: 2,
    })
    expect(second).toMatchObject({ status: 'success', savedBoardIds: [] })
    expect(writes.filter((path) => path.includes('/boards/'))).toEqual([])
    expect(writes.filter((path) => path.includes('/assets/images/') || path.includes('/assets/videos/'))).toEqual([])
    expect(writes).not.toContain(indexPath)
  })

  it('full-copy save creates an independently reopenable directory and then returns to incremental writes', async () => {
    const source = await createThreeBoardProject()
    const target = await createRealE2eDirectory()
    cleanups.push(target.cleanup)
    const loadedSource = await loadProjectFromDirectory(source.directoryHandle)
    const copied = await saveCurrentProject({
      directoryHandle: target.handle,
      projectId: loadedSource.snapshot.id,
      projectTitle: loadedSource.snapshot.title,
      activeBoardId: loadedSource.snapshot.lastFlowId ?? loadedSource.snapshot.boards[0].document.id,
      activeDocument: loadedSource.snapshot.boards[0].document,
      allDocuments: loadedSource.snapshot.boards.map((board) => board.document),
      folders: loadedSource.snapshot.folders,
      boardSummaries: loadedSource.snapshot.boards.map((board) => board.summary),
      imageAssets: loadedSource.imageAssets,
      videoAssets: loadedSource.videoAssets,
      dirtyBoardIds: loadedSource.snapshot.boards.map((board) => board.document.id),
      saveKind: 'full-copy',
      revision: 1,
      expectedPreviousRevision: 0,
    })
    expect(copied).toMatchObject({
      status: 'success',
      savedBoardCount: 3,
      performance: { stagedAssetCount: 3, writtenAssetCount: 3 },
    })

    await rm(source.projectPath, { recursive: true, force: true })
    const reopenedCopy = await loadProjectFromDirectory(target.handle)
    expect(reopenedCopy.snapshot.boards).toHaveLength(3)
    expect(reopenedCopy.imageAssets).toHaveLength(2)
    expect(reopenedCopy.videoAssets).toHaveLength(1)

    const updated = {
      ...reopenedCopy.snapshot.boards[0].document,
      updatedAt: '2026-07-12T03:00:00.000Z',
      viewport: { x: 10, y: 20, zoom: 1.1 },
    }
    const incremental = await saveCurrentProject({
      directoryHandle: target.handle,
      projectId: reopenedCopy.snapshot.id,
      projectTitle: reopenedCopy.snapshot.title,
      activeBoardId: updated.id,
      activeDocument: updated,
      allDocuments: reopenedCopy.snapshot.boards.map((board) => board.document.id === updated.id ? updated : board.document),
      folders: reopenedCopy.snapshot.folders,
      boardSummaries: reopenedCopy.snapshot.boards.map((board) => board.summary),
      imageAssets: [],
      videoAssets: [],
      dirtyBoardIds: [updated.id],
      saveKind: 'incremental',
      revision: 2,
      expectedPreviousRevision: 1,
    })
    expect(incremental).toMatchObject({
      status: 'success',
      savedBoardIds: [updated.id],
      performance: { stagedAssetCount: 0, writtenBoardCount: 1 },
    })
  })

  it('keeps a board dirty when it changes again while its incremental save is in flight', async () => {
    const project = await createThreeBoardProject({ writeDelayMs: 20 })
    const runtimeKernel = createWebRuntimeKernel()
    const baseSnapshot: StoredFlowProjectSnapshot = {
      id: 'incremental-project',
      title: 'Incremental Project',
      updatedAt: '2026-07-12T00:00:00.000Z',
      lastFlowId: 'board-a',
      folders: [],
      boards: project.documents.map((item, order) => ({ document: item, summary: summary(item, order) })),
    }
    runtimeKernel.dispatchRuntimeAction({
      type: 'HYDRATE_RUNTIME',
      documents: project.documents,
      snapshot: baseSnapshot,
    })
    const firstEdit = {
      ...project.documents.find((item) => item.id === 'board-a')!,
      updatedAt: '2026-07-12T02:00:00.000Z',
      viewport: { x: 10, y: 10, zoom: 1 },
    }
    runtimeKernel.dispatchRuntimeAction({ type: 'UPDATE_BOARD', document: firstEdit, markDirty: true })
    const revisionsAtSaveStart = Object.fromEntries(
      Object.entries(runtimeKernel.getState().boardState).map(([id, board]) => [id, board.revision]),
    )
    const firstSavePromise = saveCurrentProject({
      directoryHandle: project.directoryHandle,
      projectId: 'incremental-project',
      projectTitle: 'Incremental Project',
      activeBoardId: firstEdit.id,
      activeDocument: firstEdit,
      allDocuments: project.documents.map((item) => item.id === firstEdit.id ? firstEdit : item),
      folders: [],
      boardSummaries: project.documents.map(summary),
      imageAssets: [],
      videoAssets: [],
      dirtyBoardIds: [firstEdit.id],
      saveKind: 'incremental',
      revision: 2,
      expectedPreviousRevision: 1,
    })
    const secondEdit = {
      ...firstEdit,
      updatedAt: '2026-07-12T02:00:01.000Z',
      viewport: { x: 200, y: 220, zoom: 1.2 },
    }
    runtimeKernel.dispatchRuntimeAction({ type: 'UPDATE_BOARD', document: secondEdit, markDirty: true })
    const firstSave = await firstSavePromise
    expect(firstSave.status).toBe('success')
    if (firstSave.status !== 'success') return
    const firstSavedProject: StoredFlowProjectSnapshot = {
      id: firstSave.projectId,
      title: firstSave.projectTitle,
      updatedAt: firstSave.manifest.updatedAt,
      lastFlowId: firstSave.activeBoardId,
      folders: [],
      boards: firstSave.documents.map((item, order) => ({ document: item, summary: summary(item, order) })),
    }
    const reconciled = reconcileSavedProjectWithRuntime({
      savedProject: firstSavedProject,
      savedBoardIds: firstSave.savedBoardIds,
      boardRevisionsAtSaveStart: revisionsAtSaveStart,
      currentBoardState: runtimeKernel.getState().boardState,
    })
    expect(reconciled.cleanSavedBoardIds).toEqual([])
    expect(reconciled.project.boards.find((board) => board.document.id === 'board-a')?.document.viewport)
      .toEqual(secondEdit.viewport)

    const secondSaveStartRevisions = Object.fromEntries(
      Object.entries(runtimeKernel.getState().boardState).map(([id, board]) => [id, board.revision]),
    )
    const secondSave = await saveCurrentProject({
      directoryHandle: project.directoryHandle,
      projectId: 'incremental-project',
      projectTitle: 'Incremental Project',
      activeBoardId: secondEdit.id,
      activeDocument: secondEdit,
      allDocuments: reconciled.project.boards.map((board) => board.document),
      folders: [],
      boardSummaries: reconciled.project.boards.map((board) => board.summary),
      imageAssets: [],
      videoAssets: [],
      dirtyBoardIds: [secondEdit.id],
      saveKind: 'incremental',
      revision: 3,
      expectedPreviousRevision: 2,
    })
    expect(secondSave.status).toBe('success')
    if (secondSave.status !== 'success') return
    expect(reconcileSavedProjectWithRuntime({
      savedProject: {
        ...reconciled.project,
        updatedAt: secondSave.manifest.updatedAt,
        boards: secondSave.documents.map((item, order) => ({ document: item, summary: summary(item, order) })),
      },
      savedBoardIds: secondSave.savedBoardIds,
      boardRevisionsAtSaveStart: secondSaveStartRevisions,
      currentBoardState: runtimeKernel.getState().boardState,
    }).cleanSavedBoardIds).toEqual(['board-a'])
  })
})
