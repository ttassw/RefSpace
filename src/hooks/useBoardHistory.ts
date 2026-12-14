import { useCallback, useRef, useState } from 'react'
import type { NodePositionHistoryEntry } from '../lib/nodePositionHistory'
import {
  appendContentHistoryEntry, createBoardTitleHistoryEntry, createNodeDataHistoryEntry,
  type ContentHistoryEntry, type HistoryDataPatch,
} from '../lib/textEditHistory'

export type BoardHistoryEntry<TSnapshot> =
  | { kind: 'snapshot'; snapshot: TSnapshot }
  | NodePositionHistoryEntry
  | ContentHistoryEntry

// The board owns history. Persistence and live node callbacks stay with the editor.
export function useBoardHistory<TSnapshot>(initialTitle: string, limit = 50) {
  type Entry = BoardHistoryEntry<TSnapshot>
  const [pastSnapshots, setPastSnapshots] = useState<Entry[]>([])
  const [futureSnapshots, setFutureSnapshots] = useState<Entry[]>([])
  const groupRef = useRef(0)
  const composingRef = useRef(false)
  const titleFocusedRef = useRef(false)
  const editingNodeRef = useRef<string | null>(null)
  const titleRef = useRef(initialTitle)
  const pendingDataRef = useRef(new Map<string, HistoryDataPatch>())

  const clearPendingText = useCallback(() => { pendingDataRef.current.clear() }, [])
  const syncTitle = useCallback((title: string) => { titleRef.current = title }, [])
  const pushHistoryEntry = useCallback((entry: Entry) => {
    groupRef.current += 1
    setPastSnapshots(history => [...history.slice(-limit + 1), entry])
    setFutureSnapshots([])
  }, [limit])
  const appendText = useCallback((entry: ContentHistoryEntry) => {
    setPastSnapshots(history => appendContentHistoryEntry(history, entry, limit))
    setFutureSnapshots([])
  }, [limit])

  const recordNodeChange = useCallback((
    nodeId: string, storedData: HistoryDataPatch,
    patch: HistoryDataPatch | ((data: HistoryDataPatch) => HistoryDataPatch),
    mergeKey: string, structural = false,
  ): HistoryDataPatch | null => {
    const data = { ...storedData, ...pendingDataRef.current.get(nodeId) }
    const nextPatch = typeof patch === 'function' ? patch(data) : patch
    const previousBlocks = data.promptBlocks as Array<{ id: string }> | undefined
    const nextBlocks = nextPatch.promptBlocks as Array<{ id: string }> | undefined
    const blockStructureChanged = !!nextBlocks &&
      JSON.stringify(previousBlocks?.map(block => block.id)) !== JSON.stringify(nextBlocks.map(block => block.id))
    const separateStep = structural || blockStructureChanged
    if (separateStep) groupRef.current += 1
    const entry = createNodeDataHistoryEntry(nodeId, data, nextPatch, {
      group: groupRef.current, recordedAt: Date.now(), mergeKey, composing: composingRef.current,
    })
    if (!entry) return null
    pendingDataRef.current.set(nodeId, { ...data, ...nextPatch })
    appendText(entry)
    if (separateStep) groupRef.current += 1
    return nextPatch
  }, [appendText])
  const recordTitle = useCallback((nextValue: string) => {
    const entry = createBoardTitleHistoryEntry(titleRef.current, nextValue, {
      group: groupRef.current, recordedAt: Date.now(), mergeKey: 'board-title', composing: composingRef.current,
    })
    if (!entry) return false
    titleRef.current = nextValue
    appendText(entry)
    return true
  }, [appendText])

  const beginNodeEdit = useCallback((nodeId: string) => {
    if (editingNodeRef.current === nodeId) return
    editingNodeRef.current = nodeId
    groupRef.current += 1
  }, [])
  const endNodeEdit = useCallback(() => {
    editingNodeRef.current = null
    composingRef.current = false
    groupRef.current += 1
  }, [])
  const beginTitleEdit = useCallback(() => {
    if (titleFocusedRef.current) return
    titleFocusedRef.current = true
    groupRef.current += 1
  }, [])
  const endTitleEdit = useCallback(() => {
    titleFocusedRef.current = false
    composingRef.current = false
    groupRef.current += 1
  }, [])
  const beginComposition = useCallback(() => {
    groupRef.current += 1
    composingRef.current = true
  }, [])
  const endComposition = useCallback(() => {
    composingRef.current = false
    groupRef.current += 1
  }, [])
  const resetHistory = useCallback((title: string) => {
    groupRef.current += 1
    pendingDataRef.current.clear()
    composingRef.current = false
    editingNodeRef.current = null
    titleFocusedRef.current = false
    titleRef.current = title
    setPastSnapshots([])
    setFutureSnapshots([])
  }, [])

  const undo = (snapshot: () => TSnapshot, restore: (entry: Entry, direction: 'before' | 'after') => void) => {
    const entry = pastSnapshots.at(-1)
    if (!entry) return false
    groupRef.current += 1
    pendingDataRef.current.clear()
    setPastSnapshots(history => history.slice(0, -1))
    const inverse: Entry = entry.kind === 'snapshot' ? { kind: 'snapshot', snapshot: snapshot() } : entry
    setFutureSnapshots(history => [...history, inverse])
    restore(entry, 'before')
    return true
  }
  const redo = (snapshot: () => TSnapshot, restore: (entry: Entry, direction: 'before' | 'after') => void) => {
    const entry = futureSnapshots.at(-1)
    if (!entry) return false
    groupRef.current += 1
    pendingDataRef.current.clear()
    setFutureSnapshots(history => history.slice(0, -1))
    const inverse: Entry = entry.kind === 'snapshot' ? { kind: 'snapshot', snapshot: snapshot() } : entry
    setPastSnapshots(history => [...history, inverse])
    restore(entry, 'after')
    return true
  }

  return {
    pastSnapshots, futureSnapshots, pushHistoryEntry, recordNodeChange, recordTitle,
    clearPendingText, syncTitle, beginNodeEdit, endNodeEdit, beginTitleEdit, endTitleEdit,
    beginComposition, endComposition, resetHistory, undo, redo,
  }
}
