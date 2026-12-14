import { describe, expect, it } from 'vitest'
import { collectDiagramImageAssetIds, diagramDocumentToEditorHtml, diagramEditorHtmlToDocument, normalizeDiagramDocument, sanitizeDiagramText } from './diagramDocument'
import { getDefaultFlowDocument, normalizeDiagramNodeData, parseFlowDocumentInput } from './flowStorage'
import { parseBoardFileContent, serializeBoardDocumentFile } from './boardFileStorage'
import { buildBoardDocumentSnapshot, normalizePersistentNode } from './boardRuntimeSnapshot'
import { collectProjectImageAssetIds } from '../pages/FlowEditor'
import { diagramDocumentSignature } from './diagramDocumentConflict'

describe('diagram documents and their portable image references', () => {
  it.each(['full', 'half', 'third', 'quarter'])('keeps the portable %s image width preset', widthPreset => {
    expect(normalizeDiagramDocument({ blocks: [{ id: 'image', type: 'image', assetId: 'asset', alt: '参考', widthPreset }] }))
      .toEqual({ blocks: [{ id: 'image', type: 'image', assetId: 'asset', alt: '参考', widthPreset }] })
  })

  it.each([undefined, null, '', '50%', 'HALF', 'fifth', 2, {}, []])('ignores an invalid image width preset (%j)', widthPreset => {
    expect(normalizeDiagramDocument({ blocks: [{ id: 'image', type: 'image', assetId: 'asset', alt: '', widthPreset }] }))
      .toEqual({ blocks: [{ id: 'image', type: 'image', assetId: 'asset', alt: '' }] })
  })

  it('preserves old image signatures while rendering full-width rows', () => {
    const previous = { blocks: [{ id: 'old', type: 'image' as const, assetId: 'asset', alt: '旧图' }] }
    const html = diagramDocumentToEditorHtml(previous)
    const root = document.createElement('div'); root.innerHTML = html
    expect(root.querySelectorAll('[data-diagram-image-run]')).toHaveLength(1)
    expect(root.querySelector<HTMLElement>('figure')?.dataset.imageWidth).toBe('full')
    expect(root.querySelector<HTMLElement>('figure')?.style.getPropertyValue('--diagram-image-columns')).toBe('1')
    expect(diagramEditorHtmlToDocument(html, previous)).toEqual(previous)
    expect(diagramDocumentSignature(diagramEditorHtmlToDocument(html, previous))).toBe(diagramDocumentSignature(previous))
  })

  it('groups only consecutive images and round trips mixed widths without scaffolding text blocks', () => {
    const previous = normalizeDiagramDocument({ blocks: [
      { id: 'a', type: 'image', assetId: 'one', alt: '全宽', widthPreset: 'full' },
      { id: 'b', type: 'image', assetId: 'two', alt: '半宽', widthPreset: 'half' },
      { id: 'c', type: 'image', assetId: 'three', alt: '三分之一', widthPreset: 'third' },
      { id: 'text', type: 'text', html: '<p>图片之间的说明</p>' },
      { id: 'd', type: 'image', assetId: 'four', alt: '四分之一', widthPreset: 'quarter' },
    ] })
    const html = diagramDocumentToEditorHtml(previous, { one: 'full.png', two: 'half.png', three: 'third.png', four: 'quarter.png' })
    const root = document.createElement('div'); root.innerHTML = html
    expect(root.querySelectorAll('[data-diagram-image-run]')).toHaveLength(2)
    expect(Array.from(root.querySelectorAll('figure')).map(figure => figure.getAttribute('data-image-width')))
      .toEqual(['full', 'half', 'third', 'quarter'])
    expect(Array.from(root.querySelectorAll<HTMLElement>('figure')).map(figure => figure.style.getPropertyValue('--diagram-image-columns')))
      .toEqual(['1', '2', '3', '4'])
    expect(diagramEditorHtmlToDocument(html, previous)).toEqual(previous)
  })

  it('reads a local snapped width draft but never imports arbitrary style, source or asset mutations', () => {
    const previous = normalizeDiagramDocument({ blocks: [{ id: 'image', type: 'image', assetId: 'safe-asset', alt: '原说明', widthPreset: 'half' }] })
    const next = diagramEditorHtmlToDocument('<div data-diagram-image-run><figure data-diagram-image="image" data-image-width="quarter" data-asset-id="injected" style="width:9000px;background:url(javascript:bad())"><img src="untrusted" alt="injected"></figure><figure data-diagram-image="unknown" data-image-width="half"><img src="unregistered"></figure></div>', previous)
    expect(next).toEqual({ blocks: [{ id: 'image', type: 'image', assetId: 'safe-asset', alt: '原说明', widthPreset: 'quarter' }] })
    expect(diagramDocumentSignature(next)).not.toBe(diagramDocumentSignature(previous))
    for (const attribute of ['', 'data-image-width="nonsense"']) {
      expect(diagramEditorHtmlToDocument(`<figure data-diagram-image="image" ${attribute}></figure>`, previous)).toEqual(previous)
    }
  })

  it('merges old adjacent text blocks into one continuous writing surface without losing paragraphs', () => {
    const previous = { blocks: [
      { id: 'a', type: 'text' as const, html: '<p>第一段说明</p>' },
      { id: 'b', type: 'text' as const, html: '<p>第二段说明</p><p>第三段说明</p>' },
    ] }
    const html = diagramDocumentToEditorHtml(previous)
    expect(html).toBe('<p>第一段说明</p><p>第二段说明</p><p>第三段说明</p>')
    expect(diagramEditorHtmlToDocument(html, previous)).toEqual({ blocks: [
      { id: 'a', type: 'text', html },
    ] })
  })

  it('preserves text-image-text order and portable image metadata through the continuous editor', () => {
    const previous = { blocks: [
      { id: 'a', type: 'text' as const, html: '<h2>说明</h2><p>正文</p>' },
      { id: 'b', type: 'image' as const, assetId: 'image-1', alt: '参考图' },
      { id: 'c', type: 'text' as const, html: '<p>图片之后继续写长文。</p>' },
    ] }
    const html = diagramDocumentToEditorHtml(previous, { 'image-1': 'data:image/png;base64,AA==' })
    expect(diagramEditorHtmlToDocument(html, previous)).toEqual(previous)
    expect(diagramEditorHtmlToDocument(diagramDocumentToEditorHtml(previous), previous)).toEqual(previous)
    expect(JSON.stringify(diagramEditorHtmlToDocument(html, previous))).not.toContain('data:image')
  })

  it('keeps deleted images deleted and strips pasted executable markup and unregistered image references', () => {
    const previous = { blocks: [{ id: 'image', type: 'image' as const, assetId: 'asset', alt: '' }] }
    const next = diagramEditorHtmlToDocument('<p onclick="bad()">保留文字</p><script>bad()</script><figure data-diagram-image="unknown"><img src="x" onerror="bad()"></figure>', previous)
    expect(next.blocks).toEqual([{ id: 'document-text-0', type: 'text', html: '<p>保留文字</p>' }])
    expect(collectDiagramImageAssetIds([{ type: 'diagramNode', data: { document: next } }])).toEqual([])
  })

  it('preserves headings and lists while removing executable markup and inline images', () => {
    expect(sanitizeDiagramText('<h2 onclick="bad()">说明</h2><ul><li><b>要求</b></li></ul><img src="x" onerror="bad()"><script>bad()</script>'))
      .toBe('<h2>说明</h2><ul><li><b>要求</b></li></ul>')
  })

  it('repairs duplicate block ids, ignores invalid blocks and strips transient image sources', () => {
    expect(normalizeDiagramDocument({ blocks: [
      { id: 'a', type: 'text', html: '<p>文字</p>' },
      { id: 'a', type: 'image', assetId: ' image-1 ', alt: '图片', src: 'blob:transient' },
      { id: 'bad', type: 'image', assetId: '' }, null,
    ] })).toEqual({ blocks: [
      { id: 'a', type: 'text', html: '<p>文字</p>' },
      { id: 'a-copy', type: 'image', assetId: 'image-1', alt: '图片' },
    ] })
    expect(normalizeDiagramDocument(undefined)).toEqual({ blocks: [] })
  })

  it('collects images used only by a node document and deduplicates shared references across boards', () => {
    const nodes = [
      { type: 'imageNode', data: { assetId: 'shared' } },
      { type: 'diagramNode', data: { document: { blocks: [
        { id: 'a', type: 'image', assetId: 'document-only', alt: '' },
        { id: 'b', type: 'image', assetId: 'shared', alt: '' },
        { id: 'c', type: 'text', html: 'Hello' },
      ] } } },
      { type: 'videoNode', data: { assetId: 'video-only' } },
    ]
    expect(collectDiagramImageAssetIds(nodes)).toEqual(['shared', 'document-only'])
    const document = { ...getDefaultFlowDocument('image-contract'), nodes } as ReturnType<typeof getDefaultFlowDocument>
    expect(collectProjectImageAssetIds({ boards: [{ document }, { document }] } as Parameters<typeof collectProjectImageAssetIds>[0]))
      .toEqual(['shared', 'document-only'])
  })

  it('reuses only sanitized immutable bodies across a position change and its snapshot', () => {
    const raw = { blocks: [{ id: 'a', type: 'text' as const, html: '<p style="color:red">original</p>' }] }
    const data = normalizeDiagramNodeData({ document: raw })
    const body = data.document!
    const node = { id: 'step', type: 'diagramNode', position: { x: 0, y: 0 }, data }
    const moved = normalizePersistentNode({ ...node, position: { x: 8, y: 9 } })
    expect(normalizeDiagramNodeData(moved.data as typeof data).document).toBe(body)
    expect(moved.data).not.toBe(data)
    expect(moved.position).toEqual({ x: 8, y: 9 })
    expect([body, body.blocks, ...body.blocks].every(Object.isFrozen)).toBe(true)

    raw.blocks[0].html = '<p style="color:red">edited</p>'
    const external = Object.freeze(raw)
    const detached = normalizePersistentNode({ ...node, data: { ...data, document: external } })
    expect((detached.data as typeof data).document).not.toBe(external)
    const edited = normalizeDiagramNodeData({ document: external }).document
    expect(edited?.blocks[0]).toMatchObject({ html: '<p>edited</p>' })
    expect(body.blocks[0]).toMatchObject({ html: '<p>original</p>' })
  })

  it('migrates old links without modifying a shared diagram body', () => {
    const body = normalizeDiagramDocument({ blocks: [{ id: 'legacy-node-links', type: 'text', html: '<p>notes</p>' }] })
    const migrated = normalizeDiagramNodeData({ document: body, links: [{ label: 'guide', url: 'https://example.com/guide' }] })
    expect(body.blocks).toHaveLength(1)
    expect(migrated.document?.blocks[1]).toEqual({ id: 'legacy-node-links-copy', type: 'text', html: '<p>guide https://example.com/guide</p>' })
    expect(normalizeDiagramNodeData(migrated).document).toBe(migrated.document)
  })

  it('round trips ordered text and image blocks through runtime snapshots and board files', () => {
    const document = getDefaultFlowDocument('diagram-round-trip')
    document.nodes = [{ id: 'step', type: 'diagramNode', position: { x: 10, y: 20 }, data: {
      title: '处理', kind: 'process', document: { blocks: [
        { id: 'a', type: 'text', html: '<h2>操作说明</h2>' },
        { id: 'b', type: 'image', assetId: 'image-1', alt: '参考图', widthPreset: 'quarter' },
        { id: 'c', type: 'text', html: '<ul><li>检查结果</li></ul>' },
      ] },
    } }]
    const snapshot = buildBoardDocumentSnapshot({ boardId: document.id, title: document.title, fallbackTitle: 'Untitled',
      nodes: document.nodes, edges: [], viewport: document.viewport, canvasColor: document.canvasColor })
    const reopened = parseBoardFileContent('boards/diagram-round-trip.board.json', serializeBoardDocumentFile(snapshot))
    expect(reopened?.nodes[0].data).toEqual(document.nodes[0].data)
    expect(collectDiagramImageAssetIds(reopened!.nodes)).toEqual(['image-1'])
    expect(parseFlowDocumentInput(document.id, reopened)?.nodes[0].data).toEqual(document.nodes[0].data)
  })

  it('continues to open old diagram nodes without a document field', () => {
    const document = { ...getDefaultFlowDocument('old-diagram'), nodes: [
      { id: 'old', type: 'diagramNode', position: { x: 0, y: 0 }, data: { title: '开始', kind: 'terminal' } },
    ] }
    expect(parseFlowDocumentInput(document.id, document)?.nodes[0].data).toEqual({ title: '开始', kind: 'terminal' })
  })
})
