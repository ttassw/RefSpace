import { createCollaborationHistoryEntry, type CollaborationHistoryStore } from './collaborationHistory'

/** Copy history only after a successful project identity promotion; source history stays intact. */
export async function copyCollaborationProjectHistory(
  store: CollaborationHistoryStore,
  fromProjectId: string,
  toProjectId: string,
  allowedBoardIds: Iterable<string>,
): Promise<void> {
  if (!fromProjectId.trim() || !toProjectId.trim()) throw new Error('协作记录复制需要有效的项目身份')
  if (fromProjectId === toProjectId) return
  const allowed = new Set(allowedBoardIds)
  if (!allowed.size) return
  const [source, target] = await Promise.all([store.listProject(fromProjectId), store.listProject(toProjectId)])
  const existingIds = new Set(target.map(entry => entry.id))
  for (const entry of [...source].reverse()) {
    if (entry.projectId !== fromProjectId || !allowed.has(entry.boardId) || existingIds.has(entry.id)) continue
    if (entry.before.id !== entry.boardId || entry.after.id !== entry.boardId) throw new Error('协作记录与白板身份不一致，未复制该记录')
    const normalized = createCollaborationHistoryEntry({
      id: entry.id, projectId: toProjectId, actor: entry.actor, reason: entry.reason,
      before: entry.before, after: entry.after, createdAt: entry.createdAt,
      checkpointLabel: entry.reason === 'checkpoint' ? entry.summary : undefined,
    })
    if (!normalized) continue
    await store.append(normalized)
    existingIds.add(entry.id)
  }
}
