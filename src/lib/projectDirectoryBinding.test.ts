import { describe, expect, it, vi } from 'vitest'
import type { OpenProjectResult } from './browserProjectDirectorySafety'
import type { StoredFlowDocument, StoredFlowSummary } from './flowStorage'
import {
  createEmptyProjectManifest,
  type WhiteboardProjectManifest,
} from './projectManifestStorage'
import type { LoadedProjectDirectory } from './projectDirectoryStorage'
import type { RecentProjectDirectoryHandleReadResult } from './localFileHandleStorage'
import {
  formatProjectDirectoryBindingMismatchMessage,
  getProjectDirectoryBindingPresentation,
  isDirectoryHandleEmpty,
  isUsableDirectoryHandle,
  pickProjectDirectory,
  registerProjectDirectoryBinding,
  requestProjectDirectoryWritePermission,
  reauthorizeProjectDirectoryBinding,
  restoreProjectDirectoryBinding,
  validateProjectDirectoryBinding,
  type ProjectDirectoryOpen,
} from './projectDirectoryBinding'

type TestDirectoryHandle = FileSystemDirectoryHandle & {
  queryPermission: ReturnType<typeof vi.fn<(descriptor: { mode: 'readwrite' }) => Promise<PermissionState>>>
  requestPermission: ReturnType<typeof vi.fn<(descriptor: { mode: 'readwrite' }) => Promise<PermissionState>>>
}

function createDirectoryHandle(options?: {
  queryPermission?: PermissionState
  requestPermission?: PermissionState
}) {
  return {
    kind: 'directory' as const,
    name: 'project-directory',
    getDirectoryHandle: vi.fn(),
    getFileHandle: vi.fn(),
    entries: vi.fn(() => (async function* emptyEntries() {})()),
    queryPermission: vi.fn(async () => options?.queryPermission ?? 'granted'),
    requestPermission: vi.fn(async () => options?.requestPermission ?? 'granted'),
  } as unknown as TestDirectoryHandle
}

function createDocument(id: string): StoredFlowDocument {
  return {
    schemaVersion: 1,
    revision: 0,
    id,
    title: `Board ${id}`,
    updatedAt: '2026-07-12T00:00:00.000Z',
    canvasColor: 'mist',
    nodes: [],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
  }
}

function createSummary(document: StoredFlowDocument, order: number): StoredFlowSummary {
  return {
    id: document.id,
    title: document.title,
    updatedAt: document.updatedAt,
    pinned: false,
    order,
    canvasColor: document.canvasColor,
    nodeCount: 0,
    edgeCount: 0,
    previewNodes: [],
  }
}

function createLoadedProject(options?: {
  projectId?: string
  manifestProjectId?: string
  flowIds?: string[]
  manifestFlowIds?: string[]
}): LoadedProjectDirectory {
  const projectId = options?.projectId ?? 'project-test'
  const manifestProjectId = options?.manifestProjectId ?? projectId
  const flowIds = options?.flowIds ?? ['character-design-map']
  const documents = flowIds.map(createDocument)
  const manifest = createEmptyProjectManifest({
    id: manifestProjectId,
    title: 'Project Test',
    createdAt: '2026-07-12T00:00:00.000Z',
    updatedAt: '2026-07-12T00:00:00.000Z',
  })
  const manifestFlowIds = options?.manifestFlowIds ?? flowIds
  manifest.boards = manifestFlowIds.map((id, index) => ({
    id,
    title: `Board ${id}`,
    updatedAt: '2026-07-12T00:00:00.000Z',
    pinned: false,
    order: index,
    canvasColor: 'mist',
    path: `boards/${id}.board.json`,
  }))
  manifest.lastBoardId = manifestFlowIds[0]
  manifest.lastBoardPath = manifest.boards[0]?.path

  return {
    manifest: manifest as WhiteboardProjectManifest,
    snapshot: {
      id: projectId,
      title: 'Project Test',
      updatedAt: '2026-07-12T00:00:00.000Z',
      lastFlowId: flowIds[0],
      folders: [],
      boards: documents.map((document, index) => ({
        document,
        summary: createSummary(document, index),
      })),
    },
    manifestHandle: {} as FileSystemFileHandle,
    imageAssets: [],
    videoAssets: [],
    boardPathMap: Object.fromEntries(flowIds.map((id) => [id, `boards/${id}.board.json`] as const)),
  }
}

function createOpenProjectDirectory(
  project = createLoadedProject(),
): ProjectDirectoryOpen & ReturnType<typeof vi.fn> {
  return vi.fn(async (): Promise<OpenProjectResult> => ({
    status: 'success',
    project,
  })) as ProjectDirectoryOpen & ReturnType<typeof vi.fn>
}

function storedHandle(handle: TestDirectoryHandle): RecentProjectDirectoryHandleReadResult {
  return { status: 'found', handle }
}

describe('validateProjectDirectoryBinding', () => {
  it('links only after the manifest, snapshot, project id, and current board match', async () => {
    const handle = createDirectoryHandle()
    const project = createLoadedProject()
    const openProjectDirectory = createOpenProjectDirectory(project)

    const result = await validateProjectDirectoryBinding({
      handle,
      expectedProjectId: 'project-test',
      expectedFlowId: 'character-design-map',
      openProjectDirectory,
    })

    expect(result).toMatchObject({ status: 'linked', handle, project })
    expect(openProjectDirectory).toHaveBeenCalledOnce()
    expect(openProjectDirectory).toHaveBeenCalledWith(handle, {
      expectedProjectId: 'project-test',
      expectedFlowId: 'character-design-map',
    })
  })

  it('fails closed when the selected directory belongs to another project', async () => {
    const handle = createDirectoryHandle()
    const openProjectDirectory = createOpenProjectDirectory(createLoadedProject({
      projectId: 'another-project',
    }))

    const result = await validateProjectDirectoryBinding({
      handle,
      expectedProjectId: 'project-test',
      expectedFlowId: 'character-design-map',
      openProjectDirectory,
    })

    expect(result).toMatchObject({
      status: 'project-id-mismatch',
      expectedProjectId: 'project-test',
      actualProjectId: 'another-project',
    })
    expect(result.message).toContain('当前旧项目未被覆盖')
    expect('project' in result).toBe(false)
  })

  it('fails closed when manifest and loaded snapshot project ids disagree', async () => {
    const result = await validateProjectDirectoryBinding({
      handle: createDirectoryHandle(),
      openProjectDirectory: createOpenProjectDirectory(createLoadedProject({
        projectId: 'snapshot-project',
        manifestProjectId: 'manifest-project',
      })),
    })

    expect(result.status).toBe('project-id-mismatch')
    expect(result.message).toContain('manifest 项目 ID“manifest-project”')
    expect(result.message).toContain('目录快照项目 ID“snapshot-project”')
  })

  it('requires the current board to exist in both the manifest and loaded snapshot', async () => {
    const snapshotMissing = await validateProjectDirectoryBinding({
      handle: createDirectoryHandle(),
      expectedProjectId: 'project-test',
      expectedFlowId: 'character-design-map',
      openProjectDirectory: createOpenProjectDirectory(createLoadedProject({ flowIds: ['other-flow'] })),
    })
    const manifestMissing = await validateProjectDirectoryBinding({
      handle: createDirectoryHandle(),
      expectedProjectId: 'project-test',
      expectedFlowId: 'character-design-map',
      openProjectDirectory: createOpenProjectDirectory(createLoadedProject({
        flowIds: ['character-design-map'],
        manifestFlowIds: ['other-flow'],
      })),
    })

    expect(snapshotMissing).toMatchObject({
      status: 'board-id-mismatch',
      expectedFlowId: 'character-design-map',
    })
    expect(manifestMissing.status).toBe('board-id-mismatch')
    expect(snapshotMissing.message).toContain('当前旧项目未被覆盖')
    expect('project' in snapshotMissing).toBe(false)
    expect('project' in manifestMissing).toBe(false)
  })

  it('fails closed for the default legacy project id instead of silently opening a formal directory', async () => {
    const result = await validateProjectDirectoryBinding({
      handle: createDirectoryHandle(),
      expectedProjectId: 'role-flow-project',
      expectedFlowId: 'character-design-map',
      openProjectDirectory: createOpenProjectDirectory(createLoadedProject({
        projectId: 'formal-project-id',
      })),
    })

    expect(result).toMatchObject({
      status: 'project-id-mismatch',
      expectedProjectId: 'role-flow-project',
      actualProjectId: 'formal-project-id',
    })
    expect(result.message).toContain('role-flow-project')
    expect(result.message).toContain('formal-project-id')
  })

  it('normalizes unsuccessful or throwing open helpers to invalid-project', async () => {
    const invalidResult = await validateProjectDirectoryBinding({
      handle: createDirectoryHandle(),
      openProjectDirectory: vi.fn(async () => ({ status: 'not-a-project' as const })),
    })
    const thrownResult = await validateProjectDirectoryBinding({
      handle: createDirectoryHandle(),
      openProjectDirectory: vi.fn(async () => {
        throw new Error('read failed')
      }),
    })

    expect(invalidResult).toMatchObject({ status: 'invalid-project' })
    expect(thrownResult).toMatchObject({ status: 'invalid-project', message: 'read failed' })
  })
})

describe('restoreProjectDirectoryBinding', () => {
  it.each(['storage', 'permission', 'directory'] as const)(
    'offers recovery instead of waiting forever when %s stops responding',
    async (stage) => {
      vi.useFakeTimers()
      try {
        const pending = new Promise<never>(() => {})
        const handle = createDirectoryHandle()
        if (stage === 'permission') handle.queryPermission.mockReturnValue(pending)
        const openProjectDirectory = stage === 'directory'
          ? vi.fn(() => pending)
          : createOpenProjectDirectory()
        const settled = vi.fn()
        void restoreProjectDirectoryBinding({
          projectId: 'project-test',
          readHandle: () => stage === 'storage' ? pending : Promise.resolve(storedHandle(handle)),
          openProjectDirectory,
        }).then(settled)

        await vi.advanceTimersByTimeAsync(15_000)
        expect(settled).toHaveBeenCalledOnce()
        const result = settled.mock.calls[0][0]
        expect(result.status).toBe('restore-timeout')
        expect(getProjectDirectoryBindingPresentation(result.status).action).toBe('relink')
        expect(handle.requestPermission).not.toHaveBeenCalled()
        if (stage !== 'directory') expect(openProjectDirectory).not.toHaveBeenCalled()
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it('does not read the directory when a permission response arrives after the timeout', async () => {
    vi.useFakeTimers()
    try {
      const handle = createDirectoryHandle()
      let resolvePermission!: (state: PermissionState) => void
      handle.queryPermission.mockReturnValue(new Promise((resolve) => { resolvePermission = resolve }))
      const openProjectDirectory = createOpenProjectDirectory()
      const settled = vi.fn()
      void restoreProjectDirectoryBinding({
        projectId: 'project-test',
        readHandle: async () => storedHandle(handle),
        openProjectDirectory,
      }).then(settled)
      await vi.advanceTimersByTimeAsync(15_000)
      expect(settled).toHaveBeenCalledOnce()
      resolvePermission('granted')
      await vi.advanceTimersByTimeAsync(1)
      expect(openProjectDirectory).not.toHaveBeenCalled()
      expect(settled).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('automatically links a granted per-project handle without requesting permission', async () => {
    const handle = createDirectoryHandle({ queryPermission: 'granted' })
    const openProjectDirectory = createOpenProjectDirectory()
    const readHandle = vi.fn(async () => storedHandle(handle))

    const result = await restoreProjectDirectoryBinding({
      projectId: 'project-test',
      flowId: 'character-design-map',
      readHandle,
      openProjectDirectory,
    })

    expect(readHandle).toHaveBeenCalledWith('project-test')
    expect(handle.queryPermission).toHaveBeenCalledOnce()
    expect(handle.queryPermission).toHaveBeenCalledWith({ mode: 'readwrite' })
    expect(handle.requestPermission).not.toHaveBeenCalled()
    expect(openProjectDirectory).toHaveBeenCalledOnce()
    expect(result.status).toBe('linked')
  })

  it('keeps the project directory linked when the current board has not been persisted yet', async () => {
    const handle = createDirectoryHandle({ queryPermission: 'granted' })
    const openProjectDirectory = createOpenProjectDirectory(createLoadedProject({
      flowIds: ['persisted-board'],
    }))

    const result = await restoreProjectDirectoryBinding({
      projectId: 'project-test',
      flowId: 'new-unsaved-board',
      readHandle: async () => storedHandle(handle),
      openProjectDirectory,
    })

    expect(result.status).toBe('linked')
    expect(openProjectDirectory).toHaveBeenCalledWith(handle, {
      expectedProjectId: 'project-test',
      expectedFlowId: undefined,
    })
  })

  it('fails closed for automatic restore when the shared default legacy id also matches', async () => {
    const handle = createDirectoryHandle({ queryPermission: 'granted' })
    const openProjectDirectory = createOpenProjectDirectory(createLoadedProject({
      projectId: 'role-flow-project',
    }))

    const result = await restoreProjectDirectoryBinding({
      projectId: 'role-flow-project',
      flowId: 'character-design-map',
      readHandle: async () => storedHandle(handle),
      openProjectDirectory,
    })

    expect(result).toMatchObject({
      status: 'project-id-mismatch',
      expectedProjectId: 'role-flow-project',
      actualProjectId: 'role-flow-project',
      handle,
    })
    expect(result.message).toContain('可能被多个旧项目共享')
    expect(openProjectDirectory).not.toHaveBeenCalled()
    expect(handle.requestPermission).not.toHaveBeenCalled()
  })

  it('keeps a prompt handle permission-required until an explicit user reauthorization', async () => {
    const handle = createDirectoryHandle({
      queryPermission: 'prompt',
      requestPermission: 'granted',
    })
    const openProjectDirectory = createOpenProjectDirectory()

    const restored = await restoreProjectDirectoryBinding({
      projectId: 'project-test',
      flowId: 'character-design-map',
      readHandle: async () => storedHandle(handle),
      openProjectDirectory,
    })

    expect(restored).toMatchObject({ status: 'permission-required', handle })
    expect(handle.requestPermission).not.toHaveBeenCalled()
    expect(openProjectDirectory).not.toHaveBeenCalled()

    const reauthorized = await reauthorizeProjectDirectoryBinding({
      handle,
      projectId: 'project-test',
      flowId: 'character-design-map',
      openProjectDirectory,
    })

    expect(handle.requestPermission).toHaveBeenCalledOnce()
    expect(handle.requestPermission).toHaveBeenCalledWith({ mode: 'readwrite' })
    expect(openProjectDirectory).toHaveBeenCalledOnce()
    expect(reauthorized.status).toBe('linked')
  })

  it('does not repeatedly request permission for a denied stored handle', async () => {
    const handle = createDirectoryHandle({ queryPermission: 'denied' })
    const openProjectDirectory = createOpenProjectDirectory()
    const options = {
      projectId: 'project-test',
      flowId: 'character-design-map',
      readHandle: async () => storedHandle(handle),
      openProjectDirectory,
    }

    const first = await restoreProjectDirectoryBinding(options)
    const second = await restoreProjectDirectoryBinding(options)

    expect(first.status).toBe('permission-denied')
    expect(second.status).toBe('permission-denied')
    expect(handle.queryPermission).toHaveBeenCalledTimes(2)
    expect(handle.requestPermission).not.toHaveBeenCalled()
    expect(openProjectDirectory).not.toHaveBeenCalled()
  })

  it.each([
    [{ status: 'missing' } as RecentProjectDirectoryHandleReadResult, 'missing'],
    [{ status: 'invalid-handle' } as RecentProjectDirectoryHandleReadResult, 'invalid-handle'],
    [{ status: 'storage-error', error: new Error('idb get failed') } as RecentProjectDirectoryHandleReadResult, 'storage-error'],
  ] as const)('preserves the stored-handle failure state %#', async (storedResult, status) => {
    const openProjectDirectory = createOpenProjectDirectory()

    const result = await restoreProjectDirectoryBinding({
      projectId: 'project-test',
      readHandle: async () => storedResult,
      openProjectDirectory,
    })

    expect(result.status).toBe(status)
    expect(openProjectDirectory).not.toHaveBeenCalled()
  })

  it('reports a thrown storage read separately from a missing binding', async () => {
    const result = await restoreProjectDirectoryBinding({
      projectId: 'project-test',
      readHandle: async () => {
        throw new Error('indexedDB unavailable')
      },
      openProjectDirectory: createOpenProjectDirectory(),
    })

    expect(result).toMatchObject({ status: 'storage-error' })
    expect(result.message).toContain('目录绑定读取失败')
  })
})

describe('reauthorizeProjectDirectoryBinding', () => {
  it('keeps the binding unlinked when the user cancels permission', async () => {
    const handle = createDirectoryHandle()
    handle.requestPermission.mockRejectedValueOnce(new DOMException('Cancelled', 'AbortError'))
    const openProjectDirectory = createOpenProjectDirectory()

    const result = await reauthorizeProjectDirectoryBinding({
      handle,
      projectId: 'project-test',
      flowId: 'character-design-map',
      openProjectDirectory,
    })

    expect(result).toMatchObject({
      status: 'permission-required',
      cancelled: true,
    })
    expect(result.message).toContain('当前旧项目未被覆盖')
    expect(openProjectDirectory).not.toHaveBeenCalled()
    expect('project' in result).toBe(false)
  })
})

describe('requestProjectDirectoryWritePermission', () => {
  it('treats a user-cancelled permission request as neutral cancellation', async () => {
    const handle = createDirectoryHandle({ queryPermission: 'prompt' })
    handle.requestPermission.mockRejectedValueOnce(new DOMException('Cancelled', 'AbortError'))

    await expect(requestProjectDirectoryWritePermission(handle)).resolves.toEqual({
      status: 'cancelled',
    })
    expect(handle.queryPermission).toHaveBeenCalledWith({ mode: 'readwrite' })
    expect(handle.requestPermission).toHaveBeenCalledWith({ mode: 'readwrite' })
  })
})

describe('directory binding presentation helpers', () => {
  it('treats a cancelled directory picker as a neutral result', async () => {
    const picker = vi.fn(async () => {
      throw new DOMException('Cancelled', 'AbortError')
    })

    await expect(pickProjectDirectory(picker)).resolves.toEqual({ status: 'cancelled' })
    expect(picker).toHaveBeenCalledOnce()
  })

  it('detects unusable directory handle objects', () => {
    expect(isUsableDirectoryHandle(null)).toBe(false)
    expect(isUsableDirectoryHandle({})).toBe(false)
    expect(isUsableDirectoryHandle({ kind: 'file', name: 'project' })).toBe(false)
    expect(isUsableDirectoryHandle(createDirectoryHandle())).toBe(true)
  })

  it('checks directory contents without treating invalid handles as empty', async () => {
    const emptyHandle = createDirectoryHandle()
    const populatedHandle = createDirectoryHandle()
    ;(populatedHandle as unknown as { entries: () => AsyncIterableIterator<[string, FileSystemHandle]> }).entries = async function* entries() {
      yield ['existing.txt', { kind: 'file', name: 'existing.txt' } as FileSystemHandle]
    }

    await expect(isDirectoryHandleEmpty(emptyHandle)).resolves.toBe(true)
    await expect(isDirectoryHandleEmpty(populatedHandle)).resolves.toBe(false)
    await expect(isDirectoryHandleEmpty({} as FileSystemDirectoryHandle)).resolves.toBe(false)
  })

  it('produces explicit project and board mismatch messages', () => {
    expect(formatProjectDirectoryBindingMismatchMessage({
      status: 'project-id-mismatch',
      expectedProjectId: 'role-flow-project',
      actualProjectId: 'formal-project',
    })).toContain('当前旧项目未被覆盖')
    expect(formatProjectDirectoryBindingMismatchMessage({
      status: 'board-id-mismatch',
      expectedFlowId: 'character-design-map',
    })).toContain('character-design-map')
  })
})

describe('registerProjectDirectoryBinding', () => {
  it('stores the per-project handle before updating recent registration', async () => {
    const order: string[] = []
    const handle = createDirectoryHandle()

    const result = await registerProjectDirectoryBinding({
      projectId: 'project-test',
      handle,
      storeHandle: vi.fn(async () => {
        order.push('handle')
        return { status: 'stored' as const }
      }),
      registerRecent: () => {
        order.push('recent')
        return { status: 'registered' as const }
      },
    })

    expect(order).toEqual(['handle', 'recent'])
    expect(result).toEqual({
      handleRegistration: { status: 'stored' },
      recentRegistration: { status: 'registered' },
    })
  })

  it('keeps handle and recent registration failures independently diagnosable', async () => {
    const handleError = new Error('idb put failed')
    const recentError = new Error('localStorage quota exceeded')
    const result = await registerProjectDirectoryBinding({
      projectId: 'project-test',
      handle: createDirectoryHandle(),
      storeHandle: async () => ({ status: 'storage-error', error: handleError }),
      registerRecent: () => ({ status: 'storage-error' as const, error: recentError }),
    })

    expect(result.handleRegistration).toEqual({ status: 'storage-error', error: handleError })
    expect(result.recentRegistration).toEqual({ status: 'storage-error', error: recentError })
  })
})
