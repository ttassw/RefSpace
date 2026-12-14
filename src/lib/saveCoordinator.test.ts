import { describe, expect, it } from 'vitest'
import {
  createSaveCoordinator,
  type PendingSave,
  type SaveCoordinatorEvent,
  type SaveMode,
  type SaveResult,
} from './saveCoordinator'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })

  return { promise, resolve, reject }
}

function success(revision: number, mode: SaveMode): SaveResult {
  return {
    status: 'success',
    savedRevision: revision,
    mode,
    durationMs: 1,
  }
}

function failed(mode: SaveMode, stage = 'write-active-board'): SaveResult {
  return {
    status: 'failed',
    mode,
    durationMs: 1,
    errors: [{ stage, message: `${stage} failed` }],
  }
}

function partial(revision: number, mode: SaveMode): SaveResult {
  return {
    status: 'partial',
    savedRevision: revision,
    mode,
    durationMs: 1,
    errors: [{ stage: 'write-assets', message: 'asset index failed' }],
  }
}

function request(options: {
  projectId?: string
  sessionId?: string
  boardId?: string
  revision: number
  snapshotId?: string
  mode?: SaveMode
  run: () => Promise<SaveResult>
  isCurrent?: (request: PendingSave) => boolean
  resolveConflict?: boolean
}) {
  return {
    projectId: options.projectId ?? 'project-a',
    sessionId: options.sessionId ?? 'session-1',
    boardId: options.boardId ?? 'board-a',
    revision: options.revision,
    snapshotId: options.snapshotId ?? `snapshot-${options.revision}`,
    mode: options.mode ?? 'auto',
    run: options.run,
    isCurrent: options.isCurrent,
    resolveConflict: options.resolveConflict,
  }
}

describe('save coordinator', () => {
  it.each(['running', 'pending'])('keeps Save As separate from an identical %s ordinary save', async phase => {
    const coordinator = createSaveCoordinator()
    const gate = deferred<SaveResult>()
    const writes: string[] = []
    const first = coordinator.request(request({ revision: phase === 'running' ? 2 : 1, mode: 'manual', run: async () => {
      writes.push('source'); return gate.promise
    } }))
    const ordinary = phase === 'pending' ? coordinator.request(request({ revision: 2, mode: 'manual', run: async () => {
      writes.push('ordinary'); return success(2, 'manual')
    } })) : first
    const copy = coordinator.request({ ...request({ revision: 2, mode: 'manual', run: async () => {
      writes.push('copy'); return success(2, 'manual')
    } }), operationKey: 'save-as:copy' })
    gate.resolve(success(phase === 'running' ? 2 : 1, 'manual'))
    await Promise.all([first, ordinary, copy])
    expect(writes).toEqual(phase === 'running' ? ['source', 'copy'] : ['source', 'ordinary', 'copy'])
  })

  it('does not merge pending saves from different projects', async () => {
    const coordinator = createSaveCoordinator()
    const first = deferred<SaveResult>()
    const writes: string[] = []
    const save = (projectId: string, revision: number, run: () => Promise<SaveResult>) =>
      coordinator.request(request({ projectId, revision, run }))

    const running = save('project-a', 1, async () => {
      writes.push('a1')
      return first.promise
    })
    const pendingA = save('project-a', 2, async () => {
      writes.push('a2')
      return success(2, 'auto')
    })
    const pendingB = save('project-b', 1, async () => {
      writes.push('b1')
      return success(1, 'auto')
    })

    first.resolve(success(1, 'auto'))
    await running
    await expect(pendingA).resolves.toMatchObject({ savedRevision: 2 })
    await expect(pendingB).resolves.toMatchObject({ savedRevision: 1 })
    expect(writes).toEqual(['a1', 'a2', 'b1'])
  })

  it('does not merge pending saves from separate sessions of the same project', async () => {
    const coordinator = createSaveCoordinator()
    const first = deferred<SaveResult>()
    const writes: string[] = []
    const running = coordinator.request(request({
      sessionId: 'generation-1', revision: 1, snapshotId: 'generation-1:revision-1',
      run: async () => { writes.push('old-1'); return first.promise },
    }))
    const oldPending = coordinator.request(request({
      sessionId: 'generation-1', revision: 2, snapshotId: 'generation-1:revision-2',
      run: async () => { writes.push('old-2'); return success(2, 'auto') },
    }))
    const newPending = coordinator.request(request({
      sessionId: 'generation-2', revision: 1, snapshotId: 'generation-2:revision-1',
      run: async () => { writes.push('new-1'); return success(1, 'auto') },
    }))

    first.resolve(success(1, 'auto'))
    await running
    await expect(oldPending).resolves.toMatchObject({ savedRevision: 2 })
    await expect(newPending).resolves.toMatchObject({ savedRevision: 1 })
    expect(writes).toEqual(['old-1', 'old-2', 'new-1'])
  })

  it('does not reuse a conflict result in another project or session', async () => {
    const coordinator = createSaveCoordinator()
    const conflict = await coordinator.request(request({
      projectId: 'project-a', sessionId: 'old', revision: 1,
      run: async () => ({
        status: 'failed', mode: 'auto', durationMs: 1,
        errors: [{ stage: 'revision-conflict', code: 'revision-conflict', message: 'disk changed' }],
      }),
    }))
    expect(conflict.status).toBe('failed')

    const otherProject = await coordinator.request(request({
      projectId: 'project-b', sessionId: 'old', revision: 1,
      run: async () => success(1, 'auto'),
    }))
    const newSession = await coordinator.request(request({
      projectId: 'project-a', sessionId: 'new', revision: 2,
      run: async () => success(2, 'auto'),
    }))

    expect(otherProject).toMatchObject({ status: 'success', savedRevision: 1 })
    expect(newSession).toMatchObject({ status: 'success', savedRevision: 2 })
    expect(coordinator.getState({ projectId: 'project-b', sessionId: 'old' })).toEqual({ status: 'idle' })
  })

  it('does not join a running save from a different session even with the same snapshot id', async () => {
    const coordinator = createSaveCoordinator()
    const first = deferred<SaveResult>()
    const writes: string[] = []
    const running = coordinator.request(request({
      sessionId: 'old', revision: 1, snapshotId: 'same-snapshot', mode: 'manual',
      run: async () => { writes.push('old'); return first.promise },
    }))
    const next = coordinator.request(request({
      sessionId: 'new', revision: 1, snapshotId: 'same-snapshot', mode: 'manual',
      run: async () => { writes.push('new'); return success(1, 'manual') },
    }))

    first.resolve(success(1, 'manual'))
    await running
    await next
    expect(writes).toEqual(['old', 'new'])
  })

  it('keeps dirty work pending when revision changes during a save', async () => {
    const coordinator = createSaveCoordinator()
    const first = deferred<SaveResult>()
    const writes: number[] = []

    const revisionOne = coordinator.request(request({
      revision: 1,
      run: async () => {
        writes.push(1)
        return first.promise
      },
    }))
    const revisionTwo = coordinator.request(request({
      revision: 2,
      run: async () => {
        writes.push(2)
        return success(2, 'auto')
      },
    }))

    expect(coordinator.getState()).toMatchObject({
      status: 'saving',
      revision: 1,
      pending: { revision: 2 },
    })

    first.resolve(success(1, 'auto'))

    await expect(revisionOne).resolves.toMatchObject({ status: 'success', savedRevision: 1 })
    await expect(revisionTwo).resolves.toMatchObject({ status: 'success', savedRevision: 2 })
    expect(writes).toEqual([1, 2])
  })

  it('coalesces auto requests to the latest pending revision', async () => {
    const coordinator = createSaveCoordinator()
    const first = deferred<SaveResult>()
    const writes: number[] = []

    const firstPromise = coordinator.request(request({
      revision: 1,
      run: async () => {
        writes.push(1)
        return first.promise
      },
    }))
    const pendingPromises = [2, 3, 4].map((revision) =>
      coordinator.request(request({
        revision,
        run: async () => {
          writes.push(revision)
          return success(revision, 'auto')
        },
      })),
    )

    expect(coordinator.getState()).toMatchObject({
      status: 'saving',
      pending: { revision: 4 },
    })

    first.resolve(success(1, 'auto'))
    await firstPromise
    await Promise.all(pendingPromises)

    expect(writes).toEqual([1, 4])
  })

  it('promotes pending manual saves above auto saves', async () => {
    const coordinator = createSaveCoordinator()
    const first = deferred<SaveResult>()
    const writes: SaveMode[] = []

    const autoPromise = coordinator.request(request({
      revision: 1,
      mode: 'auto',
      run: async () => {
        writes.push('auto')
        return first.promise
      },
    }))
    const manualPromise = coordinator.request(request({
      revision: 1,
      mode: 'manual',
      run: async () => {
        writes.push('manual')
        return success(1, 'manual')
      },
    }))

    expect(coordinator.getState()).toMatchObject({
      status: 'saving',
      pending: { revision: 1, mode: 'manual' },
    })

    first.resolve(success(1, 'auto'))

    await expect(autoPromise).resolves.toMatchObject({ mode: 'auto' })
    await expect(manualPromise).resolves.toMatchObject({ mode: 'manual' })
    expect(writes).toEqual(['auto', 'manual'])
  })

  it('recovers after board, manifest, permission, and partial asset failures', async () => {
    const coordinator = createSaveCoordinator()

    await expect(coordinator.request(request({
      revision: 1,
      mode: 'manual',
      run: async () => failed('manual', 'write-active-board'),
    }))).resolves.toMatchObject({ status: 'failed' })
    expect(coordinator.getState()).toMatchObject({ status: 'failed' })

    await expect(coordinator.request(request({
      revision: 2,
      mode: 'manual',
      run: async () => failed('manual', 'write-manifest'),
    }))).resolves.toMatchObject({ status: 'failed' })

    await expect(coordinator.request(request({
      revision: 3,
      mode: 'manual',
      run: async () => failed('manual', 'permission-denied'),
    }))).resolves.toMatchObject({ status: 'failed' })

    await expect(coordinator.request(request({
      revision: 4,
      mode: 'manual',
      run: async () => partial(4, 'manual'),
    }))).resolves.toMatchObject({ status: 'partial' })

    await expect(coordinator.request(request({
      revision: 5,
      mode: 'manual',
      run: async () => success(5, 'manual'),
    }))).resolves.toMatchObject({ status: 'success' })
    expect(coordinator.getState()).toEqual({ status: 'idle' })
  })

  it('logs ignored results after a project switch', async () => {
    const events: SaveCoordinatorEvent[] = []
    let currentProjectId = 'project-b'
    const coordinator = createSaveCoordinator((event) => events.push(event))

    await coordinator.request(request({
      projectId: 'project-a',
      revision: 1,
      run: async () => success(1, 'manual'),
      isCurrent: (pending) => pending.projectId === currentProjectId,
    }))

    currentProjectId = 'project-b'
    expect(events).toContain('save-result-ignored')
  })

  it('deduplicates rapid Ctrl+S for the same manual revision', async () => {
    const coordinator = createSaveCoordinator()
    const first = deferred<SaveResult>()
    let writes = 0

    const promises = Array.from({ length: 10 }, () =>
      coordinator.request(request({
        revision: 1,
        mode: 'manual',
        snapshotId: 'snapshot-1',
        run: async () => {
          writes += 1
          return first.promise
        },
      })),
    )

    first.resolve(success(1, 'manual'))

    await Promise.all(promises)
    expect(writes).toBe(1)
  })

  it('pauses queued autosaves after the first revision conflict', async () => {
    const coordinator = createSaveCoordinator()
    const first = deferred<SaveResult>()
    const writes: number[] = []
    const firstSave = coordinator.request(request({
      revision: 1,
      run: async () => {
        writes.push(1)
        return first.promise
      },
    }))
    const queuedSave = coordinator.request(request({
      revision: 2,
      run: async () => {
        writes.push(2)
        return success(2, 'auto')
      },
    }))

    first.resolve({
      status: 'failed',
      mode: 'auto',
      durationMs: 1,
      errors: [{ code: 'revision-conflict', stage: 'revision-conflict', message: 'disk changed' }],
    })

    await expect(firstSave).resolves.toMatchObject({ status: 'failed' })
    await expect(queuedSave).resolves.toMatchObject({ status: 'failed' })
    expect(writes).toEqual([1])
    expect(coordinator.getState()).toMatchObject({
      status: 'conflict',
      errors: [{ code: 'revision-conflict' }],
    })

    await Promise.all([3, 4, 5].map((revision) => coordinator.request(request({
      revision,
      run: async () => {
        writes.push(revision)
        return success(revision, 'auto')
      },
    }))))
    expect(writes).toEqual([1])
    expect(coordinator.getState()).toMatchObject({ status: 'conflict' })

    await coordinator.request(request({
      revision: 6,
      mode: 'manual',
      run: async () => {
        writes.push(6)
        return success(6, 'manual')
      },
    }))
    expect(writes).toEqual([1])
    expect(coordinator.getState()).toMatchObject({ status: 'conflict' })

    await expect(coordinator.request(request({
      revision: 7,
      mode: 'manual',
      resolveConflict: true,
      run: async () => failed('manual', 'resolve-project-directory'),
    }))).resolves.toMatchObject({ status: 'failed' })
    expect(coordinator.getState()).toMatchObject({ status: 'conflict' })

    await expect(coordinator.request(request({
      revision: 8,
      mode: 'manual',
      resolveConflict: true,
      run: async () => {
        writes.push(8)
        return success(8, 'manual')
      },
    }))).resolves.toMatchObject({ status: 'success', savedRevision: 8 })
    expect(writes).toEqual([1, 8])
    expect(coordinator.getState()).toEqual({ status: 'idle' })
  })

  it('allows autosave again after an explicit disk reload clears the conflict', async () => {
    const coordinator = createSaveCoordinator()
    let writes = 0

    await coordinator.request(request({
      revision: 1,
      run: async () => ({
        status: 'failed',
        mode: 'auto',
        durationMs: 1,
        errors: [{ code: 'revision-conflict', stage: 'revision-conflict', message: 'disk changed' }],
      }),
    }))
    expect(coordinator.getState()).toMatchObject({ status: 'conflict' })

    coordinator.clearConflict()
    await coordinator.request(request({
      revision: 2,
      run: async () => {
        writes += 1
        return success(2, 'auto')
      },
    }))

    expect(writes).toBe(1)
    expect(coordinator.getState()).toEqual({ status: 'idle' })
  })
})
