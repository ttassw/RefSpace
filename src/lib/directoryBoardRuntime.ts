import type { DirectoryRuntimeState } from './flowDocumentRuntime'

export function renameDirectoryRuntimeBoard(
  state: DirectoryRuntimeState,
  boardId: string,
  nextTitle: string,
  updatedAt: string,
): DirectoryRuntimeState {
  const currentBoard = state.boardRuntimeById[boardId]
  if (!currentBoard) {
    return state
  }

  return {
    ...state,
    boardRuntimeById: {
      ...state.boardRuntimeById,
      [boardId]: {
        ...currentBoard,
        doc: {
          ...currentBoard.doc,
          title: nextTitle,
          updatedAt,
        },
        dirty: true,
      },
    },
  }
}
