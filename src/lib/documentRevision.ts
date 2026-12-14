export type DocumentRevisionReason =
  | 'node-add'
  | 'node-delete'
  | 'node-drag-end'
  | 'node-resize-end'
  | 'node-data'
  | 'edge-add'
  | 'edge-delete'
  | 'edge-change'
  | 'board-title'
  | 'canvas-color'
  | 'board-structure'
  | 'asset-reference'
  | 'viewport-final'
  | 'project-structure'
  | 'document-change'

export type NonRevisionReason =
  | 'hover'
  | 'selection'
  | 'mouse-move'
  | 'drag-frame'
  | 'box-selection'
  | 'panel-toggle'
  | 'toast'
  | 'saving-state'
  | 'bridge-status'
  | 'temporary-preview'
  | 'render'

export type DocumentRevisionSnapshot = {
  currentRevision: number
  lastPersistedRevision: number
  lastRecoveryRevision: number
  saveInFlightRevision: number | null
}

export function createPersistenceRevisionPlan(persistedRevision: number, saveAs = false) {
  const expectedPreviousRevision = saveAs ? 0 : persistedRevision

  return {
    expectedPreviousRevision,
    targetRevision: expectedPreviousRevision + 1,
  }
}

export type DocumentRevisionTracker = {
  readonly currentRevision: number
  readonly lastPersistedRevision: number
  readonly lastRecoveryRevision: number
  readonly saveInFlightRevision: number | null
  markDocumentChanged(reason: DocumentRevisionReason): number
  markNonDocumentChange(reason: NonRevisionReason): number
  beginSave(): number
  markPersisted(revision: number): boolean
  markRecoveryPersisted(revision: number): void
  isDirty(): boolean
  snapshot(): DocumentRevisionSnapshot
}

export function createDocumentRevisionTracker(initialRevision = 0): DocumentRevisionTracker {
  let currentRevision = initialRevision
  let lastPersistedRevision = initialRevision
  let lastRecoveryRevision = initialRevision
  let saveInFlightRevision: number | null = null

  return {
    get currentRevision() {
      return currentRevision
    },
    get lastPersistedRevision() {
      return lastPersistedRevision
    },
    get lastRecoveryRevision() {
      return lastRecoveryRevision
    },
    get saveInFlightRevision() {
      return saveInFlightRevision
    },
    markDocumentChanged() {
      currentRevision += 1
      return currentRevision
    },
    markNonDocumentChange() {
      return currentRevision
    },
    beginSave() {
      saveInFlightRevision = currentRevision
      return saveInFlightRevision
    },
    markPersisted(revision: number) {
      if (revision !== currentRevision) {
        saveInFlightRevision = null
        return false
      }

      lastPersistedRevision = revision
      saveInFlightRevision = null
      return true
    },
    markRecoveryPersisted(revision: number) {
      lastRecoveryRevision = Math.max(lastRecoveryRevision, revision)
    },
    isDirty() {
      return currentRevision !== lastPersistedRevision
    },
    snapshot() {
      return {
        currentRevision,
        lastPersistedRevision,
        lastRecoveryRevision,
        saveInFlightRevision,
      }
    },
  }
}
