import { collectDiagramImageAssetIds } from './diagramDocument'
import { describe, expect, it } from 'vitest'
import { compileGenerationPrompt, generationDraftKey, missingPromptReferences, normalizeVideoGeneration, textNodePlainText, type GenerationImage, type PromptPart } from './jimengGeneration'
import { readPromptEditor } from './generationPromptDom'
import { getDefaultFlowDocument, parseFlowDocumentInput } from './flowStorage'

const image: GenerationImage = { nodeId: 'source-a', assetId: 'asset-a', title: '角色', preview: '', full: '' }
const ref: Extract<PromptPart, { type: 'image' }> = { type: 'image', id: 'mention-a', nodeId: image.nodeId, assetId: image.assetId }
describe('generation document and editor', () => {
  it('does not confuse rename or reorder with asset replacement', () => {
    expect(missingPromptReferences([ref], [{ ...image, title: '重新命名' }])).toEqual([])
    expect(missingPromptReferences([ref], [{ ...image, assetId: 'different' }])).toEqual([ref])
    expect(missingPromptReferences([ref], [])).toEqual([ref])
    const settings = normalizeVideoGeneration(null).settings
    expect(generationDraftKey([ref], settings, [image, { ...image, nodeId: 'b' }])).toBe(generationDraftKey([ref], settings, [{ ...image, nodeId: 'b' }, image]))
  })
  it('serializes atomic image chips between arbitrary text, preserving repeated references', () => {
    const root = document.createElement('div')
    root.innerHTML = '让<span data-generation-mention="mention-a"><img/><span>角色名称</span></span>走入<div>街道<span data-generation-mention="mention-b">角色</span></div>'
    const references = new Map([[ref.id, ref], ['mention-b', { ...ref, id: 'mention-b' }]])
    const parts = readPromptEditor(root, references)
    expect(compileGenerationPrompt(parts, { 'source-a:asset-a': 'node_remote' })).toBe('让{{node:node_remote}}走入\n街道{{node:node_remote}}')
    root.querySelector('[data-generation-mention="mention-a"]')?.remove()
    expect(readPromptEditor(root, references).filter((p) => p.type === 'image')).toHaveLength(1)
  })
  it('loads template text without executing HTML and leaves source untouched', () => {
    const node = { id: 'text', position: { x: 0, y: 0 }, data: { contentHtml: '<p>第一行<br/>第二行</p><script>bad()</script>' } }
    const original = node.data.contentHtml
    expect(textNodePlainText(node)).toBe('第一行\n第二行')
    expect(node.data.contentHtml).toBe(original)
  })
  it('round trips generation draft, stable references and resumable job through project parser', () => {
    const data = normalizeVideoGeneration({ parts: [ref, { type: 'text', text: '向前走' }], templates: [{ nodeId: 'template', text: '原模板' }], jobs: [{ jobId: 'job-a', submitId: 'submit-a', state: 'unknown', draftKey: 'draft', inputSnapshot: { parts: [ref], settings: normalizeVideoGeneration(null).settings, images: [image] } }] })
    const document = { ...getDefaultFlowDocument('test-generation'), nodes: [{ id: 'generation', type: 'videoGeneration', position: { x: 10, y: 20 }, data }], edges: [] }
    const restored = parseFlowDocumentInput(document.id, JSON.parse(JSON.stringify(document)))
    expect(restored?.nodes[0].data).toEqual(data)
    expect(collectDiagramImageAssetIds(document.nodes)).toEqual(['asset-a'])
    const noLiveReferences = { ...data, parts: [] }
    expect(collectDiagramImageAssetIds([{ type: 'videoGeneration', data: noLiveReferences }])).toEqual(['asset-a'])
  })
})
