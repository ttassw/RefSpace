import { collectWebLinks } from './inlineLinks'
import { MarkerType, type Edge, type Node, type XYPosition } from 'reactflow'
import type { StoredNodeData, StoredDiagramNodeData, DiagramNodeKind } from './flowStorage'
import { normalizeDiagramDocument } from './diagramDocument'
import { sanitizeRichTextHtml } from './richTextSanitizer'
import type { StoredImageAssetRecord } from './imageAssetStorage'
import type { StoredVideoAssetRecord } from './videoAssetStorage'
import type { PortableProjectBinaryAssetRecord } from './projectDirectoryStorage'

export type CanvasAgentState = {
  projectId: string; boardId: string; title: string; version: string; readOnly: boolean; persistence?: string
  nodes: Array<Node<StoredNodeData>>; edges: Edge[]; selectedNodeIds: string[]
  collaboration?: { groupId?: string | null; protectedGroupIds?: string[] }
}
export type CanvasInsert = {
  id?: string; type: 'text' | 'image' | 'audio' | 'video' | 'group' | 'diagram'
  title?: string; text?: string; html?: string; parentId?: string; position?: XYPosition
  dataUrl?: string; fileName?: string; kind?: DiagramNodeKind; diagram?: boolean
}
export type CanvasNodeUpdate = {
  id: string; title?: string; text?: string; html?: string; position?: XYPosition
}
export type CanvasNodeMove = { id: string; parentId: string | null; position?: XYPosition }
export type CanvasChanges = {
  expectedVersion: string; insert?: CanvasInsert[]; update?: CanvasNodeUpdate[]
  edges?: Array<{ id?: string; source: string; target: string; label?: string }>
  move?: CanvasNodeMove[]; removeEdgeIds?: string[]
}
export type PreparedCanvasMedia = {
  type: 'imageNode' | 'audioNode' | 'videoNode'; data: StoredNodeData
  width: number; height: number
  imageAsset?: StoredImageAssetRecord; videoAsset?: StoredVideoAssetRecord; audioAsset?: PortableProjectBinaryAssetRecord
}

export function plainCanvasText(html: string) {
  const root = document.createElement('div')
  root.innerHTML = html
  root.querySelectorAll('br').forEach(br => br.replaceWith('\n'))
  root.querySelectorAll('div,p,li,h2,h3').forEach(el => el.append('\n'))
  return root.textContent?.trim() ?? ''
}

function textHtml(text: string) {
  const root = document.createElement('div')
  for (const line of text.split('\n')) {
    const p = document.createElement('div'); p.textContent = line; root.append(p)
  }
  return root.innerHTML || '<div><br></div>'
}

function point(value: XYPosition | undefined, fallback: XYPosition) {
  if (!value) return fallback
  if (!Number.isFinite(value.x) || !Number.isFinite(value.y) || Math.abs(value.x) > 1e7 || Math.abs(value.y) > 1e7) {
    throw new Error('节点位置无效')
  }
  return { x: value.x, y: value.y }
}

function size(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

function boundedText(value: unknown, max: number, label: string) {
  if (typeof value !== 'string' || value.length > max) throw new Error(`${label}无效或过长`)
  return value
}

export function assertCanvasVersion(state: CanvasAgentState, expectedVersion: string) {
  if (state.readOnly) throw new Error('当前画布只读')
  if (!expectedVersion || state.version !== expectedVersion) throw new Error('画布已变化，请重新读取后再修改（version-conflict）')
}

// This policy comes from the user's canvas controls, never from model-supplied tool arguments.
function collaborationAccess(state: CanvasAgentState) {
  const byId = new Map(state.nodes.map(node => [node.id, node]))
  const groupId = state.collaboration?.groupId ?? null
  if (groupId && byId.get(groupId)?.type !== 'groupFrame') throw new Error('本次协作组已不存在，请重新选择协作范围')
  const protectedGroupIds = [...new Set([...(state.collaboration?.protectedGroupIds ?? []), ...state.nodes.filter(node => node.type === 'groupFrame' && 'aiProtected' in node.data && node.data.aiProtected === true).map(node => node.id)])].filter(id => byId.get(id)?.type === 'groupFrame').sort()
  const descendants = (roots: string[]) => {
    const included = new Set(roots)
    let grew = true
    while (grew) {
      grew = false
      for (const node of state.nodes) if (node.parentNode && included.has(node.parentNode) && !included.has(node.id)) {
        included.add(node.id); grew = true
      }
    }
    return included
  }
  const scopeIds = groupId ? descendants([groupId]) : new Set(byId.keys())
  const protectedIds = descendants(protectedGroupIds)
  const protectedAncestorIds = new Set<string>()
  for (const id of protectedGroupIds) {
    let parent = byId.get(id)?.parentNode
    const seen = new Set([id])
    while (parent && !seen.has(parent)) {
      seen.add(parent); protectedAncestorIds.add(parent); parent = byId.get(parent)?.parentNode
    }
  }
  const canEdit = (id: string) => scopeIds.has(id) && !protectedIds.has(id)
  const assertEdit = (id: string) => {
    if (!scopeIds.has(id)) throw new Error('超出本次协作组范围，请由用户切换协作范围后重试')
    if (protectedIds.has(id)) throw new Error('参考组已保护，AI不能修改该组及其成员')
  }
  return { byId, groupId, protectedGroupIds, protectedIds, protectedAncestorIds, scopeIds, canEdit, assertEdit }
}

export function canvasCollaborationSignature(state: CanvasAgentState) {
  const policy = collaborationAccess(state)
  return JSON.stringify({ groupId: policy.groupId, protectedGroupIds: policy.protectedGroupIds })
}

function absolutePosition(node: Node<StoredNodeData>, byId: Map<string, Node<StoredNodeData>>) {
  const position = { ...node.position }; const seen = new Set([node.id]); let parentId = node.parentNode
  while (parentId) {
    if (seen.has(parentId)) throw new Error('分组不能循环包含')
    seen.add(parentId)
    const parent = byId.get(parentId)
    if (!parent) throw new Error('节点引用不存在的分组')
    position.x += parent.position.x; position.y += parent.position.y; parentId = parent.parentNode
  }
  return position
}

export function readCanvasContext(state: CanvasAgentState, options: {
  scope?: 'board' | 'selection'; groupId?: string; offset?: number; limit?: number
} = {}) {
  const access = collaborationAccess(state)
  const byId = access.byId
  const included = new Set<string>()
  if (options.groupId) {
    if (byId.get(options.groupId)?.type !== 'groupFrame') throw new Error('参考组不存在')
    included.add(options.groupId)
  } else if (options.scope === 'selection') {
    state.selectedNodeIds.forEach(id => included.add(id))
    if (!included.size) throw new Error('当前没有选中节点，请指定组或选择节点')
  } else state.nodes.forEach(node => included.add(node.id))
  // Parent membership is authoritative, including nested and collapsed groups.
  let grew = true
  while (grew) {
    grew = false
    for (const node of state.nodes) if (node.parentNode && included.has(node.parentNode) && !included.has(node.id)) {
      included.add(node.id); grew = true
    }
  }
  const all = state.nodes.filter(node => included.has(node.id))
  const offset = Math.max(0, Math.floor(options.offset ?? 0))
  const limit = Math.max(1, Math.min(200, Math.floor(options.limit ?? 100)))
  const nodes = all.slice(offset, offset + limit).map(node => {
    const data = Object.fromEntries(Object.entries(node.data).filter(([key, value]) =>
      typeof value !== 'function' && !['imageSrc', 'audioSrc', 'posterSrc', 'fileSrc'].includes(key)))
    const html = 'contentHtml' in data && typeof data.contentHtml === 'string' ? data.contentHtml : ''
    const doc = node.type === 'diagramNode' && 'document' in node.data ? normalizeDiagramDocument(node.data.document) : null
    const text = html ? plainCanvasText(html) : doc?.blocks.filter(block => block.type === 'text').map(block => plainCanvasText(block.html)).join('\n') ?? ''
    const parentTitles: string[] = []
    const visited = new Set([node.id])
    let parent = node.parentNode
    while (parent && !visited.has(parent)) {
      visited.add(parent)
      const ancestor = byId.get(parent)
      if (!ancestor) break
      parentTitles.unshift('title' in ancestor.data ? String(ancestor.data.title) : parent)
      parent = ancestor.parentNode
    }
    const links = collectWebLinks(html || doc?.blocks.filter(block => block.type === 'text').map(block => block.html).join('') || '')
    return { id: node.id, type: node.type, editableByAI: !state.readOnly && access.canEdit(node.id), parentId: node.parentNode ?? null, parentTitles,
      position: node.position, data, text, links,
      imageAssetIds: node.type === 'imageNode' && 'assetId' in data ? [data.assetId]
        : doc?.blocks.flatMap(block => block.type === 'image' ? [block.assetId] : []) ?? [] }
  })
  return { projectId: state.projectId, boardId: state.boardId, title: state.title, version: state.version,
    collaboration: { groupId: access.groupId, protectedGroupIds: access.protectedGroupIds },
    readOnly: state.readOnly, persistence: state.persistence ?? 'unknown', selectedNodeIds: state.selectedNodeIds, total: all.length,
    nextOffset: offset + nodes.length < all.length ? offset + nodes.length : null, nodes,
    edges: state.edges.filter(edge => included.has(edge.source) && included.has(edge.target)).map(edge => ({
      id: edge.id, source: edge.source, target: edge.target, label: typeof edge.label === 'string' ? edge.label : '',
      sourceHandle: edge.sourceHandle, targetHandle: edge.targetHandle,
    })),
    imageInstruction: '使用 read_reference_image 读取图片实际像素；不要仅凭标题或地址描述画面。资料链接只是入口，不代表已读取链接内容。',
  }
}

// Prepare a detached document. No editor, history or save mutation occurs until the whole batch validates.
export async function planCanvasChanges(state: CanvasAgentState, changes: CanvasChanges, options: {
  prepareMedia: (item: CanvasInsert) => Promise<PreparedCanvasMedia>
  createId: () => string
}) {
  assertCanvasVersion(state, changes.expectedVersion)
  const access = collaborationAccess(state)
  const inserts = changes.insert ?? []; const updates = changes.update ?? []; const edges = changes.edges ?? []
  const moves = changes.move ?? []; const removeEdgeIds = changes.removeEdgeIds ?? []
  if (![inserts, updates, edges, moves, removeEdgeIds].every(Array.isArray) || inserts.length + updates.length + moves.length > 100 || edges.length + removeEdgeIds.length > 200) {
    throw new Error('单次最多修改100个节点、200条连线')
  }
  if (!inserts.length && !updates.length && !edges.length && !moves.length && !removeEdgeIds.length) throw new Error('没有需要修改的内容')
  let nextNodes: Array<Node<StoredNodeData>> = state.nodes.map(node => ({ ...node, selected: false, data: { ...node.data } }))
  const ids = new Set(nextNodes.map(node => node.id))
  const createdIds: string[] = []
  const prepared: Array<{ item: CanvasInsert; node: Node<StoredNodeData> }> = []
  const slots = new Map<string, number>()
  const rootX = state.nodes.filter(node => !node.parentNode).reduce((right, node) =>
    Math.max(right, node.position.x + size(node.style?.width ?? node.width, 300) + 80), 80)
  // Validate all node types and IDs before decoding any media.
  for (const item of inserts) {
    if (!item || !['text','image','audio','video','group','diagram'].includes(item.type)) throw new Error('不支持的节点类型')
    const id = item.id ?? options.createId()
    boundedText(id, 160, '节点ID')
    if (!id || ids.has(id)) throw new Error(`节点ID重复：${id}`)
    ids.add(id); createdIds.push(id)
    const title = boundedText(item.title ?? '', 200, '标题')
    const slotKey = item.parentId ?? '__root__'; const slot = slots.get(slotKey) ?? 0; slots.set(slotKey, slot + 1)
    const childY = item.parentId ? state.nodes.filter(node => node.parentNode === item.parentId).reduce((bottom, node) =>
      Math.max(bottom, node.position.y + size(node.style?.height ?? node.height, 180) + 40), 100) : 100
    const position = point(item.position, { x: (item.parentId ? 40 : rootX) + (slot % 3) * 380, y: childY + Math.floor(slot / 3) * 320 })
    const node: Node<StoredNodeData> = { id, position, selected: true, data: { title, contentHtml: '' } }
    if (item.type === 'group') {
      node.type = 'groupFrame'; node.style = { width: 1040, height: 680 }
      node.data = { title: title || '参考组', diagram: !!item.diagram }
    } else if (item.type === 'diagram') {
      const kind = item.kind ?? 'process'
      if (!['terminal','process','decision','data'].includes(kind)) throw new Error('流程图节点类型无效')
      node.type = 'diagramNode'; node.data = { title: title || '新步骤', kind,
        document: normalizeDiagramDocument({ blocks: [{ id: 'text', type: 'text', html: textHtml(boundedText(item.text ?? '', 100000, '正文')) }] }) }
    } else if (item.type === 'text') {
      node.type = 'editableText'; node.style = { width: 300 }
      node.data = { title, contentHtml: sanitizeRichTextHtml(item.html === undefined
        ? textHtml(boundedText(item.text ?? '', 100000, '正文')) : boundedText(item.html, 200000, '正文')) }
    }
    prepared.push({ item, node })
  }
  const groups = new Map([...nextNodes, ...prepared.map(p => p.node)].filter(n => n.type === 'groupFrame').map(n => [n.id, n]))
  for (const { item, node } of prepared) if (item.parentId) {
    const group = groups.get(item.parentId)
    if (!group || item.parentId === node.id) throw new Error('目标分组无效')
    node.parentNode = item.parentId; node.extent = 'parent'; node.expandParent = true; node.zIndex = 10
    if (node.type === 'diagramNode' && !('diagram' in group.data && group.data.diagram)) throw new Error('流程图步骤需要放入流程图组')
  }
  // Reject cyclic group membership, including newly inserted nested groups.
  const allNodes = new Map([...nextNodes, ...prepared.map(p => p.node)].map(n => [n.id, n]))
  const movedIds = new Set<string>()
  for (const move of moves) {
    if (!move || movedIds.has(move.id)) throw new Error('同一节点不能重复调整归属')
    const node = allNodes.get(move.id)
    if (!node || !access.byId.has(move.id)) throw new Error(`节点不存在：${move?.id ?? ''}`)
    access.assertEdit(node.id)
    if (access.groupId === node.id) throw new Error('不能调整本次协作根组的归属，请由用户切换到整个白板')
    if (access.protectedAncestorIds.has(node.id)) throw new Error('该组包含受保护参考组，AI不能移动或调整其归属')
    if (move.parentId !== null && typeof move.parentId !== 'string') throw new Error('目标分组无效，移出组请明确传入null')
    if (move.parentId !== null && !groups.has(move.parentId)) throw new Error('目标分组无效')
    if (move.parentId === node.id) throw new Error('分组不能循环包含')
    const targetGroup = move.parentId ? groups.get(move.parentId) : undefined
    if (node.type === 'diagramNode' && targetGroup && !('diagram' in targetGroup.data && targetGroup.data.diagram)) throw new Error('流程图步骤需要放入流程图组')
    movedIds.add(node.id)
    if (move.parentId) { node.parentNode = move.parentId; node.extent = 'parent'; node.expandParent = true; node.zIndex = 10 }
    else { delete node.parentNode; delete node.extent; delete node.expandParent; delete node.zIndex }
  }
  for (const node of allNodes.values()) {
    const visited = new Set([node.id]); let parent = node.parentNode
    while (parent) {
      if (visited.has(parent)) throw new Error('分组不能循环包含')
      if (!allNodes.has(parent)) throw new Error('节点引用不存在的分组')
      visited.add(parent); parent = allNodes.get(parent)?.parentNode
    }
  }
  const inFinalScope = (id: string) => {
    if (!access.groupId) return true
    const seen = new Set<string>(); let current = allNodes.get(id)
    while (current && !seen.has(current.id)) {
      if (current.id === access.groupId) return true
      seen.add(current.id); current = current.parentNode ? allNodes.get(current.parentNode) : undefined
    }
    return false
  }
  const assertFinalEdit = (id: string) => {
    if (!inFinalScope(id)) throw new Error('超出本次协作组范围，请由用户切换协作范围后重试')
    const seen = new Set<string>(); let current = allNodes.get(id)
    while (current && !seen.has(current.id)) {
      if (access.protectedIds.has(current.id)) throw new Error('参考组已保护，AI不能向该组加入或移出内容')
      seen.add(current.id); current = current.parentNode ? allNodes.get(current.parentNode) : undefined
    }
  }
  for (const { node } of prepared) assertFinalEdit(node.id)
  for (const move of moves) {
    assertFinalEdit(move.id)
    if (move.parentId) assertFinalEdit(move.parentId)
  }
  const updatedIds = new Set<string>()
  for (const update of updates) {
    if (!update || updatedIds.has(update.id)) throw new Error('同一节点不能重复更新')
    const node = nextNodes.find(n => n.id === update.id)
    if (!node) throw new Error(`节点不存在：${update.id}`)
    access.assertEdit(update.id)
    if (update.position && movedIds.has(update.id)) throw new Error('调整归属时请只在moves中指定该节点位置')
    if (update.position && access.protectedAncestorIds.has(update.id)) throw new Error('该组包含受保护参考组，AI不能移动它')
    updatedIds.add(update.id)
    if (update.title !== undefined) node.data = { ...node.data, title: boundedText(update.title, 200, '标题') }
    if (update.position) node.position = point(update.position, node.position)
    if (update.text !== undefined || update.html !== undefined) {
      if (node.type === 'editableText') {
        const contentHtml = sanitizeRichTextHtml(update.html === undefined ? textHtml(boundedText(update.text, 100000, '正文')) : boundedText(update.html, 200000, '正文'))
        node.data = { ...node.data, contentHtml, promptBlocks: [{ id: options.createId(), contentHtml }] }
      } else if (node.type === 'diagramNode') {
        node.data = { ...(node.data as StoredDiagramNodeData), document: normalizeDiagramDocument({ blocks: [{ id: options.createId(), type: 'text', html: update.html === undefined ? textHtml(boundedText(update.text, 100000, '正文')) : boundedText(update.html, 200000, '正文') },
          ...('document' in node.data ? normalizeDiagramDocument(node.data.document).blocks.filter(b => b.type === 'image') : [])] }) }
      } else throw new Error('只有文字和流程图节点支持正文更新')
    }
  }
  // Resolve parents first so a batch moving both a group and one of its members is deterministic.
  const pendingMoves = new Map(moves.map(move => [move.id, move]))
  const resolveMove = (id: string) => {
    const move = pendingMoves.get(id)
    if (!move) return
    const node = allNodes.get(id)!
    if (node.parentNode) resolveMove(node.parentNode)
    const parent = node.parentNode ? allNodes.get(node.parentNode)! : undefined
    const origin = parent ? absolutePosition(parent, allNodes) : { x: 0, y: 0 }
    const before = absolutePosition(access.byId.get(id)!, access.byId)
    node.position = point(move.position, { x: before.x - origin.x, y: before.y - origin.y })
    pendingMoves.delete(id)
  }
  for (const move of moves) resolveMove(move.id)
  const removedEdgeIds = new Set<string>()
  const edgeById = new Map(state.edges.map(edge => [edge.id, edge]))
  for (const id of removeEdgeIds) {
    boundedText(id, 160, '连线ID')
    const edge = edgeById.get(id)
    if (!edge || removedEdgeIds.has(id)) throw new Error('待删除连线不存在或重复')
    access.assertEdit(edge.source); access.assertEdit(edge.target)
    removedEdgeIds.add(id)
  }
  const nextEdges = state.edges.filter(edge => !removedEdgeIds.has(edge.id)).map(edge => ({ ...edge }))
  const editedEdgeIds = new Set<string>()
  for (const edge of edges) {
    if (!edge || !ids.has(edge.source) || !ids.has(edge.target) || edge.source === edge.target) throw new Error('连线端点无效')
    assertFinalEdit(edge.source); assertFinalEdit(edge.target)
    if (edge.id && (removedEdgeIds.has(edge.id) || editedEdgeIds.has(edge.id))) throw new Error('同一连线不能重复修改或同时删除')
    if (edge.id) editedEdgeIds.add(edge.id)
    const originalEdge = edge.id ? edgeById.get(edge.id) : undefined
    if (originalEdge) { access.assertEdit(originalEdge.source); access.assertEdit(originalEdge.target) }
    const label = edge.label === undefined ? undefined : boundedText(edge.label, 500, '连线说明')
    const existing = edge.id ? nextEdges.find(e => e.id === edge.id) : undefined
    // An omitted label preserves a human's existing annotation; only an explicit empty string clears it.
    if (existing) Object.assign(existing, { source: edge.source, target: edge.target, ...(label === undefined ? {} : { label }) })
    else nextEdges.push({ id: edge.id ?? options.createId(), source: edge.source, target: edge.target, label: label ?? '',
      ...(allNodes.get(edge.source)?.type === 'diagramNode' ? { markerEnd: { type: MarkerType.ArrowClosed } } : {}),
      sourceHandle: allNodes.get(edge.source)?.type === 'diagramNode' ? 'bottom-source' : undefined,
      targetHandle: allNodes.get(edge.target)?.type === 'diagramNode' ? 'top-target' : undefined })
  }
  if (new Set(nextEdges.map(e => e.id)).size !== nextEdges.length) throw new Error('连线ID重复')
  const media: PreparedCanvasMedia[] = []
  for (const entry of prepared) if (['image','audio','video'].includes(entry.item.type)) {
    const result = await options.prepareMedia(entry.item)
    media.push(result)
    Object.assign(entry.node, { type: result.type, data: { ...result.data, title: entry.item.title ?? '' }, style: { width: result.width, height: result.height } })
  }
  // Parents must precede children in React Flow, including nested groups.
  nextNodes = [...nextNodes, ...prepared.map(p => p.node)]
  const ordered: typeof nextNodes = []; const emitted = new Set<string>()
  while (ordered.length < nextNodes.length) for (const node of nextNodes) if (!emitted.has(node.id) && (!node.parentNode || emitted.has(node.parentNode))) {
    ordered.push(node); emitted.add(node.id)
  }
  const affectedGroups = new Set<string>()
  const addAncestors = (node: Node<StoredNodeData> | undefined, byId: Map<string, Node<StoredNodeData>>) => {
    const seen = new Set<string>()
    let current = node
    while (current && !seen.has(current.id)) {
      seen.add(current.id)
      if (current.type === 'groupFrame') affectedGroups.add(current.id)
      current = current.parentNode ? byId.get(current.parentNode) : undefined
    }
  }
  for (const id of [...createdIds, ...updatedIds, ...movedIds]) {
    addAncestors(access.byId.get(id), access.byId); addAncestors(allNodes.get(id), allNodes)
  }
  const fittableGroupIds = ordered.filter(node => node.type === 'groupFrame' && inFinalScope(node.id)
    && !access.protectedIds.has(node.id) && !access.protectedAncestorIds.has(node.id)).map(node => node.id)
  const fittable = new Set(fittableGroupIds)
  return { nodes: ordered, edges: nextEdges, createdIds, updatedIds: [...new Set([...updatedIds, ...movedIds])],
    movedIds: [...movedIds], removedEdgeIds: [...removedEdgeIds], affectedGroupIds: [...affectedGroups].filter(id => fittable.has(id)), fittableGroupIds, media }
}
