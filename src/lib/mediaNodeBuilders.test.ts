import { describe, expect, it } from 'vitest'
import type { Node } from 'reactflow'
import { parseBoardFileContent, serializeBoardDocumentFile } from './boardFileStorage'
import { getDefaultFlowDocument, type StoredImageNodeData } from './flowStorage'
import { buildAttachedImageNode, chooseImageVariant, toStoredImageNode } from './mediaNodeBuilders'

describe('image display resolution', () => {
  it.each([
    [400, 300, 1, 1, 'thumb'],
    [400, 300, 1, 2, 'medium'],
    [400, 300, 2, 2, 'medium'],
    [600, 400, 2, 2, 'full'],
    [4000, 3000, 0.1, 1, 'thumb'],
    [480, 300, 1, 1, 'thumb'],
    [481, 300, 1, 1, 'medium'],
    [2048, 1200, 1, 1, 'medium'],
    [2049, 1200, 1, 1, 'full'],
    [200, 400, 1, 2, 'medium'],
  ] as const)('uses enough pixels for %s×%s at zoom %s and DPR %s', (width, height, zoom, devicePixelRatio, expected) => {
    expect(chooseImageVariant(width, height, zoom, { devicePixelRatio })).toBe(expected)
  })

  it('keeps full detail for viewers regardless of display size or pixel density', () => {
    expect(chooseImageVariant(100, 100, 0.1, { viewer: true, devicePixelRatio: 1 })).toBe('full')
  })

  it('treats unavailable pixel density as one instead of requesting an oversized image', () => {
    expect(chooseImageVariant(400, 300, 1)).toBe('thumb')
    expect(chooseImageVariant(400, 300, 1, { devicePixelRatio: Number.NaN })).toBe('thumb')
    expect(chooseImageVariant(400, 300, 1, { devicePixelRatio: 0 })).toBe('thumb')
  })
})

describe('editable image annotations in board files', () => {
  it('restores an annotated image in its group while leaving older images unmarked', () => {
    const groupId = 'reference-group'
    const image: Node<StoredImageNodeData> = {
      id: 'reference',
      type: 'imageNode',
      parentNode: groupId,
      position: { x: 20, y: 60 },
      data: {
        title: '菜单参考',
        assetId: 'reference-asset',
        naturalWidth: 1200,
        naturalHeight: 800,
        overlayStrokes: [{ id: 'stroke', mode: 'draw', size: 0.01, color: '#eb6b2c', points: [{ x: 0.4, y: 0.4 }] }],
        imageAnnotations: {
          borderColor: '#4b85ec',
          marks: [{ id: 'button', type: 'rectangle', color: '#ff3b4e', x: 0.2, y: 0.2, width: 0.3, height: 0.3 }],
        },
      },
    }
    const options = {
      readOnly: false,
      groupedChildZIndex: 10,
      onTitleChange: () => {},
      onOverlayChange: () => {},
      onToolChange: () => {},
      onOpenViewer: () => {},
      onResizeStateChange: () => {},
      onEditStart: () => {},
      onEditEnd: () => {},
    }
    const olderImage = toStoredImageNode(buildAttachedImageNode({
      ...image,
      id: 'older-reference',
      data: { ...image.data, imageAnnotations: undefined },
    }, options))
    const document = {
      ...getDefaultFlowDocument('annotated-reference'),
      nodes: [
        { id: groupId, type: 'groupFrame', position: { x: 0, y: 0 }, data: { title: '参考' } },
        toStoredImageNode(buildAttachedImageNode(image, options)),
        olderImage,
      ],
    }

    const reopened = parseBoardFileContent('annotated-reference.board.json', serializeBoardDocumentFile(document))
    const restored = buildAttachedImageNode(reopened.nodes[1] as Node<StoredImageNodeData>, options)

    expect(restored.parentNode).toBe(image.parentNode)
    expect(restored.data.imageAnnotations).toEqual(image.data.imageAnnotations)
    expect(restored.data.overlayStrokes).toEqual(image.data.overlayStrokes)
    expect(reopened.nodes[2].data).not.toHaveProperty('imageAnnotations')
  })
})
