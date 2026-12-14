import type { StoredFlowProjectSnapshot, StoredNodeData } from './flowStorage'
import type { Node } from 'reactflow'

export type CanvasSearchAsset = { id: string; name?: string; title?: string; fileName?: string; relativePath?: string }
export type CanvasSearchField = 'title' | 'body' | 'link' | 'resource'
type SearchField = { kind: CanvasSearchField; text: string; normalized: string }
export type CanvasSearchEntry = {
  boardId: string
  boardTitle: string
  nodeId: string
  title: string
  nodeType: string
  typeLabel: string
  groupPath: string
  fields: SearchField[]
}
export type CanvasSearchResult = Omit<CanvasSearchEntry, 'fields'> & {
  snippet: string
  matchedFields: CanvasSearchField[]
}

const typeLabels: Record<string, string> = {
  editableText: '文字', diagramNode: '流程节点', group: '组', groupFrame: '组', groupNode: '组',
  imageNode: '图片', videoNode: '视频', audioNode: '音频', fileNode: '文件', attachmentNode: '文件',
  boardNode: '白板引用', boardReference: '白板引用', codexNode: 'AI 节点', videoGeneration: '视频制作', audioProduction: '音频制作',
}
function normalize(value: string) { return value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim() }
function text(value: unknown) { return typeof value === 'string' ? value : '' }
function record(value: unknown): Record<string, unknown> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {} }
function array(value: unknown): unknown[] { return Array.isArray(value) ? value : [] }
function readable(value: string) { return value && !/^(?:data|blob):/i.test(value.trim()) ? value : '' }

function richText(value: unknown) {
  const html = text(value)
  if (!html) return { body: '', links: [] as string[] }
  const root = new DOMParser().parseFromString(html, 'text/html').body
  root.querySelectorAll('script,style,noscript,template').forEach(item => item.remove())
  const links = [...root.querySelectorAll('a[href]')].map(item => readable(item.getAttribute('href') ?? '')).filter(Boolean)
  root.querySelectorAll('br').forEach(item => item.replaceWith('\n'))
  root.querySelectorAll('p,div,li,h1,h2,h3,h4').forEach(item => item.append('\n'))
  return { body: root.textContent?.replace(/[\t ]+/g, ' ').trim() ?? '', links }
}

function indexNode(node: Node<StoredNodeData>, assets: Map<string, CanvasSearchAsset>) {
  const data = record(node.data)
  const fields: SearchField[] = []
  const seen = new Set<string>()
  function add(kind: CanvasSearchField, value: unknown) {
    const source = readable(text(value)).trim()
    const normalized = normalize(source)
    if (!normalized || seen.has(`${kind}:${normalized}`)) return
    seen.add(`${kind}:${normalized}`)
    fields.push({ kind, text: source, normalized })
  }
  function html(value: unknown) {
    const parsed = richText(value)
    add('body', parsed.body)
    parsed.links.forEach(value => add('link', value))
  }
  function asset(value: unknown) {
    const meta = assets.get(text(value))
    if (meta) [meta.name, meta.title, meta.fileName, meta.relativePath].forEach(value => add('resource', value))
  }
  add('title', data.title)
  html(data.contentHtml)
  array(data.promptBlocks).forEach(block => html(record(block).contentHtml))
  array(data.links).forEach(link => {
    const value = record(link)
    add('link', value.url); add('link', value.label)
  })
  for (const key of ['instruction', 'description', 'transcript']) add('body', data[key])
  for (const key of ['relativePath', 'fileName']) add('resource', data[key])
  asset(data.assetId)
  array(record(data.document).blocks).forEach(block => {
    const value = record(block)
    if (value.type === 'text') html(value.html)
    else if (value.type === 'image') { add('resource', value.alt); asset(value.assetId) }
  })
  array(data.parts).forEach(part => {
    const value = record(part)
    if (value.type === 'text') add('body', value.text)
    else if (value.type === 'image') asset(value.assetId)
  })
  array(data.templates).forEach(template => add('body', record(template).text))
  Object.values(record(data.drafts)).forEach(draft => {
    const value = record(draft)
    for (const key of ['prompt', 'style', 'instruments', 'accent', 'emotion', 'previewText']) add('body', value[key])
  })
  array(data.candidates).forEach(candidate => {
    const value = record(candidate)
    add('resource', value.fileName); add('resource', value.relativePath); asset(value.assetId)
  })
  return fields
}

// Index the stored model, including collapsed and viewport-culled nodes. Never load media bytes.
export function buildCanvasSearchIndex(project: StoredFlowProjectSnapshot, assetMetadata: CanvasSearchAsset[] = []): CanvasSearchEntry[] {
  const assets = new Map(assetMetadata.map(asset => [asset.id, asset]))
  return project.boards.flatMap(({ document, summary }) => {
    const byId = new Map(document.nodes.map(node => [node.id, node]))
    return document.nodes.map(node => {
      const data = record(node.data)
      const names: string[] = []
      const visited = new Set([node.id])
      let parentId = node.parentNode
      while (parentId && !visited.has(parentId)) {
        visited.add(parentId)
        const parent = byId.get(parentId)
        if (!parent) break
        names.unshift(text(record(parent.data).title) || '未命名组')
        parentId = parent.parentNode
      }
      const nodeType = node.type ?? ''
      return { boardId: document.id, boardTitle: document.title || summary.title || '未命名白板', nodeId: node.id,
        title: text(data.title).trim() || typeLabels[nodeType] || '未命名节点', nodeType,
        typeLabel: typeLabels[nodeType] || '节点', groupPath: names.join(' / '), fields: indexNode(node, assets) }
    })
  })
}

const fieldOrder: CanvasSearchField[] = ['title', 'body', 'link', 'resource']
function snippet(value: string, terms: string[]) {
  const source = value.replace(/\s+/g, ' ').trim()
  const lower = source.toLocaleLowerCase()
  const positions = terms.map(term => lower.indexOf(term)).filter(index => index >= 0)
  const start = Math.max(0, (positions.length ? Math.min(...positions) : 0) - 35)
  const end = Math.min(source.length, start + 170)
  return `${start > 0 ? '…' : ''}${source.slice(start, end)}${end < source.length ? '…' : ''}`
}

export function searchCanvasIndex(entries: CanvasSearchEntry[], query: string, options: { boardId?: string; limit?: number } = {}): CanvasSearchResult[] {
  const normalizedQuery = normalize(query).slice(0, 500)
  if (!normalizedQuery) return []
  const terms = [...new Set(normalizedQuery.split(' '))].slice(0, 20)
  const matches: { entry: CanvasSearchEntry; matched: SearchField[]; score: number; order: number }[] = []
  entries.forEach((entry, order) => {
    if (options.boardId && entry.boardId !== options.boardId) return
    if (!terms.every(term => entry.fields.some(field => field.normalized.includes(term)))) return
    const matched = entry.fields.filter(field => terms.some(term => field.normalized.includes(term)))
    const title = entry.fields.find(field => field.kind === 'title')?.normalized ?? ''
    const score = title === normalizedQuery ? 0 : title.startsWith(normalizedQuery) ? 1 : title.includes(normalizedQuery) ? 2
      : 3 + Math.min(...matched.map(field => fieldOrder.indexOf(field.kind)))
    matches.push({ entry, matched, score, order })
  })
  return matches.sort((a, b) => a.score - b.score || a.order - b.order)
    .slice(0, Math.max(1, Math.min(500, options.limit ?? 100))).map(({ entry, matched }) => {
      const value = { boardId: entry.boardId, boardTitle: entry.boardTitle, nodeId: entry.nodeId, title: entry.title, nodeType: entry.nodeType, typeLabel: entry.typeLabel, groupPath: entry.groupPath }
      const detail = matched.find(field => field.kind !== 'title') ?? matched[0]
      return { ...value, snippet: snippet(detail.text, terms), matchedFields: fieldOrder.filter(kind => matched.some(field => field.kind === kind)) }
    })
}
