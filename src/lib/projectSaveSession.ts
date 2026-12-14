import { createSaveCoordinator, type SaveMode } from './saveCoordinator'
import type { SaveError } from './projectPersistenceService'

export const projectSaveSession = {
  generation: 0,
  projectId: '',
  revision: 0,
  persistedRevision: 0,
}

export function currentSaveSessionId() {
  return String(projectSaveSession.generation)
}

export function isCurrentSaveSession(projectId: string, sessionId: string) {
  return projectSaveSession.projectId === projectId && currentSaveSessionId() === sessionId
}

export type LinkedProjectSaveError = Omit<SaveError, 'stage'> & {
  stage: string
}

export type LinkedProjectSaveResult = {
  status: 'success' | 'partial' | 'failed'
  ok: boolean
  mode: 'manual' | 'auto'
  saveRevision: number
  errors: LinkedProjectSaveError[]
  stale?: boolean
}

function abbreviateProjectId(projectId: string) {
  return projectId.length <= 12 ? projectId : `${projectId.slice(0, 6)}...${projectId.slice(-4)}`
}

function logSaveCoordinatorEvent(
  event: string,
  details: { projectId: string; revision: number; mode: SaveMode; durationMs?: number; pendingRevision?: number; failedStage?: string; failedCode?: string; failedMessage?: string },
) {
  if (!import.meta.env.DEV) {
    return
  }

  console.info('[flow-whiteboard] save-coordinator', {
    event,
    projectId: abbreviateProjectId(details.projectId),
    revision: details.revision,
    mode: details.mode,
    durationMs: details.durationMs,
    pendingRevision: details.pendingRevision,
    failedStage: details.failedStage,
    failedCode: details.failedCode,
    failedMessage: details.failedMessage,
  })
}

export const projectSaveCoordinator = createSaveCoordinator<LinkedProjectSaveResult>(logSaveCoordinatorEvent)
