import type { CollaborationBackupBundle } from '../lib/collaborationBackup'
import { useEffect, useMemo, useState } from 'react'
import type { ProjectRuntimeMode } from '../lib/flowDocumentRuntime'
import {
  getProjectDirectoryBindingPresentation,
  type ProjectDirectoryBindingAction,
  type ProjectDirectoryBindingStatus,
} from '../lib/projectDirectoryBinding'
import {
  WHITEBOARD_ASSET_INDEX_FILENAME,
  WHITEBOARD_ASSETS_DIRECTORY,
  WHITEBOARD_PROJECT_ENTRY_EXTENSION,
  WHITEBOARD_PROJECT_MANIFEST_FILENAME,
} from '../lib/projectManifestStorage'
import type { StoredFlowFolder, StoredFlowSummary } from '../lib/flowStorage'

export const boardDragMimeType = 'application/x-role-flow-board'

export type LocalFileActionHandle = {
  prepareCollaborationNavigation?: () => Promise<void>
  getCollaborationBundle?: () => Promise<CollaborationBackupBundle>
  restoreCollaborationBundle?: (bundle: CollaborationBackupBundle) => Promise<void>
  canAutoBackup?: () => boolean
  createBlankProject: () => void | Promise<void>
  renameProject: (nextProjectTitle: string) => void | Promise<void>
  open: () => void | Promise<void>
  exportBoard: () => void | Promise<void>
  importBoard: () => void | Promise<void>
  importVideo: () => void | Promise<void>
  save: () => void | Promise<void>
  saveIfLinked: () => void | Promise<void>
  markDirty: () => void
  markProjectStructureDirty: () => void
  flushActiveBoardRuntime: (reason?: string) => void
  saveAs: () => void | Promise<void>
  chooseDirectory: () => void | Promise<void>
  reauthorizeDirectory: () => void | Promise<void>
  relinkDirectory: () => void | Promise<void>
  chooseSaveLocation: () => void | Promise<void>
  openRecentProject: (projectId: string, lastFlowId?: string) => void | Promise<void>
}

export type RecentLocalFileEntry = {
  projectId: string
  fileName: string
  updatedAt: string
  lastFlowId?: string
}

type ProjectSettingsStats = {
  boardCount: number
  folderCount: number
  imageAssetCount: number
  videoAssetCount: number
}

type SidebarContextMenu = {
  kind: 'board' | 'folder'
  id: string
  left: number
  top: number
}

type FlowSidebarProps = {
  activeFlowId: string | null
  boardSummaries: StoredFlowSummary[]
  directoryBindingStatus: ProjectDirectoryBindingStatus
  fileActions: LocalFileActionHandle | null
  flowFolders: StoredFlowFolder[]
  hasFileActions: boolean
  projectRuntimeMode: ProjectRuntimeMode
  projectSettingsStats: ProjectSettingsStats
  recentLocalFiles: RecentLocalFileEntry[]
  isCollapsed: boolean
  onToggleCollapsed: () => void
  sidebarProjectFileName: string
  sidebarProjectTitle: string
  onCreateBoard: () => void
  onCreateFolder: () => StoredFlowFolder
  onDeleteBoard: (boardId: string) => void
  onDeleteFolder: (folderId: string) => void
  onMoveBoardToFolder: (boardId: string, folderId?: string) => void
  onOpenBoard: (boardId: string) => void
  onRenameBoard: (boardId: string, nextTitle: string) => void
  onRenameFolder: (folderId: string, nextName: string) => void
  onReorderBoards: (sourceBoardId: string, targetBoardId: string) => void
  onToggleBoardPin: (boardId: string) => void
}

export function FlowSidebar({
  activeFlowId,
  boardSummaries,
  directoryBindingStatus,
  fileActions,
  flowFolders,
  hasFileActions,
  projectRuntimeMode,
  projectSettingsStats,
  recentLocalFiles,
  isCollapsed,
  onToggleCollapsed,
  sidebarProjectFileName,
  sidebarProjectTitle,
  onCreateBoard,
  onCreateFolder,
  onDeleteBoard,
  onDeleteFolder,
  onMoveBoardToFolder,
  onOpenBoard,
  onRenameBoard,
  onRenameFolder,
  onReorderBoards,
  onToggleBoardPin,
}: FlowSidebarProps) {
  const [boardSearch, setBoardSearch] = useState('')
  const [renamingBoardId, setRenamingBoardId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null)
  const [folderRenameDraft, setFolderRenameDraft] = useState('')
  const [collapsedFolderIds, setCollapsedFolderIds] = useState<string[]>([])
  const [sidebarContextMenu, setSidebarContextMenu] = useState<SidebarContextMenu | null>(null)
  const [fileMenuOpen, setFileMenuOpen] = useState(false)
  const [activeFileMenuSection, setActiveFileMenuSection] = useState<'open' | 'save' | 'settings'>('open')
  const [createMenuOpen, setCreateMenuOpen] = useState(false)
  const [projectSettingsOpen, setProjectSettingsOpen] = useState(false)
  const [projectTitleDraft, setProjectTitleDraft] = useState(sidebarProjectTitle)
  const [draggingBoardId, setDraggingBoardId] = useState<string | null>(null)
  const [dragOverBoardId, setDragOverBoardId] = useState<string | null>(null)
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null)

  useEffect(() => {
    setProjectTitleDraft(sidebarProjectTitle)
  }, [sidebarProjectTitle])

  useEffect(() => {
    if (!sidebarContextMenu && !fileMenuOpen && !createMenuOpen && !projectSettingsOpen) {
      return
    }

    function handlePointerDown() {
      setSidebarContextMenu(null)
      setFileMenuOpen(false)
      setCreateMenuOpen(false)
      setProjectSettingsOpen(false)
    }

    window.addEventListener('mousedown', handlePointerDown)
    return () => window.removeEventListener('mousedown', handlePointerDown)
  }, [createMenuOpen, fileMenuOpen, projectSettingsOpen, sidebarContextMenu])

  const filteredBoardSummaries = useMemo(() => {
    const keyword = boardSearch.trim().toLowerCase()

    if (!keyword) {
      return boardSummaries
    }

    return boardSummaries.filter((summary) =>
      summary.title.toLowerCase().includes(keyword) || summary.id.toLowerCase().includes(keyword),
    )
  }, [boardSearch, boardSummaries])

  const pinnedBoardSummaries = useMemo(
    () => filteredBoardSummaries.filter((summary) => summary.pinned),
    [filteredBoardSummaries],
  )
  const regularBoardSummaries = useMemo(
    () => filteredBoardSummaries.filter((summary) => !summary.pinned),
    [filteredBoardSummaries],
  )
  const filteredFolders = useMemo(() => {
    const keyword = boardSearch.trim().toLowerCase()

    if (!keyword) {
      return flowFolders
    }

    return flowFolders.filter((folder) =>
      folder.name.toLowerCase().includes(keyword) ||
      regularBoardSummaries.some((summary) => summary.folderId === folder.id),
    )
  }, [boardSearch, flowFolders, regularBoardSummaries])
  const ungroupedBoardSummaries = useMemo(
    () => regularBoardSummaries.filter(
      (summary) => !summary.folderId || !filteredFolders.some((folder) => folder.id === summary.folderId),
    ),
    [filteredFolders, regularBoardSummaries],
  )

  function cancelRename() {
    setRenamingBoardId(null)
    setRenameDraft('')
    setRenamingFolderId(null)
    setFolderRenameDraft('')
  }

  function commitBoardRename(boardId: string) {
    const nextTitle = renameDraft.trim()

    if (nextTitle) {
      onRenameBoard(boardId, nextTitle)
    }

    cancelRename()
  }

  function commitFolderRename(folderId: string) {
    const nextName = folderRenameDraft.trim()

    if (nextName) {
      onRenameFolder(folderId, nextName)
    }

    cancelRename()
  }

  function clearDragState() {
    setDragOverBoardId(null)
    setDragOverFolderId(null)
    setDraggingBoardId(null)
  }

  function renderBoardItem(summary: StoredFlowSummary) {
    return (
      <div
        className={`flow-sidebar__item${summary.id === activeFlowId ? ' flow-sidebar__item--active' : ''}${dragOverBoardId === summary.id ? ' flow-sidebar__item--drag-over' : ''}`}
        draggable
        key={summary.id}
        onContextMenu={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setSidebarContextMenu({ kind: 'board', id: summary.id, left: event.clientX, top: event.clientY })
        }}
        onDragEnd={clearDragState}
        onDragOver={(event) => {
          event.preventDefault()
          if (draggingBoardId && draggingBoardId !== summary.id) {
            setDragOverBoardId(summary.id)
          }
        }}
        onDragStart={(event) => {
          setDraggingBoardId(summary.id)
          setDragOverBoardId(null)
          event.dataTransfer.effectAllowed = 'copyMove'
          event.dataTransfer.setData(boardDragMimeType, summary.id)
          event.dataTransfer.setData('text/plain', summary.id)
        }}
        onDrop={(event) => {
          event.preventDefault()
          if (draggingBoardId) {
            onReorderBoards(draggingBoardId, summary.id)
          }
          clearDragState()
        }}
      >
        <button className="flow-sidebar__open" onClick={() => onOpenBoard(summary.id)} type="button">
          <div className="flow-sidebar__thumbnail">
            <span className="flow-sidebar__item-title">{summary.title}</span>
          </div>
        </button>

        {renamingBoardId === summary.id ? (
          <input
            autoFocus
            className="flow-sidebar__rename-input"
            onBlur={() => commitBoardRename(summary.id)}
            onChange={(event) => setRenameDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                commitBoardRename(summary.id)
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                cancelRename()
              }
            }}
            value={renameDraft}
          />
        ) : null}
      </div>
    )
  }

  function renderFolderSection(folder: StoredFlowFolder) {
    const folderBoards = regularBoardSummaries.filter((summary) => summary.folderId === folder.id)
    const isCollapsed = collapsedFolderIds.includes(folder.id)

    if (folderBoards.length === 0 && boardSearch.trim()) {
      return null
    }

    return (
      <section
        className={`flow-sidebar__group flow-sidebar__group--folder${dragOverFolderId === folder.id ? ' flow-sidebar__group--drag-over' : ''}`}
        key={folder.id}
        onContextMenu={(event) => {
          event.preventDefault()
          setSidebarContextMenu({ kind: 'folder', id: folder.id, left: event.clientX, top: event.clientY })
        }}
        onDragOver={(event) => {
          event.preventDefault()
          if (draggingBoardId) {
            setDragOverFolderId(folder.id)
          }
        }}
        onDragLeave={() => setDragOverFolderId((current) => current === folder.id ? null : current)}
        onDrop={(event) => {
          event.preventDefault()
          if (draggingBoardId) {
            onMoveBoardToFolder(draggingBoardId, folder.id)
          }
          clearDragState()
        }}
      >
        <div className="flow-sidebar__folder-header">
          {renamingFolderId === folder.id ? (
            <input
              autoFocus
              className="flow-sidebar__rename-input flow-sidebar__rename-input--folder"
              onBlur={() => commitFolderRename(folder.id)}
              onChange={(event) => setFolderRenameDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  commitFolderRename(folder.id)
                }
                if (event.key === 'Escape') {
                  event.preventDefault()
                  cancelRename()
                }
              }}
              value={folderRenameDraft}
            />
          ) : (
            <button
              className="flow-sidebar__folder-title"
              onClick={() => setCollapsedFolderIds((current) =>
                current.includes(folder.id)
                  ? current.filter((value) => value !== folder.id)
                  : [...current, folder.id],
              )}
              type="button"
            >
              <span>{folder.name}</span>
              <span className={`flow-sidebar__folder-chevron${isCollapsed ? ' flow-sidebar__folder-chevron--collapsed' : ''}`} aria-hidden="true">⌄</span>
            </button>
          )}
        </div>
        {!isCollapsed ? <div className="flow-sidebar__group-list">{folderBoards.map(renderBoardItem)}</div> : null}
      </section>
    )
  }

  const contextBoard = sidebarContextMenu?.kind === 'board'
    ? boardSummaries.find((summary) => summary.id === sidebarContextMenu.id) ?? null
    : null
  const contextFolder = sidebarContextMenu?.kind === 'folder'
    ? flowFolders.find((folder) => folder.id === sidebarContextMenu.id) ?? null
    : null
  const directoryBindingPresentation = getProjectDirectoryBindingPresentation(directoryBindingStatus)

  function invokeDirectoryBindingAction(action: ProjectDirectoryBindingAction) {
    if (!fileActions) {
      return
    }

    switch (action) {
      case 'save':
        void fileActions.save()
        return
      case 'reauthorize':
        void fileActions.reauthorizeDirectory()
        return
      case 'relink':
        void fileActions.relinkDirectory()
        return
      case 'choose-save-location':
        void fileActions.chooseSaveLocation()
        return
      case 'none':
        return
    }
  }

  return (
    <div className="flow-sidebar-wrapper">
      <aside className={`flow-sidebar${isCollapsed ? ' flow-sidebar--collapsed' : ''}`}>
        {isCollapsed ? (
          <button
            aria-label="展开侧栏"
            className="flow-sidebar__collapse-toggle"
            onClick={onToggleCollapsed}
            title="展开侧栏"
            type="button"
          >
            <span aria-hidden="true">›</span>
          </button>
        ) : null}
        <div className="flow-sidebar__header">
          <div className="flow-sidebar__header-top" onMouseDown={(event) => event.stopPropagation()}>
            <div className="flow-sidebar__header-actions">
              <button
                aria-label="文件系统"
                className="primary-button flow-sidebar__action-button flow-sidebar__action-button--menu"
                disabled={!hasFileActions}
                onClick={() => {
                  setSidebarContextMenu(null)
                  setCreateMenuOpen(false)
                  setProjectSettingsOpen(false)
                  setActiveFileMenuSection('open')
                  setFileMenuOpen((current) => !current)
                }}
                type="button"
              >
                <span className="flow-sidebar__action-label flow-sidebar__action-label--full">文件系统</span>
                <span className="flow-sidebar__action-label flow-sidebar__action-label--short">文件</span>
                <span className="flow-sidebar__action-caret">{fileMenuOpen ? '▴' : '▾'}</span>
              </button>
              <button
                aria-label="新建"
                className="primary-button flow-sidebar__create flow-sidebar__action-button"
                onClick={() => {
                  setSidebarContextMenu(null)
                  setFileMenuOpen(false)
                  setProjectSettingsOpen(false)
                  setCreateMenuOpen((current) => !current)
                }}
                type="button"
              >
                <span className="flow-sidebar__action-label flow-sidebar__action-label--full">新建</span>
                <span className="flow-sidebar__action-label flow-sidebar__action-label--short">新建</span>
                <span className="flow-sidebar__action-caret">{createMenuOpen ? '▴' : '▾'}</span>
              </button>
              <button
                aria-label="收起侧栏"
                className="flow-sidebar__collapse-toggle"
                onClick={onToggleCollapsed}
                title="收起侧栏"
                type="button"
              >
                <span aria-hidden="true">‹</span>
              </button>
              {createMenuOpen ? (
                <div className="flow-sidebar__create-menu" onMouseDown={(event) => event.stopPropagation()}>
                  <button
                    className="flow-sidebar__file-menu-item"
                    onClick={() => {
                      setCreateMenuOpen(false)
                      onCreateBoard()
                    }}
                    type="button"
                  >
                    <span className="flow-sidebar__file-menu-title">新建白板</span>
                  </button>
                  <button
                    className="flow-sidebar__file-menu-item"
                    onClick={() => {
                      const folder = onCreateFolder()
                      setCreateMenuOpen(false)
                      setCollapsedFolderIds((current) => current.filter((id) => id !== folder.id))
                      setRenamingFolderId(folder.id)
                      setFolderRenameDraft(folder.name)
                    }}
                    type="button"
                  >
                    <span className="flow-sidebar__file-menu-title">新建文件夹</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>
          <div className="flow-sidebar__header-copy">
            <p className="flow-sidebar__eyebrow">项目</p>
            <h2 className="flow-sidebar__title">{sidebarProjectTitle}</h2>
          </div>

          {fileMenuOpen ? (
            <div className="flow-sidebar__file-menu" onMouseDown={(event) => event.stopPropagation()}>
              <div className="flow-sidebar__file-menu-root">
                {(['open', 'save', 'settings'] as const).map((section) => (
                  <button
                    className={`flow-sidebar__file-menu-root-item${activeFileMenuSection === section ? ' flow-sidebar__file-menu-root-item--active' : ''}`}
                    key={section}
                    onClick={() => setActiveFileMenuSection(section)}
                    onMouseEnter={() => setActiveFileMenuSection(section)}
                    type="button"
                  >
                    <span>{section === 'open' ? '打开项目' : section === 'save' ? '保存项目' : '项目设置'}</span>
                    <span className="flow-sidebar__file-menu-arrow">›</span>
                  </button>
                ))}
              </div>
              <div className="flow-sidebar__file-submenu">
                {activeFileMenuSection === 'open' ? (
                  <div className="flow-sidebar__file-menu-section">
                    <p className="flow-sidebar__file-menu-label">打开项目</p>
                    <button className="flow-sidebar__file-menu-item" onClick={() => { setFileMenuOpen(false); void fileActions?.createBlankProject() }} type="button">
                      <span className="flow-sidebar__file-menu-title">新建项目</span>
                      <span className="flow-sidebar__file-menu-meta">选择项目目录</span>
                    </button>
                    <button className="flow-sidebar__file-menu-item" onClick={() => { setFileMenuOpen(false); void fileActions?.open() }} type="button">
                      <span className="flow-sidebar__file-menu-title">选择项目文件</span>
                      <span className="flow-sidebar__file-menu-meta">{WHITEBOARD_PROJECT_ENTRY_EXTENSION}</span>
                    </button>
                    <button className="flow-sidebar__file-menu-item" onClick={() => { setFileMenuOpen(false); void fileActions?.chooseDirectory() }} type="button">
                      <span className="flow-sidebar__file-menu-title">选择项目目录</span>
                      <span className="flow-sidebar__file-menu-meta">{WHITEBOARD_PROJECT_MANIFEST_FILENAME} 所在目录</span>
                    </button>
                    <p className="flow-sidebar__file-menu-sublabel">最近项目</p>
                    {recentLocalFiles.length > 0 ? recentLocalFiles.map((entry) => (
                      <button
                        className={`flow-sidebar__file-menu-item${entry.lastFlowId === activeFlowId ? ' flow-sidebar__file-menu-item--active' : ''}`}
                        key={`${entry.projectId}:${entry.fileName}`}
                        onClick={() => { setFileMenuOpen(false); void fileActions?.openRecentProject(entry.projectId, entry.lastFlowId) }}
                        type="button"
                      >
                        <span className="flow-sidebar__file-menu-title">{entry.fileName}</span>
                        <span className="flow-sidebar__file-menu-meta">{new Date(entry.updatedAt).toLocaleDateString()}</span>
                      </button>
                    )) : <p className="flow-sidebar__file-menu-empty">还没有最近项目</p>}
                  </div>
                ) : null}
                {activeFileMenuSection === 'save' ? (
                  <div className="flow-sidebar__file-menu-section">
                    <p className="flow-sidebar__file-menu-label">保存项目</p>
                    <button
                      className="flow-sidebar__file-menu-item"
                      disabled={!fileActions || directoryBindingPresentation.action === 'none'}
                      onClick={() => {
                        setFileMenuOpen(false)
                        invokeDirectoryBindingAction(directoryBindingPresentation.action)
                      }}
                      type="button"
                    >
                      <span className="flow-sidebar__file-menu-title">{directoryBindingPresentation.actionLabel}</span>
                      <span className="flow-sidebar__file-menu-meta">{directoryBindingPresentation.statusLabel}</span>
                    </button>
                    {directoryBindingStatus === 'storage-error' ? (
                      <button className="flow-sidebar__file-menu-item" disabled={!fileActions} onClick={() => { setFileMenuOpen(false); void fileActions?.relinkDirectory() }} type="button">
                        <span className="flow-sidebar__file-menu-title">重新关联项目目录</span>
                      </button>
                    ) : null}
                    <button className="flow-sidebar__file-menu-item" onClick={() => { void fileActions?.saveAs(); setFileMenuOpen(false) }} type="button">
                      <span className="flow-sidebar__file-menu-title">项目另存为</span>
                    </button>
                  </div>
                ) : null}
                {activeFileMenuSection === 'settings' ? (
                  <div className="flow-sidebar__file-menu-section">
                    <p className="flow-sidebar__file-menu-label">项目设置</p>
                    <button className="flow-sidebar__file-menu-item" onClick={() => { setFileMenuOpen(false); setProjectTitleDraft(sidebarProjectTitle); setProjectSettingsOpen(true) }} type="button">
                      <span className="flow-sidebar__file-menu-title">打开设置面板</span>
                    </button>
                    <button
                      className="flow-sidebar__file-menu-item"
                      disabled={!fileActions || directoryBindingPresentation.action === 'none'}
                      onClick={() => {
                        setFileMenuOpen(false)
                        invokeDirectoryBindingAction(directoryBindingPresentation.action)
                      }}
                      type="button"
                    >
                      <span className="flow-sidebar__file-menu-title">{directoryBindingPresentation.actionLabel}</span>
                    </button>
                    {directoryBindingStatus === 'storage-error' ? (
                      <button className="flow-sidebar__file-menu-item" disabled={!fileActions} onClick={() => { setFileMenuOpen(false); void fileActions?.relinkDirectory() }} type="button">
                        <span className="flow-sidebar__file-menu-title">重新关联项目目录</span>
                      </button>
                    ) : null}
                    <div className="flow-sidebar__file-menu-note">
                      <span className="flow-sidebar__file-menu-meta">{sidebarProjectFileName || '当前还未关联项目目录'}</span>
                      <span className="flow-sidebar__file-menu-meta">{directoryBindingPresentation.statusLabel}</span>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {projectSettingsOpen ? (
            <div className="flow-sidebar__settings-panel" onMouseDown={(event) => event.stopPropagation()}>
              <div className="flow-sidebar__settings-header">
                <div>
                  <p className="flow-sidebar__file-menu-label">项目设置</p>
                  <h3 className="flow-sidebar__settings-title">{sidebarProjectTitle}</h3>
                </div>
                <button aria-label="关闭项目设置" className="flow-sidebar__settings-close" onClick={() => setProjectSettingsOpen(false)} type="button">×</button>
              </div>
              <div className="flow-sidebar__settings-name-form">
                <label className="flow-sidebar__settings-label" htmlFor="flow-project-title-input">项目名称</label>
                <input
                  className="flow-sidebar__settings-input"
                  id="flow-project-title-input"
                  onChange={(event) => setProjectTitleDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      void fileActions?.renameProject(projectTitleDraft)
                    }
                    if (event.key === 'Escape') {
                      event.preventDefault()
                      setProjectTitleDraft(sidebarProjectTitle)
                    }
                  }}
                  type="text"
                  value={projectTitleDraft}
                />
                <button
                  className="flow-sidebar__file-menu-item"
                  disabled={!projectTitleDraft.trim() || projectTitleDraft.trim() === sidebarProjectTitle}
                  onClick={() => void fileActions?.renameProject(projectTitleDraft)}
                  type="button"
                >
                  <span className="flow-sidebar__file-menu-title">保存项目名称</span>
                </button>
              </div>
              <div className="flow-sidebar__settings-grid">
                <span>项目模式</span><strong>{projectRuntimeMode === 'directory' ? '目录项目' : '本地缓存项目'}</strong>
                <span>项目入口</span><strong>{sidebarProjectFileName || WHITEBOARD_PROJECT_MANIFEST_FILENAME}</strong>
                <span>项目目录</span><strong>{directoryBindingPresentation.statusLabel}</strong>
                <span>资产索引</span><strong>{WHITEBOARD_ASSETS_DIRECTORY}/{WHITEBOARD_ASSET_INDEX_FILENAME}</strong>
                <span>白板 / 文件夹</span><strong>{projectSettingsStats.boardCount} / {projectSettingsStats.folderCount}</strong>
                <span>图片 / 视频资产</span><strong>{projectSettingsStats.imageAssetCount} / {projectSettingsStats.videoAssetCount}</strong>
              </div>
              <div className="flow-sidebar__settings-actions">
                <button
                  className="flow-sidebar__file-menu-item"
                  disabled={!fileActions || directoryBindingPresentation.action === 'none'}
                  onClick={() => {
                    setProjectSettingsOpen(false)
                    invokeDirectoryBindingAction(directoryBindingPresentation.action)
                  }}
                  type="button"
                >
                  <span className="flow-sidebar__file-menu-title">{directoryBindingPresentation.actionLabel}</span>
                </button>
                {directoryBindingStatus === 'storage-error' ? (
                  <button className="flow-sidebar__file-menu-item" disabled={!fileActions} onClick={() => { setProjectSettingsOpen(false); void fileActions?.relinkDirectory() }} type="button">
                    <span className="flow-sidebar__file-menu-title">重新关联项目目录</span>
                  </button>
                ) : null}
                <button className="flow-sidebar__file-menu-item" onClick={() => { void fileActions?.saveAs(); setProjectSettingsOpen(false) }} type="button">
                  <span className="flow-sidebar__file-menu-title">项目另存为</span>
                </button>
              </div>
            </div>
          ) : null}

          <input className="flow-sidebar__search" onChange={(event) => setBoardSearch(event.target.value)} placeholder="搜索画布" type="search" value={boardSearch} />
        </div>

        <div className="flow-sidebar__list">
          {pinnedBoardSummaries.length > 0 ? (
            <section className="flow-sidebar__group">
              <p className="flow-sidebar__group-label">置顶</p>
              <div className="flow-sidebar__group-list">{pinnedBoardSummaries.map(renderBoardItem)}</div>
            </section>
          ) : null}
          {filteredFolders.map(renderFolderSection)}
          {ungroupedBoardSummaries.length > 0 ? (
            <section className="flow-sidebar__group">
              <p className="flow-sidebar__group-label">其他</p>
              <div
                className={`flow-sidebar__group-list${dragOverFolderId === '__root__' ? ' flow-sidebar__group-list--drag-over' : ''}`}
                onDragOver={(event) => { event.preventDefault(); if (draggingBoardId) setDragOverFolderId('__root__') }}
                onDragLeave={() => setDragOverFolderId((current) => current === '__root__' ? null : current)}
                onDrop={(event) => {
                  event.preventDefault()
                  if (draggingBoardId) {
                    onMoveBoardToFolder(draggingBoardId)
                  }
                  clearDragState()
                }}
              >
                {ungroupedBoardSummaries.map(renderBoardItem)}
              </div>
            </section>
          ) : null}
          {filteredBoardSummaries.length === 0 ? <div className="flow-sidebar__empty">没有找到匹配的画布</div> : null}
        </div>

        {sidebarContextMenu ? (
          <div className="flow-sidebar__context-menu" onMouseDown={(event) => event.stopPropagation()} style={{ left: sidebarContextMenu.left, top: sidebarContextMenu.top }}>
            {contextFolder ? (
              <>
                <button className="flow-sidebar__context-item" onClick={() => { setRenamingFolderId(contextFolder.id); setFolderRenameDraft(contextFolder.name); setSidebarContextMenu(null) }} type="button">重命名</button>
                <button className="flow-sidebar__context-item flow-sidebar__context-item--danger" onClick={() => { onDeleteFolder(contextFolder.id); setSidebarContextMenu(null) }} type="button">删除文件夹</button>
              </>
            ) : null}
            {contextBoard ? (
              <>
                <button className="flow-sidebar__context-item" onClick={() => { onToggleBoardPin(contextBoard.id); setSidebarContextMenu(null) }} type="button">{contextBoard.pinned ? '取消置顶' : '置顶'}</button>
                <button className="flow-sidebar__context-item" onClick={() => { setRenamingBoardId(contextBoard.id); setRenameDraft(contextBoard.title); setSidebarContextMenu(null) }} type="button">重命名</button>
                {contextBoard.folderId ? <button className="flow-sidebar__context-item" onClick={() => { onMoveBoardToFolder(contextBoard.id); setSidebarContextMenu(null) }} type="button">移出文件夹</button> : null}
                <button className="flow-sidebar__context-item flow-sidebar__context-item--danger" onClick={() => { onDeleteBoard(contextBoard.id); setSidebarContextMenu(null) }} type="button">删除</button>
              </>
            ) : null}
          </div>
        ) : null}
      </aside>
    </div>
  )
}
