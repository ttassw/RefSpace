import type { Edge, Node, Viewport } from 'reactflow'
import type { StoredFlowDocument, StoredNodeData } from './flowStorage'
import { WHITEBOARD_BOARD_SCHEMA_VERSION } from './boardFileStorage'
import { cloneStoredNode } from './cloneStoredDocument'
import type { WebRuntimeKernel } from '../runtime/webRuntimeKernel'

export type BoardRuntimeCommitReason = string

export type BuildBoardDocumentSnapshotInput = {
  boardId: string
  title: string
  fallbackTitle: string
  canvasColor: StoredFlowDocument['canvasColor']
  nodes: Array<Node<StoredNodeData>>
  edges: Edge[]
  viewport: Viewport
  updatedAt?: string
}

export type CommitBoardDocumentSnapshotInput = {
  runtimeKernel: Pick<WebRuntimeKernel, 'dispatchRuntimeAction'>
  document: StoredFlowDocument
  reason: BoardRuntimeCommitReason
  markDirty?: boolean
  writeDocument?: (boardId: string, document: StoredFlowDocument) => void
  onDocumentCommit?: (document: StoredFlowDocument) => void
}

export type CommitBoardViewportPatchInput = {
  runtimeKernel: Pick<WebRuntimeKernel, 'dispatchRuntimeAction' | 'getState'>
  boardId: string
  viewport: Viewport
  reason: BoardRuntimeCommitReason
  markDirty?: boolean
  updatedAt?: string
  writeDocument?: (boardId: string, document: StoredFlowDocument) => void
  onDocumentCommit?: (document: StoredFlowDocument) => void
}

export type CommitBoardNodePositionsPatchInput = {
  runtimeKernel: Pick<WebRuntimeKernel, 'dispatchRuntimeAction' | 'getState'>
  boardId: string
  positions: Record<string, { x: number, y: number }>
  resizedGroups?: StoredFlowDocument['nodes']
  reason: BoardRuntimeCommitReason
  markDirty?: boolean
  updatedAt?: string
  writeDocument?: (boardId: string, document: StoredFlowDocument) => void
  onDocumentCommit?: (document: StoredFlowDocument) => void
}

export function normalizePersistentNode(node: Node<StoredNodeData>): Node<StoredNodeData> {
  const persistentNode = cloneStoredNode(node)
  delete persistentNode.selected
  delete persistentNode.dragging
  delete persistentNode.positionAbsolute
  delete (persistentNode as Node<StoredNodeData> & { resizing?: boolean }).resizing
  delete (persistentNode as Node<StoredNodeData> & { measured?: unknown }).measured
  delete (persistentNode as Node<StoredNodeData> & { handleBounds?: unknown }).handleBounds
  delete (persistentNode as Node<StoredNodeData> & { internals?: unknown }).internals
  if (persistentNode.type === 'imageNode' && 'assetId' in persistentNode.data && persistentNode.data.assetId) {
    delete (persistentNode.data as { imageSrc?: string }).imageSrc
  }
  if (persistentNode.type === 'videoNode' && 'assetId' in persistentNode.data && persistentNode.data.assetId) {
    delete (persistentNode.data as { posterSrc?: string }).posterSrc
  }
  if (persistentNode.type === 'audioNode' && 'assetId' in persistentNode.data && persistentNode.data.assetId) {
    delete (persistentNode.data as { audioSrc?: string }).audioSrc
  }
  if (persistentNode.type === 'fileNode' && 'assetId' in persistentNode.data && persistentNode.data.assetId) {
    delete (persistentNode.data as { fileSrc?: string }).fileSrc
  }
  return persistentNode
}

export function normalizePersistentEdge(edge: Edge): Edge {
  const persistentEdge = structuredClone(edge)
  delete persistentEdge.selected
  delete persistentEdge.hidden
  return persistentEdge
}

export function normalizePersistentNodes(nodes: Array<Node<StoredNodeData>>) {
  return nodes.map(normalizePersistentNode)
}

export function normalizePersistentEdges(edges: Edge[]) {
  return edges.map(normalizePersistentEdge)
}

export function buildBoardDocumentSnapshot({
  boardId,
  title,
  fallbackTitle,
  canvasColor,
  nodes,
  edges,
  viewport,
  updatedAt = new Date().toISOString(),
}: BuildBoardDocumentSnapshotInput): StoredFlowDocument {
  return {
    id: boardId,
    schemaVersion: WHITEBOARD_BOARD_SCHEMA_VERSION,
    title: title.trim() || fallbackTitle,
    updatedAt,
    canvasColor,
    nodes: normalizePersistentNodes(nodes),
    edges: normalizePersistentEdges(edges),
    viewport: { ...viewport },
  }
}

export function commitBoardViewportPatchToRuntime({
  runtimeKernel,
  boardId,
  viewport,
  reason,
  markDirty = true,
  updatedAt = new Date().toISOString(),
  writeDocument,
  onDocumentCommit,
}: CommitBoardViewportPatchInput) {
  runtimeKernel.dispatchRuntimeAction({
    type: 'UPDATE_BOARD_VIEWPORT',
    boardId,
    viewport,
    updatedAt,
    markDirty,
    reason,
  })
  const document = runtimeKernel.getState().boardState[boardId]?.document

  if (!document) {
    throw new Error(`Viewport patch board is not available: ${boardId}`)
  }

  writeDocument?.(boardId, document)
  onDocumentCommit?.(document)
  return document
}

export function commitBoardNodePositionsPatchToRuntime({
  runtimeKernel,
  boardId,
  positions,
  resizedGroups,
  reason,
  markDirty = true,
  updatedAt = new Date().toISOString(),
  writeDocument,
  onDocumentCommit,
}: CommitBoardNodePositionsPatchInput) {
  runtimeKernel.dispatchRuntimeAction({
    type: 'UPDATE_BOARD_NODE_POSITIONS',
    boardId,
    positions,
    resizedGroups,
    updatedAt,
    markDirty,
    reason,
  })
  const document = runtimeKernel.getState().boardState[boardId]?.document

  if (!document) {
    throw new Error(`Node position patch board is not available: ${boardId}`)
  }

  writeDocument?.(boardId, document)
  onDocumentCommit?.(document)
  return document
}

export function commitBoardDocumentSnapshotToRuntime({
  runtimeKernel,
  document,
  reason,
  markDirty = true,
  writeDocument,
  onDocumentCommit,
}: CommitBoardDocumentSnapshotInput) {
  runtimeKernel.dispatchRuntimeAction({
    type: 'UPDATE_BOARD',
    document,
    markDirty,
    reason,
  })
  writeDocument?.(document.id, document)
  onDocumentCommit?.(document)
}
