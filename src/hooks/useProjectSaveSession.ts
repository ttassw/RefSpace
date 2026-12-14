import { useCallback, useRef, useState, type RefObject } from 'react'
import { projectSaveCoordinator, projectSaveSession } from '../lib/projectSaveSession'
import type { DocumentRevisionReason } from '../lib/documentRevision'

// Local dirty/interaction state belongs to this editor; queue and generation belong to the project.
export function useProjectSaveSession(projectIdRef: RefObject<string>) {
  const autosaveTimerRef = useRef<number | null>(null)
  const autosaveStartedAtRef = useRef<number | null>(null)
  const autosavePendingInteractionRef = useRef(false)
  const autosaveRunningRef = useRef(false)
  const autosaveConflictRef = useRef(false)
  const hasUnsavedChangesRef = useRef(false)
  const documentContentDirtyRef = useRef(false)
  const projectStructureDirtyRef = useRef(false)
  const documentRevisionRef = useRef(0)
  const lastPersistedRevisionRef = useRef(0)
  const lastRecoveryRevisionRef = useRef(0)
  const saveInFlightRevisionRef = useRef<number | null>(null)
  const saveCoordinatorRef = useRef(projectSaveCoordinator)
  const [documentDirtyVersion, setDocumentDirtyVersion] = useState(0)
  const [documentContentVersion, setDocumentContentVersion] = useState(0)
  const clearAutosaveTimer = useCallback(() => {
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current)
      autosaveTimerRef.current = null
    }
  }, [])

  const markDocumentChanged = useCallback((reason: DocumentRevisionReason) => {
    documentRevisionRef.current += 1
    projectSaveSession.revision += 1
    documentContentDirtyRef.current = true
    hasUnsavedChangesRef.current = true
    if (import.meta.env.DEV) {
      console.info('[flow-whiteboard] document-revision', {
        projectId: projectIdRef.current.length <= 12 ? projectIdRef.current : `${projectIdRef.current.slice(0, 6)}...${projectIdRef.current.slice(-4)}`,
        revision: documentRevisionRef.current,
        reason,
      })
    }
    setDocumentContentVersion(version => version + 1)
    setDocumentDirtyVersion((version) => version + 1)
  }, [projectIdRef])
  const markViewportChanged = useCallback(() => {
    documentRevisionRef.current += 1
    projectSaveSession.revision += 1
    hasUnsavedChangesRef.current = true
    if (import.meta.env.DEV) {
      console.info('[flow-whiteboard] document-revision', {
        projectId: projectIdRef.current.length <= 12 ? projectIdRef.current : `${projectIdRef.current.slice(0, 6)}...${projectIdRef.current.slice(-4)}`,
        revision: documentRevisionRef.current,
        reason: 'viewport-final',
      })
    }
    setDocumentDirtyVersion((version) => version + 1)
  }, [projectIdRef])
  const markDocumentDirty = useCallback(() => {
    markDocumentChanged('document-change')
  }, [markDocumentChanged])
  const markProjectStructureDirty = useCallback(() => {
    markDocumentChanged('project-structure')
    projectStructureDirtyRef.current = true
  }, [markDocumentChanged])
  const keepDocumentDirty = useCallback(() => {
    hasUnsavedChangesRef.current = true
    setDocumentDirtyVersion((version) => version + 1)
  }, [])
  const resetDocumentRevisionState = useCallback((revision = 0, nextProjectId?: string) => {
    projectSaveSession.generation += 1
    if (nextProjectId) {
      projectSaveSession.projectId = nextProjectId
    }
    projectSaveSession.revision = revision
    projectSaveSession.persistedRevision = revision
    documentRevisionRef.current = revision
    lastPersistedRevisionRef.current = revision
    lastRecoveryRevisionRef.current = revision
    saveInFlightRevisionRef.current = null
    autosaveConflictRef.current = false
    saveCoordinatorRef.current.clearConflict()
    hasUnsavedChangesRef.current = false
    documentContentDirtyRef.current = false
    projectStructureDirtyRef.current = false
    setDocumentDirtyVersion((version) => version + 1)
  }, [])
  return {
    autosaveTimerRef, autosaveStartedAtRef, autosavePendingInteractionRef, autosaveRunningRef, autosaveConflictRef, hasUnsavedChangesRef, documentContentDirtyRef, projectStructureDirtyRef, documentRevisionRef, lastPersistedRevisionRef, lastRecoveryRevisionRef, saveInFlightRevisionRef,
    saveCoordinatorRef, documentDirtyVersion, documentContentVersion, clearAutosaveTimer,
    markDocumentChanged, markViewportChanged, markDocumentDirty, markProjectStructureDirty, keepDocumentDirty, resetDocumentRevisionState,
  }
}
