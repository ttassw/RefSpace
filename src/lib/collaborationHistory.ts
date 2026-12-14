import { cloneStoredDocument } from './cloneStoredDocument'
import { isNormalizedDiagramDocument, type DiagramDocument } from './diagramDocument'
import type { Edge, Node } from 'reactflow'
import { normalizePersistentEdges, normalizePersistentNodes } from './boardRuntimeSnapshot'
import { parseFlowDocumentInput, type StoredFlowDocument, type StoredNodeData } from './flowStorage'
import { toneOptions } from './editorPreferences'

export type CollaborationHistoryChange = {
  target: 'node' | 'edge' | 'board'
  nodeId?: string
  edgeId?: string
  title: string
  kind: 'added' | 'removed' | 'modified'
  before: string
  after: string
}

export type CollaborationHistoryEntry = {
  id: string
  projectId: string
  boardId: string
  boardTitle: string
  actor: 'human' | 'ai'
  createdAt: string
  reason: string
  summary: string
  before: StoredFlowDocument
  after: StoredFlowDocument
  changes: CollaborationHistoryChange[]
  presentationVersion?: 1
}
export type HistoryEntry = CollaborationHistoryEntry

export const collaborationHistoryBoardLimit = 20
export const collaborationHistoryProjectLimit = 100
export const collaborationHistoryDebounceMs = 800

export interface CollaborationHistoryStore {
  listProject(projectId: string): Promise<CollaborationHistoryEntry[]>
  append(entry: CollaborationHistoryEntry): Promise<void>
}

/** Detached restore snapshots use the existing document schema, without editor state. */
export function normalizeCollaborationDocument(document: StoredFlowDocument): StoredFlowDocument {
  const parsed = parseFlowDocumentInput(document.id, document)
  if (!parsed) throw new Error('无法创建协作恢复点：白板内容无效')
  return {
    ...parsed,
    nodes: normalizePersistentNodes(parsed.nodes).map(node => {
      delete node.hidden
      return node
    }),
    edges: normalizePersistentEdges(parsed.edges),
    viewport: { ...parsed.viewport },
  }
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => [key, stableValue(item)]))
}
const stable = (value: unknown) => JSON.stringify(stableValue(value))

function semanticNode(node: Node<StoredNodeData>) {
  const content = { ...node }
  // React Flow fills measured dimensions after mount; user resizing persists in style instead.
  delete content.width
  delete content.height
  return content
}

function sameSemanticNode(left: Node<StoredNodeData>, right: Node<StoredNodeData>) {
  const before = semanticNode(left), after = semanticNode(right)
  if (left.type === 'diagramNode' && right.type === 'diagramNode'
    && 'document' in left.data && 'document' in right.data
    && left.data.document === right.data.document && isNormalizedDiagramDocument(left.data.document)) {
    before.data = { ...left.data, document: undefined }
    after.data = { ...right.data, document: undefined }
  }
  return stable(before) === stable(after)
}

function plainHtml(html: string) {
  if (typeof DOMParser === 'undefined') return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<[^>]*>/g, '')
  const root = new DOMParser().parseFromString(html, 'text/html').body
  root.querySelectorAll('script,style,iframe,object').forEach(element => element.remove())
  root.querySelectorAll('br').forEach(element => element.replaceWith('\n'))
  root.querySelectorAll('p,div,li,h1,h2,h3').forEach(element => element.append('\n'))
  return root.textContent?.trim() ?? ''
}

function nodeTitle(node: Node<StoredNodeData>) {
  return 'title' in node.data && typeof node.data.title === 'string' && node.data.title.trim() ? node.data.title : node.id
}

const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {}
const text = (value: unknown) => typeof value === 'string' ? value : ''
const items = (value: unknown) => Array.isArray(value) ? value.map(record) : []
const stateLabels: Record<string, string> = { idle: '未开始', queued: '等待中', preparing: '准备中', quoted: '已报价', submitted: '已提交',
  running: '进行中', succeeded: '已完成', failed: '失败', unknown: '待确认' }
const audioLabels: Record<string, string> = { 'sound-effects': '音效', music: '音乐', 'voice-design': '音色设计' }

const diagramDescriptions = new WeakMap<DiagramDocument, string>()

function diagramBodyDescription(document: unknown): string {
  const normalized = isNormalizedDiagramDocument(document)
  const cached = normalized ? diagramDescriptions.get(document) : undefined
  if (cached !== undefined) return cached
  const description = items(record(document).blocks).map(block => block.type === 'image'
    ? `图片：${text(block.alt) || '参考图'}（${text(block.assetId)}）` : plainHtml(text(block.html))).join('\n\n')
  if (normalized) diagramDescriptions.set(document, description)
  return description
}

function nodeDescription(node: Node<StoredNodeData>, nodeMap: Map<string, Node<StoredNodeData>>) {
  const types: Record<string, string> = { editableText: '文字', groupFrame: '分组', diagramNode: '流程步骤', imageNode: '图片',
    videoNode: '视频', audioNode: '音频', fileNode: '文件', boardReference: '白板引用', codexNode: 'AI 节点',
    videoGeneration: '视频创作', audioProduction: '音频创作' }
  const data = record(node.data)
  const lines = [`标题：${nodeTitle(node)}`, `类型：${types[node.type ?? ''] ?? '节点'}`, `位置：${Number(node.position.x.toFixed(2))}, ${Number(node.position.y.toFixed(2))}`]
  const add = (label: string, value: unknown) => {
    if ((typeof value === 'string' && value.trim()) || typeof value === 'number') lines.push(`${label}：${value}`)
  }
  const reference = (label: string, sourceKey: string) => {
    const source = text(data[sourceKey])
    add(label, data.assetId || data.relativePath || (source.startsWith('data:') ? '内嵌素材' : source.startsWith('blob:') ? '预览素材' : source))
  }
  if (node.parentNode) add('所在组', nodeMap.has(node.parentNode) ? nodeTitle(nodeMap.get(node.parentNode)!) : node.parentNode)
  add('宽度', node.style?.width); add('高度', node.style?.height)
  if (node.type === 'editableText' || !node.type) {
    const blocks = items(data.promptBlocks)
    lines.push(`正文：\n${(blocks.length ? blocks.map(block => plainHtml(text(block.contentHtml))).join('\n\n') : plainHtml(text(data.contentHtml))) || '（空）'}`)
    add('配色', toneOptions.find(option => option.tone === data.tone)?.label)
  } else if (node.type === 'diagramNode') {
    add('步骤类型', ({ terminal: '起止', process: '步骤', decision: '判断', data: '数据' } as Record<string, string>)[text(data.kind)])
    const body = diagramBodyDescription(data.document)
    lines.push(`正文：\n${body || '（空）'}`)
  } else if (node.type === 'groupFrame') {
    add('分组类型', data.diagram ? '流程图组' : '参考组'); add('显示', data.collapsed ? '已折叠' : '已展开')
    add('AI保护', data.aiProtected ? '已保护' : '未保护')
    add('背景', data.fill)
    if (typeof data.expandedWidth === 'number' && typeof data.expandedHeight === 'number') add('展开尺寸', `${data.expandedWidth} × ${data.expandedHeight}`)
  } else if (node.type === 'imageNode') {
    reference('图片引用', 'imageSrc')
    if (data.naturalWidth && data.naturalHeight) add('图片原尺寸', `${data.naturalWidth} × ${data.naturalHeight}`)
    add('图上标注', `${items(data.overlayStrokes).length} 笔`)
  } else if (node.type === 'videoNode' || node.type === 'audioNode' || node.type === 'fileNode') {
    reference(node.type === 'videoNode' ? '视频引用' : node.type === 'audioNode' ? '音频引用' : '文件引用', node.type === 'audioNode' ? 'audioSrc' : 'fileSrc')
    add('时长', typeof data.duration === 'number' ? `${data.duration} 秒` : undefined)
    add('文件名', data.fileName); add('格式', data.mimeType); add('描述', data.description); add('对白', data.transcript); add('音色', data.voiceId)
    add('音频用途', audioLabels[text(data.productionKind)])
  } else if (node.type === 'boardReference') {
    add('目标白板', data.boardId)
  } else if (node.type === 'codexNode') {
    add('指令', data.instruction); add('状态', stateLabels[text(data.status)])
    add('输出', ({ text: '文字', image: '图片', jobs_jsonl: '生成任务清单' } as Record<string, string>)[text(data.outputType)])
    add('任务', ({ expand_content: '扩写内容', make_storyboard_text: '编写分镜', make_video_prompts: '编写视频提示词', make_jobs_jsonl: '编写生成任务', rewrite_with_review: '审阅并改写' } as Record<string, string>)[text(data.mode)])
    add('输出数量', Array.isArray(data.lastOutputNodeIds) ? data.lastOutputNodeIds.length : undefined); add('错误', data.error)
    const settings = record(data.outputType === 'image' ? data.imageOptions : data.outputType === 'jobs_jsonl' ? data.jobOptions : data.textOptions)
    add('画面比例', settings.aspectRatio); add('图片尺寸', settings.size); add('时长', typeof settings.duration === 'number' ? `${settings.duration} 秒` : undefined)
    add('文字格式', ({ markdown: 'Markdown', plain_text: '纯文字', json: 'JSON', jsonl: '任务列表' } as Record<string, string>)[text(settings.outputFormat)])
  } else if (node.type === 'videoGeneration') {
    const prompt = items(data.parts).map(part => part.type === 'image' ? `[参考图片：${text(part.assetId)}]` : text(part.text)).join('')
    lines.push(`创作内容：\n${prompt || '（空）'}`)
    const settings = record(data.settings)
    add('模型', settings.model); add('画面比例', settings.ratio); add('分辨率', settings.resolution); add('时长', typeof settings.duration === 'number' ? `${settings.duration} 秒` : undefined)
    for (const template of items(data.templates)) add('文字模板', template.text)
    for (const [index, job] of items(data.jobs).entries()) { add(`任务 ${index + 1}`, stateLabels[text(job.state)]); add('错误', job.error) }
  } else if (node.type === 'audioProduction') {
    add('创作类型', audioLabels[text(data.kind)])
    const drafts = record(data.drafts)
    for (const [kind, label] of Object.entries(audioLabels)) {
      const draft = record(drafts[kind])
      if (kind !== data.kind && !text(draft.prompt)) continue
      add(`${label}内容`, draft.prompt); add(`${label}时长`, typeof draft.duration === 'number' ? `${draft.duration} 秒` : undefined)
      add('风格', draft.style); add('乐器', draft.instruments); add('口音', draft.accent); add('情绪', draft.emotion); add('试听文本', draft.previewText)
      if (draft.loop === true) add('循环', '开启')
    }
    for (const candidate of items(data.candidates)) add('候选音频', `${text(candidate.fileName) || '音频'}（${text(candidate.assetId)}）`)
    const job = record(data.job); add('状态', stateLabels[text(job.status)]); add('错误', job.error)
  }
  return lines.join('\n')
}

function edgeDescription(edge: Edge, nodeMap: Map<string, Node<StoredNodeData>>) {
  const name = (id: string) => nodeMap.has(id) ? nodeTitle(nodeMap.get(id)!) : id
  const lines = [`连接：${name(edge.source)} → ${name(edge.target)}`, `说明：${typeof edge.label === 'string' ? plainHtml(edge.label) || '（空）' : '（空）'}`]
  if (edge.style?.stroke) lines.push(`线条颜色：${edge.style.stroke}`)
  if (edge.animated) lines.push('流动动画：开启')
  return lines.join('\n')
}

export function diffCollaborationDocuments(before: StoredFlowDocument, after: StoredFlowDocument): CollaborationHistoryChange[] {
  const changes: CollaborationHistoryChange[] = []
  if (before.title !== after.title || before.canvasColor !== after.canvasColor) {
    changes.push({ target: 'board', title: after.title, kind: 'modified',
      before: `白板：${before.title}\n画布颜色：${before.canvasColor ?? '默认'}`,
      after: `白板：${after.title}\n画布颜色：${after.canvasColor ?? '默认'}` })
  }
  const beforeNodes = new Map(before.nodes.map(node => [node.id, node]))
  const afterNodes = new Map(after.nodes.map(node => [node.id, node]))
  for (const id of new Set([...beforeNodes.keys(), ...afterNodes.keys()])) {
    const oldNode = beforeNodes.get(id), nextNode = afterNodes.get(id)
    if (oldNode && nextNode && sameSemanticNode(oldNode, nextNode)) continue
    changes.push({ target: 'node', nodeId: id, title: nodeTitle(nextNode ?? oldNode!),
      kind: !oldNode ? 'added' : !nextNode ? 'removed' : 'modified',
      before: oldNode ? nodeDescription(oldNode, beforeNodes) : '', after: nextNode ? nodeDescription(nextNode, afterNodes) : '' })
  }
  const beforeEdges = new Map(before.edges.map(edge => [edge.id, edge]))
  const afterEdges = new Map(after.edges.map(edge => [edge.id, edge]))
  for (const id of new Set([...beforeEdges.keys(), ...afterEdges.keys()])) {
    const oldEdge = beforeEdges.get(id), nextEdge = afterEdges.get(id)
    if (oldEdge && nextEdge && stable(oldEdge) === stable(nextEdge)) continue
    const edge = nextEdge ?? oldEdge!
    changes.push({ target: 'edge', edgeId: id, title: typeof edge.label === 'string' && edge.label ? plainHtml(edge.label) : `${edge.source} → ${edge.target}`,
      kind: !oldEdge ? 'added' : !nextEdge ? 'removed' : 'modified',
      before: oldEdge ? edgeDescription(oldEdge, beforeNodes) : '', after: nextEdge ? edgeDescription(nextEdge, afterNodes) : '' })
  }
  return changes
}

export function createCollaborationHistoryEntry(options: {
  id?: string; projectId: string; actor: CollaborationHistoryEntry['actor']; reason: string
  before: StoredFlowDocument; after: StoredFlowDocument; createdAt?: string; checkpointLabel?: string
}): CollaborationHistoryEntry | null {
  const before = normalizeCollaborationDocument(options.before), after = normalizeCollaborationDocument(options.after)
  if (before.id !== after.id) throw new Error('协作记录不能跨白板合并')
  const checkpoint = options.reason === 'checkpoint'
  const changes = checkpoint ? [] : diffCollaborationDocuments(before, after)
  if (!checkpoint && !changes.length) return null
  const summary = checkpoint ? options.checkpointLabel?.trim() || '手动恢复点'
    : changeSummary(changes)
  return { id: options.id ?? crypto.randomUUID(), projectId: options.projectId, boardId: after.id, boardTitle: after.title,
    actor: options.actor, createdAt: options.createdAt ?? new Date().toISOString(), reason: options.reason, summary,
    before: checkpoint ? cloneStoredDocument(after) : before, after, changes, presentationVersion: 1 }
}

function changeSummary(changes: CollaborationHistoryChange[]) {
  const counts = { added: 0, removed: 0, modified: 0 }
  for (const change of changes) counts[change.kind] += 1
  return [counts.added && `新增 ${counts.added} 项`, counts.modified && `修改 ${counts.modified} 项`, counts.removed && `移除 ${counts.removed} 项`].filter(Boolean).join(' · ') || '内容未变化'
}

/** Derive readable display data for older rows without rewriting their saved snapshots or metadata. */
export function presentCollaborationHistoryEntry(entry: CollaborationHistoryEntry): CollaborationHistoryEntry {
  if (entry.presentationVersion === 1) return entry
  if (entry.reason === 'checkpoint') return { ...entry, changes: [], presentationVersion: 1 }
  // Stored snapshots were normalized on creation; keep read-time work to the display projection.
  const changes = diffCollaborationDocuments(entry.before, entry.after)
  return { ...entry, changes, summary: changeSummary(changes), presentationVersion: 1 }
}

export function limitCollaborationHistory(entries: readonly CollaborationHistoryEntry[]): CollaborationHistoryEntry[] {
  const unique = new Map(entries.map(entry => [`${entry.projectId}\0${entry.id}`, entry]))
  const projectCounts = new Map<string, number>(), boardCounts = new Map<string, number>()
  return [...unique.values()].sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id)).filter(entry => {
    const boardKey = `${entry.projectId}\0${entry.boardId}`
    const projectCount = projectCounts.get(entry.projectId) ?? 0, boardCount = boardCounts.get(boardKey) ?? 0
    if (projectCount >= collaborationHistoryProjectLimit || boardCount >= collaborationHistoryBoardLimit) return false
    projectCounts.set(entry.projectId, projectCount + 1); boardCounts.set(boardKey, boardCount + 1)
    return true
  })
}

const databaseName = 'refspace-collaboration-history'
const storeName = 'entries'

export function createIndexedDbCollaborationHistoryStore(factory?: IDBFactory): CollaborationHistoryStore {
  // Older rows have no display version. Project+entry IDs are immutable in the store.
  // Keep only the last project's retained legacy projections, never its board snapshots.
  let legacyProject = ''
  let legacyViews = new Map<string, Pick<CollaborationHistoryEntry, 'summary' | 'changes'>>()
  function presentProject(projectId: string, rows: CollaborationHistoryEntry[]) {
    const retained = limitCollaborationHistory(rows)
    const nextViews: typeof legacyViews = new Map()
    const entries = retained.map(row => {
      if (row.presentationVersion === 1) return row
      const cached = projectId === legacyProject ? legacyViews.get(row.id) : undefined
      const entry = cached ? { ...row, ...structuredClone(cached), presentationVersion: 1 as const } : presentCollaborationHistoryEntry(row)
      nextViews.set(row.id, cached ?? structuredClone({ summary: entry.summary, changes: entry.changes }))
      return entry
    })
    legacyProject = projectId
    legacyViews = nextViews
    return entries
  }

  async function open() {
    const indexedDb = factory ?? globalThis.indexedDB
    if (!indexedDb) throw new Error('当前环境不支持协作记录存储（IndexedDB）')
    return new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDb.open(databaseName, 1)
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(storeName, { keyPath: ['projectId', 'id'] })
        store.createIndex('projectId', 'projectId', { unique: false })
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('协作记录存储打开失败'))
      request.onblocked = () => reject(new Error('协作记录存储被其他窗口占用，请关闭旧窗口后重试'))
    })
  }
  return {
    async listProject(projectId) {
      const database = await open()
      return new Promise((resolve, reject) => {
        const transaction = database.transaction(storeName, 'readonly')
        const request = transaction.objectStore(storeName).index('projectId').getAll(projectId)
        transaction.oncomplete = () => {
          database.close()
          try { resolve(presentProject(projectId, request.result as CollaborationHistoryEntry[])) }
          catch (error) { reject(error) }
        }
        transaction.onerror = transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('协作记录读取失败')) }
      })
    },
    async append(entry) {
      const database = await open()
      return new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(storeName, 'readwrite')
        const store = transaction.objectStore(storeName)
        const request = store.index('projectId').getAll(entry.projectId)
        request.onsuccess = () => {
          const previous = request.result as CollaborationHistoryEntry[]
          // History IDs are immutable: retried or concurrent project copies must never replace an existing record.
          const existing = previous.some(item => item.id === entry.id)
          const retained = limitCollaborationHistory(existing ? previous : [...previous, entry])
          const ids = new Set(retained.map(item => item.id))
          for (const item of previous) if (!ids.has(item.id)) store.delete([item.projectId, item.id])
          if (!existing && ids.has(entry.id)) store.put(structuredClone(entry))
        }
        transaction.oncomplete = () => { database.close(); resolve() }
        transaction.onerror = transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('协作记录写入失败')) }
      })
    },
  }
}

export const collaborationHistoryStore = createIndexedDbCollaborationHistoryStore()

type PendingChange = { before: StoredFlowDocument; after: StoredFlowDocument; reason: string }
type AiBoundary = { pending: PendingChange | null; active: boolean }

/** Debounce comparisons and serialization work; failed entries remain queued for an explicit flush retry. */
export function createCollaborationHistoryRecorder(options: {
  projectId: string; boardId: string; initialDocument: StoredFlowDocument; store: CollaborationHistoryStore
  isReadOnly?: () => boolean; onStored?: (entry: CollaborationHistoryEntry) => void; onError?: (error: unknown) => void
  debounceMs?: number; now?: () => number
}) {
  let baseline = cloneStoredDocument(options.initialDocument)
  let human: PendingChange | null = null, ai: AiBoundary | null = null
  let timer: ReturnType<typeof setTimeout> | undefined, running: Promise<void> | null = null
  let outbox: CollaborationHistoryEntry[] = [], lastTime = 0
  const cancelTimer = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined }
  const report = (error: unknown) => options.onError?.(error)
  const stamp = () => { lastTime = Math.max((options.now ?? Date.now)(), lastTime + 1); return new Date(lastTime).toISOString() }
  const drain = (): Promise<void> => {
    if (running) return running
    const task = Promise.resolve().then(async () => {
      while (outbox.length) {
        const entry = outbox[0]
        await options.store.append(entry)
        outbox = outbox.filter(item => item.id !== entry.id)
        options.onStored?.(entry)
      }
    })
    running = task
    void task.then(() => { if (running === task) running = null }, error => { if (running === task) running = null; report(error) })
    return task
  }
  const enqueue = (pending: PendingChange, actor: CollaborationHistoryEntry['actor'], checkpointLabel?: string) => {
    const entry = createCollaborationHistoryEntry({ ...pending, actor, projectId: options.projectId, createdAt: stamp(), checkpointLabel })
    if (!entry) return
    outbox = limitCollaborationHistory([...outbox, entry]).reverse()
    void drain().catch(() => undefined)
  }
  const flushHuman = () => {
    cancelTimer()
    const pending = human; human = null
    if (pending) enqueue(pending, 'human')
  }
  const finishAi = (boundary: AiBoundary | null) => {
    if (!boundary?.active) return
    boundary.active = false
    if (ai === boundary) ai = null
    const pending = boundary.pending; boundary.pending = null
    if (pending) enqueue(pending, 'ai')
  }
  return {
    recordDocument(document: StoredFlowDocument, reason: string) {
      if (document.id !== options.boardId) return
      try {
        const after = cloneStoredDocument(document), before = baseline
        baseline = after
        if (options.isReadOnly?.()) return
        if (ai?.active) {
          ai.pending = { before: ai.pending?.before ?? before, after, reason }
        } else {
          human = { before: human?.before ?? before, after, reason }
          cancelTimer()
          timer = setTimeout(() => { try { flushHuman() } catch (error) { report(error) } }, options.debounceMs ?? collaborationHistoryDebounceMs)
        }
      } catch (error) { report(error) }
    },
    beginAIChange() {
      try { finishAi(ai); flushHuman() } catch (error) { report(error) }
      const boundary: AiBoundary = { pending: null, active: true }
      ai = boundary
      return () => { try { finishAi(boundary) } catch (error) { report(error) } }
    },
    async flush() {
      finishAi(ai); flushHuman()
      do { await drain() } while (outbox.length)
    },
    async createCheckpoint(document: StoredFlowDocument, label?: string, actor: CollaborationHistoryEntry['actor'] = 'human') {
      if (options.isReadOnly?.()) throw new Error('当前白板只读，无法创建恢复点')
      if (document.id !== options.boardId) throw new Error('白板已切换，请在目标白板创建恢复点')
      finishAi(ai); flushHuman()
      const snapshot = cloneStoredDocument(document)
      enqueue({ before: snapshot, after: snapshot, reason: 'checkpoint' }, actor, label)
      baseline = snapshot
      do { await drain() } while (outbox.length)
    },
  }
}
