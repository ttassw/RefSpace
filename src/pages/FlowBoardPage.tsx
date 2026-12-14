import { flushSync } from 'react-dom'
import { useCollaborationBackup } from '../hooks/useCollaborationBackup'
import { nanoid } from 'nanoid'
import { appendCollaborationRecovery } from '../lib/collaborationAppend'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ReactFlowProvider } from 'reactflow'
import { WhiteboardErrorBoundary } from '../components/WhiteboardErrorBoundary'
import {
  getFlowDocument,
  initFlowDocumentRuntime,
  type DirectoryRuntimeState,
  type FlowDocumentRuntime,
  type ProjectRuntimeMode,
} from '../lib/flowDocumentRuntime'
import { renameDirectoryRuntimeBoard } from '../lib/directoryBoardRuntime'
import {
  appendFlowProjectRecords,
  buildFlowProjectSnapshot,
  createFlowDocument,
  createFlowFolder,
  deleteFlowDocument,
  deleteFlowFolder,
  getDefaultFlowDocument,
  isLegacyDemoFlowId,
  listFlowDocuments,
  listFlowFolders,
  readFlowDocument,
  readCurrentFlowProjectSnapshot,
  writeCurrentFlowProjectSnapshot,
  renameFlowFolder,
  setFlowFolder,
  setFlowOrders,
  setFlowPinned,
  type StoredFlowDocument,
  type StoredFlowFolder,
  type StoredFlowProjectSnapshot,
  type StoredFlowSummary,
} from '../lib/flowStorage'
import { webRuntimeKernel } from '../runtime/webRuntimeKernel'
import type { ProjectDirectoryBindingStatus } from '../lib/projectDirectoryBinding'
import {
  FlowEditor,
  buildBoardSummaryFromDocument,
  collectProjectImageAssetIds,
  collectProjectVideoAssetIds,
  createBlankProjectLaunchState,
  filterReservedBoardSummaries,
  getInitialShellFontScale,
  getInitialShellSizeScale,
  normalizeShellFontScale,
  normalizeShellSizeScale,
  readPersistedProjectInfo,
  readRecentLocalFiles,
  reservedBoardIds,
  sortBoardSummariesForSidebar,
  shellFontScaleStorageKey,
  shellSizeScaleStorageKey,
  upsertRecentLocalFile,
  type FlowBoardLaunchMode,
  type PersistedProjectInfo,
  type RecentProjectRegistrationResult,
} from './FlowEditor'
import {
  FlowSidebar,
  type LocalFileActionHandle,
  type RecentLocalFileEntry,
} from './FlowSidebar'

const sidebarCollapsedStorageKey = 'flow-whiteboard.sidebar-collapsed'

function getInitialSidebarCollapsed() {
  if (typeof window === 'undefined') {
    return false
  }

  const storedValue = window.localStorage.getItem(sidebarCollapsedStorageKey)

  if (storedValue !== null) {
    return storedValue === 'true'
  }

  return window.innerWidth < 1024
}

export function FlowBoardPage({ launchMode = 'project' }: { launchMode?: FlowBoardLaunchMode }) {
  const navigate = useNavigate()
  const [collaborationBackupRevision, setCollaborationBackupRevision] = useState(0)
  const [historyLocateRequest, setHistoryLocateRequest] = useState<{projectId: string; sourceEpoch: number; boardId: string; nodeId: string; token: string} | null>(null)
  const handleCollaborationContentChange = useCallback(() => setCollaborationBackupRevision(value => value + 1), [])
  const handleHistoryLocateConsumed = useCallback((token: string) => setHistoryLocateRequest(current => current?.token === token ? null : current), [])
  const [searchParams] = useSearchParams()
  const [browserRecoverySnapshot] = useState(() => {
    const snapshot = readCurrentFlowProjectSnapshot()
    const requestedFlowId = searchParams.get('id')
    const persistedProjectInfo = readPersistedProjectInfo()
    const matchesProjectLaunch = launchMode === 'project'
      && !!snapshot
      && (
        snapshot.id === persistedProjectInfo.id
        || (!!requestedFlowId && snapshot.boards.some((board) => board.document.id === requestedFlowId))
      )

    if (matchesProjectLaunch && snapshot) {
      webRuntimeKernel.dispatchRuntimeAction({
        type: 'HYDRATE_RUNTIME',
        documents: snapshot.boards.map((board) => board.document),
        snapshot,
      })
    }
    return snapshot
  })
  const [blankLaunchState, setBlankLaunchState] = useState(() => launchMode === 'blank'
    ? createBlankProjectLaunchState()
    : null)
  const [recoveryWasSelected, setRecoveryWasSelected] = useState(false)
  const projectRecoverySnapshot = useMemo(() => {
    if (launchMode !== 'project' || !browserRecoverySnapshot) {
      return null
    }
    const requestedFlowId = searchParams.get('id')
    const persistedProjectInfo = readPersistedProjectInfo()
    return browserRecoverySnapshot.id === persistedProjectInfo.id
      || (!!requestedFlowId && browserRecoverySnapshot.boards.some((board) => board.document.id === requestedFlowId))
      ? browserRecoverySnapshot
      : null
  }, [browserRecoverySnapshot, launchMode, searchParams])
  const initialProjectInfo = useMemo(
    () => blankLaunchState?.projectInfo
      ?? (projectRecoverySnapshot
        ? { id: projectRecoverySnapshot.id, title: projectRecoverySnapshot.title }
        : readPersistedProjectInfo()),
    [blankLaunchState, projectRecoverySnapshot],
  )
  const requestedQueryFlowId = searchParams.get('id') ?? blankLaunchState?.document.id ?? null
  const queryFlowId = isLegacyDemoFlowId(requestedQueryFlowId) ? null : requestedQueryFlowId
  const isEmbedMode = searchParams.get('embed') === '1'
  const isReadonly = searchParams.get('readonly') === '1'
  const [shellFontScale, setShellFontScaleState] = useState(getInitialShellFontScale)
  const [shellSizeScale, setShellSizeScaleState] = useState(getInitialShellSizeScale)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(getInitialSidebarCollapsed)
  const [initialRuntimeSnapshot] = useState(() => {
    const snapshot = webRuntimeKernel.getState().projectSnapshot
    return snapshot?.id === initialProjectInfo.id ? snapshot : null
  })
  const canReadLegacyLaunchRecords = initialProjectInfo.id === 'role-flow-project'
  const [projectRuntimeMode, setProjectRuntimeMode] = useState<ProjectRuntimeMode>(() => blankLaunchState ? 'directory' : 'legacy')
  const [directoryRuntimeState, setDirectoryRuntimeState] = useState<DirectoryRuntimeState | null>(() => blankLaunchState?.runtimeState ?? null)
  const [directoryDocumentEpoch, setDirectoryDocumentEpoch] = useState(0)
  const [sidebarProjectId, setSidebarProjectId] = useState(initialProjectInfo.id)
  const [sidebarProjectTitle, setSidebarProjectTitle] = useState(initialProjectInfo.title)
  const [sidebarProjectFileName, setSidebarProjectFileName] = useState('')
  const [boardSummaries, setBoardSummaries] = useState<StoredFlowSummary[]>(() => {
    if (blankLaunchState) {
      return blankLaunchState.summaries
    }

    const snapshot = initialRuntimeSnapshot

    if (snapshot && snapshot.boards.length > 0) {
      return sortBoardSummariesForSidebar(filterReservedBoardSummaries(snapshot.boards.map((board) => board.summary)))
    }

    return canReadLegacyLaunchRecords ? filterReservedBoardSummaries(listFlowDocuments()) : []
  })
  const [flowFolders, setFlowFolders] = useState<StoredFlowFolder[]>(() => {
    if (blankLaunchState) {
      return blankLaunchState.folders
    }

    const snapshot = initialRuntimeSnapshot
    return snapshot?.folders ?? (canReadLegacyLaunchRecords ? listFlowFolders() : [])
  })
  const [recentLocalFiles, setRecentLocalFiles] = useState<RecentLocalFileEntry[]>(() => readRecentLocalFiles())
  const [directoryBindingStatus, setDirectoryBindingStatus] = useState<ProjectDirectoryBindingStatus>(
    blankLaunchState ? 'missing' : 'checking',
  )
  const [boardRenameSyncToken, setBoardRenameSyncToken] = useState(0)
  // Publish each new editor handle to the sidebar after a board remount.
  const [fileActions, setFileActions] = useState<LocalFileActionHandle | null>(null)
  const hasFileActions = !!fileActions
  const fileActionHandleRef = useRef<LocalFileActionHandle | null>(null)
  const projectStructureSyncTimerRef = useRef<number | null>(null)
  const boardCreatePendingRef = useRef(false)
  const pageMountedRef = useRef(true)
  const currentProjectIdRef = useRef(sidebarProjectId)
  currentProjectIdRef.current = sidebarProjectId
  const [boardCreateError, setBoardCreateError] = useState('')
  useEffect(() => {
    pageMountedRef.current = true
    return () => { pageMountedRef.current = false }
  }, [])
  const flowDocumentRuntime = useMemo<FlowDocumentRuntime>(() => ({
    mode: projectRuntimeMode,
    directoryState: projectRuntimeMode === 'directory' ? directoryRuntimeState ?? undefined : undefined,
    readLegacy: (id) => webRuntimeKernel.getState().boardState[id]?.document ?? readFlowDocument(id),
    writeLegacy: (_id, document) => {
      webRuntimeKernel.dispatchRuntimeAction({
        type: 'UPDATE_BOARD',
        document,
      })
    },
  }), [directoryRuntimeState, projectRuntimeMode])

  initFlowDocumentRuntime(flowDocumentRuntime)

  const setShellFontScale = useCallback((nextScale: number) => {
    setShellFontScaleState(normalizeShellFontScale(nextScale))
  }, [])

  const setShellSizeScale = useCallback((nextScale: number) => {
    setShellSizeScaleState(normalizeShellSizeScale(nextScale))
  }, [])

  useEffect(() => {
    window.localStorage.setItem(shellFontScaleStorageKey, String(shellFontScale))
  }, [shellFontScale])

  useEffect(() => {
    window.localStorage.setItem(shellSizeScaleStorageKey, String(shellSizeScale))
    const frame = window.requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))

    return () => window.cancelAnimationFrame(frame)
  }, [shellSizeScale])

  useEffect(() => {
    window.localStorage.setItem(sidebarCollapsedStorageKey, String(isSidebarCollapsed))
    const resizeTimer = window.setTimeout(() => window.dispatchEvent(new Event('resize')), 180)

    return () => window.clearTimeout(resizeTimer)
  }, [isSidebarCollapsed])

  const shellScaleStyle = useMemo(
    () => ({
      '--shell-font-scale': shellFontScale / 100,
      '--shell-size-scale': shellSizeScale / 100,
    }) as CSSProperties,
    [shellFontScale, shellSizeScale],
  )

  const currentProjectInfo = useMemo<PersistedProjectInfo>(() => ({
    id: sidebarProjectId,
    title: sidebarProjectTitle,
  }), [sidebarProjectId, sidebarProjectTitle])

  const applyProjectSnapshotToSidebar = useCallback((snapshot: StoredFlowProjectSnapshot) => {
    if (projectStructureSyncTimerRef.current) {
      window.clearTimeout(projectStructureSyncTimerRef.current)
      projectStructureSyncTimerRef.current = null
    }

    setSidebarProjectId(snapshot.id)
    setSidebarProjectTitle(snapshot.title)
    setBoardSummaries(sortBoardSummariesForSidebar(filterReservedBoardSummaries(snapshot.boards.map((board) => board.summary))))
    setFlowFolders(
      [...snapshot.folders].sort(
        (left, right) => left.order - right.order || left.name.localeCompare(right.name, 'zh-Hans-CN'),
      ),
    )
  }, [])

  const visibleBoardSummaries = useMemo(
    () => filterReservedBoardSummaries(boardSummaries),
    [boardSummaries],
  )
  useEffect(() => {
    if (visibleBoardSummaries.length === boardSummaries.length) {
      return
    }

    setBoardSummaries(visibleBoardSummaries)
  }, [boardSummaries, visibleBoardSummaries])

  const activeFlowId = useMemo(() => {
    if (queryFlowId && visibleBoardSummaries.some((summary) => summary.id === queryFlowId)) {
      return queryFlowId
    }

    if (queryFlowId && directoryBindingStatus === 'checking') return null
    return visibleBoardSummaries[0]?.id ?? null
  }, [directoryBindingStatus, queryFlowId, visibleBoardSummaries])

  // Saving owns a captured content version; this ref owns the latest project
  // membership and metadata, including changes made while a save is in flight.
  const liveProjectStructureRef = useRef({
    projectId: sidebarProjectId, title: sidebarProjectTitle, boardSummaries: visibleBoardSummaries,
    folders: flowFolders, activeFlowId, directoryRuntimeState, projectRuntimeMode,
  })
  liveProjectStructureRef.current = {
    projectId: sidebarProjectId, title: sidebarProjectTitle, boardSummaries: visibleBoardSummaries,
    folders: flowFolders, activeFlowId, directoryRuntimeState, projectRuntimeMode,
  }
  const collaborationNavigationScopeRef = useRef({projectId: currentProjectInfo.id, boardId: activeFlowId,
    sourceEpoch: directoryDocumentEpoch, readOnly: isReadonly, mode: projectRuntimeMode})
  collaborationNavigationScopeRef.current = {projectId: currentProjectInfo.id, boardId: activeFlowId,
    sourceEpoch: directoryDocumentEpoch, readOnly: isReadonly, mode: projectRuntimeMode}
  const captureCollaborationNavigation = useCallback((allowReadOnly = false) => {
    const source = {...collaborationNavigationScopeRef.current}
    return () => {
      const current = collaborationNavigationScopeRef.current
      if (!pageMountedRef.current || current.projectId !== source.projectId || current.boardId !== source.boardId ||
        current.sourceEpoch !== source.sourceEpoch || current.readOnly !== source.readOnly || (!allowReadOnly && current.readOnly) || current.mode !== source.mode) throw new Error('白板来源已切换，已停止当前恢复或定位')
    }
  }, [])
  useEffect(() => { setHistoryLocateRequest(null) }, [currentProjectInfo.id, directoryDocumentEpoch])
  const getCurrentProjectSnapshot = useCallback((): StoredFlowProjectSnapshot => {
    const current = liveProjectStructureRef.current
    const runtime = webRuntimeKernel.getState()
    const boards = current.boardSummaries.map(summary => {
      const document = current.projectRuntimeMode === 'directory'
        ? current.directoryRuntimeState?.boardRuntimeById[summary.id]?.doc ?? runtime.boardState[summary.id]?.document
        : runtime.boardState[summary.id]?.document ?? readFlowDocument(summary.id)
      if (!document) throw new Error(`Project board is unavailable: ${summary.id}`)
      return { summary: { ...summary }, document }
    })
    return {
      id: current.projectId, title: current.title, updatedAt: new Date().toISOString(),
      lastFlowId: current.activeFlowId ?? undefined,
      folders: current.folders.map(folder => ({ ...folder })), boards,
    }
  }, [])

  const navigateToBoard = useCallback((nextFlowId: string | null, replace = false, options?: {preserveReadOnly?: boolean}) => {
    setHistoryLocateRequest(null)
    const nextParams = new URLSearchParams(searchParams)

    if (nextFlowId) {
      nextParams.set('id', nextFlowId)
    } else {
      nextParams.delete('id')
    }

    nextParams.delete('embed')
    if (!options?.preserveReadOnly) nextParams.delete('readonly')
    const nextQuery = nextParams.toString()
    navigate(nextQuery ? `/flow?${nextQuery}` : '/flow', { replace })
  }, [navigate, searchParams])

  const handleOpenBoard = useCallback((nextFlowId: string) => {
    if (nextFlowId !== activeFlowId) {
      const fileActions = fileActionHandleRef.current
      fileActions?.flushActiveBoardRuntime('switch-board')
      void fileActions?.saveIfLinked()
    }
    navigateToBoard(nextFlowId)
  }, [activeFlowId, navigateToBoard])

  useEffect(() => {
    if (!queryFlowId || !reservedBoardIds.has(queryFlowId) || typeof window === 'undefined') {
      return
    }

    const nextFlowId = visibleBoardSummaries[0]?.id ?? null
    const nextUrl = new URL(window.location.href)

    if (nextFlowId) {
      nextUrl.searchParams.set('id', nextFlowId)
    } else {
      nextUrl.searchParams.delete('id')
    }

    nextUrl.searchParams.delete('embed')
    nextUrl.searchParams.delete('readonly')
    window.location.replace(nextUrl.toString())
  }, [queryFlowId, visibleBoardSummaries])

  useEffect(() => {
    // The directory may contain boards absent from the browser recovery cache.
    // Preserve the requested board until directory restoration has checked it.
    if (queryFlowId && (directoryBindingStatus === 'checking' ||
      (projectRuntimeMode !== 'directory' && !initialRuntimeSnapshot && !canReadLegacyLaunchRecords))) return

    if (queryFlowId && !visibleBoardSummaries.some((summary) => summary.id === queryFlowId)) {
      const nextParams = new URLSearchParams(searchParams)

      if (activeFlowId) {
        nextParams.set('id', activeFlowId)
      } else {
        nextParams.delete('id')
      }

      nextParams.delete('embed')
      nextParams.delete('readonly')
      const nextQuery = nextParams.toString()
      navigate(nextQuery ? `/flow?${nextQuery}` : '/flow', { replace: true })
      return
    }

    if (!queryFlowId && activeFlowId) {
      const nextParams = new URLSearchParams(searchParams)
      nextParams.set('id', activeFlowId)
      nextParams.delete('embed')
      nextParams.delete('readonly')
      navigate(`/flow?${nextParams.toString()}`, { replace: true })
    }
  }, [activeFlowId, canReadLegacyLaunchRecords, directoryBindingStatus, initialRuntimeSnapshot, navigate, projectRuntimeMode, queryFlowId, searchParams, visibleBoardSummaries])

  useEffect(() => {
    if (projectRuntimeMode === 'directory' || (directoryBindingStatus === 'checking' && !activeFlowId)) {
      return
    }

    webRuntimeKernel.dispatchRuntimeAction({
      type: 'SYNC_CACHE',
      snapshot: buildFlowProjectSnapshot({
        projectId: currentProjectInfo.id,
        projectTitle: currentProjectInfo.title,
        lastFlowId: activeFlowId ?? undefined,
        folders: flowFolders,
        summaries: visibleBoardSummaries,
      }),
    })
  }, [activeFlowId, currentProjectInfo, directoryBindingStatus, flowFolders, projectRuntimeMode, visibleBoardSummaries])

  const queueProjectStructureSync = useCallback(() => {
    fileActionHandleRef.current?.markProjectStructureDirty()
  }, [])

  useEffect(() => {
    return () => {
      if (projectStructureSyncTimerRef.current) {
        window.clearTimeout(projectStructureSyncTimerRef.current)
        projectStructureSyncTimerRef.current = null
      }
    }
  }, [])

  const handleCreateBoard = useCallback(async () => {
    if (isReadonly || boardCreatePendingRef.current) return
    if (directoryBindingStatus === 'checking' && !activeFlowId) {
      setBoardCreateError('项目正在读取，请读取完成后再新建白板。')
      return
    }
    boardCreatePendingRef.current = true
    setBoardCreateError('')
    const projectIdAtStart = currentProjectIdRef.current
    try {
      // Apply the old board's save result before mutating the board list. Saving
      // after insertion would capture the old list and could remove the new board.
      const fileActions = fileActionHandleRef.current
      fileActions?.flushActiveBoardRuntime('switch-board')
      await fileActions?.saveIfLinked()
      if (!pageMountedRef.current || currentProjectIdRef.current !== projectIdAtStart) return
      const nextFlowId = `flow-${nanoid(8)}`
      const nextDocument = projectRuntimeMode === 'directory'
        ? {
            ...getDefaultFlowDocument(nextFlowId),
            updatedAt: new Date().toISOString(),
          }
        : createFlowDocument(nextFlowId)

      if (projectRuntimeMode === 'directory') {
        setDirectoryRuntimeState((currentState) => ({
          ...currentState,
          boardRuntimeById: {
            ...(currentState?.boardRuntimeById ?? {}),
            [nextFlowId]: {
              doc: nextDocument,
              dirty: true,
            },
          },
          boardPathById: {
            ...(currentState?.boardPathById ?? {}),
          },
        }))
      }

      setBoardSummaries((currentSummaries) =>
        sortBoardSummariesForSidebar([
          ...currentSummaries,
          {
            id: nextDocument.id,
            title: nextDocument.title,
            updatedAt: nextDocument.updatedAt,
            pinned: false,
            order: currentSummaries.reduce((maxOrder, summary) => Math.max(maxOrder, summary.order), -1) + 1,
            canvasColor: nextDocument.canvasColor,
            nodeCount: nextDocument.nodes.length,
            edgeCount: nextDocument.edges.length,
            previewNodes: [],
          },
        ]),
      )
      queueProjectStructureSync()
      navigateToBoard(nextFlowId)
    } catch (error) {
      if (pageMountedRef.current && currentProjectIdRef.current === projectIdAtStart) {
        console.warn('[flow-whiteboard] failed to create board', error)
        setBoardCreateError('新建白板失败，当前白板仍保留。请重试。')
      }
    } finally { boardCreatePendingRef.current = false }
  }, [activeFlowId, directoryBindingStatus, isReadonly, navigateToBoard, projectRuntimeMode, queueProjectStructureSync])

  const handleRestoreBoards = useCallback(async (recovered: StoredFlowProjectSnapshot) => {
    if (isReadonly || boardCreatePendingRef.current) throw new Error('当前无法创建恢复副本，请稍后重试')
    const sourceProjectId = currentProjectIdRef.current
    const assertNavigationCurrent = captureCollaborationNavigation()
    if (recovered.id !== sourceProjectId) throw new Error('恢复目标项目已变化')
    boardCreatePendingRef.current = true
    try {
      const fileActions = fileActionHandleRef.current
      if (!fileActions?.prepareCollaborationNavigation) throw new Error('白板正在准备，请稍后重试')
      await fileActions.prepareCollaborationNavigation()
      assertNavigationCurrent()
      if (!pageMountedRef.current || currentProjectIdRef.current !== sourceProjectId) throw new Error('项目已切换，未创建恢复副本')
      const merged = appendCollaborationRecovery(getCurrentProjectSnapshot(), recovered)
      const appendedRecords = { folders: merged.folders.filter(folder => recovered.folders.some(item => item.id === folder.id)),
        boards: merged.boards.filter(board => recovered.boards.some(item => item.document.id === board.document.id)) }
      if (projectRuntimeMode === 'directory') {
        if (!writeCurrentFlowProjectSnapshot(merged, {preservePreviousOnFailure:true})) throw new Error('恢复缓存空间不足，当前内容保留，未创建恢复副本')
      } else appendFlowProjectRecords(appendedRecords, merged)
      flushSync(() => {
        if (projectRuntimeMode === 'directory') setDirectoryRuntimeState(current => ({ ...current,
          boardRuntimeById: { ...(current?.boardRuntimeById ?? {}), ...Object.fromEntries(recovered.boards.map(board => [board.document.id, {doc: board.document, dirty: true}])) },
          boardPathById: { ...(current?.boardPathById ?? {}) },
        }))
        webRuntimeKernel.dispatchRuntimeAction({ type: 'SYNC_CACHE', snapshot: merged, documents: recovered.boards.map(board => board.document) })
        applyProjectSnapshotToSidebar(merged)
        queueProjectStructureSync()
      })
      // The editor is keyed by board: finish persistence before its navigation unmounts it.
      try {
        await fileActionHandleRef.current?.prepareCollaborationNavigation?.()
        assertNavigationCurrent()
      } catch (error) {
        throw new Error(`恢复副本已留在侧栏，保存后再打开：${error instanceof Error ? error.message : '保存失败'}`)
      }
      navigateToBoard(merged.lastFlowId ?? null)
    } finally { boardCreatePendingRef.current = false }
  }, [applyProjectSnapshotToSidebar, captureCollaborationNavigation, getCurrentProjectSnapshot, isReadonly, navigateToBoard, projectRuntimeMode, queueProjectStructureSync])

  const handleHistoryBoardLocate = useCallback(async (boardId: string, nodeId: string) => {
    const sourceProjectId = currentProjectIdRef.current
    const assertNavigationCurrent = captureCollaborationNavigation(true)
    if (!isReadonly) {
      const actions = fileActionHandleRef.current
      if (!actions?.prepareCollaborationNavigation) throw new Error('白板正在准备，请稍后重试')
      await actions.prepareCollaborationNavigation()
    }
    assertNavigationCurrent()
    if (!pageMountedRef.current || sourceProjectId !== currentProjectIdRef.current) throw new Error('项目已切换，已停止定位')
    if (!getCurrentProjectSnapshot().boards.some(board => board.document.id === boardId)) throw new Error('目标白板已删除，请刷新后重新查找')
    navigateToBoard(boardId, false, {preserveReadOnly: true})
    setHistoryLocateRequest({projectId: sourceProjectId, sourceEpoch: collaborationNavigationScopeRef.current.sourceEpoch, boardId, nodeId, token: crypto.randomUUID()})
  }, [captureCollaborationNavigation, getCurrentProjectSnapshot, isReadonly, navigateToBoard])

  const handleCreateFolder = useCallback(() => {
    const nextOrder = flowFolders.reduce((maxOrder, folder) => Math.max(maxOrder, folder.order), -1) + 1
    const folderName = `新建文件夹 ${flowFolders.length + 1}`
    const nextFolder = projectRuntimeMode === 'directory'
      ? {
          id: `folder-${nanoid(8)}`,
          name: folderName,
          order: nextOrder,
        }
      : createFlowFolder(folderName)

    setFlowFolders((currentFolders) =>
      [...currentFolders, {
        ...nextFolder,
        order: nextOrder,
      }].sort((left, right) => left.order - right.order || left.name.localeCompare(right.name, 'zh-Hans-CN')),
    )
    queueProjectStructureSync()
    return nextFolder
  }, [flowFolders, projectRuntimeMode, queueProjectStructureSync])

  const handleRegisterFileActions = useCallback((handle: LocalFileActionHandle | null) => {
    fileActionHandleRef.current = handle
    setFileActions(handle)
  }, [])

  const restorePreviousBrowserContent = () => {
    if (!browserRecoverySnapshot || !window.confirm('恢复上次浏览器内容会替换当前画布。当前有新修改时，请先保存或另存为。是否继续？')) return
    const recovered = createBlankProjectLaunchState(browserRecoverySnapshot)
    setRecoveryWasSelected(true)
    setBlankLaunchState(recovered)
    setDirectoryRuntimeState(recovered.runtimeState)
    setProjectRuntimeMode('directory')
    setSidebarProjectId(recovered.projectInfo.id)
    setSidebarProjectTitle(recovered.projectInfo.title)
    setSidebarProjectFileName('')
    setBoardSummaries(recovered.summaries)
    setFlowFolders(recovered.folders)
    setDirectoryBindingStatus('missing')
    setDirectoryDocumentEpoch((epoch) => epoch + 1)
    navigate('/flow/new', { replace: true })
  }

  const handleLocalFileStateChange = useCallback((state: { projectId: string; fileName: string; lastFlowId?: string }): RecentProjectRegistrationResult => {
    if (!state.fileName) {
      return { status: 'registered', entries: readRecentLocalFiles(), wasMissing: false }
    }

    setSidebarProjectId(state.projectId)
    setSidebarProjectFileName(state.fileName)
    const registration = upsertRecentLocalFile({
      projectId: state.projectId,
      fileName: state.fileName,
      updatedAt: new Date().toISOString(),
      lastFlowId: state.lastFlowId,
    })
    setRecentLocalFiles(registration.entries)
    return registration
  }, [])

  const projectSettingsStats = useMemo(() => {
    const documents = visibleBoardSummaries
      .map((summary) => getFlowDocument(summary.id))
      .filter((document): document is StoredFlowDocument => !!document)

    return {
      boardCount: visibleBoardSummaries.length,
      folderCount: flowFolders.length,
      imageAssetCount: collectProjectImageAssetIds({
        boards: documents.map((document) => ({
          summary: buildBoardSummaryFromDocument(document),
          document,
        })),
      }).length,
      videoAssetCount: collectProjectVideoAssetIds({
        boards: documents.map((document) => ({
          summary: buildBoardSummaryFromDocument(document),
          document,
        })),
      }).length,
    }
  }, [flowFolders.length, visibleBoardSummaries])

  const handleRenameBoard = useCallback((boardId: string, nextTitle: string) => {
    const document = getFlowDocument(boardId)

    if (!document) {
      return
    }

    const nextDocument = {
      ...document,
      title: nextTitle,
      updatedAt: new Date().toISOString(),
    }

    if (projectRuntimeMode === 'directory') {
      setDirectoryRuntimeState((currentState) => currentState
        ? renameDirectoryRuntimeBoard(
            currentState,
            boardId,
            nextDocument.title,
            nextDocument.updatedAt,
          )
        : currentState)
    }

    webRuntimeKernel.dispatchRuntimeAction(projectRuntimeMode === 'directory'
      ? {
          type: 'UPDATE_BOARD',
          document: nextDocument,
          markDirty: true,
        }
      : {
          type: 'SYNC_CACHE',
          documents: [nextDocument],
        })
    setBoardSummaries((currentSummaries) =>
      sortBoardSummariesForSidebar(
        currentSummaries.map((summary) =>
          summary.id === boardId
            ? {
                ...summary,
                title: nextDocument.title,
                updatedAt: nextDocument.updatedAt,
                canvasColor: nextDocument.canvasColor,
                nodeCount: nextDocument.nodes.length,
                edgeCount: nextDocument.edges.length,
              }
            : summary,
        ),
      ),
    )
    if (boardId === activeFlowId) {
      setBoardRenameSyncToken((currentToken) => currentToken + 1)
    }
    queueProjectStructureSync()
  }, [activeFlowId, projectRuntimeMode, queueProjectStructureSync])

  const handleRenameFolder = useCallback((folderId: string, nextName: string) => {
    if (projectRuntimeMode !== 'directory') {
      renameFlowFolder(folderId, nextName)
    }
    setFlowFolders((currentFolders) =>
      currentFolders.map((folder) => (folder.id === folderId ? { ...folder, name: nextName } : folder)),
    )
    queueProjectStructureSync()
  }, [projectRuntimeMode, queueProjectStructureSync])

  const handleDeleteBoard = useCallback((boardId: string) => {
    const summary = boardSummaries.find((item) => item.id === boardId)

    if (!summary) {
      return
    }

    if (!window.confirm(`确定删除画布「${summary.title}」吗？`)) {
      return
    }

    if (activeFlowId === boardId) {
      fileActionHandleRef.current?.flushActiveBoardRuntime('delete-active-board')
    }

    const remainingSummaries = boardSummaries.filter((item) => item.id !== boardId)

    if (projectRuntimeMode === 'directory') {
      setDirectoryRuntimeState((currentState) => {
        if (!currentState) {
          return currentState
        }

        const nextBoardRuntimeById = { ...currentState.boardRuntimeById }
        const nextBoardPathById = { ...currentState.boardPathById }

        delete nextBoardRuntimeById[boardId]
        delete nextBoardPathById[boardId]

        return {
          ...currentState,
          boardRuntimeById: nextBoardRuntimeById,
          boardPathById: nextBoardPathById,
        }
      })
    } else {
      deleteFlowDocument(boardId)
    }

    webRuntimeKernel.dispatchRuntimeAction({ type: 'DELETE_BOARD', boardId })
    setBoardSummaries(remainingSummaries)

    if (activeFlowId !== boardId) {
      queueProjectStructureSync()
      return
    }

    if (remainingSummaries.length > 0) {
      navigateToBoard(remainingSummaries[0].id)
      queueProjectStructureSync()
      return
    }

    navigateToBoard(null)
    queueProjectStructureSync()
  }, [activeFlowId, boardSummaries, navigateToBoard, projectRuntimeMode, queueProjectStructureSync])

  const handleDeleteFolder = useCallback((folderId: string) => {
    const activeFolder = flowFolders.find((folder) => folder.id === folderId)

    if (!activeFolder) {
      return
    }

    if (!window.confirm(`确定删除文件夹「${activeFolder.name}」吗？文件夹内白板会移回未分组。`)) {
      return
    }

    if (projectRuntimeMode !== 'directory') {
      deleteFlowFolder(folderId)
    }
    setFlowFolders((currentFolders) => currentFolders.filter((folder) => folder.id !== folderId))
    setBoardSummaries((currentSummaries) =>
      currentSummaries.map((summary) => (summary.folderId === folderId ? { ...summary, folderId: undefined } : summary)),
    )
    queueProjectStructureSync()
  }, [flowFolders, projectRuntimeMode, queueProjectStructureSync])

  const handleToggleBoardPin = useCallback((boardId: string) => {
    const currentSummary = boardSummaries.find((summary) => summary.id === boardId)

    if (!currentSummary) {
      return
    }

    if (projectRuntimeMode !== 'directory') {
      setFlowPinned(boardId, !currentSummary.pinned)
    }
    setBoardSummaries((currentSummaries) =>
      sortBoardSummariesForSidebar(
        currentSummaries.map((summary) =>
          summary.id === boardId
            ? {
                ...summary,
                pinned: !currentSummary.pinned,
              }
            : summary,
        ),
      ),
    )
    queueProjectStructureSync()
  }, [boardSummaries, projectRuntimeMode, queueProjectStructureSync])

  const handleMoveBoardToFolder = useCallback((boardId: string, folderId?: string) => {
    if (projectRuntimeMode !== 'directory') {
      setFlowFolder(boardId, folderId)
    }
    setBoardSummaries((currentSummaries) =>
      currentSummaries.map((summary) => (summary.id === boardId ? { ...summary, folderId } : summary)),
    )
    queueProjectStructureSync()
  }, [projectRuntimeMode, queueProjectStructureSync])

  const handleDocumentPersist = useCallback((document: StoredFlowDocument) => {
    setBoardSummaries((currentSummaries) =>
      sortBoardSummariesForSidebar(
        currentSummaries.map((summary) => (
          summary.id === document.id
            ? {
                ...summary,
                title: document.title,
                updatedAt: document.updatedAt,
                canvasColor: document.canvasColor,
                nodeCount: document.nodes.length,
                edgeCount: document.edges.length,
              }
            : summary
        )),
      ),
    )
  }, [])

  const handleDirectoryRuntimeLoad = useCallback((
    nextDirectoryRuntimeState: DirectoryRuntimeState,
    options?: { replaceEditorDocument?: boolean },
  ) => {
    // A successful directory load/save promotes `/flow/new` from a transient
    // draft to a formal directory session. Keeping the initial blank launch
    // marker would force the child editor's binding back to `missing` after its
    // board-key remount, causing the next manual save to reopen the picker.
    setBlankLaunchState(null)
    setDirectoryRuntimeState(nextDirectoryRuntimeState)
    setProjectRuntimeMode('directory')
    if (options?.replaceEditorDocument) {
      setDirectoryDocumentEpoch((currentEpoch) => currentEpoch + 1)
    }
  }, [])

  // Project ownership keeps the backup deadline alive while keyed editors switch boards.
  const collaborationBackup = useCollaborationBackup({ projectId: currentProjectInfo.id,
    sourceEpoch: directoryDocumentEpoch, readOnly: isReadonly || isEmbedMode,
    sourceDirectoryHandle: directoryRuntimeState?.directoryBinding?.handle ?? null,
    changeToken: `${collaborationBackupRevision}:${visibleBoardSummaries.map(board => `${board.id}:${board.title}:${board.folderId}:${board.order}:${board.pinned}`).join('|')}:${flowFolders.map(folder => `${folder.id}:${folder.name}:${folder.order}`).join('|')}`,
    getBundle: async () => {
      const getBundle = fileActionHandleRef.current?.getCollaborationBundle
      if (!getBundle) throw new Error('白板正在切换，请稍后重试备份')
      return getBundle()
    },
    onRestore: async bundle => {
      const restore = fileActionHandleRef.current?.restoreCollaborationBundle
      if (!restore) throw new Error('白板正在切换，请稍后重试恢复')
      await restore(bundle)
    },
    canAutoBackup: () => fileActionHandleRef.current?.canAutoBackup?.() ?? false,
  })

  const handleLegacyProjectLoad = useCallback((snapshot: StoredFlowProjectSnapshot) => {
    setDirectoryRuntimeState(null)
    setProjectRuntimeMode('legacy')
    applyProjectSnapshotToSidebar(snapshot)
  }, [applyProjectSnapshotToSidebar])

  const handleBoardDrop = useCallback((sourceBoardId: string, targetBoardId: string) => {
    if (sourceBoardId === targetBoardId) {
      return
    }

    setBoardSummaries((currentSummaries) => {
      const draggingSummary = currentSummaries.find((summary) => summary.id === sourceBoardId)
      const targetSummary = currentSummaries.find((summary) => summary.id === targetBoardId)

      if (
        !draggingSummary ||
        !targetSummary ||
        draggingSummary.pinned !== targetSummary.pinned ||
        (draggingSummary.folderId ?? null) !== (targetSummary.folderId ?? null)
      ) {
        return currentSummaries
      }

      const sameBucket = currentSummaries.filter(
        (summary) =>
          summary.pinned === draggingSummary.pinned &&
          (summary.folderId ?? null) === (draggingSummary.folderId ?? null),
      )
      const otherBucket = currentSummaries.filter(
        (summary) =>
          summary.pinned !== draggingSummary.pinned ||
          (summary.folderId ?? null) !== (draggingSummary.folderId ?? null),
      )
      const draggingIndex = sameBucket.findIndex((summary) => summary.id === sourceBoardId)
      const targetIndex = sameBucket.findIndex((summary) => summary.id === targetBoardId)

      if (draggingIndex === -1 || targetIndex === -1) {
        return currentSummaries
      }

      const reorderedBucket = [...sameBucket]
      const [draggingItem] = reorderedBucket.splice(draggingIndex, 1)
      reorderedBucket.splice(targetIndex, 0, draggingItem)

      const nextSummaries = [...reorderedBucket, ...otherBucket].sort((left, right) => {
        if (left.pinned !== right.pinned) {
          return left.pinned ? -1 : 1
        }

        return left.pinned === draggingSummary.pinned
          ? reorderedBucket.findIndex((summary) => summary.id === left.id) - reorderedBucket.findIndex((summary) => summary.id === right.id)
          : left.order - right.order
      })

      const normalizedSummaries = nextSummaries.map((summary, index) => ({
        ...summary,
        order: index,
      }))

      if (projectRuntimeMode !== 'directory') {
        setFlowOrders(normalizedSummaries.map((summary) => summary.id))
      }
      return sortBoardSummariesForSidebar(normalizedSummaries)
    })

    queueProjectStructureSync()
  }, [projectRuntimeMode, queueProjectStructureSync])

  return (
    <div
      className={`flow-page${isSidebarCollapsed ? ' flow-page--sidebar-collapsed' : ''}${shellSizeScale < 60 ? ' flow-page--shell-extra-compact' : ''}${isEmbedMode ? ' flow-page--embed' : ''}`}
      style={shellScaleStyle}
    >
      {!isEmbedMode ? (
        <FlowSidebar
          activeFlowId={activeFlowId}
          boardSummaries={visibleBoardSummaries}
          directoryBindingStatus={directoryBindingStatus}
          fileActions={fileActions}
          flowFolders={flowFolders}
          hasFileActions={hasFileActions}
          onCreateBoard={handleCreateBoard}
          onCreateFolder={handleCreateFolder}
          onDeleteBoard={handleDeleteBoard}
          onDeleteFolder={handleDeleteFolder}
          onMoveBoardToFolder={handleMoveBoardToFolder}
          onOpenBoard={handleOpenBoard}
          onRenameBoard={handleRenameBoard}
          onRenameFolder={handleRenameFolder}
          onReorderBoards={handleBoardDrop}
          onToggleBoardPin={handleToggleBoardPin}
          projectRuntimeMode={projectRuntimeMode}
          projectSettingsStats={projectSettingsStats}
          recentLocalFiles={recentLocalFiles}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapsed={() => setIsSidebarCollapsed((current) => !current)}
          sidebarProjectFileName={sidebarProjectFileName}
          sidebarProjectTitle={sidebarProjectTitle}
        />
      ) : null}

      <div className={`flow-page__main${blankLaunchState && !isEmbedMode ? ' flow-page__main--with-start' : ''}`}>
        {blankLaunchState && !isEmbedMode ? (
          <section className="flow-start" aria-label="项目启动">
            <span>{recoveryWasSelected ? '已恢复上次浏览器内容，尚未关联项目目录' : '新建空白项目 · 可直接编辑，或打开已有项目'}</span>
            <button className="primary-button" disabled={!fileActions} onClick={() => { void fileActions?.chooseDirectory() }} type="button">打开项目目录</button>
            {browserRecoverySnapshot && !recoveryWasSelected ? (
              <button className="secondary-button" onClick={restorePreviousBrowserContent} type="button">恢复上次内容</button>
            ) : null}
          </section>
        ) : null}
        {directoryBindingStatus === 'checking' && !activeFlowId ? (
          <div role="status" aria-live="polite">正在读取项目白板…</div>
        ) : null}
        {boardCreateError ? <div role="alert">{boardCreateError}</div> : null}
        <ReactFlowProvider>
          <WhiteboardErrorBoundary
            boardId={activeFlowId}
            key={`${activeFlowId ?? 'empty'}:${isEmbedMode}:${isReadonly}:boundary`}
            projectId={sidebarProjectId}
          >
            <FlowEditor
            boardSummaries={visibleBoardSummaries}
            boardRenameSyncToken={boardRenameSyncToken}
            currentProjectInfo={currentProjectInfo}
            documentSourceEpoch={directoryDocumentEpoch}
            directoryRuntimeState={directoryRuntimeState}
            flowFolders={flowFolders}
            flowId={activeFlowId}
            initialProjectInfoOverride={blankLaunchState?.projectInfo}
            isEmbedMode={isEmbedMode}
            isReadonly={isReadonly || (directoryBindingStatus === 'checking' && !activeFlowId)}
            key={`${activeFlowId ?? 'empty'}:${isEmbedMode}:${isReadonly}`}
            onCreateBoardRequest={handleCreateBoard}
            onRestoreBoardsRequest={handleRestoreBoards}
            collaborationBackup={collaborationBackup}
            onCollaborationContentChange={handleCollaborationContentChange}
            onHistoryBoardLocate={handleHistoryBoardLocate}
            historyLocateRequest={historyLocateRequest}
            onHistoryLocateConsumed={handleHistoryLocateConsumed}
            onDirectoryRuntimeLoad={handleDirectoryRuntimeLoad}
            onDirectoryBindingStatusChange={setDirectoryBindingStatus}
            onLegacyProjectLoad={handleLegacyProjectLoad}
            onDocumentPersist={handleDocumentPersist}
            onFileActionHandleChange={handleRegisterFileActions}
            onLocalFileStateChange={handleLocalFileStateChange}
            onNavigateToBoard={navigateToBoard}
            onProjectSnapshotReplace={applyProjectSnapshotToSidebar}
            getCurrentProjectSnapshot={getCurrentProjectSnapshot}
            projectRuntimeMode={projectRuntimeMode}
            requestedFlowId={queryFlowId}
            transientProjectLaunch={!!blankLaunchState}
            hasPersistedRecovery={(!!blankLaunchState && recoveryWasSelected) || !!projectRecoverySnapshot}
            shellFontScale={shellFontScale}
            shellSizeScale={shellSizeScale}
            onShellFontScaleChange={setShellFontScale}
            onShellSizeScaleChange={setShellSizeScale}
            />
          </WhiteboardErrorBoundary>
        </ReactFlowProvider>
      </div>
    </div>
  )
}
