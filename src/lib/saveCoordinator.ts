export type SaveMode = 'auto' | 'manual' | 'structure'

export type SaveError = {
  code?: string
  stage: string
  message: string
  path?: string
  cause?: unknown
}

export type SaveResult =
  | {
      status: 'success'
      savedRevision: number
      mode: SaveMode
      durationMs: number
    }
  | {
      status: 'partial'
      savedRevision?: number
      mode: SaveMode
      durationMs: number
      errors: SaveError[]
    }
  | {
      status: 'failed'
      mode: SaveMode
      durationMs: number
      errors: SaveError[]
    }

export type PendingSave = {
  projectId: string
  sessionId: string
  boardId: string
  revision: number
  snapshotId: string
  // Different save destinations/full-copy operations must never join or merge.
  operationKey?: string
  mode: SaveMode
}

export type SaveCoordinatorState =
  | { status: 'idle' }
  | {
      status: 'saving'
      revision: number
      mode: SaveMode
      pending?: PendingSave
    }
  | {
      status: 'failed'
      errors: SaveError[]
    }
  | {
      status: 'conflict'
      errors: SaveError[]
    }

export type SaveCoordinatorEvent =
  | 'save-requested'
  | 'save-started'
  | 'save-pending-updated'
  | 'save-completed'
  | 'save-partial'
  | 'save-failed'
  | 'save-result-ignored'

export type SaveCoordinatorLogDetails = {
  projectId: string
  revision: number
  mode: SaveMode
  durationMs?: number
  pendingRevision?: number
  failedStage?: string
  failedCode?: string
  failedMessage?: string
}

export type SaveCoordinatorLogger = (
  event: SaveCoordinatorEvent,
  details: SaveCoordinatorLogDetails,
) => void

type MinimalSaveResult = {
  status: 'success' | 'partial' | 'failed'
  mode: SaveMode
  durationMs?: number
  errors?: SaveError[]
}

export type SaveRequest<TSaveResult extends MinimalSaveResult = SaveResult> = PendingSave & {
  run: (request: PendingSave) => Promise<TSaveResult>
  isCurrent?: (request: PendingSave) => boolean
  resolveConflict?: boolean
}

type QueuedSave<TSaveResult extends MinimalSaveResult> = SaveRequest<TSaveResult> & {
  waiters: Array<{
    resolve: (result: TSaveResult) => void
    reject: (error: unknown) => void
  }>
}

function getModePriority(mode: SaveMode) {
  if (mode === 'manual') {
    return 3
  }

  if (mode === 'structure') {
    return 2
  }

  return 1
}

function choosePendingMode(left: SaveMode, right: SaveMode): SaveMode {
  return getModePriority(right) > getModePriority(left) ? right : left
}

function summarizePending(save: PendingSave): PendingSave {
  return {
    projectId: save.projectId,
    sessionId: save.sessionId,
    boardId: save.boardId,
    revision: save.revision,
    snapshotId: save.snapshotId,
    operationKey: save.operationKey,
    mode: save.mode,
  }
}

export class SaveCoordinator<TSaveResult extends MinimalSaveResult = SaveResult> {
  private running: QueuedSave<TSaveResult> | null = null
  private pending: QueuedSave<TSaveResult>[] = []
  private failedErrors = new Map<string, SaveError[]>()
  private conflicts = new Map<string, { errors: SaveError[]; result: TSaveResult }>()
  private latestScope: string | null = null
  private readonly logger?: SaveCoordinatorLogger

  constructor(logger?: SaveCoordinatorLogger) {
    this.logger = logger
  }

  getState(scope?: Pick<PendingSave, 'projectId' | 'sessionId'>): SaveCoordinatorState {
    const scopeKey = scope ? this.scopeKey(scope) : this.latestScope
    if (this.running && (!scopeKey || this.scopeKey(this.running) === scopeKey)) {
      return {
        status: 'saving',
        revision: this.running.revision,
        mode: this.running.mode,
        pending: (() => {
          const pending = this.pending.find((save) => !scopeKey || this.scopeKey(save) === scopeKey)
          return pending ? summarizePending(pending) : undefined
        })(),
      }
    }

    const failedErrors = scopeKey ? this.failedErrors.get(scopeKey) : undefined
    if (failedErrors) {
      return {
        status: 'failed',
        errors: failedErrors,
      }
    }

    const conflict = scopeKey ? this.conflicts.get(scopeKey) : undefined
    if (conflict) {
      return {
        status: 'conflict',
        errors: conflict.errors,
      }
    }

    return { status: 'idle' }
  }

  request(request: SaveRequest<TSaveResult>): Promise<TSaveResult> {
    this.log('save-requested', request)

    const scopeKey = this.scopeKey(request)
    this.latestScope = scopeKey
    const conflict = this.conflicts.get(scopeKey)

    if (conflict && !request.resolveConflict) {
      this.log('save-result-ignored', request, {
        failedStage: conflict.errors[0]?.stage,
        failedCode: conflict.errors[0]?.code,
        failedMessage: conflict.errors[0]?.message,
      })
      return Promise.resolve(conflict.result)
    }

    this.failedErrors.delete(scopeKey)

    const queued = this.createQueuedSave(request)

    if (this.running) {
      if (this.shouldJoinRunning(this.running, queued)) {
        this.running.waiters.push(...queued.waiters)
        return queued.promise
      }

      const matchingIndex = this.pending.findIndex((pending) => this.canMerge(pending, queued))
      const pending = matchingIndex < 0 ? queued : this.mergePending(this.pending[matchingIndex], queued)
      if (matchingIndex < 0) this.pending.push(pending)
      else this.pending[matchingIndex] = pending
      this.log('save-pending-updated', pending, {
        pendingRevision: pending.revision,
      })
      return queued.promise
    }

    this.running = queued
    void this.drain()
    return queued.promise
  }

  reset() {
    this.running = null
    this.pending = []
    this.failedErrors.clear()
    this.conflicts.clear()
    this.latestScope = null
  }

  clearConflict(scope?: Pick<PendingSave, 'projectId' | 'sessionId'>) {
    if (scope) this.conflicts.delete(this.scopeKey(scope))
    else this.conflicts.clear()
  }

  private createQueuedSave(request: SaveRequest<TSaveResult>): QueuedSave<TSaveResult> & { promise: Promise<TSaveResult> } {
    let resolveQueued: (result: TSaveResult) => void = () => {}
    let rejectQueued: (error: unknown) => void = () => {}
    const promise = new Promise<TSaveResult>((resolve, reject) => {
      resolveQueued = resolve
      rejectQueued = reject
    })

    return {
      ...request,
      waiters: [{ resolve: resolveQueued, reject: rejectQueued }],
      promise,
    }
  }

  private shouldJoinRunning(current: QueuedSave<TSaveResult>, next: QueuedSave<TSaveResult>) {
    return current.projectId === next.projectId &&
      current.sessionId === next.sessionId &&
      current.boardId === next.boardId &&
      current.snapshotId === next.snapshotId &&
      current.operationKey === next.operationKey &&
      current.revision === next.revision &&
      current.mode === next.mode
  }

  private scopeKey(save: Pick<PendingSave, 'projectId' | 'sessionId'>) {
    return JSON.stringify([save.projectId, save.sessionId])
  }

  private canMerge(current: QueuedSave<TSaveResult>, next: QueuedSave<TSaveResult>) {
    return this.scopeKey(current) === this.scopeKey(next) && current.boardId === next.boardId && current.operationKey === next.operationKey
  }

  private mergePending(
    current: QueuedSave<TSaveResult> | null,
    next: QueuedSave<TSaveResult>,
  ): QueuedSave<TSaveResult> {
    if (!current) {
      return next
    }

    const useNextSnapshot = next.revision >= current.revision
    const mode = choosePendingMode(current.mode, next.mode)

    return {
      ...(useNextSnapshot ? next : current),
      mode,
      waiters: [...current.waiters, ...next.waiters],
    }
  }

  private async drain() {
    while (this.running) {
      const current = this.running
      const startedAt = Date.now()
      this.log('save-started', current)

      try {
        const result = await current.run(summarizePending(current))
        const durationMs = result.durationMs || Date.now() - startedAt
        const resultWithDuration = { ...result, durationMs } as TSaveResult

        if (current.isCurrent && !current.isCurrent(summarizePending(current))) {
          this.log('save-result-ignored', current, { durationMs })
        } else if (resultWithDuration.status === 'success') {
          if (current.resolveConflict) this.conflicts.delete(this.scopeKey(current))
          this.log('save-completed', current, { durationMs })
        } else if (resultWithDuration.status === 'partial') {
          if (!(current.resolveConflict && this.conflicts.has(this.scopeKey(current)))) {
            this.failedErrors.set(this.scopeKey(current), resultWithDuration.errors ?? [])
          }
          this.log('save-partial', current, {
            durationMs,
            failedStage: resultWithDuration.errors?.[0]?.stage,
            failedCode: resultWithDuration.errors?.[0]?.code,
            failedMessage: resultWithDuration.errors?.[0]?.message,
          })
        } else {
          const errors = resultWithDuration.errors ?? []
          const conflict = errors.some((error) => error.stage === 'revision-conflict' || error.code === 'revision-conflict')
          const scopeKey = this.scopeKey(current)
          const preserveExistingConflict = current.resolveConflict && this.conflicts.has(scopeKey) && !conflict
          if (conflict || preserveExistingConflict) this.failedErrors.delete(scopeKey)
          else this.failedErrors.set(scopeKey, errors)
          if (conflict) this.conflicts.set(scopeKey, { errors, result: resultWithDuration })
          this.log('save-failed', current, {
            durationMs,
            failedStage: errors[0]?.stage,
            failedCode: errors[0]?.code,
            failedMessage: errors[0]?.message,
          })

          if (conflict) {
            const blockedPending = this.pending.filter((pending) => this.scopeKey(pending) === this.scopeKey(current))
            this.pending = this.pending.filter((pending) => this.scopeKey(pending) !== this.scopeKey(current))
            blockedPending.forEach((pending) => pending.waiters.forEach((waiter) => waiter.resolve(resultWithDuration)))
          }
        }

        current.waiters.forEach((waiter) => waiter.resolve(resultWithDuration))
      } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
          ? (error as { code: string }).code
          : 'save-project'
        const saveError: SaveError = {
          code,
          stage: 'save-project',
          message: error instanceof Error ? error.message : 'Save failed',
          cause: error,
        }
        if (!(current.resolveConflict && this.conflicts.has(this.scopeKey(current)))) {
          this.failedErrors.set(this.scopeKey(current), [saveError])
        }
        this.log('save-failed', current, {
          durationMs: Date.now() - startedAt,
          failedStage: saveError.stage,
          failedCode: saveError.code,
          failedMessage: saveError.message,
        })
        current.waiters.forEach((waiter) => waiter.reject(error))
      }

      this.running = this.pending.shift() ?? null
    }
  }

  private log(
    event: SaveCoordinatorEvent,
    save: PendingSave,
    details?: Partial<SaveCoordinatorLogDetails>,
  ) {
    this.logger?.(event, {
      projectId: save.projectId,
      revision: save.revision,
      mode: save.mode,
      pendingRevision: details?.pendingRevision,
      durationMs: details?.durationMs,
      failedStage: details?.failedStage,
      failedCode: details?.failedCode,
      failedMessage: details?.failedMessage,
    })
  }
}

export function createSaveCoordinator<TSaveResult extends MinimalSaveResult = SaveResult>(
  logger?: SaveCoordinatorLogger,
) {
  return new SaveCoordinator<TSaveResult>(logger)
}
