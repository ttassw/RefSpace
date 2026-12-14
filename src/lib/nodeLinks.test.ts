import { describe, expect, it, vi } from 'vitest'
import { collectWebLinks, linkifyWebUrls } from './inlineLinks'
import { parseFlowDocumentInput, normalizeEditableData, normalizeDiagramNodeData } from './flowStorage'
import { planCanvasChanges, readCanvasContext, type CanvasAgentState } from './canvasAgent'
import { sanitizeRichTextHtml } from './richTextSanitizer'
import { diagramDocumentToEditorHtml, diagramEditorHtmlToDocument } from './diagramDocument'

const state = (): CanvasAgentState => ({ projectId: 'p', boardId: 'b', title: '资料', version: '1', readOnly: false,
  selectedNodeIds: [], edges: [], nodes: [{ id: 'text', type: 'editableText', position: { x: 0, y: 0 }, data: { title: '文字', contentHtml: '<div>想法 https://example.com/old</div>' } }] })

describe('正文自动识别网页链接', () => {
  it('保留文字和格式，识别多个网址、参数、锚点及www，并排除句尾标点', () => {
    const input = '<p><strong>物资表</strong>：https://example.com/assets?x=1&amp;y=2#rows。参考：www.example.com（继续）。 https://example.com/a_(b).</p>'
    const root = document.createElement('div'); root.innerHTML = linkifyWebUrls(input)
    expect(root.textContent).toBe('物资表：https://example.com/assets?x=1&y=2#rows。参考：www.example.com（继续）。 https://example.com/a_(b).')
    expect(root.querySelector('strong')?.textContent).toBe('物资表')
    expect(collectWebLinks(input)).toEqual(['https://example.com/assets?x=1&y=2#rows', 'https://www.example.com/', 'https://example.com/a_(b)'])
    for (const anchor of root.querySelectorAll('a')) { expect(anchor.target).toBe('_blank'); expect(anchor.rel).toContain('noopener') }
    expect(linkifyWebUrls(root.innerHTML)).toBe(root.innerHTML)
  })
  it('清理粘贴的危险链接，保留合法具名链接且不嵌套', () => {
    const html = sanitizeRichTextHtml('<p><a href="javascript:alert(1)">危险</a> <a href="https://example.com/docs" onclick="bad()">文档</a> <a href="file:///tmp/a">本地</a></p>')
    const root = document.createElement('div'); root.innerHTML = linkifyWebUrls(html)
    expect(root.querySelectorAll('a')).toHaveLength(1)
    expect(root.querySelector('a')?.textContent).toBe('文档')
    expect(root.innerHTML).not.toMatch(/javascript:|onclick|file:/)
    expect(collectWebLinks('javascript:alert(1) data:text/plain,a')).toEqual([])
  })
  it('旧的独立链接转成正文，保留已有段落和图片，重复载入不重复添加', () => {
    const links = [{ label: '资产表', url: 'https://example.com/assets' }]
    const text = normalizeEditableData({ title: '旧节点', contentHtml: '<div>保留想法</div>', promptBlocks: [{ id: 'a', contentHtml: '<div>保留想法</div>' }], links })
    expect(text).not.toHaveProperty('links'); expect(text.promptBlocks).toHaveLength(2)
    expect(text.contentHtml).toContain('资产表 https://example.com/assets')
    expect(normalizeEditableData(text)).toEqual(text)
    expect(normalizeEditableData({ ...text, links }).promptBlocks).toHaveLength(2)
    const diagram = normalizeDiagramNodeData({ title: '流程', kind: 'process', links, document: { blocks: [{ id: 'img', type: 'image', assetId: 'reference', alt: '参考' }] } })
    expect(diagram).not.toHaveProperty('links'); expect(diagram.document?.blocks[0]).toMatchObject({ assetId: 'reference' })
    expect(collectWebLinks(diagramDocumentToEditorHtml(diagram.document!))).toEqual(['https://example.com/assets'])
    const saved = parseFlowDocumentInput('b', { nodes: [{ ...state().nodes[0], data: text }], edges: [] })!
    expect(saved.nodes[0].data).toMatchObject({ contentHtml: text.contentHtml })
  })
  it('流程图正文渲染可点击链接，重新编辑时保留图片及链接', () => {
    const doc = { blocks: [{ id: 'text', type: 'text' as const, html: '<p>规范：https://example.com/spec。</p>' }, { id: 'image', type: 'image' as const, assetId: 'img', alt: '参考图' }] }
    const html = diagramDocumentToEditorHtml(doc)
    expect(html).toContain('href="https://example.com/spec"')
    const reopened = diagramEditorHtmlToDocument(html, doc)
    expect(reopened.blocks[1]).toEqual(doc.blocks[1])
    expect(collectWebLinks(diagramDocumentToEditorHtml(reopened))).toEqual(['https://example.com/spec'])
  })
  it('AI直接修改正文里的网址，读取返回同样的地址', async () => {
    const before = state()
    const plan = await planCanvasChanges(before, { expectedVersion: '1', update: [{ id: 'text', text: '想法 https://example.com/new。' }] }, { createId: () => crypto.randomUUID(), prepareMedia: vi.fn() })
    const read = readCanvasContext({ ...before, nodes: plan.nodes })
    expect(read.nodes[0].links).toEqual(['https://example.com/new'])
    expect(read.nodes[0].text).toBe('想法 https://example.com/new。')
    expect(before.nodes[0].data).toMatchObject({ contentHtml: '<div>想法 https://example.com/old</div>' })
  })
})
