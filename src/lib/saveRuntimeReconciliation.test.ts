import { describe, expect, it } from 'vitest'
import type { StoredFlowDocument, StoredFlowProjectSnapshot } from './flowStorage'
import { reconcileSavedProjectWithRuntime } from './saveRuntimeReconciliation'

function document(id: string, title = id): StoredFlowDocument {
  return {
    id,
    title,
    updatedAt: '2026-07-10T00:00:00.000Z',
    nodes: [],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
  }
}

function project(documents: StoredFlowDocument[]): StoredFlowProjectSnapshot {
  return {
    id: 'project',
    title: 'Project',
    updatedAt: '2026-07-10T00:00:00.000Z',
    folders: [],
    boards: documents.map((item, order) => ({
      document: item,
      summary: {
        id: item.id,
        title: item.title,
        updatedAt: item.updatedAt,
        pinned: false,
        order,
        nodeCount: 0,
        edgeCount: 0,
        previewNodes: [],
      },
    })),
  }
}

function documentWithNodePosition(id: string, x: number, y: number): StoredFlowDocument {
  return {
    ...document(id),
    nodes: [{
      id: `${id}-node`,
      type: 'editableText',
      position: { x, y },
      data: {
        title: id,
        contentHtml: `<div>${id}</div>`,
        promptBlocks: [],
        tone: 'mist',
      },
    }],
  }
}

describe('save runtime reconciliation', () => {
  it('keeps a newer board edit dirty instead of replacing it with a stale save result', () => {
    const savedA = document('a', 'saved A')
    const savedB = document('b', 'saved B')
    const latestB = document('b', 'latest B')
    const result = reconcileSavedProjectWithRuntime({
      savedProject: project([savedA, savedB]),
      savedBoardIds: ['a', 'b'],
      boardRevisionsAtSaveStart: { a: 1, b: 2 },
      currentBoardState: {
        a: { document: savedA, dirty: true, revision: 1 },
        b: { document: latestB, dirty: true, revision: 3 },
      },
    })

    expect(result.cleanSavedBoardIds).toEqual(['a'])
    expect(result.project.boards.find((board) => board.document.id === 'b')?.document.title).toBe('latest B')
  })

  it('retains a newly created dirty board that was absent from the save snapshot', () => {
    const savedA = document('a')
    const newBoard = document('new-board')
    const result = reconcileSavedProjectWithRuntime({
      savedProject: project([savedA]),
      savedBoardIds: ['a'],
      boardRevisionsAtSaveStart: { a: 1 },
      currentBoardState: {
        a: { document: savedA, dirty: true, revision: 1 },
        'new-board': { document: newBoard, dirty: true, revision: 1 },
      },
    })

    expect(result.project.boards.map((board) => board.document.id)).toEqual(['a', 'new-board'])
  })

  it('does not replace revision N+1 drag positions when revision N finishes saving', () => {
    const savedAtRevisionN = documentWithNodePosition('a', 0, 0)
    const draggedAtRevisionNPlusOne = documentWithNodePosition('a', 100, 100)
    const result = reconcileSavedProjectWithRuntime({
      savedProject: project([savedAtRevisionN]),
      savedBoardIds: ['a'],
      boardRevisionsAtSaveStart: { a: 7 },
      currentBoardState: {
        a: { document: draggedAtRevisionNPlusOne, dirty: true, revision: 8 },
      },
    })

    expect(result.cleanSavedBoardIds).toEqual([])
    expect(result.project.boards[0]?.document.nodes[0]?.position).toEqual({ x: 100, y: 100 })
  })
})

it('uses the latest project structure so a deleted dirty board cannot be resurrected', () => {
  const a = document('a')
  const removed = document('removed')
  const saved = project([a, removed])
  const latest = project([a])
  latest.folders = [{ id: 'latest-folder', name: '最新文件夹', order: 0 }]
  latest.boards[0].summary = { ...latest.boards[0].summary, pinned: true, folderId: 'latest-folder', order: 5 }
  const result = reconcileSavedProjectWithRuntime({
    savedProject: saved, currentProject: latest, savedBoardIds: ['a', 'removed'],
    boardRevisionsAtSaveStart: { a: 1, removed: 2 },
    currentBoardState: {
      a: { document: a, dirty: true, revision: 1 },
      removed: { document: removed, dirty: true, revision: 3 },
    },
  })
  expect(result.project.boards.map(board => board.document.id)).toEqual(['a'])
  expect(result.project.folders).toEqual(latest.folders)
  expect(result.project.boards[0].summary).toMatchObject({ pinned: true, folderId: 'latest-folder', order: 5 })
  expect(result.cleanSavedBoardIds).toEqual(['a'])
})

it('keeps newly added metadata and newer board content together after a delayed save', () => {
  const a = document('a')
  const newBoard = document('new')
  const latest = project([a, newBoard])
  latest.title = '重命名项目'
  latest.lastFlowId = 'new'
  latest.boards[1].summary = { ...latest.boards[1].summary, folderId: 'new-folder', pinned: true, order: -1 }
  latest.folders = [{ id: 'new-folder', name: 'New', order: 0 }]
  const newerA = document('a', 'newer text')
  const result = reconcileSavedProjectWithRuntime({
    savedProject: project([a]), currentProject: latest, savedBoardIds: ['a'],
    boardRevisionsAtSaveStart: { a: 1 },
    currentBoardState: { a: { document: newerA, dirty: true, revision: 2 } },
  })
  expect(result.project.title).toBe('重命名项目')
  expect(result.project.lastFlowId).toBe('new')
  expect(result.project.boards.find(board => board.document.id === 'a')?.document.title).toBe('newer text')
  expect(result.project.boards.find(board => board.document.id === 'new')?.summary).toMatchObject({ folderId: 'new-folder', pinned: true, order: -1 })
  expect(result.cleanSavedBoardIds).toEqual([])
})

it('reconciles deleting every board without retaining an obsolete last board', () => {
  const a = document('a')
  const result = reconcileSavedProjectWithRuntime({
    savedProject: project([a]), currentProject: project([]), savedBoardIds: ['a'],
    boardRevisionsAtSaveStart: { a: 1 }, currentBoardState: { a: { document: a, dirty: true, revision: 1 } },
  })
  expect(result.project.boards).toEqual([])
  expect(result.project.lastFlowId).toBeUndefined()
  expect(result.cleanSavedBoardIds).toEqual([])
})


it('rejects a live structure from a different project', () => {
  const saved = project([document('a')])
  const other = { ...project([]), id: 'other-project' }
  expect(() => reconcileSavedProjectWithRuntime({
    savedProject: saved, currentProject: other, savedBoardIds: [], boardRevisionsAtSaveStart: {}, currentBoardState: {},
  })).toThrow('project identity mismatch')
})


it('retains a validated source structure when first save or Save As promotes the project id', () => {
  const a = document('a')
  const saved = { ...project([a]), id: 'formal-project' }
  const liveSource = { ...project([a]), id: 'role-flow-project' }
  liveSource.folders = [{ id: 'new-folder', name: '保存期间新增', order: 0 }]
  liveSource.boards[0].summary.folderId = 'new-folder'
  const reconciled = reconcileSavedProjectWithRuntime({
    savedProject: saved, currentProject: liveSource, sourceProjectId: 'role-flow-project',
    savedBoardIds: ['a'], boardRevisionsAtSaveStart: { a: 1 },
    currentBoardState: { a: { document: a, dirty: true, revision: 1 } },
  })
  expect(reconciled.project.id).toBe('formal-project')
  expect(reconciled.project.folders).toEqual(liveSource.folders)
  expect(reconciled.project.boards[0].summary.folderId).toBe('new-folder')
  expect(liveSource.id).toBe('role-flow-project')
  expect(() => reconcileSavedProjectWithRuntime({
    savedProject: saved, currentProject: liveSource, sourceProjectId: 'different-source',
    savedBoardIds: [], boardRevisionsAtSaveStart: {}, currentBoardState: {},
  })).toThrow('project identity mismatch')
})
