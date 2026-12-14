import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mountHook } from '../test/mountHook'
import { limitCollaborationHistory, type CollaborationHistoryEntry, type CollaborationHistoryStore } from '../lib/collaborationHistory'
import type { StoredFlowDocument } from '../lib/flowStorage'
import { useCollaborationHistory, type UseCollaborationHistoryOptions } from './useCollaborationHistory'

const cleanups: Array<() => Promise<void>> = []
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-04T12:00:00Z')) })
afterEach(async () => { for (const cleanup of cleanups.splice(0)) await cleanup(); vi.useRealTimers() })
function document(text = 'original', id = 'A'): StoredFlowDocument {
  return { id, title: `Board ${id}`, schemaVersion: 1, updatedAt: 'now', viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [{ id: 'text', type: 'editableText', position: { x: 0, y: 0 }, data: { title: 'Idea', contentHtml: `<p>${text}</p>` } }], edges: [] }
}
function adapter() {
  let records: CollaborationHistoryEntry[] = []
  const store: CollaborationHistoryStore = {
    listProject: vi.fn(async projectId => structuredClone(records.filter(entry => entry.projectId === projectId))),
    append: vi.fn(async entry => { records = limitCollaborationHistory([...records, structuredClone(entry)]) }),
  }
  return { store, get records() { return records } }
}
async function mountHistory(store: CollaborationHistoryStore, patch: Partial<UseCollaborationHistoryOptions> = {}) {
  let options: UseCollaborationHistoryOptions = { projectId: 'P', boardId: 'A', sourceEpoch: 0, initialDocument: document(), store, ...patch }
  const hook = await mountHook(() => useCollaborationHistory(options))
  let closed = false
  const close = async () => { if (!closed) { closed = true; await hook.unmount() } }
  cleanups.push(close)
  return { hook, close, async update(next: Partial<UseCollaborationHistoryOptions>) { options = { ...options, ...next }; await hook.render() } }
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

it('retains persisted records across hook remounts while treating the loaded document as a fresh baseline', async () => {
  const database = adapter(), first = await mountHistory(database.store)
  await act(async () => { first.hook.current.recordDocument(document('saved'), 'typing'); await first.hook.current.flush() })
  expect(first.hook.current.entries).toHaveLength(1)
  await first.close()
  const second = await mountHistory(database.store, { initialDocument: document('saved') })
  expect(second.hook.current.entries).toHaveLength(1)
  await act(async () => { second.hook.current.recordDocument(document('saved'), 'load'); await second.hook.current.flush() })
  expect(database.records).toHaveLength(1)
})

it('flushes the previous project tail without recording the next loaded board or accepting stale callbacks', async () => {
  const database = adapter(), ui = await mountHistory(database.store)
  const oldRecord = ui.hook.current.recordDocument
  await act(() => ui.hook.current.recordDocument(document('old draft'), 'typing'))
  await ui.update({ projectId: 'Q', boardId: 'B', sourceEpoch: 1, initialDocument: document('loaded Q', 'B') })
  await act(async () => { oldRecord(document('late old callback'), 'late'); await ui.hook.current.flush() })
  expect(database.records).toHaveLength(1)
  expect(database.records[0]).toMatchObject({ projectId: 'P', boardId: 'A', actor: 'human' })
  expect(ui.hook.current.entries).toEqual([])
  await act(async () => { ui.hook.current.recordDocument(document('edit Q', 'B'), 'typing'); await ui.hook.current.flush() })
  expect(ui.hook.current.entries).toHaveLength(1)
  expect(ui.hook.current.entries[0]).toMatchObject({ projectId: 'Q', boardId: 'B' })
})

it('resets the comparison baseline after same-ID source reloads and keeps the prior AI boundary out of later human input', async () => {
  const database = adapter(), ui = await mountHistory(database.store)
  let finish!: () => void
  await act(() => { finish = ui.hook.current.beginAIChange(); ui.hook.current.recordDocument(document('old AI'), 'ai') })
  await ui.update({ sourceEpoch: 1, initialDocument: document('disk reload') })
  finish()
  await act(async () => { ui.hook.current.recordDocument(document('new manual'), 'typing'); await ui.hook.current.flush() })
  expect(database.records).toHaveLength(2)
  const manual = database.records.find(entry => entry.actor === 'human')!
  expect(manual.before.nodes[0].data).toMatchObject({ contentHtml: '<p>disk reload</p>' })
  expect(manual.after.nodes[0].data).toMatchObject({ contentHtml: '<p>new manual</p>' })
})

it('does not let a late failed write from the old scope replace new-scope history or errors', async () => {
  const database = adapter(), oldWrite = deferred<void>()
  const append = database.store.append
  database.store.append = vi.fn(entry => entry.projectId === 'P' ? oldWrite.promise : append(entry))
  const ui = await mountHistory(database.store)
  await act(() => ui.hook.current.recordDocument(document('old'), 'typing'))
  await ui.update({ projectId: 'Q', boardId: 'B', sourceEpoch: 1, initialDocument: document('Q', 'B') })
  await act(async () => { ui.hook.current.recordDocument(document('Q changed', 'B'), 'typing'); await ui.hook.current.flush() })
  await act(async () => { oldWrite.reject(new Error('old disk error')); await Promise.resolve() })
  expect(ui.hook.current.loadError).toBeNull()
  expect(ui.hook.current.entries).toHaveLength(1)
  expect(ui.hook.current.entries[0].projectId).toBe('Q')
})

it('surfaces load and write failures while permitting edits and clearing the error after a successful retry', async () => {
  const database = adapter()
  const list = database.store.listProject, append = database.store.append
  database.store.listProject = vi.fn().mockRejectedValueOnce(new Error('read blocked')).mockImplementation(list)
  const ui = await mountHistory(database.store)
  expect(ui.hook.current.loading).toBe(false)
  expect(ui.hook.current.loadError).toContain('read blocked')
  await act(async () => ui.hook.current.refresh())
  expect(ui.hook.current.loadError).toBeNull()
  database.store.append = vi.fn().mockRejectedValueOnce(new Error('quota full')).mockImplementation(append)
  await act(async () => {
    ui.hook.current.recordDocument(document('still editable'), 'typing')
    await expect(ui.hook.current.flush()).rejects.toThrow('quota full')
  })
  expect(ui.hook.current.loadError).toContain('quota full')
  await act(async () => ui.hook.current.flush())
  expect(ui.hook.current.entries).toHaveLength(1)
  expect(ui.hook.current.loadError).toBeNull()
})

it('flushes a pending human tail on pagehide and creates an unchanged explicitly attributed checkpoint', async () => {
  const database = adapter(), ui = await mountHistory(database.store)
  await act(async () => {
    ui.hook.current.recordDocument(document('tail'), 'typing')
    window.dispatchEvent(new Event('pagehide'))
    await Promise.resolve()
  })
  expect(database.records).toHaveLength(1)
  await act(async () => ui.hook.current.createCheckpoint(document('tail'), 'AI 修改前恢复点', 'ai'))
  expect(database.records).toHaveLength(2)
  expect(database.records[0]).toMatchObject({ reason: 'checkpoint', actor: 'ai', summary: 'AI 修改前恢复点', changes: [] })
})

it('does not record readonly playback or create a manual checkpoint from a readonly scope', async () => {
  const database = adapter(), ui = await mountHistory(database.store, { readOnly: true })
  await act(async () => {
    ui.hook.current.recordDocument(document('external readonly update'), 'load')
    await ui.hook.current.flush()
  })
  expect(database.records).toHaveLength(0)
  await expect(ui.hook.current.createCheckpoint(document())).rejects.toThrow('只读')
})
