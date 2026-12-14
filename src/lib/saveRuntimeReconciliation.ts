import type { StoredFlowProjectSnapshot } from './flowStorage'

export type RuntimeBoardForSaveReconciliation = {
  document: StoredFlowProjectSnapshot['boards'][number]['document']
  dirty: boolean
  revision: number
}

function updateBoardDocument(
  board: StoredFlowProjectSnapshot['boards'][number],
  document: RuntimeBoardForSaveReconciliation['document'],
) {
  return {
    summary: {
      ...board.summary,
      title: document.title,
      updatedAt: document.updatedAt,
      canvasColor: document.canvasColor,
      nodeCount: document.nodes.length,
      edgeCount: document.edges.length,
    },
    document,
  }
}

export function reconcileSavedProjectWithRuntime(options: {
  savedProject: StoredFlowProjectSnapshot
  // The live project owns membership and metadata; board revisions own content.
  currentProject?: StoredFlowProjectSnapshot
  // An explicitly validated Save As/first-save source may acquire a new identity.
  sourceProjectId?: string
  savedBoardIds: string[]
  boardRevisionsAtSaveStart: Record<string, number>
  currentBoardState: Record<string, RuntimeBoardForSaveReconciliation>
}) {
  if (options.currentProject && options.currentProject.id !== options.savedProject.id
    && options.currentProject.id !== options.sourceProjectId) {
    throw new Error('Save reconciliation project identity mismatch')
  }
  const currentProject = options.currentProject
  const savedBoardsById = new Map(options.savedProject.boards.map(board => [board.document.id, board]))
  const structureBoards = currentProject?.boards ?? options.savedProject.boards
  const savedBoardIds = new Set(options.savedBoardIds)
  const cleanSavedBoardIds: string[] = []
  const includedBoardIds = new Set<string>()
  const boards = structureBoards.map((liveBoard) => {
    const savedBoard = savedBoardsById.get(liveBoard.document.id)
    const board = savedBoard ? { ...liveBoard, document: savedBoard.document } : liveBoard
    includedBoardIds.add(board.document.id)
    const currentBoard = options.currentBoardState[board.document.id]
    const revisionAtSaveStart = options.boardRevisionsAtSaveStart[board.document.id]
    const changedDuringSave = !!currentBoard && currentBoard.revision !== revisionAtSaveStart

    if (savedBoardIds.has(board.document.id) && currentBoard && !changedDuringSave) {
      cleanSavedBoardIds.push(board.document.id)
    }

    return changedDuringSave && currentBoard
      ? updateBoardDocument(board, currentBoard.document)
      : board
  })

  for (const currentBoard of Object.values(options.currentBoardState)) {
    if (currentProject || !currentBoard.dirty || includedBoardIds.has(currentBoard.document.id)) {
      continue
    }

    const order = boards.length
    boards.push({
      document: currentBoard.document,
      summary: {
        id: currentBoard.document.id,
        title: currentBoard.document.title,
        updatedAt: currentBoard.document.updatedAt,
        pinned: false,
        order,
        canvasColor: currentBoard.document.canvasColor,
        nodeCount: currentBoard.document.nodes.length,
        edgeCount: currentBoard.document.edges.length,
        previewNodes: [],
      },
    })
  }

  return {
    project: {
      ...options.savedProject,
      ...(currentProject ? {
        title: currentProject.title,
        folders: currentProject.folders,
        lastFlowId: currentProject.lastFlowId && includedBoardIds.has(currentProject.lastFlowId)
          ? currentProject.lastFlowId : boards[0]?.document.id,
      } : {}),
      boards,
    },
    cleanSavedBoardIds,
  }
}
