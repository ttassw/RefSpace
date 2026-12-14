import { describe, expect, it, vi } from 'vitest'
import type { StoredFlowDocument, StoredFlowProjectSnapshot } from './flowStorage'
import {
  createWebProjectLayerSystem,
  type ProjectLayerDependencies,
} from './webProjectLayerSystem'
import layerSystemSource from './webProjectLayerSystem.ts?raw'

const document: StoredFlowDocument = {
  id: 'flow-test',
  title: 'Test board',
  updatedAt: '2026-06-21T00:00:00.000Z',
  canvasColor: 'mist',
  nodes: [],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
}

const snapshot: StoredFlowProjectSnapshot = {
  id: 'project-test',
  title: 'Project Test',
  updatedAt: '2026-06-21T00:00:00.000Z',
  lastFlowId: document.id,
  folders: [],
  boards: [{
    summary: {
      id: document.id,
      title: document.title,
      updatedAt: document.updatedAt,
      pinned: false,
      order: 0,
      canvasColor: document.canvasColor,
      nodeCount: 0,
      edgeCount: 0,
      previewNodes: [],
    },
    document,
  }],
}

function createDependencies(overrides: Partial<ProjectLayerDependencies> = {}) {
  return {
    readProjectDirectory: vi.fn(async () => ({ status: 'not-a-project' })),
    createProjectDirectory: vi.fn(async () => ({ status: 'cancelled' })),
    saveCurrentProject: vi.fn(async () => ({
      ok: false,
      status: 'failed',
      stage: 'resolve-project-directory',
      message: 'not available',
      errors: [],
    })),
    saveProjectToDirectory: vi.fn(async () => undefined),
    writeRecoverySnapshot: vi.fn(() => true),
    clearRecoverySnapshot: vi.fn(() => true),
    runtimeKernel: {
      dispatchRuntimeAction: vi.fn(),
    },
    ...overrides,
  } as unknown as ProjectLayerDependencies
}

describe('web project layer system', () => {
  it('does not define a second project state reducer', () => {
    expect(layerSystemSource).not.toContain('reduceProjectState')
    expect(layerSystemSource).not.toContain('ProjectStateTransition')
    expect(layerSystemSource).not.toContain('saveCurrentProjectToHost')
    expect(layerSystemSource).not.toContain('workspaceProjectRoot')
  })

  it('keeps read operations in the read layer', async () => {
    const deps = createDependencies()
    const layers = createWebProjectLayerSystem(deps)

    await layers.read.openProjectDirectory({} as FileSystemDirectoryHandle)

    expect(deps.readProjectDirectory).toHaveBeenCalledTimes(1)
    expect(deps.createProjectDirectory).not.toHaveBeenCalled()
    expect(deps.saveCurrentProject).not.toHaveBeenCalled()
    expect(deps.runtimeKernel.dispatchRuntimeAction).not.toHaveBeenCalled()
  })

  it('keeps init operations out of the read layer', async () => {
    const deps = createDependencies()
    const layers = createWebProjectLayerSystem(deps)

    await layers.init.createProjectInParentDirectory({
      parentDirectoryHandle: {} as FileSystemDirectoryHandle,
      projectName: 'Project',
      initialDocument: document,
    })

    expect(deps.createProjectDirectory).toHaveBeenCalledTimes(1)
    expect(deps.readProjectDirectory).not.toHaveBeenCalled()
    expect(deps.saveCurrentProject).not.toHaveBeenCalled()
  })

  it('keeps recovery operations out of directory write and init layers', () => {
    const deps = createDependencies()
    const layers = createWebProjectLayerSystem(deps)

    layers.recovery.persistBrowserRecoverySnapshot({
      currentDocument: document,
      snapshot,
    })

    expect(deps.runtimeKernel.dispatchRuntimeAction).toHaveBeenCalledWith({
      type: 'SYNC_CACHE',
      documents: [document],
      snapshot,
    })
    expect(deps.writeRecoverySnapshot).toHaveBeenCalledWith(snapshot)
    expect(deps.saveCurrentProject).not.toHaveBeenCalled()
    expect(deps.saveProjectToDirectory).not.toHaveBeenCalled()
    expect(deps.createProjectDirectory).not.toHaveBeenCalled()
    expect(deps.readProjectDirectory).not.toHaveBeenCalled()
  })

  it('does not update runtime or report success when durable recovery persistence fails', () => {
    const deps = createDependencies({
      writeRecoverySnapshot: vi.fn(() => false),
    })
    const layers = createWebProjectLayerSystem(deps)

    expect(() => layers.recovery.persistBrowserRecoverySnapshot({
      currentDocument: document,
      snapshot,
    })).toThrow('浏览器恢复副本写入失败')
    expect(deps.runtimeKernel.dispatchRuntimeAction).not.toHaveBeenCalled()
  })

  it('clears only the requested project recovery through the recovery layer', () => {
    const deps = createDependencies()
    const layers = createWebProjectLayerSystem(deps)

    expect(layers.recovery.clearBrowserRecoverySnapshot('project-test')).toBe(true)
    expect(deps.clearRecoverySnapshot).toHaveBeenCalledWith('project-test')
  })

  it('keeps save operations out of read and init layers', async () => {
    const deps = createDependencies()
    const layers = createWebProjectLayerSystem(deps)

    await layers.write.saveCurrentProject({} as Parameters<typeof deps.saveCurrentProject>[0])
    await layers.write.saveProjectToDirectory({} as Parameters<typeof deps.saveProjectToDirectory>[0])

    expect(deps.saveCurrentProject).toHaveBeenCalledTimes(1)
    expect(deps.saveProjectToDirectory).toHaveBeenCalledTimes(1)
    expect(deps.readProjectDirectory).not.toHaveBeenCalled()
    expect(deps.createProjectDirectory).not.toHaveBeenCalled()
    expect(deps.runtimeKernel.dispatchRuntimeAction).not.toHaveBeenCalled()
  })
})
