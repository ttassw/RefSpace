import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildProjectSaveSuccessFeedback,
  formatProjectPersistenceStatus,
  deriveWebSaveStatus,
  createBlankProjectLaunchState,
  formatSaveFailureMessage,
  formatToolbarFileMessage,
  readPersistedProjectInfo,
  shouldSkipIncrementalProjectSave,
  upsertRecentLocalFile,
  writePersistedProjectInfo,
} from './FlowEditor'
import { getProjectDirectoryBindingPresentation } from '../lib/projectDirectoryBinding'
import flowEditorSource from './FlowEditor.tsx?raw'

describe('save failure presentation', () => {
  it.each([
    ['保存冲突：磁盘 revision 已变化', '保存冲突'],
    ['项目被锁定：请关闭其他窗口', '项目被锁定'],
    ['磁盘文件不一致：revision 校验失败', '磁盘文件不一致'],
    ['文件写入失败：boards/a.json', '文件写入失败'],
    ['桌面保存服务不可用：command missing', '桌面保存服务不可用'],
  ])('keeps the actionable failure category in the toolbar', (message, expected) => {
    expect(formatToolbarFileMessage(message)).toBe(expected)
  })

  it('includes the raw machine code and message in development details', () => {
    const desktopCapability = {
      status: 'unsupported' as const,
      reason: 'tauri-runtime' as const,
      browser: 'unknown',
    }
    const message = formatSaveFailureMessage({
      code: 'revision-conflict',
      stage: 'revision-conflict',
      message: 'Project revision conflict: expected 64, found 65',
    }, desktopCapability)

    expect(message).toContain('保存冲突')
    expect(message).toContain('[revision-conflict] Project revision conflict: expected 64, found 65')
    expect(formatSaveFailureMessage({
      code: 'write-failed',
      stage: 'write-active-board',
      message: 'disk full',
    }, desktopCapability)).toContain('文件写入失败')
  })
})

describe('directory binding save presentation', () => {
  it.each([
    ['linked', '保存'],
    ['permission-required', '重新授权原项目目录'],
    ['permission-denied', '重新选择项目目录'],
    ['missing', '选择保存位置'],
    ['storage-error', '目录绑定读取失败'],
    ['project-id-mismatch', '选择其他保存目录'],
    ['board-id-mismatch', '选择其他保存目录'],
    ['invalid-handle', '重新选择项目目录'],
  ] as const)('maps %s to the explicit save CTA', (status, expected) => {
    expect(getProjectDirectoryBindingPresentation(status).actionLabel).toBe(expected)
  })

  it('separates local recovery from formal directory persistence', () => {
    const recoveryOnly = formatProjectPersistenceStatus({
      lastSavedAt: null,
      lastRecoveryAt: '2026-07-12T08:00:00.000Z',
    })
    const formallySaved = formatProjectPersistenceStatus({
      lastSavedAt: '2026-07-12T08:05:00.000Z',
      lastRecoveryAt: '2026-07-12T08:00:00.000Z',
    })

    expect(recoveryOnly.directory).toBe('尚未保存到项目目录')
    expect(recoveryOnly.recovery).toContain('本地恢复副本已更新')
    expect(recoveryOnly.recovery).not.toContain('已自动保存')
    expect(formallySaved.directory).toContain('已保存到项目目录')
    expect(formatToolbarFileMessage('本地恢复副本已更新；尚未保存到项目目录')).toBe('本地恢复副本已更新')
  })

  it('forwards the permission-validated directory handle into manual persistence', () => {
    expect(flowEditorSource).toContain('workspaceDirectoryHandleRef.current = linkedDirectoryHandle')
    expect(flowEditorSource).toContain('directoryHandleOverride: validatedWebDirectoryHandle')
  })
})

describe('single Web save status', () => {
  const base = {
    autosaveStatus: { kind: 'idle' as const },
    bindingStatus: 'linked' as const,
    hasUnsavedChanges: false,
    isSaving: false,
    lastSavedAt: '2026-07-12T08:05:00.000Z',
    lastRecoveryAt: null,
    localFileMessage: '',
  }

  it('prioritizes a current failure over an old successful save timestamp', () => {
    expect(deriveWebSaveStatus({
      ...base,
      autosaveStatus: { kind: 'failed', message: 'disk full' },
    }).label).toBe('保存失败')
  })

  it('does not present recovery as a formal project save', () => {
    expect(deriveWebSaveStatus({
      ...base,
      bindingStatus: 'missing',
      lastSavedAt: null,
      lastRecoveryAt: '2026-07-12T08:00:00.000Z',
    })).toMatchObject({
      kind: 'recovery',
      label: '本地恢复副本已更新',
    })
  })

  it('shows permission recovery without also showing the stale saved state', () => {
    expect(deriveWebSaveStatus({
      ...base,
      bindingStatus: 'permission-required',
    }).label).toBe('需要重新授权目录')
  })
})

describe('formal project save success feedback', () => {
  it('distinguishes manual and automatic directory saves', () => {
    expect(buildProjectSaveSuccessFeedback('manual')).toEqual({
      trigger: 'manual',
      label: '保存成功',
      detail: '已写入项目目录',
    })
    expect(buildProjectSaveSuccessFeedback('auto')).toEqual({
      trigger: 'auto',
      label: '自动保存成功',
      detail: '已写入项目目录',
    })
  })
})

describe('temporary draft recovery launch', () => {
  it('rebuilds directory runtime from a durable recovery snapshot', () => {
    const document = {
      id: 'flow-recovered',
      title: 'Recovered board',
      updatedAt: '2026-07-13T08:00:00.000Z',
      canvasColor: 'mist' as const,
      nodes: [],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
    }
    const launch = createBlankProjectLaunchState({
      id: 'project-recovered',
      title: 'Recovered project',
      updatedAt: document.updatedAt,
      lastFlowId: document.id,
      folders: [],
      boards: [{
        summary: {
          id: document.id,
          title: document.title,
          updatedAt: document.updatedAt,
          pinned: false,
          order: 0,
          nodeCount: 0,
          edgeCount: 0,
          previewNodes: [],
        },
        document,
      }],
    })

    expect(launch.projectInfo.id).toBe('project-recovered')
    expect(launch.document.id).toBe(document.id)
    expect(launch.runtimeState.boardRuntimeById[document.id]).toMatchObject({
      doc: document,
      dirty: true,
    })
  })
})

describe('incremental save routing', () => {
  it('no-ops only an unchanged ordinary save, never a full-copy save', () => {
    expect(shouldSkipIncrementalProjectSave({
      saveAs: false,
      dirtyBoardCount: 0,
      stagedAssetCount: 0,
      projectStructureDirty: false,
    })).toBe(true)
    expect(shouldSkipIncrementalProjectSave({
      saveAs: true,
      dirtyBoardCount: 0,
      stagedAssetCount: 0,
      projectStructureDirty: false,
    })).toBe(false)
    expect(shouldSkipIncrementalProjectSave({
      saveAs: false,
      dirtyBoardCount: 0,
      stagedAssetCount: 1,
      projectStructureDirty: false,
    })).toBe(false)
  })
})

describe('recent project registration diagnostics', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('keeps same-named projects distinct by project id', () => {
    const first = upsertRecentLocalFile({
      projectId: 'project-a',
      fileName: 'project.flowboard-project',
      updatedAt: '2026-07-12T08:00:00.000Z',
    })
    const second = upsertRecentLocalFile({
      projectId: 'project-b',
      fileName: 'project.flowboard-project',
      updatedAt: '2026-07-12T08:01:00.000Z',
    })

    expect(first.status).toBe('registered')
    expect(second.entries.map((entry) => entry.projectId)).toEqual(['project-b', 'project-a'])
    expect(first.wasMissing).toBe(true)
    expect(upsertRecentLocalFile({
      projectId: 'project-a',
      fileName: 'project.flowboard-project',
      updatedAt: '2026-07-12T08:02:00.000Z',
    }).wasMissing).toBe(false)
  })

  it('reports recent registration storage failure separately', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('quota exceeded', 'QuotaExceededError')
    })

    const result = upsertRecentLocalFile({
      projectId: 'project-a',
      fileName: 'project.flowboard-project',
      updatedAt: '2026-07-12T08:00:00.000Z',
    })

    expect(result.status).toBe('storage-error')
    if (result.status === 'storage-error') {
      expect(result.error.message).toContain('quota exceeded')
    }
  })

  it('persists a newly assigned formal project identity for refresh restoration', () => {
    writePersistedProjectInfo({
      id: 'project-formal-123',
      title: 'Formal Project',
    })

    expect(readPersistedProjectInfo()).toEqual({
      id: 'project-formal-123',
      title: 'Formal Project',
    })
  })
})
