import { afterEach, describe, expect, it } from 'vitest'
import { getDefaultFlowDocument, parseFlowDocumentInput, readFlowDocument, writeFlowDocument } from './flowStorage'

afterEach(() => localStorage.clear())

describe('media title persistence', () => {
  it.each(['imageNode', 'videoNode'])('preserves blank and custom %s titles through import and save/reload', (type) => {
    for (const title of ['', '我的标题']) {
      const document = parseFlowDocumentInput('flow-media-titles', {
        ...getDefaultFlowDocument('flow-media-titles'),
        nodes: [{ id: 'media', type, position: { x: 0, y: 0 }, data: { title, naturalWidth: 640, naturalHeight: 360 } }],
      })!
      expect(document.nodes[0].data.title).toBe(title)
      writeFlowDocument(document)
      expect(readFlowDocument(document.id).nodes[0].data.title).toBe(title)
    }
  })

  it.each(['imageNode', 'videoNode'])('defaults missing %s titles to blank', (type) => {
    const document = parseFlowDocumentInput('flow-media-missing', {
      ...getDefaultFlowDocument('flow-media-missing'),
      nodes: [{ id: 'media', type, position: { x: 0, y: 0 }, data: {} }],
    })!
    expect(document.nodes[0].data.title).toBe('')
  })
})
