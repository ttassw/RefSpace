import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appendCollaborationRecovery } from './collaborationAppend'
import { appendFlowProjectRecords, getDefaultFlowDocument, readFlowDocument, writeFlowDocument, type StoredFlowProjectSnapshot } from './flowStorage'

const now = '2026-11-04T04:00:00.000Z'
function project(id = 'project'): StoredFlowProjectSnapshot {
  const document = { ...getDefaultFlowDocument('existing-board'), title: '原白板', revision: 9, canvasColor: '#123456' }
  return { id, title: '当前项目名称', updatedAt: 'old-project-time', lastFlowId: document.id,
    folders: [{ id: 'existing-folder', name: '原文件夹', order: 12 }], boards: [{ document,
      summary: { id: document.id, title: document.title, updatedAt: 'original-time', pinned: true, order: 7, folderId: 'existing-folder', canvasColor: '#123456', nodeCount: document.nodes.length, edgeCount: document.edges.length, previewNodes: [] } }] }
}
function recovered(): StoredFlowProjectSnapshot {
  const next = project()
  next.title = '恢复内容的原名称'
  next.folders = [{ id: 'recovery-folder', name: '恢复副本', order: 900 }]
  next.boards = ['recovery-board-1', 'recovery-board-2'].map((id, index) => ({
    document: { ...getDefaultFlowDocument(id), title: `副本 ${index}`, revision: 0 },
    summary: { id, title: `副本 ${index}`, updatedAt: 'copy-time', pinned: true, order: 500 + index, folderId: 'recovery-folder', nodeCount: 0, edgeCount: 0, previewNodes: [] },
  }))
  next.lastFlowId = next.boards[1].document.id
  return next
}
function storageImage() { return Object.fromEntries(Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)!).sort().map(key => [key, localStorage.getItem(key)])) }

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear() })
beforeEach(() => localStorage.clear())

describe('additive collaboration recovery snapshots', () => {
  it('keeps existing boards and metadata while appending fresh IDs after the largest existing order', () => {
    vi.useFakeTimers(); vi.setSystemTime(now)
    const current = project(), copy = recovered(), currentBefore = structuredClone(current), copyBefore = structuredClone(copy)
    const result = appendCollaborationRecovery(current, copy)
    expect(result.id).toBe(current.id)
    expect(result.title).toBe(current.title)
    expect(result.updatedAt).toBe(now)
    expect(result.lastFlowId).toBe('recovery-board-1')
    expect(result.boards[0]).toEqual(current.boards[0])
    expect(result.folders[0]).toEqual(current.folders[0])
    expect(result.boards.map(board => board.summary.order)).toEqual([7, 8, 9])
    expect(result.boards.map(board => board.summary.pinned)).toEqual([true, false, false])
    expect(result.folders.map(folder => folder.order)).toEqual([12, 13])
    expect(result.boards.slice(1).map(board => board.summary.folderId)).toEqual(['recovery-folder', 'recovery-folder'])
    expect(result.boards.slice(1).map(board => board.document)).toEqual(copy.boards.map(board => board.document))
    expect(current).toEqual(currentBefore)
    expect(copy).toEqual(copyBefore)
  })

  it('starts recovered records at order zero in an empty destination', () => {
    const current = project(); current.boards = []; current.folders = []; delete current.lastFlowId
    const result = appendCollaborationRecovery(current, recovered())
    expect(result.boards.map(board => board.summary.order)).toEqual([0, 1])
    expect(result.folders.map(folder => folder.order)).toEqual([0])
  })

  it.each(['cross-project', 'empty', 'existing-board', 'duplicate-board', 'summary-id', 'existing-folder', 'duplicate-folder'] as const)('rejects %s without mutating either candidate', variant => {
    const current = project(), copy = recovered()
    if (variant === 'cross-project') copy.id = 'another-project'
    if (variant === 'empty') copy.boards = []
    if (variant === 'existing-board') copy.boards[0].document.id = copy.boards[0].summary.id = current.boards[0].document.id
    if (variant === 'duplicate-board') copy.boards[1].document.id = copy.boards[1].summary.id = copy.boards[0].document.id
    if (variant === 'summary-id') copy.boards[0].summary.id = 'wrong-summary'
    if (variant === 'existing-folder') copy.folders[0].id = current.folders[0].id
    if (variant === 'duplicate-folder') copy.folders.push({ ...copy.folders[0] })
    const currentBefore = structuredClone(current), copyBefore = structuredClone(copy)
    expect(() => appendCollaborationRecovery(current, copy)).toThrow()
    expect(current).toEqual(currentBefore)
    expect(copy).toEqual(copyBefore)
  })
})

describe('legacy browser append persistence', () => {
  function seed() {
    const current = project()
    writeFlowDocument(current.boards[0].document)
    localStorage.setItem('role-flow-meta:existing-board', JSON.stringify({ pinned: true, order: 7, folderId: 'existing-folder' }))
    localStorage.setItem('role-flow-folders', JSON.stringify(current.folders))
    localStorage.setItem('role-flow-current-project', JSON.stringify(current))
    localStorage.setItem('unrelated-preference', 'keep me')
    return current
  }

  it('adds recovery keys without deleting the original board, metadata, project recovery snapshot or preferences', () => {
    seed()
    const before = storageImage(), copy = recovered()
    appendFlowProjectRecords(copy)
    for (const [key, value] of Object.entries(before)) if (key !== 'role-flow-folders') expect(localStorage.getItem(key)).toBe(value)
    expect(JSON.parse(localStorage.getItem('role-flow-folders')!)).toEqual([...project().folders, ...copy.folders])
    expect(readFlowDocument('existing-board').title).toBe('原白板')
    for (const board of copy.boards) {
      expect(readFlowDocument(board.document.id).title).toBe(board.document.title)
      expect(JSON.parse(localStorage.getItem(`role-flow-meta:${board.document.id}`)!)).toEqual({ pinned: false, order: board.summary.order, folderId: 'recovery-folder' })
    }
  })

  it.each(['role-flow-folders', 'role-flow:recovery-board-1', 'role-flow-meta:recovery-board-2'])('rolls back all new keys and the original folders when writing %s fails', failedKey => {
    seed()
    const before = storageImage(), originalSetItem = Storage.prototype.setItem
    let failed = false
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (!failed && key === failedKey) { failed = true; throw new DOMException('injected quota error', 'QuotaExceededError') }
      originalSetItem.call(this, key, value)
    })
    expect(() => appendFlowProjectRecords(recovered())).toThrow('injected quota error')
    expect(storageImage()).toEqual(before)
    expect(localStorage.getItem('role-flow:recovery-board-1')).toBeNull()
    expect(localStorage.getItem('role-flow-meta:recovery-board-2')).toBeNull()
  })

  it('rejects a normal existing board collision before making any storage changes', () => {
    seed()
    const before = storageImage(), copy = recovered()
    copy.boards[0].document.id = copy.boards[0].summary.id = 'existing-board'
    expect(() => appendFlowProjectRecords(copy)).toThrow('冲突')
    expect(storageImage()).toEqual(before)
  })

  it.each(['role-flow:recovery-board-1', 'role-flow-meta:recovery-board-1'])('preserves an existing opaque recovery key %s rather than overwriting it', key => {
    seed()
    localStorage.setItem(key, 'original recovery bytes')
    const before = storageImage()
    expect(() => appendFlowProjectRecords(recovered())).toThrow('冲突')
    expect(storageImage()).toEqual(before)
  })

  it('preserves damaged original folder bytes instead of replacing them with new recovery folders', () => {
    seed()
    localStorage.setItem('role-flow-folders', 'damaged original folder recovery bytes')
    const before = storageImage()
    expect(() => appendFlowProjectRecords(recovered())).toThrow('文件夹')
    expect(storageImage()).toEqual(before)
  })
})
