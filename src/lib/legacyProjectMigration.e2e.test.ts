import { rm, stat, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Node } from 'reactflow'
import { afterEach, describe, expect, it } from 'vitest'
import type { StoredFlowDocument, StoredFlowProjectSnapshot, StoredNodeData } from './flowStorage'
import {
  LegacyMigrationMissingAssetsError,
  legacyMigrationMissingAssetKey,
  migrateLegacyProjectToCurrentFormat,
  requiresCurrentProjectMigration,
} from './legacyProjectMigration'
import { loadProjectFromDirectory } from './projectDirectoryStorage'
import { saveCurrentProject } from './projectPersistenceService'
import { WHITEBOARD_ASSET_INDEX_FILENAME, WHITEBOARD_ASSETS_DIRECTORY } from './projectManifestStorage'
import { createRealE2eDirectory } from '../test/nodeFileSystemAccess'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => Promise.all(cleanups.splice(0).map((cleanup) => cleanup())))

function textNode(id: string, title: string): Node<StoredNodeData> {
  return { id, type: 'editableText', position: { x: 0, y: 0 }, data: { title, contentHtml: `<div>${title}</div>` } }
}

function mediaNode(id: string, type: string, data: Record<string, unknown>): Node<StoredNodeData> {
  return { id, type, position: { x: 0, y: 0 }, data: data as StoredNodeData }
}

function document(id: string, nodes: Array<Node<StoredNodeData>>): StoredFlowDocument {
  return {
    id,
    title: `Board ${id}`,
    updatedAt: '2026-07-13T00:00:00.000Z',
    nodes,
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
  }
}

function snapshot(documents: StoredFlowDocument[]): StoredFlowProjectSnapshot {
  return {
    id: 'role-flow-project',
    title: 'Legacy project',
    updatedAt: '2026-07-13T00:00:00.000Z',
    lastFlowId: documents[0]?.id,
    folders: [],
    boards: documents.map((item, order) => ({
      document: item,
      summary: {
        id: item.id,
        title: item.title,
        updatedAt: item.updatedAt,
        pinned: false,
        order,
        nodeCount: item.nodes.length,
        edgeCount: item.edges.length,
        previewNodes: [],
      },
    })),
  }
}

function dataUrl(mimeType: string, value: string) {
  return `data:${mimeType};base64,${Buffer.from(value).toString('base64')}`
}

describe('legacy project migration E2E', () => {
  it('routes legacy and non-current board schemas to migration only', () => {
    expect(requiresCurrentProjectMigration('legacy', [{ schemaVersion: 1 }])).toBe(true)
    expect(requiresCurrentProjectMigration('directory', [{ schemaVersion: 0 }])).toBe(true)
    expect(requiresCurrentProjectMigration('directory', [{ schemaVersion: 1 }])).toBe(false)
  })

  it('A: migrates a text-only legacy project to an independently reopenable current project', async () => {
    const target = await createRealE2eDirectory()
    cleanups.push(target.cleanup)
    const result = await migrateLegacyProjectToCurrentFormat({
      sourceSnapshot: snapshot([document('board-a', [textNode('text-a', 'hello')])]),
      targetDirectoryHandle: target.handle,
      targetProjectId: 'project-migrated-text',
    })

    expect(result.status, result.status === 'failed' ? result.message : undefined).toBe('success')
    if (result.status !== 'success') return
    const reopened = await loadProjectFromDirectory(target.handle)
    expect(reopened.manifest).toMatchObject({ id: 'project-migrated-text', schemaVersion: 1, revision: 1 })
    expect(reopened.snapshot.boards[0].document).toMatchObject({ schemaVersion: 1, revision: 1 })
    expect(reopened.snapshot.boards[0].document.nodes).toHaveLength(1)
  })

  it('B/C: materializes legacy image, video, audio and file sources and deduplicates shared binary content', async () => {
    const target = await createRealE2eDirectory()
    cleanups.push(target.cleanup)
    const sharedImage = dataUrl('image/png', 'shared-image')
    const legacy = snapshot([document('board-media', [
      mediaNode('image-a', 'imageNode', { title: 'a', imageSrc: sharedImage, naturalWidth: 10, naturalHeight: 10, overlayStrokes: [] }),
      mediaNode('image-b', 'imageNode', { title: 'b', imageSrc: sharedImage, naturalWidth: 10, naturalHeight: 10, overlayStrokes: [] }),
      mediaNode('video-a', 'videoNode', { title: 'v', videoSrc: dataUrl('video/mp4', 'video'), naturalWidth: 10, naturalHeight: 10, duration: 1 }),
      mediaNode('audio-a', 'audioNode', { title: 'audio', audioSrc: dataUrl('audio/mpeg', 'audio') }),
      mediaNode('file-a', 'fileNode', { title: 'file', fileSrc: dataUrl('application/pdf', 'pdf') }),
    ])])

    const result = await migrateLegacyProjectToCurrentFormat({
      sourceSnapshot: legacy,
      targetDirectoryHandle: target.handle,
      targetProjectId: 'project-migrated-media',
    })
    expect(result.status, result.status === 'failed' ? result.message : undefined).toBe('success')
    if (result.status !== 'success') return
    expect(result.project.imageAssets).toHaveLength(1)
    expect(result.project.videoAssets).toHaveLength(1)
    expect(result.project.binaryAssets).toHaveLength(2)
    const nodes = result.project.snapshot.boards[0].document.nodes
    expect(nodes[0].data).toMatchObject({ assetId: (nodes[1].data as { assetId?: string }).assetId, relativePath: expect.stringMatching(/^assets\//) })
    expect(JSON.stringify(nodes)).not.toMatch(/(?:blob:|imageSrc|videoSrc|audioSrc|fileSrc)/)
    const reloaded = await loadProjectFromDirectory(target.handle)
    expect(reloaded.snapshot.boards[0].document.nodes).toHaveLength(5)
  })

  it('D/E: requires relocation for absolute paths and fails closed with an explicit missing list', async () => {
    const target = await createRealE2eDirectory()
    cleanups.push(target.cleanup)
    const legacy = snapshot([document('board-path', [
      mediaNode('image-absolute', 'imageNode', { title: 'absolute', imageSrc: '/old/project/image.png', naturalWidth: 10, naturalHeight: 10, overlayStrokes: [] }),
    ])])

    let missingError: LegacyMigrationMissingAssetsError | null = null
    try {
      await migrateLegacyProjectToCurrentFormat({
        sourceSnapshot: legacy,
        targetDirectoryHandle: target.handle,
        targetProjectId: 'project-missing',
      })
    } catch (error) {
      if (error instanceof LegacyMigrationMissingAssetsError) missingError = error
      else throw error
    }
    expect(missingError?.missingAssets).toEqual([expect.objectContaining({
      boardId: 'board-path',
      nodeId: 'image-absolute',
      assetField: 'imageSrc',
      originalReference: '/old/project/image.png',
    })])
    await expect(loadProjectFromDirectory(target.handle)).rejects.toBeTruthy()
    expect(legacy.boards[0].document.nodes[0].data).toHaveProperty('imageSrc', '/old/project/image.png')

    const placeholderTarget = await createRealE2eDirectory()
    cleanups.push(placeholderTarget.cleanup)
    const placeholder = await migrateLegacyProjectToCurrentFormat({
      sourceSnapshot: legacy,
      targetDirectoryHandle: placeholderTarget.handle,
      targetProjectId: 'project-placeholder',
      missingPolicy: 'placeholder',
    })
    expect(placeholder).toMatchObject({ status: 'success', placeholderCount: 1 })
    if (placeholder.status === 'success') {
      expect(placeholder.project.snapshot.boards[0].document.nodes[0].data).toMatchObject({
        assetId: expect.any(String),
        relativePath: expect.stringMatching(/^assets\/files\//),
        migrationMissingAsset: expect.objectContaining({ originalReference: '/old/project/image.png' }),
      })
    }

    const issue = missingError!.missingAssets[0]
    const relocated = await migrateLegacyProjectToCurrentFormat({
      sourceSnapshot: legacy,
      targetDirectoryHandle: target.handle,
      targetProjectId: 'project-relocated',
      replacements: { [legacyMigrationMissingAssetKey(issue)]: new Blob(['replacement'], { type: 'image/png' }) },
    })
    expect(relocated.status).toBe('success')
    if (relocated.status !== 'success') return
    const boardJson = JSON.stringify(relocated.project.snapshot.boards[0].document)
    expect(boardJson).not.toContain('/old/project/image.png')
    expect(boardJson).not.toContain('imageSrc')
  })

  it('F/G: remains incremental after migration and independent after the old directory is removed', async () => {
    const source = await createRealE2eDirectory()
    const target = await createRealE2eDirectory()
    cleanups.push(source.cleanup, target.cleanup)
    await writeFile(join(source.path, 'legacy-image.png'), Buffer.from('relative-image'))
    const legacy = snapshot([
      document('board-a', [textNode('text-a', 'A'), mediaNode('image-a', 'imageNode', { title: 'image', relativePath: 'legacy-image.png', naturalWidth: 10, naturalHeight: 10, overlayStrokes: [] })]),
      document('board-b', [textNode('text-b', 'B')]),
    ])
    const migrated = await migrateLegacyProjectToCurrentFormat({
      sourceSnapshot: legacy,
      sourceDirectoryHandle: source.handle,
      targetDirectoryHandle: target.handle,
      targetProjectId: 'project-incremental-after-migration',
    })
    expect(migrated.status).toBe('success')
    if (migrated.status !== 'success') return

    const boardBPath = join(target.path, migrated.project.manifest.boards.find((board) => board.id === 'board-b')!.path)
    const index = JSON.parse(await (await target.handle.getDirectoryHandle(WHITEBOARD_ASSETS_DIRECTORY))
      .getFileHandle(WHITEBOARD_ASSET_INDEX_FILENAME).then((handle) => handle.getFile()).then((file) => file.text())) as {
      images: Array<{ variants: Record<string, string> }>
    }
    const imagePaths = Object.values(index.images[0].variants).map((path) => join(target.path, path))
    const fixedTime = new Date('2026-07-13T01:00:00.000Z')
    await Promise.all([boardBPath, ...imagePaths].map((path) => utimes(path, fixedTime, fixedTime)))
    const before = new Map(await Promise.all([boardBPath, ...imagePaths].map(async (path) => [path, (await stat(path)).mtimeMs] as const)))
    const docs = migrated.project.snapshot.boards.map((board) => board.document)
    const updated = { ...docs[0], updatedAt: '2026-07-13T02:00:00.000Z', nodes: docs[0].nodes.map((node) => node.id === 'text-a' ? { ...node, data: { ...node.data, contentHtml: '<div>changed</div>' } } : node) }
    const saved = await saveCurrentProject({
      directoryHandle: target.handle,
      projectId: migrated.project.snapshot.id,
      projectTitle: migrated.project.snapshot.title,
      activeBoardId: updated.id,
      activeDocument: updated,
      allDocuments: docs.map((doc) => doc.id === updated.id ? updated : doc),
      folders: [],
      boardSummaries: migrated.project.snapshot.boards.map((board) => board.summary),
      dirtyBoardIds: [updated.id],
      saveKind: 'incremental',
      revision: 2,
      expectedPreviousRevision: 1,
    })
    expect(saved).toMatchObject({ status: 'success', savedBoardIds: ['board-a'] })
    for (const [path, mtime] of before) expect((await stat(path)).mtimeMs).toBe(mtime)

    await rm(source.path, { recursive: true, force: true })
    const reopened = await loadProjectFromDirectory(target.handle)
    expect(reopened.snapshot.boards).toHaveLength(2)
    expect(reopened.imageAssets).toHaveLength(1)
  })
})
