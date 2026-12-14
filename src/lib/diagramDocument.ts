import { linkifyWebUrls, sanitizeWebAnchors } from './inlineLinks'
import { normalizeVideoGeneration } from './jimengGeneration'
import DOMPurify from 'dompurify'
import type { Node } from 'reactflow'

export const diagramImageWidthPresets = ['full', 'half', 'third', 'quarter'] as const
export type DiagramImageWidthPreset = typeof diagramImageWidthPresets[number]

export function normalizeDiagramImageWidthPreset(value: unknown): DiagramImageWidthPreset | undefined {
  return typeof value === 'string' && diagramImageWidthPresets.includes(value as DiagramImageWidthPreset)
    ? value as DiagramImageWidthPreset : undefined
}

export function diagramImageWidthColumns(preset: DiagramImageWidthPreset = 'full'): 1 | 2 | 3 | 4 {
  const columns = { full: 1, half: 2, third: 3, quarter: 4 } as const
  return columns[preset]
}

export type DiagramDocumentBlock = Readonly<
  | { id: string; type: 'text'; html: string }
  | { id: string; type: 'image'; assetId: string; alt: string; widthPreset?: DiagramImageWidthPreset }
>

export type DiagramDocument = { readonly blocks: readonly DiagramDocumentBlock[] }

// Only documents created and deeply frozen here may cross snapshots by reference.
const normalizedDocuments = new WeakSet<object>()

export function isNormalizedDiagramDocument(value: unknown): value is DiagramDocument {
  return typeof value === 'object' && value !== null && normalizedDocuments.has(value)
}

export function sanitizeDiagramText(value: unknown): string {
  const root = document.createElement('div')
  root.innerHTML = String(DOMPurify.sanitize(typeof value === 'string' ? value : '', {
    ALLOWED_TAGS: ['a', 'div', 'p', 'br', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'h2', 'h3', 'ul', 'ol', 'li'],
    ALLOWED_ATTR: ['href'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  }))
  sanitizeWebAnchors(root)
  return root.innerHTML
}

export function normalizeDiagramDocument(value: unknown): DiagramDocument {
  if (isNormalizedDiagramDocument(value)) return value
  const blocks = value && typeof value === 'object' && 'blocks' in value && Array.isArray(value.blocks)
    ? value.blocks : []
  const ids = new Set<string>()
  const normalizedBlocks = blocks.flatMap((block, index): DiagramDocumentBlock[] => {
    if (!block || typeof block !== 'object') return []
    let id = typeof block.id === 'string' && block.id ? block.id : `document-block-${index}`
    while (ids.has(id)) id += '-copy'
    ids.add(id)
    if (block.type === 'text') return [{ id, type: 'text', html: sanitizeDiagramText(block.html) }]
    if (block.type === 'image' && typeof block.assetId === 'string' && block.assetId.trim()) {
      const widthPreset = normalizeDiagramImageWidthPreset(block.widthPreset)
      return [{ id, type: 'image', assetId: block.assetId.trim(), alt: typeof block.alt === 'string' ? block.alt : '',
        ...(widthPreset ? { widthPreset } : {}) }]
    }
    return []
  })
  for (const block of normalizedBlocks) Object.freeze(block)
  const document = Object.freeze({ blocks: Object.freeze(normalizedBlocks) })
  normalizedDocuments.add(document)
  return document
}

// One writing surface; the portable file still stores ordered text and image references.
export function diagramDocumentToEditorHtml(value: DiagramDocument, imageSources: Record<string, string> = {}): string {
  const root = document.createElement('div')
  let imageRun: HTMLDivElement | null = null
  for (const block of value.blocks) {
    if (block.type === 'text') {
      imageRun = null
      const part = document.createElement('div')
      part.innerHTML = linkifyWebUrls(sanitizeDiagramText(block.html)) || '<p><br></p>'
      if (!part.querySelector('div, p, h2, h3, ul, ol')) {
        const paragraph = document.createElement('p')
        paragraph.append(...Array.from(part.childNodes))
        part.append(paragraph)
      }
      root.append(...Array.from(part.childNodes))
      continue
    }
    if (!imageRun) {
      imageRun = document.createElement('div')
      imageRun.className = 'diagram-document__image-run'
      imageRun.dataset.diagramImageRun = ''
      root.append(imageRun)
    }
    const figure = document.createElement('figure')
    figure.dataset.diagramImage = block.id
    const widthPreset = normalizeDiagramImageWidthPreset(block.widthPreset) ?? 'full'
    figure.dataset.imageWidth = widthPreset
    figure.style.setProperty('--diagram-image-columns', String(diagramImageWidthColumns(widthPreset)))
    figure.className = 'diagram-document__image'
    figure.contentEditable = 'false'
    if (imageSources[block.assetId]) {
      const image = document.createElement('img')
      image.src = imageSources[block.assetId]
      image.alt = block.alt
      image.draggable = false
      figure.append(image)
    } else {
      const missing = document.createElement('span')
      missing.className = 'diagram-document__missing-image'
      missing.textContent = '图片暂不可用'
      figure.append(missing)
    }
    imageRun.append(figure)
  }
  return root.innerHTML
}

export function diagramEditorHtmlToDocument(html: string, previous: DiagramDocument): DiagramDocument {
  const root = document.createElement('div')
  root.innerHTML = html
  // Layout containers are editor scaffolding, not text. Unwrap them before
  // extracting ranges so resizing rows cannot introduce empty document blocks.
  for (const run of Array.from(root.querySelectorAll<HTMLElement>('[data-diagram-image-run]')).reverse()) {
    run.replaceWith(...Array.from(run.childNodes))
  }
  const images = new Map(previous.blocks.flatMap((block) => block.type === 'image' ? [[block.id, block] as const] : []))
  const textIds = previous.blocks.filter((block, index, all) => block.type === 'text'
    && (index === 0 || all[index - 1].type === 'image')).map((block) => block.id)
  const blocks: DiagramDocumentBlock[] = []
  let textIndex = 0
  const range = document.createRange()
  range.setStart(root, 0)
  function appendText() {
    const fragment = document.createElement('div')
    fragment.append(range.cloneContents())
    const sanitized = sanitizeDiagramText(fragment.innerHTML)
    if (!sanitized) return
    blocks.push({ id: textIds[textIndex] ?? `document-text-${textIndex}`, type: 'text', html: sanitized })
    textIndex += 1
  }
  for (const figure of root.querySelectorAll<HTMLElement>('figure[data-diagram-image]')) {
    range.setEndBefore(figure)
    appendText()
    const block = images.get(figure.dataset.diagramImage ?? '')
    if (block) {
      const widthPreset = normalizeDiagramImageWidthPreset(figure.dataset.imageWidth)
      // Keep the absence of a width on old images stable until an actual resize.
      blocks.push(widthPreset && widthPreset !== (block.widthPreset ?? 'full') ? { ...block, widthPreset } : block)
    }
    range.setStartAfter(figure)
  }
  range.setEnd(root, root.childNodes.length)
  appendText()
  return normalizeDiagramDocument({ blocks })
}

// Use the same references for loading, staging, export and cache retention.
export function collectDiagramImageAssetIds(nodes: Array<Pick<Node, 'type' | 'data'>>): string[] {
  return Array.from(new Set(nodes.flatMap((node) => {
    if (node.type === 'imageNode') return typeof node.data.assetId === 'string' && node.data.assetId.trim() ? [node.data.assetId] : []
    if (node.type === 'videoGeneration') {
      const data = normalizeVideoGeneration(node.data)
      return [...data.parts.flatMap((p) => p.type === 'image' ? [p.assetId] : []), ...data.jobs.flatMap((j) => j.inputSnapshot?.images.map((i) => i.assetId) ?? [])]
    }
    if (node.type !== 'diagramNode') return []
    const document = node.data.document as DiagramDocument | undefined
    return (document?.blocks ?? []).flatMap((block) => block.type === 'image' ? [block.assetId] : [])
  })))
}
