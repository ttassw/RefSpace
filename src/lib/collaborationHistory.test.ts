import { normalizeDiagramDocument } from './diagramDocument'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoredFlowDocument } from './flowStorage'
import {
  createCollaborationHistoryEntry, createCollaborationHistoryRecorder, createIndexedDbCollaborationHistoryStore, limitCollaborationHistory,
  normalizeCollaborationDocument, type CollaborationHistoryEntry, type CollaborationHistoryStore,
} from './collaborationHistory'

function document(text = '原文', id = 'A'): StoredFlowDocument {
  return { id, schemaVersion: 1, revision: 1, title: `白板 ${id}`, updatedAt: '2026-11-04', canvasColor: '#ffffff',
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [{ id: 'text', type: 'editableText', position: { x: 10, y: 20 }, data: { title: '想法', contentHtml: `<p>${text}</p>` } }], edges: [] }
}
function storeAdapter() {
  let records: CollaborationHistoryEntry[] = []
  const store: CollaborationHistoryStore = {
    listProject: vi.fn(async projectId => structuredClone(records.filter(entry => entry.projectId === projectId))),
    append: vi.fn(async entry => { records = limitCollaborationHistory([...records, structuredClone(entry)]) }),
  }
  return { store, get entries() { return records } }
}
const entry = (after = document('新文'), options: Partial<Parameters<typeof createCollaborationHistoryEntry>[0]> = {}) =>
  createCollaborationHistoryEntry({ before: document(), after, projectId: 'P', actor: 'human', reason: 'edit', ...options })!

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-04T12:00:00Z')) })
afterEach(() => vi.useRealTimers())

describe('collaboration snapshots and readable differences', () => {
  it('ignores measured width/height when renaming a board and keeps those measurements in restore snapshots', () => {
    const before = document(), after = structuredClone(before)
    after.nodes[0].width = 274; after.nodes[0].height = 188
    expect(createCollaborationHistoryEntry({ projectId: 'P', actor: 'human', reason: 'measure', before, after })).toBeNull()
    after.title = '只改标题'
    const recorded = entry(after, { before })
    expect(recorded.summary).toBe('修改 1 项')
    expect(recorded.changes).toHaveLength(1)
    expect(recorded.changes[0].target).toBe('board')
    expect(recorded.after.nodes[0]).toMatchObject({ width: 274, height: 188 })
  })

  it('still records a user resize persisted in style and describes it in user-facing dimensions', () => {
    const before = document(), after = structuredClone(before)
    before.nodes[0].style = { width: 220, height: 120 }
    after.nodes[0].style = { width: 360, height: 240 }; after.nodes[0].width = 360; after.nodes[0].height = 240
    const recorded = entry(after, { before })
    expect(recorded.changes).toHaveLength(1)
    expect(recorded.changes[0].before).toContain('宽度：220')
    expect(recorded.changes[0].after).toContain('宽度：360')
    expect(recorded.after.nodes[0]).toMatchObject({ style: { width: 360, height: 240 }, width: 360, height: 240 })
  })

  it('describes text and media references in plain Chinese without duplicated body data or internal properties', () => {
    const before = document(), after = document('<strong>新的正文</strong>')
    after.nodes[0].data = { title: '想法', contentHtml: '<strong>新的正文</strong>', promptBlocks: [{ id: 'block', contentHtml: '<strong>新的正文</strong>' }] }
    Object.assign(after.nodes[0], { dragHandle: '.internal-tool', width: 274, height: 188 })
    after.nodes.push({ id: 'image', type: 'imageNode', position: { x: 30, y: 50 }, data: { title: '场景参考', assetId: 'scene-picture', naturalWidth: 100, naturalHeight: 80, overlayStrokes: [] } })
    after.nodes.push({ id: 'audio', type: 'audioNode', position: { x: 60, y: 80 }, data: { title: '风声', assetId: 'wind-audio', duration: 3, description: '荒野风声' } })
    const recorded = entry(after, { before })
    const description = recorded.changes.map(change => change.after).join('\n')
    expect(description).toContain('正文：\n新的正文')
    expect(description.match(/新的正文/g)).toHaveLength(1)
    expect(description).toContain('图片引用：scene-picture')
    expect(description).toContain('音频引用：wind-audio')
    expect(description).toContain('时长：3 秒')
    for (const internal of ['contentHtml', 'promptBlocks', 'assetId', 'dragHandle', '.internal-tool', '"data"', '<strong>', '{', '}']) expect(description).not.toContain(internal)
  })

  it('ignores viewport, timestamps, revisions and derived UI state without changing input documents', () => {
    const before = document(), after = structuredClone(before)
    after.viewport = { x: -2000, y: 100, zoom: 0.4 }; after.updatedAt = 'later'; after.revision = 99
    Object.assign(after.nodes[0], { selected: true, dragging: true, hidden: true, positionAbsolute: { x: 90, y: 80 }, resizing: true, measured: { width: 300 } })
    expect(createCollaborationHistoryEntry({ projectId: 'P', actor: 'human', reason: 'viewport', before, after })).toBeNull()
    expect(after.nodes[0].selected).toBe(true)
  })

  it('stores complete detached normalized restore documents and text-only node/edge/board changes', () => {
    const before = document('<strong>旧内容</strong>'), after = document('新内容<script>bad()</script>')
    before.nodes.push({ id: 'removed', type: 'imageNode', position: { x: 30, y: 40 }, data: { title: '旧图', assetId: 'image-a', naturalWidth: 600, naturalHeight: 400, overlayStrokes: [] } })
    after.title = '新白板'
    after.nodes.push({ id: 'added', type: 'diagramNode', position: { x: 100, y: 200 }, data: { title: '新步骤', kind: 'process', document: { blocks: [{ type: 'image', id: 'ref', assetId: 'body-image', alt: '参考' }] } } })
    after.edges.push({ id: 'link', source: 'text', target: 'added', label: '继续', selected: true })
    const recorded = entry(after, { before })
    expect(recorded.changes.map(change => [change.target, change.nodeId ?? change.edgeId, change.kind])).toEqual([
      ['board', undefined, 'modified'], ['node', 'text', 'modified'], ['node', 'removed', 'removed'], ['node', 'added', 'added'], ['edge', 'link', 'added'],
    ])
    const text = recorded.changes.find(change => change.nodeId === 'text')!
    expect(text.before).toContain('旧内容'); expect(text.after).toContain('新内容')
    expect(text.before).not.toContain('<strong>'); expect(text.after).not.toContain('<script>'); expect(text.after).not.toContain('bad()')
    expect(recorded.before.nodes[1].data).toMatchObject({ assetId: 'image-a', naturalWidth: 600 })
    expect(recorded.after.nodes[1].data).toMatchObject({ document: { blocks: [{ type: 'image', id: 'ref', assetId: 'body-image' }] } })
    expect(recorded.after.edges[0].selected).toBeUndefined()
    after.title = '改掉输入'; after.nodes[1].position.x = 999
    expect(recorded.after.title).toBe('新白板'); expect(recorded.after.nodes[1].position.x).toBe(100)
  })

  it('does not record array ordering alone, but records positions and edge labels', () => {
    const before = document()
    before.nodes.push({ ...structuredClone(before.nodes[0]), id: 'second' })
    before.edges = [{ id: 'edge', source: 'text', target: 'second', label: '之前' }]
    const reordered = structuredClone(before); reordered.nodes.reverse()
    expect(createCollaborationHistoryEntry({ projectId: 'P', actor: 'ai', reason: 'reorder', before, after: reordered })).toBeNull()
    const after = structuredClone(before); after.nodes[0].position.x = 80; after.edges[0].label = '之后'
    expect(entry(after, { before }).changes.map(change => [change.nodeId, change.edgeId])).toEqual([['text', undefined], [undefined, 'edge']])
  })

  it('keeps diagram bodies shared across drag history while isolating positions and recording later text edits', async () => {
    const initial = document()
    const body = normalizeDiagramDocument({ blocks: [{ id: 't', type: 'text', html: '<p>first</p>' }] })
    initial.nodes = [{ id: 'step', type: 'diagramNode', position: { x: 0, y: 0 }, data: { title: 'step', kind: 'process', document: body } }]
    const stored: CollaborationHistoryEntry[] = []
    const recorder = createCollaborationHistoryRecorder({ projectId: 'P', boardId: initial.id, initialDocument: initial,
      store: { listProject: async () => [], append: async item => { stored.push(item) } } })
    initial.nodes[0].position.x = 84
    recorder.recordDocument(initial, 'node-drag-end')
    await recorder.flush()
    expect(stored[0].before.nodes[0].position.x).toBe(0)
    expect(stored[0].after.nodes[0].position.x).toBe(84)
    for (const snapshot of [stored[0].before, stored[0].after]) {
      const data = snapshot.nodes[0].data
      expect('document' in data && data.document).toBe(body)
    }
    const data = initial.nodes[0].data
    if (!('document' in data)) throw new Error('missing diagram')
    data.document = { blocks: [{ id: 't', type: 'text', html: '<p>second</p>' }] }
    recorder.recordDocument(initial, 'document-change')
    await recorder.flush()
    expect(stored[1].changes[0].before).toContain('first')
    expect(stored[1].changes[0].after).toContain('second')
  })

  it('allows unchanged checkpoints, honors labels and keeps their before/after snapshots equal', () => {
    const checkpoint = entry(document(), { reason: 'checkpoint', checkpointLabel: 'AI 修改前恢复点', actor: 'ai' })
    expect(checkpoint).toMatchObject({ reason: 'checkpoint', actor: 'ai', summary: 'AI 修改前恢复点', changes: [] })
    expect(checkpoint.before).toEqual(checkpoint.after)
    expect(entry(document(), { reason: 'checkpoint' }).summary).toBe('手动恢复点')
  })

  it('bounds each board to 20 and each project to 100 without dropping another project', () => {
    const entries = Array.from({ length: 180 }, (_, index) => entry(document(`${index}`, `board-${index % 6}`), {
      id: `entry-${index}`, before: document('old', `board-${index % 6}`), createdAt: new Date(index * 1000).toISOString(),
    }))
    const other = entry(document('Q'), { projectId: 'Q', id: 'entry-179' })
    const retained = limitCollaborationHistory([...entries, entries[179], other])
    expect(retained.filter(item => item.projectId === 'P')).toHaveLength(100)
    expect(retained.filter(item => item.projectId === 'Q')).toEqual([other])
    for (let board = 0; board < 6; board += 1) expect(retained.filter(item => item.projectId === 'P' && item.boardId === `board-${board}`).length).toBeLessThanOrEqual(20)
    expect(retained.find(item => item.projectId === 'P' && item.id === 'entry-0')).toBeUndefined()
  })
})

describe('collaboration recorder boundaries', () => {
  it('merges typing after 800ms, retaining the first before and last detached after', async () => {
    const database = storeAdapter()
    const recorder = createCollaborationHistoryRecorder({ projectId: 'P', boardId: 'A', initialDocument: document(), store: database.store })
    recorder.recordDocument(document('一'), 'typing')
    await vi.advanceTimersByTimeAsync(600)
    const latest = document('最终'); recorder.recordDocument(latest, 'typing'); latest.nodes[0].data = { title: 'changed outside', contentHtml: 'mutated' }
    await vi.advanceTimersByTimeAsync(799)
    expect(database.entries).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    await recorder.flush()
    expect(database.entries).toHaveLength(1)
    expect(database.entries[0].before).toEqual(normalizeCollaborationDocument(document()))
    expect(database.entries[0].after.nodes[0].data).toMatchObject({ contentHtml: '<p>最终</p>' })
  })

  it('seals pending human changes before one independent multi-commit AI batch and resumes human attribution', async () => {
    const database = storeAdapter()
    const recorder = createCollaborationHistoryRecorder({ projectId: 'P', boardId: 'A', initialDocument: document(), store: database.store })
    recorder.recordDocument(document('人工一'), 'typing')
    const finish = recorder.beginAIChange()
    recorder.recordDocument(document('AI 一'), 'ai-canvas-edit')
    recorder.recordDocument(document('AI 最终'), 'ai-canvas-edit')
    finish(); finish()
    recorder.recordDocument(document('人工二'), 'typing')
    await recorder.flush()
    const chronological = [...database.entries].reverse()
    expect(chronological.map(item => item.actor)).toEqual(['human', 'ai', 'human'])
    expect(chronological[1].before.nodes[0].data).toMatchObject({ contentHtml: '<p>人工一</p>' })
    expect(chronological[1].after.nodes[0].data).toMatchObject({ contentHtml: '<p>AI 最终</p>' })
  })

  it('does not leak a no-op or cancelled AI boundary into the following manual operation', async () => {
    const database = storeAdapter()
    const recorder = createCollaborationHistoryRecorder({ projectId: 'P', boardId: 'A', initialDocument: document(), store: database.store })
    const finish = recorder.beginAIChange()
    recorder.recordDocument({ ...document(), viewport: { x: 100, y: 100, zoom: 0.5 } }, 'viewport')
    finish()
    recorder.beginAIChange()()
    recorder.recordDocument(document('人工'), 'typing')
    await recorder.flush()
    expect(database.entries.map(item => item.actor)).toEqual(['human'])
  })

  it('drops reverted human edits and no-op viewport updates', async () => {
    const database = storeAdapter()
    const recorder = createCollaborationHistoryRecorder({ projectId: 'P', boardId: 'A', initialDocument: document(), store: database.store })
    recorder.recordDocument(document('temporary'), 'typing'); recorder.recordDocument(document(), 'undo')
    await recorder.flush()
    expect(database.entries).toHaveLength(0)
  })

  it('keeps failed writes visible, allows editing and retries the queued entry on flush', async () => {
    const database = storeAdapter(), onError = vi.fn()
    const append = database.store.append
    database.store.append = vi.fn().mockRejectedValueOnce(new Error('disk quota')).mockImplementation(append)
    const recorder = createCollaborationHistoryRecorder({ projectId: 'P', boardId: 'A', initialDocument: document(), store: database.store, onError })
    recorder.recordDocument(document('first'), 'typing')
    await expect(recorder.flush()).rejects.toThrow('disk quota')
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'disk quota' }))
    recorder.recordDocument(document('second'), 'typing')
    await recorder.flush()
    expect(database.entries).toHaveLength(2)
    expect(database.entries[0].after.nodes[0].data).toMatchObject({ contentHtml: '<p>second</p>' })
  })

  it('does not resolve a checkpoint before its persistent write completes and rejects a failed checkpoint', async () => {
    let complete!: () => void
    const stored = new Promise<void>(resolve => { complete = resolve })
    const store: CollaborationHistoryStore = { listProject: async () => [], append: vi.fn(() => stored) }
    const recorder = createCollaborationHistoryRecorder({ projectId: 'P', boardId: 'A', initialDocument: document(), store })
    const done = vi.fn()
    const checkpoint = recorder.createCheckpoint(document(), 'before AI', 'ai').then(done)
    await Promise.resolve(); expect(done).not.toHaveBeenCalled()
    complete(); await checkpoint
    expect(done).toHaveBeenCalledOnce()
    expect(vi.mocked(store.append).mock.calls[0][0].actor).toBe('ai')
    const failing = createCollaborationHistoryRecorder({ projectId: 'P', boardId: 'A', initialDocument: document(),
      store: { listProject: async () => [], append: async () => { throw new Error('write failed') } } })
    await expect(failing.createCheckpoint(document())).rejects.toThrow('write failed')
  })
})

function indexedDbAdapter() {
  const state = { records: new Map<string, CollaborationHistoryEntry>(), upgraded: false, failPut: false }
  const close = vi.fn()
  const database = {
    close, createObjectStore: () => ({ createIndex: vi.fn() }),
    transaction: (_name: string, mode: IDBTransactionMode) => {
      const working = new Map(structuredClone([...state.records]))
      let pending = 0, ended = false
      const transaction = { error: null as Error | null, oncomplete: null as (() => void) | null,
        onabort: null as (() => void) | null, onerror: null as (() => void) | null, objectStore: () => store }
      function request<T>(action: () => T) {
        pending += 1
        const result = { result: undefined as T | undefined, onsuccess: null as (() => void) | null }
        void Promise.resolve().then(() => {
          try {
            result.result = action(); result.onsuccess?.()
          } catch (error) {
            ended = true; transaction.error = error as Error; transaction.onabort?.()
          }
          pending -= 1
          void Promise.resolve().then(() => {
            if (!pending && !ended) {
              ended = true
              if (mode === 'readwrite') state.records = working
              transaction.oncomplete?.()
            }
          })
        })
        return result
      }
      const store = {
        index: () => ({ getAll: (projectId: string) => request(() => [...working.values()].filter(item => item.projectId === projectId)) }),
        put: (record: CollaborationHistoryEntry) => request(() => {
          if (state.failPut) { state.failPut = false; throw new Error('quota exhausted') }
          working.set(JSON.stringify([record.projectId, record.id]), structuredClone(record))
        }),
        delete: (key: string[]) => request(() => working.delete(JSON.stringify(key))),
      }
      return transaction
    },
  }
  const factory = {
    open: vi.fn(() => {
      const request = { result: database, onupgradeneeded: null as (() => void) | null, onsuccess: null as (() => void) | null }
      void Promise.resolve().then(() => {
        if (!state.upgraded) { state.upgraded = true; request.onupgradeneeded?.() }
        request.onsuccess?.()
      })
      return request
    }),
  } as unknown as IDBFactory
  return { factory, state, close }
}

describe('IndexedDB history transactions', () => {
  it('reuses the last legacy display projection without sharing mutable changes between reads', async () => {
    const store = createIndexedDbCollaborationHistoryStore(indexedDbAdapter().factory)
    const old = entry(document('edited'), { id: 'legacy', before: document('original') })
    delete old.presentationVersion
    await store.append(old)
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString')
    const first = await store.listProject('P')
    expect(parse).toHaveBeenCalled()
    parse.mockClear()
    first[0].changes[0].before = 'transient'
    const second = await store.listProject('P')
    expect(second[0].changes[0].before).toContain('original')
    expect(parse).not.toHaveBeenCalled()
  })

  it('re-derives old presentation strings without modifying durable snapshots, labels or saved bytes', async () => {
    const adapter = indexedDbAdapter(), store = createIndexedDbCollaborationHistoryStore(adapter.factory)
    const before = document(), after = structuredClone(before)
    after.title = '旧记录标题'; after.nodes[0].width = 274; after.nodes[0].height = 188
    const old = entry(after, { id: 'old', before })
    delete old.presentationVersion
    old.summary = '修改 2 项'
    old.changes.push({ target: 'node', nodeId: 'text', title: '想法', kind: 'modified', before: '内容与属性 {"data":{"contentHtml":"旧"}}', after: '内容与属性 {"data":{"contentHtml":"新"}}' })
    const checkpoint = entry(document(), { id: 'checkpoint', reason: 'checkpoint', checkpointLabel: '发布前保留' })
    await store.append(old); await store.append(checkpoint)
    const storedBefore = structuredClone([...adapter.state.records])
    const presented = await store.listProject('P')
    expect(presented.find(item => item.id === old.id)).toMatchObject({ summary: '修改 1 项', changes: [{ target: 'board' }] })
    expect(presented.find(item => item.id === checkpoint.id)?.summary).toBe('发布前保留')
    expect(presented.find(item => item.id === old.id)?.after).toEqual(old.after)
    expect([...adapter.state.records]).toEqual(storedBefore)
  })

  it('persists across store instances and isolates the same entry ID in different projects', async () => {
    const adapter = indexedDbAdapter(), store = createIndexedDbCollaborationHistoryStore(adapter.factory)
    const first = entry(document('P'), { id: 'same' }), other = entry(document('Q'), { id: 'same', projectId: 'Q' })
    await store.append(first); await store.append(other)
    const reopened = createIndexedDbCollaborationHistoryStore(adapter.factory)
    expect(await reopened.listProject('P')).toEqual([first])
    expect(await reopened.listProject('Q')).toEqual([other])
    expect(adapter.close).toHaveBeenCalledTimes(4)
  })

  it('atomically prunes older board entries while retaining the newest twenty snapshots', async () => {
    const adapter = indexedDbAdapter(), store = createIndexedDbCollaborationHistoryStore(adapter.factory)
    for (let index = 0; index < 25; index += 1) await store.append(entry(document(String(index)), {
      id: String(index), createdAt: new Date(index * 1000).toISOString(),
    }))
    expect(adapter.state.records.size).toBe(20)
    const loaded = await store.listProject('P')
    expect(loaded[0].id).toBe('24'); expect(loaded.at(-1)?.id).toBe('5')
  })

  it('rejects a failed write without changing the prior durable history', async () => {
    const adapter = indexedDbAdapter(), store = createIndexedDbCollaborationHistoryStore(adapter.factory)
    const first = entry(document('first'))
    await store.append(first)
    adapter.state.failPut = true
    await expect(store.append(entry(document('second')))).rejects.toThrow('quota exhausted')
    expect(await store.listProject('P')).toEqual([first])
  })

  it('keeps existing destination IDs immutable when a retry or copied record has different contents', async () => {
    const adapter = indexedDbAdapter(), store = createIndexedDbCollaborationHistoryStore(adapter.factory)
    const first = entry(document('original'), { id: 'immutable' })
    await store.append(first)
    await store.append(entry(document('replacement'), { id: first.id, createdAt: '2099-01-01' }))
    expect(await store.listProject('P')).toEqual([first])
  })
})
