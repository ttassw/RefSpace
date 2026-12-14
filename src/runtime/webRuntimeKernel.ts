import { cloneStoredDocument, cloneStoredNode } from '../lib/cloneStoredDocument'
import type { Viewport } from 'reactflow'
import type { StoredFlowDocument, StoredFlowProjectSnapshot } from '../lib/flowStorage'

export type RuntimeStatus =
  | 'empty'
  | 'loading'
  | 'loaded'
  | 'creating'
  | 'recovering'
  | 'saving'
  | 'error'

export type ProjectState = {
  projectId: string
  boardId: string
  revision: number
  status: RuntimeStatus
  fileHandleRef: FileSystemFileHandle | FileSystemDirectoryHandle | null
}

export type WebRuntimeState = ProjectState & {
  projectSnapshot: StoredFlowProjectSnapshot | null
  // Session tombstones prevent late unmount/save callbacks from reviving deleted boards.
  deletedBoardIds: string[]
  boardState: Record<string, {
    document: StoredFlowDocument
    dirty: boolean
    revision: number
    lastSavedAt?: number
  }>
  derived: {
    imageAssetIds: string[]
    videoAssetIds: string[]
    lastSnapshotUpdatedAt?: string
  }
}

export type RuntimeAction =
  | { type: 'DELETE_BOARD'; boardId: string }
  | {
      type: 'UPDATE_BOARD'
      document: StoredFlowDocument
      markDirty?: boolean
      reason?: string
    }
  | {
      type: 'SYNC_CACHE'
      documents?: StoredFlowDocument[]
      snapshot?: StoredFlowProjectSnapshot
      imageAssetIds?: string[]
      videoAssetIds?: string[]
    }
  | {
      type: 'UPDATE_BOARD_VIEWPORT'
      boardId: string
      viewport: Viewport
      updatedAt: string
      markDirty?: boolean
      reason?: string
    }
  | {
      type: 'UPDATE_BOARD_NODE_POSITIONS'
      boardId: string
      positions: Record<string, { x: number, y: number }>
      resizedGroups?: StoredFlowDocument['nodes']
      updatedAt: string
      markDirty?: boolean
      reason?: string
    }
  | {
      type: 'APPLY_SAVE_RESULT'
      documents: StoredFlowDocument[]
      savedBoardIds: string[]
      snapshot?: StoredFlowProjectSnapshot
    }
  | {
      type: 'CLEAR_RUNTIME'
    }
  | {
      type: 'HYDRATE_RUNTIME'
      documents: StoredFlowDocument[]
      snapshot: StoredFlowProjectSnapshot
      fileHandleRef?: FileSystemFileHandle | FileSystemDirectoryHandle | null
    }
  | {
      type: 'SET_STATUS'
      status: RuntimeStatus
    }

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) {
    return value
  }

  const prototype = Object.getPrototypeOf(value)
  if (!Array.isArray(value) && prototype !== Object.prototype) {
    return value
  }

  const record = value as Record<PropertyKey, unknown>
  for (const key of Reflect.ownKeys(record)) {
    deepFreeze(record[key])
  }

  return Object.freeze(value)
}

function cloneStoredSnapshot(snapshot: StoredFlowProjectSnapshot): StoredFlowProjectSnapshot {
  return structuredClone(snapshot)
}

function withoutDeletedBoards(snapshot: StoredFlowProjectSnapshot, deletedIds: Set<string>) {
  const boards = snapshot.boards.filter(board => !deletedIds.has(board.document.id))
  return {
    ...snapshot,
    boards,
    lastFlowId: snapshot.lastFlowId && !deletedIds.has(snapshot.lastFlowId)
      ? snapshot.lastFlowId : boards[0]?.document.id,
  }
}

function createEmptyState(): WebRuntimeState {
  return deepFreeze({
    projectId: '',
    boardId: '',
    revision: 0,
    status: 'empty',
    fileHandleRef: null,
    projectSnapshot: null,
    boardState: {},
    deletedBoardIds: [],
    derived: {
      imageAssetIds: [],
      videoAssetIds: [],
    },
  })
}

export class WebRuntimeKernel {
  private state = createEmptyState()
  private dispatching = false

  getState(): Readonly<WebRuntimeState> {
    return this.state
  }

  applyRuntimeUpdate(action: RuntimeAction) {
    return this.dispatchRuntimeAction(action)
  }

  dispatchRuntimeAction(action: RuntimeAction) {
    if (this.dispatching) {
      throw new Error('RUNTIME_KERNEL_REENTRANT_WRITE')
    }

    this.dispatching = true
    try {
      this.state = deepFreeze(this.reduce(this.state, action))
    } finally {
      this.dispatching = false
    }

    return this.state
  }

  private reduce(current: WebRuntimeState, action: RuntimeAction): WebRuntimeState {
    switch (action.type) {
      case 'DELETE_BOARD': {
        const boardState = { ...current.boardState }
        delete boardState[action.boardId]
        const deletedIds = new Set([...current.deletedBoardIds, action.boardId])
        const projectSnapshot = current.projectSnapshot
          ? withoutDeletedBoards(current.projectSnapshot, deletedIds) : null
        return {
          ...current,
          boardState,
          deletedBoardIds: [...deletedIds],
          projectSnapshot,
          boardId: current.boardId === action.boardId ? projectSnapshot?.lastFlowId ?? '' : current.boardId,
          revision: current.revision + 1,
        }
      }
      case 'UPDATE_BOARD': {
        if (current.deletedBoardIds.includes(action.document.id)) return current
        const document = cloneStoredDocument(action.document)
        return {
          ...current,
          boardId: document.id,
          revision: current.revision + 1,
          boardState: {
            ...current.boardState,
            [document.id]: {
              document,
              dirty: action.markDirty ?? true,
              revision: (current.boardState[document.id]?.revision ?? 0) + 1,
              lastSavedAt: current.boardState[document.id]?.lastSavedAt,
            },
          },
        }
      }
      case 'UPDATE_BOARD_VIEWPORT': {
        const currentBoard = current.boardState[action.boardId]

        if (!currentBoard) {
          return current
        }

        return {
          ...current,
          boardId: action.boardId,
          revision: current.revision + 1,
          boardState: {
            ...current.boardState,
            [action.boardId]: {
              ...currentBoard,
              document: {
                ...currentBoard.document,
                updatedAt: action.updatedAt,
                viewport: { ...action.viewport },
              },
              dirty: action.markDirty ?? true,
              revision: currentBoard.revision + 1,
            },
          },
        }
      }
      case 'UPDATE_BOARD_NODE_POSITIONS': {
        const currentBoard = current.boardState[action.boardId]

        if (!currentBoard) {
          throw new Error(`RUNTIME_BOARD_NOT_FOUND:${action.boardId}`)
        }

        const positions = new Map(Object.entries(action.positions))
        const resizedGroups = new Map(action.resizedGroups?.map(group => [group.id, group]))
        const currentNodes = new Map(currentBoard.document.nodes.map(node => [node.id, node]))
        for (const [id, group] of resizedGroups) {
          const previous = currentNodes.get(id)
          if (previous?.type !== 'groupFrame' || group.type !== 'groupFrame' || group.parentNode !== previous.parentNode) {
            throw new Error(`RUNTIME_GROUP_MISMATCH:${id}`)
          }
        }
        const missingNodeId = [...positions.keys()].find(id => !currentNodes.has(id))
        if (missingNodeId) {
          throw new Error(`RUNTIME_NODE_NOT_FOUND:${missingNodeId}`)
        }

        let changed = false
        const nodes = currentBoard.document.nodes.map((node) => {
          const group = resizedGroups.get(node.id)
          if (group) {
            changed = true
            return cloneStoredNode(group)
          }
          const position = positions.get(node.id)
          if (!position || (node.position.x === position.x && node.position.y === position.y)) {
            return node
          }

          changed = true
          return {
            ...node,
            position: { ...position },
          }
        })

        if (!changed) {
          return current
        }

        return {
          ...current,
          boardId: action.boardId,
          revision: current.revision + 1,
          boardState: {
            ...current.boardState,
            [action.boardId]: {
              ...currentBoard,
              document: {
                ...currentBoard.document,
                updatedAt: action.updatedAt,
                nodes,
              },
              dirty: action.markDirty ?? true,
              revision: currentBoard.revision + 1,
            },
          },
        }
      }
      case 'SYNC_CACHE': {
        const deletedIds = new Set(action.snapshot && action.snapshot.id !== current.projectId ? [] : current.deletedBoardIds)
        const snapshot = action.snapshot ? withoutDeletedBoards(cloneStoredSnapshot(action.snapshot), deletedIds) : null
        const documents = (action.documents ?? []).filter(document => !deletedIds.has(document.id)).map(cloneStoredDocument)
        return {
          ...current,
          projectId: snapshot?.id ?? current.projectId,
          boardId: snapshot?.lastFlowId ?? current.boardId,
          status: snapshot ? 'loaded' : current.status,
          revision: current.revision + (documents.length || snapshot ? 1 : 0),
          projectSnapshot: snapshot ?? current.projectSnapshot,
          deletedBoardIds: [...deletedIds],
          boardState: {
            ...current.boardState,
            ...Object.fromEntries(documents.map((document) => [
              document.id,
              {
                document,
                dirty: current.boardState[document.id]?.dirty ?? false,
                revision: current.boardState[document.id]?.revision ?? 0,
                lastSavedAt: current.boardState[document.id]?.lastSavedAt,
              },
            ])),
          },
          derived: {
            imageAssetIds: action.imageAssetIds ?? current.derived.imageAssetIds,
            videoAssetIds: action.videoAssetIds ?? current.derived.videoAssetIds,
            lastSnapshotUpdatedAt: snapshot?.updatedAt ?? current.derived.lastSnapshotUpdatedAt,
          },
        }
      }
      case 'APPLY_SAVE_RESULT': {
        const savedBoardIds = new Set(action.savedBoardIds)
        const deletedIds = new Set(action.snapshot && action.snapshot.id !== current.projectId ? [] : current.deletedBoardIds)
        const snapshot = action.snapshot ? withoutDeletedBoards(cloneStoredSnapshot(action.snapshot), deletedIds) : null
        const documents = action.documents.filter(document => !deletedIds.has(document.id)).map(cloneStoredDocument)
        return {
          ...current,
          projectId: snapshot?.id ?? current.projectId,
          boardId: snapshot?.lastFlowId ?? current.boardId,
          status: 'loaded',
          revision: current.revision + 1,
          projectSnapshot: snapshot ?? current.projectSnapshot,
          deletedBoardIds: [...deletedIds],
          boardState: {
            ...current.boardState,
            ...Object.fromEntries(documents.map((document) => [
              document.id,
              {
                document,
                dirty: !savedBoardIds.has(document.id),
                revision: current.boardState[document.id]?.revision ?? 0,
                lastSavedAt: savedBoardIds.has(document.id)
                  ? Date.now()
                  : current.boardState[document.id]?.lastSavedAt,
              },
            ])),
          },
          derived: {
            ...current.derived,
            lastSnapshotUpdatedAt: snapshot?.updatedAt ?? current.derived.lastSnapshotUpdatedAt,
          },
        }
      }
      case 'CLEAR_RUNTIME':
        return createEmptyState()
      case 'HYDRATE_RUNTIME': {
        const snapshot = cloneStoredSnapshot(action.snapshot)
        const documents = action.documents.map(cloneStoredDocument)
        return {
          ...createEmptyState(),
          projectId: snapshot.id,
          boardId: snapshot.lastFlowId ?? documents[0]?.id ?? '',
          revision: current.revision + 1,
          status: 'loaded',
          fileHandleRef: action.fileHandleRef ?? null,
          projectSnapshot: snapshot,
          boardState: Object.fromEntries(documents.map((document) => [
            document.id,
            {
              document,
              dirty: false,
              revision: 0,
              lastSavedAt: Number.isFinite(Date.parse(document.updatedAt))
                ? Date.parse(document.updatedAt)
                : undefined,
            },
          ])),
          derived: {
            imageAssetIds: [],
            videoAssetIds: [],
            lastSnapshotUpdatedAt: snapshot.updatedAt,
          },
        }
      }
      case 'SET_STATUS':
        return {
          ...current,
          status: action.status,
        }
      default:
        return current
    }
  }
}

export function createWebRuntimeKernel() {
  return new WebRuntimeKernel()
}

export const webRuntimeKernel = createWebRuntimeKernel()
