import type { StoredFlowProjectSnapshot } from './flowStorage'

/** Appending fresh recovery IDs preserves all current boards, metadata and edits. */
export function appendCollaborationRecovery(current: StoredFlowProjectSnapshot, recovered: StoredFlowProjectSnapshot): StoredFlowProjectSnapshot {
  if (current.id !== recovered.id) throw new Error('恢复目标项目已变化，请重试')
  if (!recovered.boards.length) throw new Error('这个恢复点不含白板，无需创建副本')
  const boardIds = new Set(current.boards.map(board => board.document.id))
  const folderIds = new Set(current.folders.map(folder => folder.id))
  for (const board of recovered.boards) {
    if (boardIds.has(board.document.id) || board.summary.id !== board.document.id) throw new Error('恢复白板 ID 冲突')
    boardIds.add(board.document.id)
  }
  for (const folder of recovered.folders) {
    if (folderIds.has(folder.id)) throw new Error('恢复文件夹 ID 冲突')
    folderIds.add(folder.id)
  }
  const boardOrder = current.boards.reduce((max, board) => Math.max(max, board.summary.order), -1) + 1
  const folderOrder = current.folders.reduce((max, folder) => Math.max(max, folder.order), -1) + 1
  return { ...current, updatedAt: new Date().toISOString(), lastFlowId: recovered.boards[0].document.id,
    folders: [...current.folders, ...recovered.folders.map((folder, index) => ({ ...folder, order: folderOrder + index }))],
    boards: [...current.boards, ...recovered.boards.map((board, index) => ({ ...board,
      summary: { ...board.summary, pinned: false, order: boardOrder + index } }))] }
}
