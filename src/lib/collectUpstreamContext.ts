import type { Edge, Node } from 'reactflow'

export type UpstreamContextItem = {
  nodeId: string
  nodeType: string | undefined
  title?: string
  kind: 'text' | 'image' | 'video' | 'unknown'
  summary: string
  raw?: unknown
}

export type CollectedUpstreamContext = {
  codexNodeId: string
  items: UpstreamContextItem[]
  markdown: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function getStringField(data: Record<string, unknown>, key: string) {
  const value = data[key]
  return typeof value === 'string' ? value : undefined
}

function getNumberField(data: Record<string, unknown>, key: string) {
  const value = data[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function summarizePromptBlocks(value: unknown) {
  if (!Array.isArray(value)) {
    return ''
  }

  return value
    .map((block, index) => {
      if (!isRecord(block)) {
        return ''
      }

      const contentHtml = getStringField(block, 'contentHtml') ?? ''
      return contentHtml ? `Block ${index + 1}: ${contentHtml}` : ''
    })
    .filter(Boolean)
    .join('\n')
}

function getNodeTitle(data: Record<string, unknown>) {
  return getStringField(data, 'title')?.trim() || undefined
}

function createTextContextItem(node: Node): UpstreamContextItem {
  const data = isRecord(node.data) ? node.data : {}
  const title = getNodeTitle(data)
  const contentHtml = getStringField(data, 'contentHtml') ?? ''
  const promptBlockSummary = summarizePromptBlocks(data.promptBlocks)
  const tone = getStringField(data, 'tone')
  const summaryParts = [
    title ? `title: ${title}` : '',
    tone ? `tone: ${tone}` : '',
    contentHtml ? `HTML content:\n${contentHtml}` : '',
    promptBlockSummary ? `Prompt blocks:\n${promptBlockSummary}` : '',
  ].filter(Boolean)

  return {
    nodeId: node.id,
    nodeType: node.type,
    title,
    kind: 'text',
    summary: summaryParts.join('\n\n') || 'Empty text node.',
    raw: data,
  }
}

function createImageContextItem(node: Node): UpstreamContextItem {
  const data = isRecord(node.data) ? node.data : {}
  const title = getNodeTitle(data)
  const naturalWidth = getNumberField(data, 'naturalWidth')
  const naturalHeight = getNumberField(data, 'naturalHeight')
  const summary = [
    title ? `title: ${title}` : '',
    `assetId: ${getStringField(data, 'assetId') ?? ''}`,
    `imageSrc: ${getStringField(data, 'imageSrc') ?? ''}`,
    `size: ${naturalWidth ?? ''}x${naturalHeight ?? ''}`,
  ].filter((line) => line.trim().length > 0).join('\n')

  return {
    nodeId: node.id,
    nodeType: node.type,
    title,
    kind: 'image',
    summary,
    raw: data,
  }
}

function createVideoContextItem(node: Node): UpstreamContextItem {
  const data = isRecord(node.data) ? node.data : {}
  const title = getNodeTitle(data)
  const naturalWidth = getNumberField(data, 'naturalWidth')
  const naturalHeight = getNumberField(data, 'naturalHeight')
  const summary = [
    title ? `title: ${title}` : '',
    `assetId: ${getStringField(data, 'assetId') ?? ''}`,
    `posterSrc: ${getStringField(data, 'posterSrc') ?? ''}`,
    `duration: ${getNumberField(data, 'duration') ?? ''}`,
    `size: ${naturalWidth ?? ''}x${naturalHeight ?? ''}`,
  ].filter((line) => line.trim().length > 0).join('\n')

  return {
    nodeId: node.id,
    nodeType: node.type,
    title,
    kind: 'video',
    summary,
    raw: data,
  }
}

function createUnknownContextItem(node: Node): UpstreamContextItem {
  const data = isRecord(node.data) ? node.data : {}
  const title = getNodeTitle(data)

  return {
    nodeId: node.id,
    nodeType: node.type,
    title,
    kind: 'unknown',
    summary: title ? `title: ${title}` : `Node type: ${node.type ?? 'unknown'}`,
    raw: data,
  }
}

function createContextItem(node: Node): UpstreamContextItem {
  if (node.type === 'editableText') {
    return createTextContextItem(node)
  }

  if (node.type === 'imageNode') {
    return createImageContextItem(node)
  }

  if (node.type === 'videoNode') {
    return createVideoContextItem(node)
  }

  return createUnknownContextItem(node)
}

function getHeading(item: UpstreamContextItem) {
  const title = item.title || item.nodeId

  switch (item.kind) {
    case 'text':
      return `## TextNode: ${title}`
    case 'image':
      return `## ImageNode: ${title}`
    case 'video':
      return `## VideoNode: ${title}`
    default:
      return `## ${item.nodeType ?? 'UnknownNode'}: ${title}`
  }
}

function buildMarkdown(codexNodeId: string, items: UpstreamContextItem[]) {
  const sections = items.map((item) => [
    getHeading(item),
    '',
    `nodeId: ${item.nodeId}`,
    `nodeType: ${item.nodeType ?? 'unknown'}`,
    '',
    item.summary,
  ].join('\n'))

  return [
    '# CodexNode Upstream Context',
    '',
    `codexNodeId: ${codexNodeId}`,
    '',
    sections.length > 0 ? sections.join('\n\n') : 'No upstream nodes connected.',
  ].join('\n')
}

export function collectUpstreamContext(params: {
  nodes: Node[]
  edges: Edge[]
  codexNodeId: string
}): CollectedUpstreamContext {
  const nodeById = new Map(params.nodes.map((node) => [node.id, node] as const))
  const upstreamNodeIds = params.edges
    .filter((edge) => edge.target === params.codexNodeId)
    .map((edge) => edge.source)
  const items = upstreamNodeIds
    .map((nodeId) => nodeById.get(nodeId))
    .filter((node): node is Node => !!node)
    .map((node) => createContextItem(node))

  return {
    codexNodeId: params.codexNodeId,
    items,
    markdown: buildMarkdown(params.codexNodeId, items),
  }
}
