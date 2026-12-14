import DOMPurify from 'dompurify'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseFlowDocumentInput } from './flowStorage'
import { clearRichTextSanitizerCache, sanitizeRichTextHtml } from './richTextSanitizer'

describe('sanitizeRichTextHtml', () => {
  beforeEach(() => {
    clearRichTextSanitizerCache()
  })

  it('reuses the sanitized result for identical rich text', () => {
    const sanitizeSpy = vi.spyOn(DOMPurify, 'sanitize')
    const source = '<div><strong>cache me</strong></div>'

    expect(sanitizeRichTextHtml(source)).toBe('<div><strong>cache me</strong></div>')
    expect(sanitizeRichTextHtml(source)).toBe('<div><strong>cache me</strong></div>')
    expect(sanitizeSpy).toHaveBeenCalledTimes(1)
  })

  it('does not retain oversized rich text in the cache', () => {
    const sanitizeSpy = vi.spyOn(DOMPurify, 'sanitize')
    const source = `<div>${'x'.repeat(40 * 1024)}</div>`

    sanitizeRichTextHtml(source)
    sanitizeRichTextHtml(source)

    expect(sanitizeSpy).toHaveBeenCalledTimes(2)
  })

  it('removes executable elements and event attributes', () => {
    const sanitized = sanitizeRichTextHtml([
      '<div onclick="window.__pwned = true">safe</div>',
      '<img src=x onerror="window.__pwned = true">',
      '<svg><script>window.__pwned = true</script></svg>',
      '<iframe src="https://example.com"></iframe>',
    ].join(''))

    expect(sanitized).toBe('<div>safe</div>')
    expect(sanitized).not.toMatch(/onerror|onclick|script|svg|iframe|img/i)
  })

  it('keeps supported formatting and removes unsafe style declarations', () => {
    const sanitized = sanitizeRichTextHtml(
      '<div><strong>bold</strong><span style="color: #2b2f36; background-color: rgb(251, 242, 195); background-image: url(https://example.com/x); position: fixed">color</span></div>',
    )

    expect(sanitized).toContain('<strong>bold</strong>')
    expect(sanitized).toContain('color: rgb(43, 47, 54)')
    expect(sanitized).toContain('background-color: rgb(251, 242, 195)')
    expect(sanitized).not.toMatch(/background-image|position|url\(/i)
  })

  it('unwraps links instead of preserving executable URLs', () => {
    const sanitized = sanitizeRichTextHtml(
      '<a href="javascript:window.__pwned=true">visible text</a>',
    )

    expect(sanitized).toBe('visible text')
    expect(sanitized).not.toMatch(/href|javascript:/i)
  })

  it('sanitizes rich text while importing a board document', () => {
    const document = parseFlowDocumentInput('imported', {
      id: 'imported',
      title: 'Imported',
      updatedAt: new Date().toISOString(),
      viewport: { x: 0, y: 0, zoom: 1 },
      edges: [],
      nodes: [{
        id: 'text-node',
        type: 'editableText',
        position: { x: 0, y: 0 },
        data: {
          title: 'Text',
          contentHtml: '<div onmouseover="window.__pwned = true">safe</div>',
          promptBlocks: [{
            id: 'block-1',
            contentHtml: '<svg onload="window.__pwned = true"></svg><div>block</div>',
          }],
        },
      }],
    })

    const data = document?.nodes[0]?.data as {
      contentHtml?: string
      promptBlocks?: Array<{ contentHtml: string }>
    }

    expect(data.contentHtml).toBe('<div>safe</div>')
    expect(data.promptBlocks?.[0]?.contentHtml).toBe('<div>block</div>')
  })
})
