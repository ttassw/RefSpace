import { afterEach, describe, expect, it } from 'vitest'
import { createRealE2eDirectory, NodeDirectoryHandle } from '../test/nodeFileSystemAccess'
import { createProjectInParentDirectory } from './browserProjectDirectorySafety'
import { getDefaultFlowDocument, type StoredFlowSummary } from './flowStorage'
import { normalizeVideoGeneration } from './jimengGeneration'
import { loadProjectFromDirectory } from './projectDirectoryStorage'
import { saveCurrentProject } from './projectPersistenceService'

const cleanups: Array<() => Promise<void>> = []
const imageDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
afterEach(async () => Promise.all(cleanups.splice(0).map((cleanup) => cleanup())))

describe('video generation disk persistence', () => {
  it.each([false, true])('saves and reopens a generation node (with inputs: %s)', async (withInputs) => {
    const temp = await createRealE2eDirectory()
    cleanups.push(temp.cleanup)
    const parts = withInputs ? [
      { type: 'text' as const, text: '让' },
      { type: 'image' as const, id: 'mention-a', nodeId: 'image-a', assetId: 'asset-a' },
      { type: 'text' as const, text: '向前走' },
    ] : []
    const settings = { model: 'test-model', ratio: '16:9', resolution: '720p', duration: 5 }
    const data = normalizeVideoGeneration({
      parts, settings,
      templates: withInputs ? [{ nodeId: 'template-a', text: '原模板' }] : [],
      jobs: withInputs ? [{
        jobId: 'job-a', submitId: 'submit-a', state: 'unknown', draftKey: 'draft-a',
        maxCredits: 70, inputSnapshot: { parts, settings, images: [{ nodeId: 'image-a', assetId: 'asset-a', title: '角色' }] },
      }] : [],
    })
    const document = {
      ...getDefaultFlowDocument('generation-board'),
      nodes: [{ id: 'generation', type: 'videoGeneration', position: { x: 100, y: 200 }, data }],
      edges: [],
    }
    const created = await createProjectInParentDirectory({
      parentDirectoryHandle: temp.handle, projectName: 'Generation Test',
      projectId: 'generation-project', initialDocument: document,
    })
    if (created.status !== 'success') throw new Error(`create failed: ${created.status}`)
    const summary: StoredFlowSummary = {
      id: document.id, title: document.title, updatedAt: document.updatedAt,
      canvasColor: document.canvasColor, pinned: false, order: 0,
      nodeCount: 1, edgeCount: 0, previewNodes: [],
    }
    const result = await saveCurrentProject({
      directoryHandle: created.directoryHandle, projectId: 'generation-project',
      projectTitle: 'Generation Test', activeBoardId: document.id,
      activeDocument: document, allDocuments: [document], folders: [], boardSummaries: [summary],
      imageAssets: withInputs ? [{
        id: 'asset-a', schemaVersion: 1, mimeType: 'image/png', naturalWidth: 1, naturalHeight: 1,
        createdAt: document.updatedAt, updatedAt: document.updatedAt,
        variants: { full: imageDataUrl, medium: imageDataUrl, thumb: imageDataUrl },
      }] : [],
      revision: 1, expectedPreviousRevision: 0,
    })
    expect(result.status).toBe('success')
    const reopened = await loadProjectFromDirectory(
      new NodeDirectoryHandle(`${temp.path}/Generation Test`) as unknown as FileSystemDirectoryHandle,
    )
    expect(reopened.manifest.revision).toBe(1)
    expect(reopened.snapshot.boards[0].document.nodes[0]).toMatchObject({
      id: 'generation', type: 'videoGeneration', position: { x: 100, y: 200 }, data,
    })
    expect(reopened.imageAssets.map((asset) => asset.id)).toEqual(withInputs ? ['asset-a'] : [])
  })
})
