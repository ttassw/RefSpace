import { createProjectInParentDirectory } from '../lib/browserProjectDirectorySafety'
import { writeProjectAssets } from '../lib/projectDirectoryStorage'
import { saveCurrentProject } from '../lib/projectPersistenceService'
import type { StoredFlowDocument, StoredFlowSummary } from '../lib/flowStorage'
import type { StoredImageAssetRecord } from '../lib/imageAssetStorage'
import type { PortableVideoAssetRecord } from '../lib/videoAssetStorage'
import { createRealE2eDirectory, type NodeFileSystemFaults } from './nodeFileSystemAccess'

export async function createMediaProjectFixture(nodeCount = 32, assetBytes = 32, faults?: NodeFileSystemFaults, options: { closedDocumentAssetId?: string } = {}) {
  const temp = await createRealE2eDirectory({ faults })
  try {
    const timestamp = '2026-10-09T00:00:00.000Z'
    const imageAssets: StoredImageAssetRecord[] = []
    const videoAssets: PortableVideoAssetRecord[] = []
    const payload = window.btoa('a'.repeat(assetBytes))
    const documents: StoredFlowDocument[] = Array.from({ length: 8 }, (_, boardIndex) => {
      const imageId = `image-${boardIndex}`
      const videoId = `video-${boardIndex}`
      imageAssets.push({ id: imageId, schemaVersion: 7, mimeType: 'image/png', naturalWidth: 100, naturalHeight: 100,
        createdAt: timestamp, updatedAt: timestamp, variants: { thumb: `data:image/png;base64,${payload}`, medium: `data:image/png;base64,${payload}`, full: `data:image/png;base64,${payload}` } })
      videoAssets.push({ id: videoId, mimeType: 'video/mp4', naturalWidth: 100, naturalHeight: 100, duration: 1,
        createdAt: timestamp, updatedAt: timestamp, posterSrc: `data:image/png;base64,${payload}`, dataUrl: `data:video/mp4;base64,${payload}` })
      const nodes: StoredFlowDocument['nodes'] = Array.from({ length: Math.floor(nodeCount / 8) + (boardIndex < nodeCount % 8 ? 1 : 0) }, (_, index) => {
        const shared = { id: `node-${boardIndex}-${index}`, position: { x: index * 300, y: boardIndex * 200 } }
        switch (index % 4) {
          case 1: return { ...shared, type: 'imageNode', data: { title: 'Image', assetId: imageId, naturalWidth: 100, naturalHeight: 100 } }
          case 2: return { ...shared, type: 'videoNode', data: { title: 'Video', assetId: videoId, naturalWidth: 100, naturalHeight: 100, duration: 1, posterSrc: '' } }
          case 3: return { ...shared, type: 'diagramNode', data: { title: 'Diagram', kind: 'process', document: { blocks: [{ type: 'image', assetId: boardIndex === 0 ? options.closedDocumentAssetId ?? imageId : imageId }] } } }
          default: return { ...shared, type: 'editableText', data: { title: 'Text', contentHtml: '<p>Preserve text</p>' } }
        }
      })
      return { id: `board-${boardIndex}`, schemaVersion: 1, revision: 0, title: `Board ${boardIndex}`, updatedAt: timestamp, canvasColor: 'mist', nodes, edges: [], viewport: { x: 0, y: 0, zoom: 1 } }
    })
    imageAssets.push({ ...imageAssets[0], id: 'unused-image' })
    const created = await createProjectInParentDirectory({ parentDirectoryHandle: temp.handle, projectName: 'media-fixture', projectId: 'media-fixture-project', initialDocument: documents[0] })
    if (created.status !== 'success') throw new Error(created.status)
    const summaries: StoredFlowSummary[] = documents.map((document, order) => ({ id: document.id, title: document.title, updatedAt: timestamp, pinned: false, order, canvasColor: document.canvasColor, nodeCount: document.nodes.length, edgeCount: 0, previewNodes: [] }))
    const saved = await saveCurrentProject({ directoryHandle: created.directoryHandle, projectId: 'media-fixture-project', projectTitle: 'Media fixture', activeBoardId: documents[0].id, activeDocument: documents[0], allDocuments: documents, boardSummaries: summaries, folders: [], dirtyBoardIds: documents.map(document => document.id), revision: 1, expectedPreviousRevision: 0 })
    if (saved.status !== 'success') throw new Error(saved.status)
    await writeProjectAssets({ directoryHandle: created.directoryHandle, imageAssets, videoAssets })
    return { ...temp, directoryHandle: created.directoryHandle, documents, imageAssets, videoAssets }
  } catch (error) { await temp.cleanup(); throw error }
}
