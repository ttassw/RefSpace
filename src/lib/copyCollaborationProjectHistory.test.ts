import { expect, it, vi } from 'vitest'
import type { StoredFlowDocument } from './flowStorage'
import { createCollaborationHistoryEntry, limitCollaborationHistory, type CollaborationHistoryEntry, type CollaborationHistoryStore } from './collaborationHistory'
import { copyCollaborationProjectHistory } from './copyCollaborationProjectHistory'

function document(title: string, boardId = 'A'): StoredFlowDocument {
  return { id: boardId, title, updatedAt: 'now', viewport: { x: 0, y: 0, zoom: 1 }, nodes: [], edges: [] }
}
function entry(id: string, projectId = 'temp', boardId = 'A', sequence = 0) {
  return createCollaborationHistoryEntry({ id, projectId, actor: 'human', reason: 'typing',
    before: document('before', boardId), after: document(`after ${id}`, boardId), createdAt: new Date(sequence * 1000).toISOString() })!
}
function adapter(initial: CollaborationHistoryEntry[]) {
  let records = structuredClone(initial)
  const store: CollaborationHistoryStore = {
    listProject: vi.fn(async projectId => structuredClone(records.filter(item => item.projectId === projectId))),
    append: vi.fn(async next => {
      records = [...records.filter(item => item.projectId !== next.projectId),
        ...limitCollaborationHistory([...records.filter(item => item.projectId === next.projectId), structuredClone(next)])]
    }),
  }
  return { store, get records() { return records } }
}

it('copies normalized records with stable IDs, leaves the source intact and is idempotent', async () => {
  const source = entry('original'), database = adapter([source])
  source.after.title = 'mutated external input'
  const before = structuredClone(database.records)
  await copyCollaborationProjectHistory(database.store, 'temp', 'formal', ['A'])
  const target = database.records.find(item => item.projectId === 'formal')!
  expect(target).toEqual({ ...before[0], projectId: 'formal' })
  expect(database.records.find(item => item.projectId === 'temp')).toEqual(before[0])
  await copyCollaborationProjectHistory(database.store, 'temp', 'formal', ['A'])
  expect(database.store.append).toHaveBeenCalledTimes(1)
  expect(database.records).toHaveLength(2)
})

it('does not overwrite an existing destination record or copy boards outside the formal project', async () => {
  const existing = entry('same', 'formal'); existing.summary = 'destination record stays'
  const database = adapter([entry('same'), entry('included'), entry('excluded', 'temp', 'other'), existing])
  await copyCollaborationProjectHistory(database.store, 'temp', 'formal', new Set(['A']))
  expect(database.records.find(item => item.projectId === 'formal' && item.id === 'same')).toEqual(existing)
  expect(database.records.filter(item => item.projectId === 'formal').map(item => item.id).sort()).toEqual(['included', 'same'])
})

it('preserves checkpoint attribution and labels while enforcing destination retention through the store', async () => {
  const source = Array.from({ length: 150 }, (_, index) => entry(`source-${index}`, 'temp', `board-${index % 6}`, index))
  const checkpoint = createCollaborationHistoryEntry({ id: 'checkpoint', projectId: 'temp', actor: 'ai', reason: 'checkpoint',
    before: document('same', 'board-0'), after: document('same', 'board-0'), checkpointLabel: 'AI 修改前恢复点', createdAt: new Date(200000).toISOString() })!
  const database = adapter([...source, checkpoint])
  await copyCollaborationProjectHistory(database.store, 'temp', 'formal', source.map(item => item.boardId))
  const copied = database.records.filter(item => item.projectId === 'formal')
  expect(copied).toHaveLength(100)
  for (let index = 0; index < 6; index += 1) expect(copied.filter(item => item.boardId === `board-${index}`).length).toBeLessThanOrEqual(20)
  expect(copied.find(item => item.id === 'checkpoint')).toMatchObject({ actor: 'ai', reason: 'checkpoint', summary: 'AI 修改前恢复点', changes: [] })
  expect(database.records.filter(item => item.projectId === 'temp')).toEqual([...source, checkpoint])
})

it('can repeat after a partial write failure without deleting the source or duplicating completed records', async () => {
  const source = [entry('old', 'temp', 'A', 1), entry('new', 'temp', 'A', 2)]
  const database = adapter(source)
  const append = database.store.append
  database.store.append = vi.fn().mockImplementationOnce(append).mockRejectedValueOnce(new Error('quota full')).mockImplementation(append)
  await expect(copyCollaborationProjectHistory(database.store, 'temp', 'formal', ['A'])).rejects.toThrow('quota full')
  expect(database.records.filter(item => item.projectId === 'temp')).toHaveLength(2)
  await copyCollaborationProjectHistory(database.store, 'temp', 'formal', ['A'])
  expect(database.records.filter(item => item.projectId === 'formal')).toHaveLength(2)
})

it('does no store work for the same project or an empty allowed-board set', async () => {
  const database = adapter([entry('source')])
  await copyCollaborationProjectHistory(database.store, 'temp', 'temp', ['A'])
  await copyCollaborationProjectHistory(database.store, 'temp', 'formal', [])
  expect(database.store.listProject).not.toHaveBeenCalled()
  expect(database.store.append).not.toHaveBeenCalled()
})
