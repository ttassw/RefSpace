import { describe, expect, it } from 'vitest'
import { findUnportableAssetReferences, formatUnportableAssetWarning } from './projectAssetIntegrity'
import type { StoredFlowProjectSnapshot } from './flowStorage'

function projectWithNodes(nodes: StoredFlowProjectSnapshot['boards'][number]['document']['nodes']): StoredFlowProjectSnapshot {
  return {
    id: 'project-assets',
    title: 'Assets',
    updatedAt: '2026-07-13T00:00:00.000Z',
    folders: [],
    boards: [{
      summary: {
        id: 'flow-a',
        title: 'A',
        updatedAt: '2026-07-13T00:00:00.000Z',
        pinned: false,
        order: 0,
        nodeCount: nodes.length,
        edgeCount: 0,
        previewNodes: [],
      },
      document: {
        id: 'flow-a',
        title: 'A',
        updatedAt: '2026-07-13T00:00:00.000Z',
        canvasColor: 'mist',
        nodes,
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    }],
  }
}

function storedNode(node: unknown) {
  return node as StoredFlowProjectSnapshot['boards'][number]['document']['nodes'][number]
}

describe('project asset delivery integrity', () => {
  it('accepts standard image, video, audio, and file assetId references', () => {
    const project = projectWithNodes([
      storedNode({ id: 'image', type: 'imageNode', position: { x: 0, y: 0 }, data: { assetId: 'image-a' } }),
      storedNode({ id: 'video', type: 'videoNode', position: { x: 0, y: 0 }, data: { assetId: 'video-a' } }),
      storedNode({ id: 'audio', type: 'audioNode', position: { x: 0, y: 0 }, data: { assetId: 'audio-a', audioSrc: 'data:audio/mpeg;base64,AA==' } }),
      storedNode({ id: 'file', type: 'fileNode', position: { x: 0, y: 0 }, data: { assetId: 'file-a', fileSrc: 'data:application/pdf;base64,AA==' } }),
    ])

    expect(findUnportableAssetReferences(project)).toEqual([])
  })

  it('detects legacy image, video, and audio references before full-copy', () => {
    const project = projectWithNodes([
      storedNode({ id: 'image', type: 'imageNode', position: { x: 0, y: 0 }, data: { imageSrc: 'https://example.test/image.png' } }),
      storedNode({ id: 'video', type: 'videoNode', position: { x: 0, y: 0 }, data: { posterSrc: 'data:image/png;base64,AA==' } }),
      storedNode({ id: 'audio', type: 'audioNode', position: { x: 0, y: 0 }, data: { audioSrc: 'data:audio/mpeg;base64,AA==' } }),
      storedNode({ id: 'file', type: 'fileNode', position: { x: 0, y: 0 }, data: { fileSrc: 'file:///tmp/legacy.pdf' } }),
    ])
    const issues = findUnportableAssetReferences(project)

    expect(issues.map((issue) => issue.nodeType)).toEqual(['image', 'video', 'audio', 'file'])
    expect(formatUnportableAssetWarning(issues)).toContain('首次正式保存或另存为已停止')
  })
})
