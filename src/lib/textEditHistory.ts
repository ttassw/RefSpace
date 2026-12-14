// History is session-local. Only serializable stored fields belong in these patches.
export type HistoryDataPatch = Record<string, unknown>
type EditBoundary = { group: number; recordedAt: number; mergeKey: string; composing?: boolean }
export type NodeDataHistoryEntry = EditBoundary & {
  kind: 'node-data'; nodeId: string; before: HistoryDataPatch; after: HistoryDataPatch
}
export type BoardTitleHistoryEntry = EditBoundary & {
  kind: 'board-title'; before: string; after: string
}
export type ContentHistoryEntry = NodeDataHistoryEntry | BoardTitleHistoryEntry
export const textHistoryPauseMs = 1000

function equal(a: unknown, b: unknown): boolean {
  return Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b)
}

export function createNodeDataHistoryEntry(
  nodeId: string, data: HistoryDataPatch, patch: HistoryDataPatch, boundary: EditBoundary,
): NodeDataHistoryEntry | null {
  const keys = Object.keys(patch).filter(key => !equal(data[key], patch[key]))
  if (!keys.length) return null
  return {
    kind: 'node-data', nodeId, ...boundary,
    before: structuredClone(Object.fromEntries(keys.map(key => [key, data[key]]))),
    after: structuredClone(Object.fromEntries(keys.map(key => [key, patch[key]]))),
  }
}

export function createBoardTitleHistoryEntry(
  before: string, after: string, boundary: EditBoundary,
): BoardTitleHistoryEntry | null {
  return before === after ? null : { kind: 'board-title', before, after, ...boundary }
}

export function appendContentHistoryEntry<T extends { kind: string }>(
  history: Array<T | ContentHistoryEntry>, entry: ContentHistoryEntry, limit: number,
): Array<T | ContentHistoryEntry> {
  const last = history.at(-1)
  if (last?.kind === entry.kind) {
    const previous = last as ContentHistoryEntry
    const elapsed = entry.recordedAt - previous.recordedAt
    const sameTarget = entry.kind === 'board-title' ||
      (previous.kind === 'node-data' && previous.nodeId === entry.nodeId &&
        equal(Object.keys(previous.after).sort(), Object.keys(entry.before).sort()))
    if (sameTarget && previous.group === entry.group && previous.mergeKey === entry.mergeKey &&
      elapsed >= 0 && ((previous.composing && entry.composing) || elapsed <= textHistoryPauseMs) && equal(previous.after, entry.before)) {
      // Keep the first before-value and last after-value; never absorb a structural entry.
      const merged = { ...entry, before: previous.before } as ContentHistoryEntry
      return equal(merged.before, merged.after)
        ? history.slice(0, -1)
        : [...history.slice(0, -1), merged]
    }
  }
  return [...(limit > 1 ? history.slice(-(limit - 1)) : []), entry]
}

export function applyHistoryDataPatch<T extends object>(data: T, patch: HistoryDataPatch): T {
  const result = { ...data } as HistoryDataPatch
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete result[key]
    else result[key] = structuredClone(value)
  }
  return result as T
}

export function applyNodeDataHistory<T extends { id: string; data: object }>(
  nodes: T[], entry: NodeDataHistoryEntry, direction: 'before' | 'after',
): T[] {
  return nodes.map(node => node.id === entry.nodeId
    ? { ...node, data: applyHistoryDataPatch(node.data, entry[direction]) } : node)
}
