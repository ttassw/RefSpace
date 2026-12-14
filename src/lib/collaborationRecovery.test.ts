import { expect, it } from 'vitest'
import type { Node } from 'reactflow'
import { cloneCollaborationRecovery } from './collaborationRecovery'
import type { CollaborationBackupBundle } from './collaborationBackup'
import { getDefaultFlowDocument, type StoredFlowDocument, type StoredNodeData } from './flowStorage'
import { normalizeVideoGeneration } from './jimengGeneration'
import { normalizeAudioProduction } from './audioProductionTypes'
import { DEFAULT_CODEX_NODE_DATA } from './codexNodeTypes'
import { writeProjectAssets, loadProjectAssetsById } from './projectDirectoryStorage'
import { createRealE2eDirectory } from '../test/nodeFileSystemAccess'

const timestamp = '2026-11-04T12:00:00.000Z'
const dataUrl = (value: string) => `data:image/png;base64,${window.btoa(value)}`
function node(id: string, type: string, data: unknown): Node<StoredNodeData> {
  return { id, type, position: { x: 10, y: 20 }, data: data as StoredNodeData }
}
function board(document: StoredFlowDocument) {
  return { document, summary: { id: document.id, title: document.title, updatedAt: timestamp, order: 0, pinned: false,
    folderId: 'folder', nodeCount: document.nodes.length, edgeCount: document.edges.length, previewNodes: [] } }
}
function fixture(): CollaborationBackupBundle {
  const generation = normalizeVideoGeneration({ parts: [{ type: 'image', id: 'tag', nodeId: 'image', assetId: 'same-image' }],
    jobs: [{ jobId: 'old-video-job', projectId: 'source', state: 'running', draftKey: 'old-approval' }] })
  const production = normalizeAudioProduction({ candidates: [{ id: 'audition', assetId: 'audio', relativePath: 'assets/files/audio.wav', fileName: '原音频.wav', kind: 'music', publishedNodeId: 'audio-node' }],
    job: { id: 'old-audio-job', providerId: 'provider', kind: 'music', status: 'running' } })
  const first = { ...getDefaultFlowDocument('board-a'), title: '功能开发', revision: 12, nodes: [
    node('image', 'imageNode', { title: '原图', assetId: 'same-image', relativePath: 'assets/images/same-image/full.png', imageSrc: 'blob:old-session', naturalWidth: 100, naturalHeight: 100, overlayStrokes: [] }),
    node('video', 'videoNode', { title: '视频', assetId: 'video', relativePath: 'assets/videos/video.mp4', naturalWidth: 100, naturalHeight: 100, duration: 1 }),
    node('audio-node', 'audioNode', { title: '音频', assetId: 'audio', relativePath: 'assets/files/audio.wav', audioSrc: 'blob:old-session' }),
    node('file', 'fileNode', { title: '附件', assetId: 'file', relativePath: 'assets/files/file.pdf', fileSrc: 'blob:old-session' }),
    node('diagram', 'diagramNode', { title: '步骤', kind: 'process', document: { blocks: [{ id: 'body-image', type: 'image', assetId: 'same-image', alt: '保留说明' }] } }),
    node('generation', 'videoGeneration', generation), node('audio-production', 'audioProduction', production),
    node('codex', 'codexNode', { ...DEFAULT_CODEX_NODE_DATA, status: 'running', error: '旧任务错误' }),
    node('completed-codex', 'codexNode', { ...DEFAULT_CODEX_NODE_DATA, status: 'succeeded' }),
    node('internal-link', 'boardReference', { title: '另一白板', boardId: 'board-b' }),
    node('external-link', 'boardReference', { title: '外部白板', boardId: 'external-board' }),
  ], edges: [{ id: 'edge', source: 'image', target: 'generation', label: '保留人工说明' }] }
  const second = { ...getDefaultFlowDocument('board-b'), title: '参考板' }
  return { snapshot: { id: 'source', title: '源项目', updatedAt: timestamp, lastFlowId: 'board-b', folders: [{ id: 'folder', name: '角色', order: 0 }], boards: [board(first), board(second)] },
    imageAssets: [{ id: 'same-image', schemaVersion: 7, mimeType: 'image/png', naturalWidth: 100, naturalHeight: 100, createdAt: timestamp, updatedAt: timestamp,
      variants: { thumb: dataUrl('backup-image'), medium: dataUrl('backup-image'), full: dataUrl('backup-image') } }],
    videoAssets: [{ id: 'video', mimeType: 'video/mp4', naturalWidth: 100, naturalHeight: 100, duration: 1, createdAt: timestamp, updatedAt: timestamp, posterSrc: dataUrl('poster'), dataUrl: 'data:video/mp4;base64,dmlkZW8=' }],
    binaryAssets: [{ id: 'audio', kind: 'audio', mimeType: 'audio/wav', fileName: '原音频.wav', createdAt: timestamp, updatedAt: timestamp, dataUrl: 'data:audio/wav;base64,YXVkaW8=', relativePath: 'assets/files/audio.wav' },
      { id: 'file', kind: 'file', mimeType: 'application/pdf', fileName: '原附件.pdf', createdAt: timestamp, updatedAt: timestamp, dataUrl: 'data:application/pdf;base64,ZmlsZQ==', relativePath: 'assets/files/file.pdf' }] }
}
function options() { let next = 0; return { targetProjectId: 'current-project', now: timestamp, createId: () => `fresh-${next++}` } }
function data(bundle: CollaborationBackupBundle, id: string) { return bundle.snapshot.boards[0].document.nodes.find(item => item.id === id)!.data as unknown as Record<string, unknown> }

it('isolates all board, folder and asset identities while preserving source content and local node/edge identities', () => {
  const source = fixture(); const original = JSON.stringify(source)
  const recovered = cloneCollaborationRecovery(source, options())
  const sourceIds = new Set([source.snapshot.id, ...source.snapshot.boards.map(item => item.document.id), ...source.snapshot.folders.map(item => item.id),
    ...source.imageAssets.map(item => item.id), ...source.videoAssets.map(item => item.id), ...source.binaryAssets.map(item => item.id)])
  const newIds = [...recovered.snapshot.boards.map(item => item.document.id), ...recovered.snapshot.folders.map(item => item.id),
    ...recovered.imageAssets.map(item => item.id), ...recovered.videoAssets.map(item => item.id), ...recovered.binaryAssets.map(item => item.id)]
  expect(newIds.every(id => !sourceIds.has(id))).toBe(true)
  expect(new Set(newIds).size).toBe(newIds.length)
  expect(recovered.snapshot.id).toBe('current-project')
  expect(recovered.snapshot.title).toBe('源项目（恢复副本）')
  expect(recovered.snapshot.boards[0].document.title).toBe('功能开发（恢复副本）')
  expect(recovered.snapshot.boards[0].summary.title).toBe('功能开发（恢复副本）')
  expect(recovered.snapshot.boards[0].document.revision).toBe(0)
  expect(recovered.snapshot.boards[0].document.nodes.map(item => item.id)).toEqual(source.snapshot.boards[0].document.nodes.map(item => item.id))
  expect(recovered.snapshot.boards[0].document.edges).toEqual(source.snapshot.boards[0].document.edges)
  expect(recovered.snapshot.boards[0].summary.folderId).toBe(recovered.snapshot.folders[0].id)
  expect(recovered.snapshot.folders[0].name).toBe('恢复副本 · 角色')
  expect(recovered.snapshot.lastFlowId).toBe(recovered.snapshot.boards[1].document.id)
  expect(data(recovered, 'internal-link').boardId).toBe(recovered.snapshot.boards[1].document.id)
  expect(data(recovered, 'external-link').boardId).toBe('external-board')
  expect(JSON.stringify(source)).toBe(original)
})

it('remaps body/generation/binary references and removes resumable task state', () => {
  const recovered = cloneCollaborationRecovery(fixture(), options())
  const imageId = recovered.imageAssets[0].id
  const audioId = recovered.binaryAssets[0].id
  expect(data(recovered, 'image')).toMatchObject({ assetId: imageId, relativePath: `assets/images/${imageId}/full.png` })
  expect(data(recovered, 'image').imageSrc).toBeUndefined()
  expect(data(recovered, 'video')).toMatchObject({ assetId: recovered.videoAssets[0].id, relativePath: `assets/videos/${recovered.videoAssets[0].id}.mp4` })
  expect(data(recovered, 'diagram').document).toMatchObject({ blocks: [{ id: 'body-image', assetId: imageId, alt: '保留说明' }] })
  expect(data(recovered, 'generation')).toMatchObject({ parts: [{ type: 'image', nodeId: 'image', assetId: imageId }], jobs: [] })
  expect(data(recovered, 'audio-node')).toMatchObject({ assetId: audioId, relativePath: `assets/files/${audioId}.bin`, audioSrc: recovered.binaryAssets[0].dataUrl })
  expect(data(recovered, 'file')).toMatchObject({ assetId: recovered.binaryAssets[1].id, relativePath: `assets/files/${recovered.binaryAssets[1].id}.dat`, fileSrc: recovered.binaryAssets[1].dataUrl })
  expect(data(recovered, 'audio-production')).toMatchObject({ candidates: [{ assetId: audioId, relativePath: `assets/files/${audioId}.bin`, publishedNodeId: 'audio-node' }] })
  expect(data(recovered, 'audio-production').job).toBeUndefined()
  expect(data(recovered, 'codex')).toMatchObject({ status: 'idle', error: null })
  expect(data(recovered, 'completed-codex').status).toBe('succeeded')
  expect(recovered.binaryAssets.every(asset => asset.relativePath === undefined)).toBe(true)
})

it('does not overwrite a current project image with the same source ID and different content', async () => {
  const source = fixture()
  const originalImage = { ...source.imageAssets[0], variants: { thumb: dataUrl('current-original'), medium: dataUrl('current-original'), full: dataUrl('current-original') } }
  const recovered = cloneCollaborationRecovery(source, options())
  const temp = await createRealE2eDirectory()
  try {
    await writeProjectAssets({ directoryHandle: temp.handle, imageAssets: [originalImage], mode: 'merge' })
    await writeProjectAssets({ directoryHandle: temp.handle, imageAssets: recovered.imageAssets, videoAssets: recovered.videoAssets, binaryAssets: recovered.binaryAssets, mode: 'merge' })
    const reopened = await loadProjectAssetsById(temp.handle, { imageAssetIds: [originalImage.id, recovered.imageAssets[0].id], videoAssetIds: [] })
    expect(reopened.imageAssets).toHaveLength(2)
    expect(reopened.imageAssets.find(asset => asset.id === originalImage.id)?.variants.full.split(',')[1]).toBe(originalImage.variants.full.split(',')[1])
    expect(reopened.imageAssets.find(asset => asset.id === recovered.imageAssets[0].id)?.variants.full.split(',')[1]).toBe(source.imageAssets[0].variants.full.split(',')[1])
    const audioPath = String(data(recovered, 'audio-node').relativePath).split('/')
    let directory = temp.handle
    for (const segment of audioPath.slice(0, -1)) directory = await directory.getDirectoryHandle(segment)
    expect((await (await directory.getFileHandle(audioPath.at(-1)!)).getFile()).size).toBeGreaterThan(0)
  } finally { await temp.cleanup() }
})

it('supports empty projects without inventing a board, folder, asset or task', () => {
  const source: CollaborationBackupBundle = { snapshot: { id: 'empty-source', title: '空项目', updatedAt: timestamp, boards: [], folders: [] }, imageAssets: [], videoAssets: [], binaryAssets: [] }
  const recovered = cloneCollaborationRecovery(source, options())
  expect(recovered).toEqual({ ...source, snapshot: { ...source.snapshot, id: 'current-project', title: '空项目（恢复副本）', lastFlowId: undefined } })
  expect(source.snapshot.id).toBe('empty-source')
})

it('fails without mutating the source if an asset is missing or the ID generator cannot remain unique', () => {
  const source = fixture(); const original = JSON.stringify(source)
  expect(() => cloneCollaborationRecovery({ ...source, imageAssets: [] }, options())).toThrow('备份缺少素材')
  const legacyPath = structuredClone(source)
  delete data(legacyPath, 'audio-node').assetId
  expect(() => cloneCollaborationRecovery(legacyPath, options())).toThrow('备份媒体缺少素材 ID')
  expect(() => cloneCollaborationRecovery(source, { ...options(), createId: () => 'duplicate' })).toThrow('唯一 ID')
  expect(JSON.stringify(source)).toBe(original)
})
