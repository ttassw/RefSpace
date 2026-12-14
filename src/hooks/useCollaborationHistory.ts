import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { StoredFlowDocument } from '../lib/flowStorage'
import {
  collaborationHistoryStore, createCollaborationHistoryRecorder,
  type CollaborationHistoryEntry, type CollaborationHistoryStore,
} from '../lib/collaborationHistory'

type Recorder = ReturnType<typeof createCollaborationHistoryRecorder>
type HistoryView = { scope: string; entries: CollaborationHistoryEntry[]; loading: boolean; loadError: string | null }

export type UseCollaborationHistoryOptions = {
  projectId: string
  boardId: string
  sourceEpoch: number
  initialDocument: StoredFlowDocument
  readOnly?: boolean
  store?: CollaborationHistoryStore
}

export function useCollaborationHistory({
  projectId, boardId, sourceEpoch, initialDocument, readOnly = false, store = collaborationHistoryStore,
}: UseCollaborationHistoryOptions) {
  const initialDocumentRef = useRef(initialDocument)
  const readOnlyRef = useRef(readOnly)
  initialDocumentRef.current = initialDocument
  readOnlyRef.current = readOnly
  const currentRecorderRef = useRef<Recorder | null>(null)
  const loadVersionRef = useRef(0)
  const scope = JSON.stringify([projectId, boardId, sourceEpoch])
  const [view, setView] = useState<HistoryView>({ scope, entries: [], loading: true, loadError: null })

  const loadSession = useCallback(async (recorder: Recorder, targetScope: string, targetProject: string) => {
    if (currentRecorderRef.current !== recorder) return
    const version = ++loadVersionRef.current
    setView(current => ({ scope: targetScope, entries: current.scope === targetScope ? current.entries : [], loading: true, loadError: current.scope === targetScope ? current.loadError : null }))
    try {
      const entries = await store.listProject(targetProject)
      if (currentRecorderRef.current === recorder && version === loadVersionRef.current) {
        setView({ scope: targetScope, entries, loading: false, loadError: null })
      }
    } catch (error) {
      if (currentRecorderRef.current === recorder && version === loadVersionRef.current) {
        setView(current => ({ ...current, scope: targetScope, loading: false,
          loadError: `协作记录读取失败：${error instanceof Error ? error.message : '未知错误'}` }))
      }
    }
  }, [store])

  const recorder = useMemo(() => {
    const next = createCollaborationHistoryRecorder({
      projectId, boardId, initialDocument: initialDocumentRef.current, store,
      isReadOnly: () => readOnlyRef.current,
      onStored: () => { void loadSession(next, scope, projectId) },
      onError: error => {
        if (currentRecorderRef.current !== next) return
        ++loadVersionRef.current
        setView(current => ({ scope, entries: current.scope === scope ? current.entries : [], loading: false,
          loadError: `协作记录保存失败：${error instanceof Error ? error.message : '未知错误'}。当前编辑仍保留，可重试。` }))
      },
    })
    return next
  }, [boardId, loadSession, projectId, scope, store])
  currentRecorderRef.current = recorder

  useEffect(() => {
    currentRecorderRef.current = recorder
    void loadSession(recorder, scope, projectId)
    const flushTail = () => { void recorder.flush().catch(() => undefined) }
    const handleVisibility = () => { if (document.visibilityState === 'hidden') flushTail() }
    window.addEventListener('pagehide', flushTail)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.removeEventListener('pagehide', flushTail)
      document.removeEventListener('visibilitychange', handleVisibility)
      if (currentRecorderRef.current === recorder) currentRecorderRef.current = null
      void recorder.flush().catch(() => undefined)
    }
  }, [loadSession, projectId, recorder, scope])

  const recordDocument = useCallback((document: StoredFlowDocument, reason: string) => {
    if (currentRecorderRef.current === recorder) recorder.recordDocument(document, reason)
  }, [recorder])
  const beginAIChange = useCallback(() => currentRecorderRef.current === recorder ? recorder.beginAIChange() : () => undefined, [recorder])
  const flush = useCallback(async () => { await recorder.flush() }, [recorder])
  const createCheckpoint = useCallback(async (document: StoredFlowDocument, label?: string, actor: CollaborationHistoryEntry['actor'] = 'human') => {
    if (currentRecorderRef.current !== recorder) throw new Error('白板来源已切换，请重试创建恢复点')
    await recorder.createCheckpoint(document, label, actor)
  }, [recorder])
  const refresh = useCallback(async () => { await loadSession(recorder, scope, projectId) }, [loadSession, projectId, recorder, scope])
  return {
    recordDocument, beginAIChange, flush, createCheckpoint, refresh,
    entries: view.scope === scope ? view.entries : [],
    loading: view.scope === scope ? view.loading : true,
    loadError: view.scope === scope ? view.loadError : null,
  }
}
