import { describe, expect, it } from 'vitest'
import { mediaNodePresentation } from './mediaNodePresentation'

describe('media title display geometry', () => {
  it.each(['imageNode', 'videoNode'])('fits the %s shell to the media without cropping or changing stored geometry', (type) => {
    const node = { id: 'media', type, position: { x: 70, y: 90 }, width: 323, height: 237,
      style: { width: 323, height: 237 }, data: { naturalWidth: 1600, naturalHeight: 900, title: '标题' } }
    const hidden = mediaNodePresentation(node, true)
    expect(hidden.style.height).toBe(183)
    expect(hidden.height).toBe(183)
    expect(hidden.position).toBe(node.position)
    expect(hidden.data).toBe(node.data)
    expect(node.style.height).toBe(237)
    expect(mediaNodePresentation(node, false)).toBe(node)
    expect(mediaNodePresentation({ ...node, type: 'editableText' }, true).style.height).toBe(237)
  })

  it('does not produce invalid geometry for unavailable media dimensions', () => {
    const node = { id: 'missing', type: 'imageNode', position: { x: 0, y: 0 }, style: { width: 220, height: 174 },
      data: { naturalWidth: 0, naturalHeight: 0 } }
    expect(mediaNodePresentation(node, true)).toBe(node)
  })
})
