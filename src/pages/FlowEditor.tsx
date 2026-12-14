import { copyCollaborationProjectHistory } from '../lib/copyCollaborationProjectHistory'
import { collaborationHistoryStore } from '../lib/collaborationHistory'
import { getCollaborationBackupDirectory, setCollaborationBackupDirectory } from '../lib/collaborationBackup'
import { CollaborationHistoryPanel } from '../components/CollaborationHistoryPanel'
import { GroupCollaborationPanel } from '../components/GroupCollaborationPanel'
import { CanvasSearchPanel } from '../components/CanvasSearchPanel'
import type { CanvasSearchResult } from '../lib/canvasSearch'
import { useCollaborationHistory } from '../hooks/useCollaborationHistory'
import type { CollaborationBackupController } from '../hooks/useCollaborationBackup'
import { collectCollaborationMedia } from '../lib/collaborationMedia'
import { cloneCollaborationRecovery } from '../lib/collaborationRecovery'
import type { CollaborationBackupBundle } from '../lib/collaborationBackup'
import type { CollaborationHistoryEntry } from '../lib/collaborationHistory'
import { prepareClipboardMedia } from '../lib/prepareClipboardMedia'
import { createViewportCulling, shouldRefreshViewportShell, type ViewportCullingRect } from '../lib/viewportCulling'
import { observeResizeInFrame } from '../lib/frameResizeObserver'
import { getConnectionTargetHandle, getNearbyConnectionTarget } from '../lib/connectionTargets'
import { createNodeMeasurementQueue } from '../lib/nodeMeasurementQueue'
import { CanvasDetailStoreProvider, createCanvasDetailStore } from '../components/canvasDetailStore'
import { readCanvasImage } from '../lib/canvasAgentMedia'
import type { CanvasAgentState } from '../lib/canvasAgent'
import { flushSync } from 'react-dom'
import { useCanvasAgent } from '../hooks/useCanvasAgent'
import { useEditorOperationScope } from '../hooks/useEditorOperationScope'
import { EdgeLabelEditor } from '../components/EdgeLabelEditor'
import { AudioProductionPanel } from '../components/AudioProductionPanel'
import { normalizeAudioProduction, type AudioProductionData, type AudioProductionNodeData } from '../lib/audioProductionTypes'
import { buildAudioCandidateOutput } from '../lib/audioProductionNodes'
import { collectAudioAssetsForSave, importAudioAssets } from '../lib/audioAssetStorage'
import { useAudioProductionController } from '../hooks/useAudioProductionController'
/* eslint-disable react-refresh/only-export-components -- compatibility exports remain while callers migrate to editorPreferences */
import { FlowEditorToolsPanel } from '../components/FlowEditorToolsPanel'
import {
  shellFontScaleStorageKey, shellSizeScaleStorageKey, defaultShellFontScale, defaultShellSizeScale,
  shellFontScaleMin, shellFontScaleMax, shellSizeScaleMin, shellSizeScaleMax, shellScaleStep, toneOptions,
} from '../lib/editorPreferences'
export { shellFontScaleStorageKey, shellSizeScaleStorageKey, defaultShellFontScale, defaultShellSizeScale } from '../lib/editorPreferences'
import { useBoardHistory, type BoardHistoryEntry } from '../hooks/useBoardHistory'
import { useProjectSaveSession } from '../hooks/useProjectSaveSession'
import { restoreCodexNodeAfterSessionEnd, useCodexNodeController } from '../hooks/useCodexNodeController'
import { useBoardMediaLoading, useBoardMediaState } from '../hooks/useBoardMedia'
import { VideoGenerationPanel } from '../components/VideoGenerationPanel'
import { normalizeVideoGeneration, type VideoGenerationData } from '../lib/jimengGeneration'
import { nanoid } from 'nanoid'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type DragEvent as ReactDragEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type SetStateAction } from 'react'
import ReactFlow, {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  reconnectEdge,
  Background,
  BackgroundVariant,
  Controls,
  getNodesBounds,
  getViewportForBounds,
  MarkerType,
  SelectionMode,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type OnConnectStartParams,
  type OnSelectionChangeParams,
  type Viewport,
  type XYPosition,
  useReactFlow,
  useStoreApi,
} from 'reactflow'
import 'reactflow/dist/style.css'
import { type AudioNodeData } from '../components/AudioNode'
import { useAppTheme } from '../components/useAppTheme'
import { type EditableTextNodeData, type NodeTone, type PromptTextBlock } from '../components/EditableTextNode'
import { type GroupFrameNodeData } from '../components/GroupFrameNode'
import { type DiagramNodeData } from '../components/DiagramNode'
import { DiagramDocumentPanel } from '../components/DiagramDocumentPanel'
import { diagramDocumentsMatch } from '../lib/diagramDocumentConflict'
import { DiagramGuides } from '../components/DiagramGuides'
import { mediaNodePresentation } from '../lib/mediaNodePresentation'
import { collectDiagramImageAssetIds, normalizeDiagramDocument, type DiagramDocument } from '../lib/diagramDocument'
import { alignDiagramChanges, type DiagramGuide } from '../lib/diagramAlignment'
import { type ImageNodeData, type ImageToolMode } from '../components/ImageNode'
import { normalizeImageAnnotations, type ImageAnnotations } from '../lib/imageAnnotations'
import { type BoardReferenceNodeData } from '../components/BoardReferenceNode'
import {
  BoardViewerOverlay,
  ImageViewerOverlay,
  type ImageViewerState,
  type VideoViewerState,
  VideoViewerOverlay,
  type BoardViewerState,
} from '../components/MediaViewerOverlays'
import {
  createMediaRuntimeStore,
  MediaRuntimeStoreProvider,
  type MediaPerformancePhase,
} from '../components/mediaRuntimeStore'
import {
  createNodeVisualInteractionStore,
  NodeVisualInteractionStoreProvider,
} from '../components/nodeVisualInteractionStore'
import {
  beginDragRenderVerification,
  beginPanRenderVerification,
  clearPanRenderVerification,
  clearDragRenderVerification,
  setPanRenderVerificationPhase,
  updatePanRenderVerification,
  updateDragRenderVerification,
} from '../components/dragRenderVerification'
import {
  recordCanvasInteractionPhaseDiagnostic,
  recordCanvasMemoryDiagnostic,
  recordCanvasPerformanceDiagnostic,
  recordCanvasVisibilityDiagnostic,
} from '../components/canvasPerformanceDiagnostics'
import {
  flowDefaultEdgeOptions,
  flowEdgeTypes,
  flowNodeTypes,
  flowProOptions,
} from '../components/flowReactConfig'
import { type VideoNodeData } from '../components/VideoNode'
import {
  buildCustomCanvasColorState,
  canvasColorOptions,
  getCanvasColorOption,
  getCustomCanvasHex,
  hsvToRgb,
  isDarkCanvasColor,
  normalizeCanvasColorValue,
  normalizeHexColor,
  rgbToHex,
  type CanvasColorValue,
  type CustomCanvasColorState,
} from '../lib/canvasColor'
import {
  applyNodePositionHistory,
  createNodePositionHistoryPlan,
  createNodeDragRuntimePatch,
  type NodeDragRuntimePatch,
  type NodePositionHistoryEntry,
} from '../lib/nodePositionHistory'
import { applyNodeDataHistory, type ContentHistoryEntry, type HistoryDataPatch } from '../lib/textEditHistory'
import { shouldFocusWhiteboardCanvas } from '../lib/whiteboardKeyboardFocus'
import { resolveGroupingShortcut } from '../lib/groupingShortcut'
import { fitGroupsAroundChildren as fitGroupGeometry } from '../lib/groupGeometry'
import {
  createImageAssetFromDataUrl,
  createImageAssetFromFile,
  exportImageAssetBundle,
  importImageAssetBundle,
  type StoredImageAssetRecord,
} from '../lib/imageAssetStorage'
import {
  buildAttachedAudioNode,
  buildAttachedImageNode,
  buildAttachedVideoNode,
  fitAudioNodeSize,
  fitImageNodeSize,
  fitVideoNodeSize,
  toStoredAudioNode,
  toStoredImageNode,
  toStoredVideoNode,
} from '../lib/mediaNodeBuilders'
import {
  parseLegacyProjectFile,
  loadProjectAssetsById,
  readProjectAssetIdsFromDirectory,
  readProjectBinaryAssetsFromDirectory,
  type LoadedProjectDirectory,
  type PortableProjectBinaryAssetRecord,
} from '../lib/projectDirectoryStorage'
import {
  LegacyMigrationMissingAssetsError,
  formatLegacyMigrationMissingAssets,
  hydrateProjectBinaryAssetSources,
  legacyMigrationMissingAssetKey,
  migrateLegacyProjectToCurrentFormat,
  requiresCurrentProjectMigration,
  type LegacyMigrationReplacementMap,
} from '../lib/legacyProjectMigration'
import type {
  CreateProjectResult,
  OpenProjectDirectoryOptions,
  OpenProjectResult,
  ProjectPathConflict,
} from '../lib/browserProjectDirectorySafety'
import {
  initializeHostProjectDirectory,
  loadHostProjectAssetsById,
  loadProjectFromHostRoot,
  type LoadedHostProjectDirectory,
} from '../lib/hostProjectStorage'
import {
  saveCurrentProjectToHost,
  type SavePerformanceLogger,
  type SaveProjectResult,
  type SaveWarning,
} from '../lib/projectPersistenceService'
import {
  acknowledgeProjectAssetStaging,
  selectProjectAssetIdsForSave,
  snapshotProjectAssetStaging,
  stageProjectAssets,
} from '../lib/projectAssetStaging'
import {
  findUnportableAssetReferences,
  formatUnportableAssetWarning,
} from '../lib/projectAssetIntegrity'
import { createWebProjectLayerSystem } from '../lib/webProjectLayerSystem'
import {
  buildBoardDocumentSnapshot,
  commitBoardDocumentSnapshotToRuntime,
  commitBoardNodePositionsPatchToRuntime,
  commitBoardViewportPatchToRuntime,
  normalizePersistentEdges,
  normalizePersistentNodes,
} from '../lib/boardRuntimeSnapshot'
import { webRuntimeKernel } from '../runtime/webRuntimeKernel'
import {
  type PendingSave,
} from '../lib/saveCoordinator'
import { currentSaveSessionId, isCurrentSaveSession, projectSaveSession, type LinkedProjectSaveError, type LinkedProjectSaveResult } from '../lib/projectSaveSession'
import { SaveFeedback } from '../components/SaveFeedback'
import {
  getDraggedImageUrls, getImageDragPayload, getVideoDragPayload, imageFileAccept,
  inferImageMimeType, inferVideoMimeType, isLikelyImageFilename,
  pickImportableImageFiles, pickImportableVideoFiles,
} from '../lib/mediaImport'
import { createPersistenceRevisionPlan } from '../lib/documentRevision'
import {
  applyDragOverlay,
  finalizeDragInteraction,
  type DragInteractionState,
} from '../lib/dragInteraction'
import {
  createActiveSelectionDrag,
  finalizeSelectionDragNodes,
  hasSelectionDragEndSignal,
  updateActiveSelectionDrag,
  type ActiveSelectionDrag,
} from '../lib/selectionDragInteraction'
import { hasPersistentEdgeMutation, hasPersistentNodeMutation } from '../lib/nodeChangePersistence'
import { reconcileSavedProjectWithRuntime } from '../lib/saveRuntimeReconciliation'
import {
  detectWebSaveCapability,
  formatWebSaveFailureMessage,
  getWebSaveCapabilityMessage,
  type WebSaveCapability,
} from '../lib/webCapability'
import {
  getFlowDocument,
  getActiveDirectoryBinding,
  setFlowDocument,
  type DirectoryRuntimeState,
  type ProjectRuntimeMode,
} from '../lib/flowDocumentRuntime'
import {
  WHITEBOARD_PROJECT_ENTRY_EXTENSION,
  parseProjectManifestContent,
} from '../lib/projectManifestStorage'
import {
  createVideoAssetFromFile,
  exportVideoAssetBundle,
  getVideoAssets,
  importVideoAssetBundle,
  type PortableVideoAssetRecord,
} from '../lib/videoAssetStorage'
import {
  completeAnytypeAuth,
  getAnytypeStatus,
  listAnytypeSpaces,
  startAnytypeAuth,
  syncFlowToAnytype,
  type AnytypeBridgeStatus,
  type AnytypeSpace,
} from '../lib/anytypeBridgeClient'
import {
  readAnytypeFlowBinding,
  writeAnytypeFlowBinding,
  type AnytypeFlowBinding,
} from '../lib/anytypeSyncStorage'
import {
  DEFAULT_CODEX_NODE_DATA,
  normalizeStoredCodexNodeData,
  toStoredCodexNodeData,
  type CodexNodeData,
  type StoredCodexNodeData,
} from '../lib/codexNodeTypes'
import {
  type StoredAudioNodeData,
  createFlowDocument,
  listFlowDocuments,
  parseFlowDocumentInput,
  normalizeEditableData,
  normalizeDiagramNodeData,
  replaceFlowProjectSnapshot,
  sanitizeStoredNodeHierarchy,
  type StoredFlowDocument,
  type StoredFlowFolder,
  type StoredFlowProjectSnapshot,
  type StoredEditableNodeData,
  type StoredFlowSummary,
  type StoredBoardNodeData,
  type StoredImageNodeData,
  type StoredImageOverlayStroke,
  type StoredGroupNodeData,
  type StoredNodeData,
  type StoredDiagramNodeData,
  type DiagramNodeKind,
  type StoredVideoNodeData,
} from '../lib/flowStorage'
import {
  deleteProjectFileHandle,
  deleteWorkspaceDirectoryHandle,
  getProjectFileHandle,
  getRecentProjectDirectoryHandle,
  getRecentProjectFileHandle,
  setProjectFileHandle,
  setRecentProjectFileHandle,
} from '../lib/localFileHandleStorage'
import {
  isDirectoryHandleEmpty,
  getProjectDirectoryBindingPresentation,
  pickProjectDirectory,
  registerProjectDirectoryBinding,
  requestProjectDirectoryWritePermission,
  reauthorizeProjectDirectoryBinding,
  restoreProjectDirectoryBinding,
  validateProjectDirectoryBinding,
  type ProjectDirectoryBindingResult,
  type ProjectDirectoryBindingStatus,
} from '../lib/projectDirectoryBinding'
import { getDesktopHost, type ProjectRootToken } from '../platform'
import {
  boardDragMimeType,
  type LocalFileActionHandle,
  type RecentLocalFileEntry,
} from './FlowSidebar'

const defaultNodeWidth = 280
const defaultNodeHeight = 150
const defaultImageNodeWidth = 320
const defaultImageNodeHeight = 220
const defaultVideoNodeWidth = 360
const defaultVideoNodeHeight = 236
const defaultGroupWidth = 360
const defaultGroupHeight = 260
const collapsedGroupMinWidth = 320
const collapsedGroupMaxWidth = 420
const collapsedGroupMinHeight = 112
const collapsedGroupMaxHeight = 148
const autosaveDelayMs = 5 * 60 * 1000
const groupFrameZIndex = 1
const groupedEdgeZIndex = 1200
const groupedChildZIndex = 2000
const nodeCreationGap = 88
const emptyFlowDocument: StoredFlowDocument = {
  id: '',
  title: '',
  updatedAt: new Date(0).toISOString(),
  canvasColor: 'mist',
  nodes: [],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
}
const groupPaddingX = 28
const groupPaddingTop = 108
const groupPaddingBottom = 28
const videoPreviewConcurrencyLimit = 2
const mediaInteractionSettleDelayMs = 220
const interactionVisualSimplificationFlag = 'role-flow:disable-interaction-visual-simplification'
const viewportZoomInteractionEpsilon = 0.0001
const panMouseButtons = [1]



function QuickbarIcon({ kind }: { kind: 'text' | 'image' | 'video' | 'codex' | 'diagram' | 'palette' }) {
  if (kind === 'text') {
    return (
      <svg aria-hidden="true" className="flow-quickbar__svg" viewBox="0 0 24 24">
        <path d="M5 5h14" />
        <path d="M12 5v14" />
        <path d="M8 19h8" />
      </svg>
    )
  }

  if (kind === 'image') {
    return (
      <svg aria-hidden="true" className="flow-quickbar__svg" viewBox="0 0 24 24">
        <rect x="4" y="5" width="16" height="14" rx="3" />
        <path d="m7 16 4-4 3 3 2-2 3 3" />
        <circle cx="15.5" cy="9.5" r="1.5" />
        <path d="M18.5 4.5v4" />
        <path d="M16.5 6.5h4" />
      </svg>
    )
  }

  if (kind === 'video') {
    return (
      <svg aria-hidden="true" className="flow-quickbar__svg" viewBox="0 0 24 24">
        <rect x="4" y="6" width="12" height="12" rx="3" />
        <path d="m16 10 4-2.5v9L16 14" />
        <path d="M10 9.5v5l4-2.5-4-2.5Z" />
      </svg>
    )
  }

  if (kind === 'codex') {
    return (
      <svg aria-hidden="true" className="flow-quickbar__svg" viewBox="0 0 24 24">
        <path d="M7 5h10" />
        <path d="M7 19h10" />
        <path d="M5 8.5 3 12l2 3.5" />
        <path d="m19 8.5 2 3.5-2 3.5" />
        <path d="M10 15 14 9" />
      </svg>
    )
  }

  if (kind === 'diagram') {
    return (
      <svg aria-hidden="true" className="flow-quickbar__svg" viewBox="0 0 24 24">
        <rect x="2.5" y="7" width="7" height="7" rx="1.5" />
        <rect x="14.5" y="7" width="7" height="7" rx="1.5" />
        <path d="M9.5 10.5h5m-2-2 2 2-2 2M2 18h20" />
      </svg>
    )
  }

  return (
    <svg aria-hidden="true" className="flow-quickbar__svg" viewBox="0 0 24 24">
      <path d="M12 4a8 8 0 1 0 8 8 2.4 2.4 0 0 1-2.4 2.4h-1.2a2.4 2.4 0 0 0-2.4 2.4 2.1 2.1 0 0 1-2 2.2" />
      <circle cx="8" cy="10" r="1" />
      <circle cx="11" cy="7.5" r="1" />
      <circle cx="15" cy="8.5" r="1" />
      <circle cx="7.5" cy="14" r="1" />
    </svg>
  )
}

function EdgeToolbarIcon({ kind }: { kind: 'curve' | 'orthogonal' | 'straight' | 'delete' }) {
  if (kind === 'curve') {
    return (
      <svg aria-hidden="true" className="edge-toolbar__icon" viewBox="0 0 24 24">
        <path d="M4 17c4 0 4-10 8-10s4 10 8 10" />
      </svg>
    )
  }

  if (kind === 'orthogonal') {
    return (
      <svg aria-hidden="true" className="edge-toolbar__icon" viewBox="0 0 24 24">
        <path d="M4 17h6V7h10" />
      </svg>
    )
  }

  if (kind === 'straight') {
    return (
      <svg aria-hidden="true" className="edge-toolbar__icon" viewBox="0 0 24 24">
        <path d="m5 17 14-10" />
      </svg>
    )
  }

  return (
    <svg aria-hidden="true" className="edge-toolbar__icon" viewBox="0 0 24 24">
      <path d="M5 7h14" />
      <path d="M9 7V5h6v2" />
      <path d="m7 7 1 12h8l1-12" />
      <path d="M10 10v6M14 10v6" />
    </svg>
  )
}

function ThemeToggleIcon({ theme }: { theme: 'light' | 'dark' }) {
  if (theme === 'dark') {
    return (
      <svg aria-hidden="true" className="flow-theme-toggle__icon" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42" />
      </svg>
    )
  }

  return (
    <svg aria-hidden="true" className="flow-theme-toggle__icon" viewBox="0 0 24 24">
      <path d="M20.3 15.2A8.5 8.5 0 0 1 8.8 3.7 8.5 8.5 0 1 0 20.3 15.2Z" />
    </svg>
  )
}

type FlowSnapshot = {
  title: string
  canvasColor: CanvasColorValue
  nodes: Array<Node<StoredNodeData>>
  edges: Edge[]
}

type FlowHistoryEntry = BoardHistoryEntry<FlowSnapshot>

type BoardRuntimeSnapshot = FlowSnapshot & {
  viewport: Viewport
  activeBoardId: string
  fallbackTitle: string
  hasActiveBoard: boolean
}

type FlowClipboardPayload = {
  format: 'flow-whiteboard-selection-v1'
  sourceFlowId: string
  copiedAt: string
  bounds: {
    x: number
    y: number
    width: number
    height: number
  }
  nodes: Array<Node<StoredNodeData>>
  edges: Edge[]
}

type FlowNodeData = AudioProductionNodeData | AudioNodeData | EditableTextNodeData | ImageNodeData | VideoNodeData | CodexNodeData | BoardReferenceNodeData | GroupFrameNodeData | DiagramNodeData | VideoGenerationData
type AttachNodeHandlersOptions = {
  readOnly: boolean
  resetCodexExecution?: boolean
  isCodexExecutionActive?: (nodeId: string) => boolean
  onTitleChange: (nodeId: string, nextValue: string) => void
  onAudioTitleChange: (nodeId: string, nextValue: string) => void
  onContentChange: (nodeId: string, nextValue: string) => void
  onPromptBlocksChange: (nodeId: string, nextValue: PromptTextBlock[]) => void
  onImageTitleChange: (nodeId: string, nextValue: string) => void
  onImageOverlayChange: (nodeId: string, nextValue: StoredImageOverlayStroke[]) => void
  onImageToolChange: (nodeId: string, nextValue: ImageToolMode) => void
  onImageViewerOpen: (nodeId: string) => void
  onVideoTitleChange: (nodeId: string, nextValue: string) => void
  onVideoViewerOpen: (nodeId: string) => void
  onVideoHoverChange: (nodeId: string, hovered: boolean) => void
  onVideoResizeStateChange: (nodeId: string, nextValue: boolean) => void
  onImageResizeStateChange: (nodeId: string, nextValue: boolean) => void
  onBoardPreview: (boardId: string) => void
  onBoardOpen: (boardId: string) => void
  onEditStart: (nodeId: string) => void
  onEditEnd: () => void
  onGroupTitleChange: (nodeId: string, nextValue: string) => void
  onGroupFillChange: (nodeId: string, nextValue: string) => void
  onAddDiagramNode: (groupId: string, kind: DiagramNodeKind) => void
  onOpenDiagramDocument: (nodeId: string) => void
  onGroupCollapseToggle: (nodeId: string) => void
  onCodexRun: (nodeId: string) => void
  onCodexDataChange: (nodeId: string, patch: Partial<CodexNodeData>) => void
}
type ActiveImageToolState = {
  nodeId: string
  mode: Exclude<ImageToolMode, null>
}

type HoverInteractionState = {
  activeMediaNodeId: string | null
  hoveredVideoNodeIds: string[]
}

function normalizeShellScale(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) {
    return fallback
  }

  return Math.min(max, Math.max(min, Math.round(value / shellScaleStep) * shellScaleStep))
}

export function normalizeShellFontScale(value: number) {
  return normalizeShellScale(value, shellFontScaleMin, shellFontScaleMax, defaultShellFontScale)
}

export function normalizeShellSizeScale(value: number) {
  return normalizeShellScale(value, shellSizeScaleMin, shellSizeScaleMax, defaultShellSizeScale)
}

function getInitialShellScale(storageKey: string, normalize: (value: number) => number, fallback: number) {
  if (typeof window === 'undefined') {
    return fallback
  }

  const storedValue = window.localStorage.getItem(storageKey)

  if (storedValue !== null) {
    const storedScale = Number(storedValue)
    if (Number.isFinite(storedScale)) {
      return normalize(storedScale)
    }
  }

  return fallback
}

export function getInitialShellFontScale() {
  return getInitialShellScale(shellFontScaleStorageKey, normalizeShellFontScale, defaultShellFontScale)
}

export function getInitialShellSizeScale() {
  return getInitialShellScale(shellSizeScaleStorageKey, normalizeShellSizeScale, defaultShellSizeScale)
}

type ConnectionInteractionState = {
  previewTargetId: string | null
}

type InteractionState = {
  drag: DragInteractionState | null
}

type PositionNodeChange = Extract<NodeChange, { type: 'position' }>

type ClipboardImagePayload = {
  assetId?: string
  imageSrc?: string
  naturalWidth: number
  naturalHeight: number
  title: string
}

type ClipboardVideoPayload = {
  assetId: string
  posterSrc: string
  naturalWidth: number
  naturalHeight: number
  duration: number
  title: string
}

type PortableFlowFile = {
  format: 'role-flow-file-v2'
  document: StoredFlowDocument
  assets?: StoredImageAssetRecord[]
  videoAssets?: PortableVideoAssetRecord[]
}

type EdgeLabelEditState = {
  edgeId: string
  initialValue: string
  source: string
  target: string
  sourceHandle?: string | null
  targetHandle?: string | null
  projectId: string
  boardId: string
} | null

type EdgeToolbarState = {
  edgeId: string
  left: number
  top: number
} | null

type SavePerfLabel = 'manual-save' | 'autosave' | 'save-before-board-switch' | 'save-before-close'

type SavePerfLogger = SavePerformanceLogger & {
  end(details?: Record<string, unknown>): void
  updateContext(details: Record<string, unknown>): void
}

type AutosaveStatus =
  | { kind: 'idle' }
  | { kind: 'pending'; dueAt: number }
  | { kind: 'saving' }
  | { kind: 'deferred'; reason: 'interaction' | 'newer-edits' }
  | { kind: 'conflict'; message: string }
  | { kind: 'failed'; message: string }

type PersistProjectToLinkedFileOptions = {
  saveAs?: boolean
  mode?: 'manual' | 'auto'
  allowDirectoryPicker?: boolean
  directoryHandleOverride?: FileSystemDirectoryHandle
  projectIdOverride?: string
  projectTitleOverride?: string
  perfLabel?: SavePerfLabel
  perfLogger?: SavePerfLogger
}

export type WebProjectSaveReason = 'autosave' | 'manual' | 'board-switch' | 'project-structure' | 'first-save' | 'save-as'

export function shouldSkipIncrementalProjectSave(options: {
  saveAs: boolean
  dirtyBoardCount: number
  stagedAssetCount: number
  projectStructureDirty: boolean
}) {
  return !options.saveAs
    && options.dirtyBoardCount === 0
    && options.stagedAssetCount === 0
    && !options.projectStructureDirty
}

let latestProjectSaveRequest: ((options?: PersistProjectToLinkedFileOptions) => Promise<LinkedProjectSaveResult>) | null = null

function abbreviateProjectId(projectId: string) {
  return projectId.length <= 12 ? projectId : `${projectId.slice(0, 6)}...${projectId.slice(-4)}`
}

function getDocumentSignature(document: Pick<StoredFlowDocument, 'id' | 'title' | 'canvasColor' | 'nodes' | 'edges' | 'viewport'>) {
  return JSON.stringify({
    id: document.id,
    title: document.title,
    nodes: document.nodes,
    edges: document.edges,
    viewport: document.viewport,
    canvasColor: document.canvasColor,
  })
}

function getDocumentContentSignature(document: Pick<StoredFlowDocument, 'id' | 'title' | 'canvasColor' | 'nodes' | 'edges'>) {
  return JSON.stringify({
    id: document.id,
    title: document.title,
    nodes: document.nodes,
    edges: document.edges,
    canvasColor: document.canvasColor,
  })
}

function getSavePerfNow() {
  return typeof performance === 'undefined' ? Date.now() : performance.now()
}

function roundSavePerfMs(value: number) {
  return Number(value.toFixed(2))
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

let cachedRuntimePathAuditEnabled: boolean | undefined

function isRuntimePathAuditEnabled() {
  if (cachedRuntimePathAuditEnabled === undefined) {
    cachedRuntimePathAuditEnabled = import.meta.env.DEV &&
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('runtimeAudit') === '1'
  }

  return cachedRuntimePathAuditEnabled
}

function getRuntimeAuditCallSite() {
  const stackLines = new Error().stack?.split('\n') ?? []
  return stackLines.find((line) =>
    line.includes('FlowEditor.tsx') &&
    !line.includes('getRuntimeAuditCallSite') &&
    !line.includes('auditedSetNodes'),
  )?.trim() ?? 'unknown'
}

function getAuditNodePosition(nodes: Array<Pick<Node, 'id' | 'position'>>, nodeId: string) {
  const position = nodes.find((node) => node.id === nodeId)?.position
  return position ? { x: position.x, y: position.y } : null
}

function describeRuntimeProjectMode(projectRuntimeMode: ProjectRuntimeMode, transientProjectLaunch?: boolean) {
  if (transientProjectLaunch) {
    return 'temporary'
  }

  return projectRuntimeMode === 'directory' ? 'linked' : 'legacy'
}

function emitRuntimePathAudit(event: string, details: Record<string, unknown>) {
  if (!import.meta.env.DEV || typeof window === 'undefined') {
    return
  }

  const auditWindow = window as typeof window & {
    __FLOW_RUNTIME_AUDIT_EVENTS__?: Array<Record<string, unknown>>
  }
  const entry = {
    event,
    ...details,
  }
  const events = auditWindow.__FLOW_RUNTIME_AUDIT_EVENTS__ ?? []
  events.push(entry)
  auditWindow.__FLOW_RUNTIME_AUDIT_EVENTS__ = events.slice(-1000)
  let auditElement = document.getElementById('flow-runtime-audit-events')
  if (!auditElement) {
    auditElement = document.createElement('script')
    auditElement.id = 'flow-runtime-audit-events'
    auditElement.setAttribute('type', 'application/json')
    document.head.append(auditElement)
  }
  auditElement.textContent = JSON.stringify(auditWindow.__FLOW_RUNTIME_AUDIT_EVENTS__)
  console.info(`[flow-whiteboard] ${event}`, details)
}

function logNodePositionDiagnostic(
  event: 'DRAG_START' | 'DRAG_STOP' | 'DOCUMENT_AFTER_DRAG' | 'RUNTIME_SNAPSHOT_AFTER_DRAG' | 'VIEWPORT_PATCH' | 'SAVE_START' | 'SAVE_SUCCESS' | 'SAVE_RECONCILE',
  options: {
    boardId: string
    revision: number
    nodeIds: string[]
    nodes: Array<Pick<Node, 'id' | 'position'>>
    details?: Record<string, unknown>
  },
) {
  if (!import.meta.env.DEV) {
    return
  }

  const nodeMap = new Map(options.nodes.map((node) => [node.id, node] as const))
  for (const nodeId of options.nodeIds) {
    const position = nodeMap.get(nodeId)?.position

    console.info(`[flow-whiteboard] ${event}`, {
      boardId: options.boardId,
      revision: options.revision,
      nodeId,
      position: position ? { x: position.x, y: position.y } : null,
      ...(options.details ?? {}),
    })
  }
}

function logSaveFailureDiagnostic(error: LinkedProjectSaveError) {
  if (!import.meta.env.DEV) {
    return
  }

  console.error('[flow-whiteboard] SAVE_FAILURE', {
    code: error.code ?? error.stage,
    stage: error.stage,
    message: error.message,
    path: error.path,
  })
}

function createSavePerfLogger(label: SavePerfLabel, initialContext: Record<string, unknown>): SavePerfLogger {
  const startedAt = getSavePerfNow()
  const rows: Array<Record<string, unknown>> = []
  let previousMarkAt = startedAt
  let ended = false
  let context = { ...initialContext }

  function pushRow(
    stage: string,
    stageStartedAt: number,
    stageEndedAt: number,
    status: 'ok' | 'failed' | 'skipped',
    details?: Record<string, unknown>,
  ) {
    rows.push({
      stage,
      status,
      ms: roundSavePerfMs(stageEndedAt - stageStartedAt),
      at: roundSavePerfMs(stageEndedAt - startedAt),
      ...(details ?? {}),
    })
  }

  const logger: SavePerfLogger = {
    mark(stage, details) {
      const now = getSavePerfNow()
      pushRow(stage, previousMarkAt, now, 'ok', details)
      previousMarkAt = now
    },
    skip(stage, details) {
      const now = getSavePerfNow()
      rows.push({
        stage,
        status: 'skipped',
        ms: 0,
        at: roundSavePerfMs(now - startedAt),
        ...(details ?? {}),
      })
      previousMarkAt = now
    },
    async measure(stage, operation, details) {
      const stageStartedAt = getSavePerfNow()
      try {
        const result = await operation()
        pushRow(stage, stageStartedAt, getSavePerfNow(), 'ok', details)
        return result
      } catch (error) {
        pushRow(stage, stageStartedAt, getSavePerfNow(), 'failed', {
          ...(details ?? {}),
          error: getErrorMessage(error),
        })
        throw error
      }
    },
    measureSync(stage, operation, details) {
      const stageStartedAt = getSavePerfNow()
      try {
        const result = operation()
        pushRow(stage, stageStartedAt, getSavePerfNow(), 'ok', details)
        return result
      } catch (error) {
        pushRow(stage, stageStartedAt, getSavePerfNow(), 'failed', {
          ...(details ?? {}),
          error: getErrorMessage(error),
        })
        throw error
      }
    },
    updateContext(details) {
      context = {
        ...context,
        ...details,
      }
    },
    end(details) {
      if (ended) {
        return
      }

      ended = true
      const endedAt = getSavePerfNow()
      const totalMs = roundSavePerfMs(endedAt - startedAt)
      const summary = {
        label,
        ...context,
        ...(details ?? {}),
        totalMs,
      }

      rows.push({
        stage: 'total',
        status: details?.ok === false ? 'failed' : 'ok',
        ms: totalMs,
        at: totalMs,
      })

      console.info('[flow-whiteboard] save-performance', summary)
      console.table(rows.map((row) => ({ label, ...row })))
    },
  }

  return logger
}

export function formatProjectPersistenceStatus(options: {
  lastSavedAt: string | null
  lastRecoveryAt: string | null
}) {
  return {
    directory: options.lastSavedAt
      ? `已保存到项目目录 ${new Date(options.lastSavedAt).toLocaleTimeString()}`
      : '尚未保存到项目目录',
    recovery: options.lastRecoveryAt
      ? `本地恢复副本已更新 ${new Date(options.lastRecoveryAt).toLocaleTimeString()}`
      : '',
  }
}

export type WebSaveStatusKind =
  | 'dirty'
  | 'saving'
  | 'saved'
  | 'failed'
  | 'conflict'
  | 'recovery'
  | 'unlinked'
  | 'permission-required'

export type ProjectSaveSuccessFeedback = {
  trigger: 'manual' | 'auto'
  label: string
  detail: string
}

export function buildProjectSaveSuccessFeedback(
  trigger: ProjectSaveSuccessFeedback['trigger'],
): ProjectSaveSuccessFeedback {
  return {
    trigger,
    label: trigger === 'auto' ? '自动保存成功' : '保存成功',
    detail: '已写入项目目录',
  }
}

export function deriveWebSaveStatus(options: {
  autosaveStatus: AutosaveStatus
  bindingStatus: ProjectDirectoryBindingStatus
  hasUnsavedChanges: boolean
  isSaving: boolean
  lastSavedAt: string | null
  lastRecoveryAt: string | null
  localFileMessage: string
}): { kind: WebSaveStatusKind; label: string; detail?: string } {
  const toolbarMessage = formatToolbarFileMessage(options.localFileMessage)
  if (options.autosaveStatus.kind === 'conflict' || toolbarMessage === '保存冲突') {
    return { kind: 'conflict', label: '保存冲突', detail: options.localFileMessage }
  }
  if (options.isSaving || options.autosaveStatus.kind === 'saving') {
    return { kind: 'saving', label: '正在保存' }
  }
  if (
    options.autosaveStatus.kind === 'failed'
    || ['保存失败', '文件写入失败', '磁盘文件不一致', '项目被锁定'].includes(toolbarMessage)
  ) {
    return {
      kind: 'failed',
      label: '保存失败',
      detail: options.localFileMessage
        || (options.autosaveStatus.kind === 'failed' ? options.autosaveStatus.message : undefined),
    }
  }
  if (options.hasUnsavedChanges || options.autosaveStatus.kind === 'pending' || options.autosaveStatus.kind === 'deferred') {
    return { kind: 'dirty', label: '有未保存更改' }
  }
  if (options.bindingStatus === 'permission-required') {
    return { kind: 'permission-required', label: '需要重新授权目录' }
  }
  if (options.lastRecoveryAt && options.bindingStatus !== 'linked') {
    return {
      kind: 'recovery',
      label: '本地恢复副本已更新',
      detail: new Date(options.lastRecoveryAt).toLocaleString(),
    }
  }
  if (options.bindingStatus !== 'linked') {
    return { kind: 'unlinked', label: '尚未关联项目目录' }
  }
  if (options.lastSavedAt) {
    return {
      kind: 'saved',
      label: '已保存到项目目录',
      detail: new Date(options.lastSavedAt).toLocaleString(),
    }
  }
  return { kind: 'dirty', label: '有未保存更改' }
}

export function formatToolbarFileMessage(message: string) {
  const normalizedMessage = message.trim()

  if (!normalizedMessage) {
    return ''
  }

  if (/conflict|冲突/i.test(normalizedMessage)) {
    return '保存冲突'
  }

  if (/locked?|锁定|占用/i.test(normalizedMessage)) {
    return '项目被锁定'
  }

  if (/inconsistent|不一致|recovery/i.test(normalizedMessage)) {
    return '磁盘文件不一致'
  }

  if (/文件写入失败|write-failed|rename-failed/i.test(normalizedMessage)) {
    return '文件写入失败'
  }

  if (/桌面保存服务不可用|command-not-found|invoke-failed|argument-mismatch|serde/i.test(normalizedMessage)) {
    return '桌面保存服务不可用'
  }

  if (/本地恢复副本/.test(normalizedMessage)) {
    return '本地恢复副本已更新'
  }

  if (/尚未保存到项目目录/.test(normalizedMessage)) {
    return '尚未保存到项目目录'
  }

  if (/目录绑定读取失败/.test(normalizedMessage)) {
    return '目录绑定读取失败'
  }

  if (/项目目录不匹配|目录不匹配/.test(normalizedMessage)) {
    return '项目目录不匹配'
  }

  if (/save|saved|保存/i.test(normalizedMessage)) {
    return /fail|failed|失败|error|错误|不可用/i.test(normalizedMessage)
      ? '保存失败'
      : '项目已保存'
  }

  if (/open|opened|打开/i.test(normalizedMessage)) {
    return '项目已打开'
  }

  if (/created?|新建|创建/i.test(normalizedMessage)) {
    return '项目已创建'
  }

  if (/import|imported|导入/i.test(normalizedMessage)) {
    return /board|白板/i.test(normalizedMessage) ? '白板已导入' : '文件已导入'
  }

  if (/sync|synced|同步/i.test(normalizedMessage)) {
    return '同步已更新'
  }

  return normalizedMessage.length > 18 ? `${normalizedMessage.slice(0, 18)}...` : normalizedMessage
}

function downloadFile(url: string, filename: string) {
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
}

const { getInteractionRenderShellBuffer, computeViewportCulling, computeInteractionVisibleNodeIds, computeRuntimeVisibleNodeIds, areNodeIdSetsEqual } = createViewportCulling<StoredNodeData | FlowNodeData>({ getNodeSize, getNodeAbsolutePosition })

function downloadJson(document: StoredFlowDocument) {
  const blob = new Blob([JSON.stringify(document, null, 2)], {
    type: 'application/json',
  })
  const url = URL.createObjectURL(blob)

  downloadFile(url, `${document.id}.json`)
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

function sanitizeFilename(value: string) {
  const invalidCharacters = new Set(['<', '>', ':', '"', '/', '\\', '|', '?', '*'])

  return Array.from(value)
    .map((character) => {
      const codePoint = character.codePointAt(0) ?? 0

      if (invalidCharacters.has(character) || codePoint <= 31) {
        return '-'
      }

      return character
    })
    .join('')
    .trim() || 'flow-board'
}

function buildLinkedFileLabel(fileName: string, directoryName?: string) {
  if (!fileName) {
    return ''
  }

  return directoryName ? `${directoryName}\\${fileName}` : fileName
}

type FilePickerWindow = Window & {
  showSaveFilePicker?: (options?: Record<string, unknown>) => Promise<FileSystemFileHandle>
  showOpenFilePicker?: (options?: Record<string, unknown>) => Promise<FileSystemFileHandle[]>
  showDirectoryPicker?: (options?: Record<string, unknown>) => Promise<FileSystemDirectoryHandle>
}

type ProjectDirectoryBindingUiState = {
  status: ProjectDirectoryBindingStatus
  handle?: FileSystemDirectoryHandle
  message?: string
}

export type PersistedProjectInfo = {
  id: string
  title: string
}

export type FlowBoardLaunchMode = 'project' | 'blank'

type BlankProjectLaunchState = {
  projectInfo: PersistedProjectInfo
  document: StoredFlowDocument
  summary: StoredFlowSummary
  summaries: StoredFlowSummary[]
  folders: StoredFlowFolder[]
  runtimeState: DirectoryRuntimeState
}

export function createBlankProjectLaunchState(recoverySnapshot?: StoredFlowProjectSnapshot | null): BlankProjectLaunchState {
  const recoveredBoards = recoverySnapshot?.boards ?? []
  if (recoverySnapshot && recoveredBoards.length > 0) {
    const activeBoard = recoveredBoards.find((board) => board.document.id === recoverySnapshot.lastFlowId)
      ?? recoveredBoards[0]
    return {
      projectInfo: {
        id: recoverySnapshot.id,
        title: recoverySnapshot.title,
      },
      document: activeBoard.document,
      summary: activeBoard.summary,
      summaries: recoveredBoards.map((board) => board.summary),
      folders: recoverySnapshot.folders,
      runtimeState: {
        boardRuntimeById: Object.fromEntries(recoveredBoards.map((board) => [
          board.document.id,
          {
            doc: board.document,
            dirty: true,
          },
        ])),
        boardPathById: {},
      },
    }
  }

  const timestamp = new Date().toISOString()
  const document: StoredFlowDocument = {
    id: `flow-${nanoid(8)}`,
    title: '新建流程白板',
    updatedAt: timestamp,
    canvasColor: 'mist',
    nodes: [],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
  }

  return {
    projectInfo: {
      id: `project-${nanoid(8)}`,
      title: '新建空白项目',
    },
    document,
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
    summaries: [{
      id: document.id,
      title: document.title,
      updatedAt: document.updatedAt,
      pinned: false,
      order: 0,
      canvasColor: document.canvasColor,
      nodeCount: 0,
      edgeCount: 0,
      previewNodes: [],
    }],
    folders: [],
    runtimeState: {
      boardRuntimeById: {
        [document.id]: {
          doc: document,
          dirty: true,
        },
      },
      boardPathById: {},
    },
  }
}

const recentLocalFilesStorageKey = 'role-flow:recent-local-projects'
const projectInfoStorageKey = 'role-flow:project-info'
const flowClipboardStorageKey = 'role-flow:clipboard-selection'
const flowClipboardMimeType = 'application/x-flow-whiteboard-selection'
const flowClipboardTextPrefix = 'flow-whiteboard-selection:'
export const reservedBoardIds = new Set(['project-info'])

function isTypingTarget(target: EventTarget | null) {
  const element = target instanceof Element ? target : null
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable) ||
    !!element?.closest('.monaco-editor, [data-editor-root], [role="textbox"]')
  )
}

function cloneClipboardNode(node: Node<StoredNodeData>): Node<StoredNodeData> {
  return structuredClone(node)
}

function serializeFlowClipboardPayload(payload: FlowClipboardPayload) {
  return JSON.stringify(payload)
}

function parseFlowClipboardPayload(value: string | null | undefined): FlowClipboardPayload | null {
  if (!value) {
    return null
  }

  const normalizedValue = value.startsWith(flowClipboardTextPrefix)
    ? value.slice(flowClipboardTextPrefix.length)
    : value

  try {
    const parsedValue = JSON.parse(normalizedValue) as Partial<FlowClipboardPayload> | null

    if (
      !parsedValue ||
      parsedValue.format !== 'flow-whiteboard-selection-v1' ||
      !Array.isArray(parsedValue.nodes) ||
      !Array.isArray(parsedValue.edges) ||
      !parsedValue.bounds ||
      typeof parsedValue.bounds.x !== 'number' ||
      typeof parsedValue.bounds.y !== 'number' ||
      typeof parsedValue.bounds.width !== 'number' ||
      typeof parsedValue.bounds.height !== 'number'
    ) {
      return null
    }

    return {
      format: 'flow-whiteboard-selection-v1',
      sourceFlowId: typeof parsedValue.sourceFlowId === 'string' ? parsedValue.sourceFlowId : '',
      copiedAt: typeof parsedValue.copiedAt === 'string' ? parsedValue.copiedAt : new Date().toISOString(),
      bounds: parsedValue.bounds,
      nodes: parsedValue.nodes as Array<Node<StoredNodeData>>,
      edges: parsedValue.edges as Edge[],
    }
  } catch {
    return null
  }
}

export function readRecentLocalFiles() {
  if (typeof window === 'undefined') {
    return [] as RecentLocalFileEntry[]
  }

  try {
    const parsed = JSON.parse(window.localStorage.getItem(recentLocalFilesStorageKey) ?? '[]')

    if (!Array.isArray(parsed)) {
      return []
    }

    return parsed.filter(
      (entry): entry is RecentLocalFileEntry =>
        !!entry &&
        typeof entry === 'object' &&
        typeof ((entry as RecentLocalFileEntry).projectId ?? (entry as { flowId?: string }).flowId) === 'string' &&
        typeof (entry as RecentLocalFileEntry).fileName === 'string' &&
        typeof (entry as RecentLocalFileEntry).updatedAt === 'string',
    ).map((entry) => ({
      projectId: entry.projectId ?? (entry as { flowId?: string }).flowId ?? 'local-project',
      fileName: entry.fileName,
      updatedAt: entry.updatedAt,
      lastFlowId: entry.lastFlowId,
    }))
  } catch {
    return []
  }
}

function writeRecentLocalFiles(entries: RecentLocalFileEntry[]) {
  if (typeof window === 'undefined') {
    return
  }

  window.localStorage.setItem(recentLocalFilesStorageKey, JSON.stringify(entries.slice(0, 8)))
}

export type RecentProjectRegistrationResult =
  | { status: 'registered'; entries: RecentLocalFileEntry[]; wasMissing: boolean }
  | { status: 'storage-error'; entries: RecentLocalFileEntry[]; error: Error; wasMissing: boolean }

export function upsertRecentLocalFile(entry: RecentLocalFileEntry) {
  const currentEntries = readRecentLocalFiles()
  const wasMissing = !currentEntries.some((item) => item.projectId === entry.projectId)
  const deduped = currentEntries.filter((item) => item.projectId !== entry.projectId)
  const entries = [entry, ...deduped].slice(0, 8)

  try {
    writeRecentLocalFiles(entries)
    return { status: 'registered', entries, wasMissing } satisfies RecentProjectRegistrationResult
  } catch (error) {
    return {
      status: 'storage-error',
      entries,
      wasMissing,
      error: error instanceof Error ? error : new Error(String(error)),
    } satisfies RecentProjectRegistrationResult
  }
}

export function readPersistedProjectInfo(): PersistedProjectInfo {
  if (typeof window === 'undefined') {
    return {
      id: 'role-flow-project',
      title: '白板项目',
    }
  }

  try {
    const parsed = JSON.parse(window.localStorage.getItem(projectInfoStorageKey) ?? 'null') as Partial<PersistedProjectInfo> | null

    return {
      id: typeof parsed?.id === 'string' && parsed.id.trim().length > 0 ? parsed.id.trim() : 'role-flow-project',
      title: typeof parsed?.title === 'string' && parsed.title.trim().length > 0 ? parsed.title.trim() : '白板项目',
    }
  } catch {
    return {
      id: 'role-flow-project',
      title: '白板项目',
    }
  }
}

export function writePersistedProjectInfo(info: PersistedProjectInfo) {
  if (typeof window === 'undefined') {
    return
  }

  window.localStorage.setItem(
    projectInfoStorageKey,
    JSON.stringify({
      id: info.id.trim() || 'role-flow-project',
      title: info.title.trim() || '白板项目',
    }),
  )
}

export function sortBoardSummariesForSidebar(summaries: StoredFlowSummary[]) {
  return [...summaries].sort((left, right) => {
    if (left.pinned !== right.pinned) {
      return left.pinned ? -1 : 1
    }

    if (left.order !== right.order) {
      return left.order - right.order
    }

    return left.title.localeCompare(right.title, 'zh-Hans-CN') || left.id.localeCompare(right.id)
  })
}

export function filterReservedBoardSummaries(summaries: StoredFlowSummary[]) {
  return summaries.filter((summary) => !reservedBoardIds.has(summary.id))
}

export function buildBoardSummaryFromDocument(document: StoredFlowDocument, options?: {
  order?: number
  pinned?: boolean
  folderId?: string
}): StoredFlowSummary {
  return {
    id: document.id,
    title: document.title,
    updatedAt: document.updatedAt,
    pinned: options?.pinned ?? false,
    order: options?.order ?? 0,
    folderId: options?.folderId,
    canvasColor: document.canvasColor,
    nodeCount: document.nodes.length,
    edgeCount: document.edges.length,
    previewNodes: [],
  }
}

type PortableFlowProject = {
  format: 'role-flow-project-v1'
  project: StoredFlowProjectSnapshot
  assets?: StoredImageAssetRecord[]
  videoAssets?: PortableVideoAssetRecord[]
}

function collectDocumentImageAssetIds(document: Pick<StoredFlowDocument, 'nodes'>) {
  return collectDiagramImageAssetIds(document.nodes)
}

function collectDocumentVideoAssetIds(document: Pick<StoredFlowDocument, 'nodes'>) {
  return document.nodes
    .filter((node) => node.type === 'videoNode')
    .map((node) => (node.data as StoredVideoNodeData).assetId)
    .filter((assetId): assetId is string => typeof assetId === 'string' && assetId.trim().length > 0)
}

export function collectProjectImageAssetIds(project: Pick<StoredFlowProjectSnapshot, 'boards'>) {
  return Array.from(
    new Set(project.boards.flatMap((board) => collectDocumentImageAssetIds(board.document))),
  )
}

export function collectProjectVideoAssetIds(project: Pick<StoredFlowProjectSnapshot, 'boards'>) {
  return Array.from(
    new Set(project.boards.flatMap((board) => collectDocumentVideoAssetIds(board.document))),
  )
}

function assertProjectAssetArchiveComplete(options: {
  imageAssetIds: string[]
  imageAssets: StoredImageAssetRecord[]
  videoAssetIds: string[]
  videoAssets: PortableVideoAssetRecord[]
}) {
  const archivedImageAssetIds = new Set(options.imageAssets.map((asset) => asset.id))
  const archivedVideoAssetIds = new Set(options.videoAssets.map((asset) => asset.id))
  const missingImageCount = options.imageAssetIds.filter((assetId) => !archivedImageAssetIds.has(assetId)).length
  const missingVideoCount = options.videoAssetIds.filter((assetId) => !archivedVideoAssetIds.has(assetId)).length

  if (missingImageCount === 0 && missingVideoCount === 0) {
    return
  }

  const missingLabels = [
    missingImageCount > 0 ? `图片 ${missingImageCount} 个` : '',
    missingVideoCount > 0 ? `视频 ${missingVideoCount} 个` : '',
  ].filter(Boolean)

  throw new Error(`项目资产尚未完整归档：缺少${missingLabels.join('、')}，请等媒体加载完成后重试保存。`)
}

function getSaveFailureSuggestion(failure: { stage: string }) {
  if (failure.stage === 'revision-conflict') {
    return '请重新加载磁盘版本，或使用“项目另存为”保留当前内存修改。'
  }
  if (failure.stage === 'resolve-project-directory') {
    return '请选择或重新打开项目目录，然后再次保存。'
  }

  if (failure.stage === 'write-active-board' || failure.stage === 'write-manifest') {
    return '重新打开项目目录，检查同步盘是否占用文件，或使用“项目另存为”。'
  }

  if (failure.stage === 'verify-active-board' || failure.stage === 'readback-project') {
    return '检查目标 board JSON 是否可读写；若同步盘正在同步，请稍后重试或另存为新项目。'
  }

  if (failure.stage === 'write-assets') {
    return '稍后重新保存资产；白板正文应先保持可写。'
  }

  return '重新打开项目目录后重试；如果仍失败，请使用“项目另存为”。'
}

export function formatSaveFailureMessage(
  failure: { code?: string; stage: string; message: string; path?: string; status?: 'partial' | 'failed' },
  capability?: WebSaveCapability,
) {
  const code = failure.code ?? failure.stage
  const withDevelopmentDetail = (summary: string) => import.meta.env.DEV
    ? `${summary}\n[${code}] ${failure.message}`
    : summary

  if (failure.stage === 'save-aborted') {
    return formatWebSaveFailureMessage({ kind: 'cancelled' })
  }

  if (failure.stage === 'revision-conflict' || code === 'revision-conflict') {
    return withDevelopmentDetail('保存冲突：项目已在其他窗口或位置发生变化。当前内存内容和磁盘版本均已保留，请重新加载或另存为副本。')
  }

  if (failure.stage === 'project-locked' || /lock/i.test(code)) {
    return withDevelopmentDetail('项目被锁定：请确认没有其他白板窗口正在保存该项目。')
  }

  if (
    failure.stage === 'recovery-required' ||
    failure.stage === 'read-current-revision' ||
    /manifest-board-revision-mismatch|inconsistent|recovery/i.test(code)
  ) {
    return withDevelopmentDetail('磁盘文件不一致：项目 revision 或未完成事务需要人工确认。')
  }

  if (/command-not-found|invoke-failed|argument-mismatch|serde/i.test(code)) {
    return withDevelopmentDetail('桌面保存服务不可用：请重新启动桌面应用后再试。')
  }

  if (
    failure.stage === 'write-active-board' ||
    failure.stage === 'write-other-boards' ||
    failure.stage === 'write-manifest' ||
    failure.stage === 'write-assets' ||
    /write-failed|rename-failed/i.test(code)
  ) {
    return withDevelopmentDetail(`文件写入失败：${formatWebSaveFailureMessage({
      kind: 'write-failed',
      detail: failure.path ? `目标：${failure.path}。请检查目录权限或稍后重试。` : undefined,
    })}`)
  }

  if (failure.stage === 'verify-active-board' || failure.stage === 'readback-project') {
    return withDevelopmentDetail('磁盘文件不一致：保存后校验未通过，请检查项目目录是否可读写。')
  }

  if (capability?.status === 'unsupported') {
    return withDevelopmentDetail(`桌面保存服务不可用：${formatWebSaveFailureMessage({ kind: 'unsupported', capability })}`)
  }

  if (failure.stage === 'resolve-project-directory') {
    return withDevelopmentDetail(formatWebSaveFailureMessage({ kind: 'permission-denied' }))
  }

  return withDevelopmentDetail([
    failure.status === 'partial' ? '保存部分失败' : '保存失败',
    `原因：${failure.message}`,
    `建议：${getSaveFailureSuggestion(failure)}`,
  ].filter(Boolean).join('\n'))
}

function buildAssetWarningMessage(warnings: SaveWarning[]) {
  if (warnings.length === 0) {
    return ''
  }

  return warnings
    .map((warning) => `${warning.stage}${warning.path ? ` ${warning.path}` : ''}：${warning.message}`)
    .join('；')
}

function buildLinkedProjectSaveError(
  stage: string,
  error: unknown,
  path?: string,
): LinkedProjectSaveError {
  const code = error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : stage

  return {
    code,
    stage,
    path,
    message: error instanceof Error ? error.message : String(error),
    cause: error,
  }
}

function buildLinkedProjectSaveFailure(
  mode: 'manual' | 'auto',
  saveRevision: number,
  stage: string,
  error: unknown,
  path?: string,
): LinkedProjectSaveResult {
  return {
    status: 'failed',
    ok: false,
    mode,
    saveRevision,
    errors: [buildLinkedProjectSaveError(stage, error, path)],
  }
}

function buildLinkedProjectSaveResultFromService(
  mode: 'manual' | 'auto',
  saveRevision: number,
  saveResult: SaveProjectResult,
): LinkedProjectSaveResult {
  if (saveResult.status === 'success') {
    return {
      status: 'success',
      ok: true,
      mode,
      saveRevision,
      errors: [],
    }
  }

  return {
    status: saveResult.status,
    ok: false,
    mode,
    saveRevision,
    errors: saveResult.errors,
  }
}

async function createClipboardImageAsset(item: DataTransferItem, index: number): Promise<ClipboardImagePayload | null> {
  const file = item.getAsFile()

  if (!file) {
    return null
  }

  const extension = item.type.split('/')[1] || 'image'

  try {
    const asset = await createImageAssetFromFile(file)

    return {
      assetId: asset.id,
      naturalWidth: asset.naturalWidth,
      naturalHeight: asset.naturalHeight,
      title: `图片 ${index + 1}.${extension}`,
    }
  } catch {
    const imageSrc = await readFileAsDataUrl(file)
    const { naturalWidth, naturalHeight } = await readImageNaturalSize(imageSrc)

    return {
      imageSrc,
      naturalWidth,
      naturalHeight,
      title: `图片 ${index + 1}.${extension}`,
    }
  }
}

async function createDroppedImageAsset(file: File, index: number): Promise<ClipboardImagePayload> {
  const normalizedFile =
    file.type.trim().length > 0
      ? file
      : new File([file], file.name, { type: inferImageMimeType(file.name) || 'image/png' })
  const extension = file.name.split('.').pop() || 'image'

  try {
    const asset = await createImageAssetFromFile(normalizedFile, {
      mimeType: normalizedFile.type || inferImageMimeType(file.name) || 'image/png',
    })

    return {
      assetId: asset.id,
      naturalWidth: asset.naturalWidth,
      naturalHeight: asset.naturalHeight,
      title: file.name || `图片 ${index + 1}.${extension}`,
    }
  } catch {
    const imageSrc = await readFileAsDataUrl(normalizedFile)
    const { naturalWidth, naturalHeight } = await readImageNaturalSize(imageSrc)

    return {
      imageSrc,
      naturalWidth,
      naturalHeight,
      title: file.name || `图片 ${index + 1}.${extension}`,
    }
  }
}

function buildDraggedImageTitle(url: string, index: number) {
  if (/^data:image\//i.test(url)) {
    const mimeTypeMatch = /^data:([^;,]+)[;,]/i.exec(url)
    const extension = mimeTypeMatch?.[1]?.split('/').pop() || 'image'
    return `网页图片 ${index + 1}.${extension}`
  }

  try {
    const parsedUrl = new URL(url)
    const fileName = decodeURIComponent(parsedUrl.pathname.split('/').pop() || '')
    return fileName || `网页图片 ${index + 1}`
  } catch {
    return `网页图片 ${index + 1}`
  }
}

async function createDraggedImageAssetFromUrl(url: string, index: number): Promise<ClipboardImagePayload> {
  if (/^data:image\//i.test(url)) {
    try {
      const asset = await createImageAssetFromDataUrl(url)

      return {
        assetId: asset.id,
        naturalWidth: asset.naturalWidth,
        naturalHeight: asset.naturalHeight,
        title: buildDraggedImageTitle(url, index),
      }
    } catch {
      const { naturalWidth, naturalHeight } = await readImageNaturalSize(url)

      return {
        imageSrc: url,
        naturalWidth,
        naturalHeight,
        title: buildDraggedImageTitle(url, index),
      }
    }
  }

  try {
    const response = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      cache: 'force-cache',
    })

    if (!response.ok) {
      throw new Error('网页图片下载失败')
    }

    const blob = await response.blob()

    if (!blob.type.startsWith('image/') && !isLikelyImageFilename(url)) {
      throw new Error('拖入的网页资源不是支持的图片格式')
    }

    const asset = await createImageAssetFromFile(blob, {
      mimeType: blob.type || inferImageMimeType(url) || 'image/png',
    })

    return {
      assetId: asset.id,
      naturalWidth: asset.naturalWidth,
      naturalHeight: asset.naturalHeight,
      title: buildDraggedImageTitle(url, index),
    }
  } catch {
    const { naturalWidth, naturalHeight } = await readImageNaturalSize(url)

    return {
      imageSrc: url,
      naturalWidth,
      naturalHeight,
      title: buildDraggedImageTitle(url, index),
    }
  }
}

async function createDroppedVideoAsset(file: File, index: number): Promise<ClipboardVideoPayload> {
  const normalizedFile =
    file.type.trim().length > 0
      ? file
      : new File([file], file.name, { type: inferVideoMimeType(file.name) || 'video/mp4' })
  const asset = await createVideoAssetFromFile(normalizedFile)
  const extension = file.name.split('.').pop() || 'video'

  return {
    assetId: asset.id,
    posterSrc: asset.posterSrc,
    naturalWidth: asset.naturalWidth,
    naturalHeight: asset.naturalHeight,
    duration: asset.duration,
    title: file.name || `视频 ${index + 1}.${extension}`,
  }
}

function createStoredImageNodeData(
  assetId: string,
  naturalWidth: number,
  naturalHeight: number,
  title = '',
): StoredImageNodeData {
  return {
    title,
    assetId,
    naturalWidth,
    naturalHeight,
    overlayStrokes: [],
  }
}

function createStoredVideoNodeData(
  assetId: string,
  posterSrc: string,
  naturalWidth: number,
  naturalHeight: number,
  duration: number,
  title = '',
): StoredVideoNodeData {
  return {
    title,
    assetId,
    posterSrc,
    naturalWidth,
    naturalHeight,
    duration,
  }
}

function readFileAsDataUrl(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()

    reader.onerror = () => {
      reject(reader.error ?? new Error('读取图片失败'))
    }

    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
        return
      }

      reject(new Error('图片读取结果无效'))
    }

    reader.readAsDataURL(file)
  })
}

function readImageNaturalSize(imageSrc: string) {
  return new Promise<{ naturalWidth: number; naturalHeight: number }>((resolve, reject) => {
    const image = new Image()

    image.onload = () => {
      resolve({
        naturalWidth: image.naturalWidth,
        naturalHeight: image.naturalHeight,
      })
    }

    image.onerror = () => {
      reject(new Error('图片加载失败'))
    }

    image.src = imageSrc
  })
}

function imageSourceToPngBlob(imageSrc: string) {
  return new Promise<Blob>((resolve, reject) => {
    const image = new Image()
    image.decoding = 'async'

    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, image.naturalWidth)
      canvas.height = Math.max(1, image.naturalHeight)
      const context = canvas.getContext('2d')

      if (!context) {
        reject(new Error('无法创建图片剪贴板画布'))
        return
      }

      context.drawImage(image, 0, 0)
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob)
          return
        }

        reject(new Error('图片剪贴板转换失败'))
      }, 'image/png')
    }

    image.onerror = () => reject(new Error('图片加载失败'))
    image.src = imageSrc
  })
}

async function parseClipboardImage(item: DataTransferItem, index: number): Promise<ClipboardImagePayload | null> {
  const file = item.getAsFile()

  if (!file) {
    return null
  }

  const imageSrc = await readFileAsDataUrl(file)
  const { naturalWidth, naturalHeight } = await readImageNaturalSize(imageSrc)
  const extension = item.type.split('/')[1] || 'image'

  return {
    imageSrc,
    naturalWidth,
    naturalHeight,
    title: `图片 ${index + 1}.${extension}`,
  }
}

function createPromptTextBlock(contentHtml = '<div><br></div>'): PromptTextBlock {
  return {
    id: `block-${nanoid(8)}`,
    contentHtml,
  }
}

function normalizePromptTextBlocks(
  blocks: PromptTextBlock[] | undefined,
  fallbackContentHtml: string,
): PromptTextBlock[] {
  const normalizedBlocks = Array.isArray(blocks)
    ? blocks
        .map((block, index) => ({
          id: block.id || `block-${index + 1}`,
          contentHtml: block.contentHtml || '<div><br></div>',
        }))
        .filter((block) => block.id.trim().length > 0)
    : []

  if (normalizedBlocks.length > 0) {
    return normalizedBlocks
  }

  return [{ id: 'block-1', contentHtml: fallbackContentHtml || '<div><br></div>' }]
}

function mergePromptTextBlocksContent(blocks: PromptTextBlock[]) {
  return blocks.map((block) => block.contentHtml || '<div><br></div>').join('')
}

function createNodeData(title = '新节点', contentHtml = '<div>输入新的角色设计步骤</div>', tone: NodeTone = 'mist'): StoredNodeData {
  const promptBlocks = [createPromptTextBlock(contentHtml)]

  return {
    title,
    contentHtml,
    promptBlocks,
    tone,
  }
}

function createImageNodeData(
  imageSrc: string,
  naturalWidth: number,
  naturalHeight: number,
  title = '',
): StoredImageNodeData {
  return {
    title,
    imageSrc,
    naturalWidth,
    naturalHeight,
    overlayStrokes: [],
  }
}

function createStoredBoardNodeData(boardId: string, title: string, canvasColor?: string): StoredBoardNodeData {
  return {
    boardId,
    title,
    canvasColor,
  }
}

function createGroupData(title = '新建分组'): StoredGroupNodeData {
  return {
    title,
    fill: '#dfe5ea',
    collapsed: false,
    expandedWidth: defaultGroupWidth,
    expandedHeight: defaultGroupHeight,
  }
}

void [parseClipboardImage, createImageNodeData]

function isGroupNode(node: Node<StoredNodeData> | Node<FlowNodeData> | undefined | null) {
  return node?.type === 'groupFrame'
}

function isEditableNode(node: Node<StoredNodeData> | Node<FlowNodeData> | undefined | null) {
  return !!node && node.type !== 'groupFrame'
}

function isImageNode(node: Node<StoredNodeData> | Node<FlowNodeData> | undefined | null) {
  return node?.type === 'imageNode'
}

function isAudioNode(node: Node<StoredNodeData> | Node<FlowNodeData> | undefined | null) {
  return node?.type === 'audioNode'
}

function isVideoNode(node: Node<StoredNodeData> | Node<FlowNodeData> | undefined | null) {
  return node?.type === 'videoNode'
}

function isBoardNode(node: Node<StoredNodeData> | Node<FlowNodeData> | undefined | null) {
  return node?.type === 'boardReference'
}

function isTextNode(node: Node<StoredNodeData> | Node<FlowNodeData> | undefined | null) {
  return node?.type === 'editableText'
}

function isCodexNode(node: Node<StoredNodeData> | Node<FlowNodeData> | undefined | null) {
  return node?.type === 'codexNode'
}

function isCollapsedGroupNode(node: Node<StoredNodeData> | Node<FlowNodeData> | undefined | null) {
  if (!node || !isGroupNode(node)) {
    return false
  }

  return !!(node.data as StoredGroupNodeData | GroupFrameNodeData).collapsed
}

function getEventClientPosition(event: MouseEvent | TouchEvent) {
  if ('changedTouches' in event && event.changedTouches.length > 0) {
    return {
      x: event.changedTouches[0].clientX,
      y: event.changedTouches[0].clientY,
    }
  }

  if ('clientX' in event) {
    return {
      x: event.clientX,
      y: event.clientY,
    }
  }

  return null
}

function getOppositeTargetHandle(handleId?: string | null) {
  switch (handleId) {
    case 'top-source':
      return 'bottom-target'
    case 'bottom-source':
      return 'top-target'
    case 'left-source':
      return 'right-target'
    default:
      return 'left-target'
  }
}

function getNodeSize(node?: Node<StoredNodeData> | Node<FlowNodeData>) {
  if (node?.type === 'diagramNode') {
    return { width: 190, height: (node.data as StoredDiagramNodeData | DiagramNodeData).kind === 'decision' ? 118 : 86 }
  }

  if (node?.type === 'groupFrame') {
    const groupData = node.data as StoredGroupNodeData | GroupFrameNodeData | undefined
    const collapsed = !!groupData?.collapsed
    const expandedWidth = typeof groupData?.expandedWidth === 'number' ? groupData.expandedWidth : defaultGroupWidth
    const expandedHeight = typeof groupData?.expandedHeight === 'number' ? groupData.expandedHeight : defaultGroupHeight
    const fallbackCollapsedWidth = Math.max(
      collapsedGroupMinWidth,
      Math.min(collapsedGroupMaxWidth, Math.round(expandedWidth * 0.44)),
    )
    const fallbackCollapsedHeight = Math.max(
      collapsedGroupMinHeight,
      Math.min(collapsedGroupMaxHeight, Math.round(expandedHeight * 0.28)),
    )
    const styleWidth = typeof node.style?.width === 'number' ? node.style.width : defaultGroupWidth
    const styleHeight = typeof node.style?.height === 'number' ? node.style.height : defaultGroupHeight

    return {
      width: typeof node.style?.width === 'number' ? styleWidth : node.width ?? (collapsed ? fallbackCollapsedWidth : styleWidth),
      height: typeof node.style?.height === 'number' ? styleHeight : node.height ?? (collapsed ? fallbackCollapsedHeight : styleHeight),
    }
  }

  if (node?.type === 'imageNode') {
    const fittedSize = fitImageNodeSize(
      (node.data as StoredImageNodeData | ImageNodeData | undefined)?.naturalWidth ?? defaultImageNodeWidth,
      (node.data as StoredImageNodeData | ImageNodeData | undefined)?.naturalHeight ?? defaultImageNodeHeight,
    )

    return {
      width: fittedSize.width,
      height: fittedSize.height,
    }
  }

  if (node?.type === 'videoNode') {
    const fittedSize = fitVideoNodeSize(
      (node.data as StoredVideoNodeData | VideoNodeData | undefined)?.naturalWidth ?? defaultVideoNodeWidth,
      (node.data as StoredVideoNodeData | VideoNodeData | undefined)?.naturalHeight ?? defaultVideoNodeHeight,
    )

    return {
      width: fittedSize.width,
      height: fittedSize.height,
    }
  }

  if (node?.type === 'boardReference') {
    return {
      width: node.width ?? (typeof node.style?.width === 'number' ? node.style.width : 264),
      height: node.height ?? (typeof node.style?.height === 'number' ? node.style.height : 186),
    }
  }

  if (node?.type === 'audioNode') {
    const fittedSize = fitAudioNodeSize()

    return {
      width: fittedSize.width,
      height: fittedSize.height,
    }
  }

  return {
    width: node?.width ?? (typeof node?.style?.width === 'number' ? node.style.width : defaultNodeWidth),
    height: node?.height ?? (typeof node?.style?.height === 'number' ? node.style.height : defaultNodeHeight),
  }
}

function getNodeAbsolutePosition(
  node: Node<StoredNodeData> | Node<FlowNodeData>,
  nodeMap: Map<string, Node<StoredNodeData> | Node<FlowNodeData>>,
): XYPosition {
  if (node.positionAbsolute) {
    return node.positionAbsolute
  }

  let x = node.position.x
  let y = node.position.y
  let parentId = node.parentNode
  const visited = new Set([node.id])

  while (parentId && !visited.has(parentId)) {
    visited.add(parentId)
    const parentNode = nodeMap.get(parentId)

    if (!parentNode) {
      break
    }

    x += parentNode.position.x
    y += parentNode.position.y
    parentId = parentNode.parentNode
  }

  return { x, y }
}

function getAbsoluteNodePosition(node: Node<StoredNodeData> | Node<FlowNodeData>, nodeMap: Map<string, Node<StoredNodeData> | Node<FlowNodeData>>) {
  let x = node.position.x
  let y = node.position.y
  let currentParentId = node.parentNode

  while (currentParentId) {
    const parentNode = nodeMap.get(currentParentId)

    if (!parentNode) {
      break
    }

    x += parentNode.position.x
    y += parentNode.position.y
    currentParentId = parentNode.parentNode
  }

  return { x, y }
}

function collectDescendantNodeIds(nodeIds: string[], allNodes: Array<Node<FlowNodeData>>) {
  const idSet = new Set(nodeIds)
  let changed = true

  while (changed) {
    changed = false

    for (const node of allNodes) {
      if (node.parentNode && idSet.has(node.parentNode) && !idSet.has(node.id)) {
        idSet.add(node.id)
        changed = true
      }
    }
  }

  return idSet
}

function getCollapsedDescendantNodeIds(allNodes: Array<Node<FlowNodeData>>) {
  const nodeMap = new Map(allNodes.map((node) => [node.id, node]))
  const hiddenNodeIds = new Set<string>()

  for (const node of allNodes) {
    let currentParentId = node.parentNode

    while (currentParentId) {
      const parentNode = nodeMap.get(currentParentId)

      if (!parentNode) {
        break
      }

      if (isCollapsedGroupNode(parentNode)) {
        hiddenNodeIds.add(node.id)
        break
      }

      currentParentId = parentNode.parentNode
    }
  }

  return hiddenNodeIds
}

function getNewNodePositionFromConnection({
  handleId,
  sourceNode,
  pointerPosition,
}: {
  handleId?: string | null
  sourceNode?: Node<StoredNodeData> | Node<FlowNodeData>
  pointerPosition?: XYPosition | null
}) {
  const sourcePosition = sourceNode?.position ?? { x: 200, y: 180 }
  const sourceSize = getNodeSize(sourceNode)
  const nextNodeSize = isImageNode(sourceNode)
    ? { width: defaultNodeWidth, height: defaultNodeHeight }
    : sourceSize
  const fallbackPointer: XYPosition = (() => {
    switch (handleId) {
      case 'left-source':
        return {
          x: sourcePosition.x - nodeCreationGap,
          y: sourcePosition.y + sourceSize.height / 2,
        }
      case 'top-source':
        return {
          x: sourcePosition.x + sourceSize.width / 2,
          y: sourcePosition.y - nodeCreationGap,
        }
      case 'bottom-source':
        return {
          x: sourcePosition.x + sourceSize.width / 2,
          y: sourcePosition.y + sourceSize.height + nodeCreationGap,
        }
      default:
        return {
          x: sourcePosition.x + sourceSize.width + nodeCreationGap,
          y: sourcePosition.y + sourceSize.height / 2,
        }
    }
  })()

  const anchorPoint = pointerPosition ?? fallbackPointer

  switch (handleId) {
    case 'left-source':
      return {
        x: Math.min(anchorPoint.x - nextNodeSize.width, sourcePosition.x - nodeCreationGap - nextNodeSize.width),
        y: anchorPoint.y - nextNodeSize.height / 2,
      }
    case 'top-source':
      return {
        x: anchorPoint.x - nextNodeSize.width / 2,
        y: Math.min(anchorPoint.y - nextNodeSize.height, sourcePosition.y - nodeCreationGap - nextNodeSize.height),
      }
    case 'bottom-source':
      return {
        x: anchorPoint.x - nextNodeSize.width / 2,
        y: Math.max(anchorPoint.y, sourcePosition.y + sourceSize.height + nodeCreationGap),
      }
    default:
      return {
        x: Math.max(anchorPoint.x, sourcePosition.x + sourceSize.width + nodeCreationGap),
        y: anchorPoint.y - nextNodeSize.height / 2,
      }
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function getChildNodePlacement({
  parentNode,
  absolutePosition,
  nodeSize,
  nodeMap,
}: {
  parentNode: Node<StoredNodeData> | Node<FlowNodeData>
  absolutePosition: XYPosition
  nodeSize: { width: number; height: number }
  nodeMap: Map<string, Node<StoredNodeData> | Node<FlowNodeData>>
}) {
  const parentAbsolutePosition = getAbsoluteNodePosition(parentNode, nodeMap)
  const parentSize = getNodeSize(parentNode)
  const minX = 18
  const minY = groupPaddingTop
  const maxX = Math.max(minX, parentSize.width - nodeSize.width - 18)
  const maxY = Math.max(minY, parentSize.height - nodeSize.height - 18)

  return {
    x: clamp(absolutePosition.x - parentAbsolutePosition.x, minX, maxX),
    y: clamp(absolutePosition.y - parentAbsolutePosition.y, minY, maxY),
  }
}

function fitGroupsAroundChildren<TNode extends Node<StoredNodeData> | Node<FlowNodeData>>(
  sourceNodes: TNode[],
  groupIds: Iterable<string>,
  allowedGroupIds?: ReadonlySet<string>,
) {
  return fitGroupGeometry(sourceNodes, groupIds, {
    getNodeSize,
    canFitGroup: allowedGroupIds ? group => allowedGroupIds.has(group.id) : undefined,
    paddingX: groupPaddingX,
    paddingTop: groupPaddingTop,
    paddingBottom: groupPaddingBottom,
  })
}

function getParentGroupIds(
  sourceNodes: Array<Node<StoredNodeData> | Node<FlowNodeData>>,
  nodeIds: Iterable<string>,
) {
  const changedIds = new Set(nodeIds)
  if (!changedIds.size) return []
  return sourceNodes.flatMap(node => changedIds.has(node.id) && node.parentNode ? [node.parentNode] : [])
}

function getDropTargetGroupForNode({
  draggedNode,
  allNodes,
}: {
  draggedNode: Node<StoredNodeData> | Node<FlowNodeData>
  allNodes: Array<Node<StoredNodeData> | Node<FlowNodeData>>
}) {
  if (isGroupNode(draggedNode)) {
    return null
  }

  const nodeMap = new Map(allNodes.map((node) => [node.id, node]))
  const draggedAbsolutePosition = getAbsoluteNodePosition(draggedNode, nodeMap)
  const draggedSize = getNodeSize(draggedNode)
  const centerX = draggedAbsolutePosition.x + draggedSize.width / 2
  const centerY = draggedAbsolutePosition.y + draggedSize.height / 2
  const blockedGroupIds = collectDescendantNodeIds([draggedNode.id], allNodes)
  let bestMatch: { node: Node<StoredNodeData> | Node<FlowNodeData>; area: number } | null = null

  for (const candidate of allNodes) {
    if (!isGroupNode(candidate) || blockedGroupIds.has(candidate.id) || isCollapsedGroupNode(candidate)) {
      continue
    }

    const candidateAbsolutePosition = getAbsoluteNodePosition(candidate, nodeMap)
    const candidateSize = getNodeSize(candidate)
    const left = candidateAbsolutePosition.x + 18
    const right = candidateAbsolutePosition.x + candidateSize.width - 18
    const top = candidateAbsolutePosition.y + groupPaddingTop
    const bottom = candidateAbsolutePosition.y + candidateSize.height - 18

    if (centerX < left || centerX > right || centerY < top || centerY > bottom) {
      continue
    }

    const area = candidateSize.width * candidateSize.height

    if (!bestMatch || area < bestMatch.area) {
      bestMatch = {
        node: candidate,
        area,
      }
    }
  }

  return bestMatch?.node ?? null
}

export function FlowEditor({
  flowId,
  requestedFlowId,
  isEmbedMode,
  isReadonly,
  projectRuntimeMode,
  directoryRuntimeState,
  boardSummaries,
  flowFolders,
  onProjectSnapshotReplace,
  getCurrentProjectSnapshot,
  onDirectoryRuntimeLoad,
  onDirectoryBindingStatusChange,
  onLegacyProjectLoad,
  onNavigateToBoard,
  onDocumentPersist,
  onLocalFileStateChange,
  onFileActionHandleChange,
  onCreateBoardRequest,
  onRestoreBoardsRequest,
  collaborationBackup, onCollaborationContentChange, onHistoryBoardLocate, historyLocateRequest, onHistoryLocateConsumed,
  currentProjectInfo,
  documentSourceEpoch,
  initialProjectInfoOverride,
  transientProjectLaunch,
  hasPersistedRecovery,
  boardRenameSyncToken,
  shellFontScale,
  shellSizeScale,
  onShellFontScaleChange,
  onShellSizeScaleChange,
}: {
  flowId: string | null
  requestedFlowId?: string | null
  isEmbedMode: boolean
  isReadonly: boolean
  projectRuntimeMode: ProjectRuntimeMode
  directoryRuntimeState: DirectoryRuntimeState | null
  boardSummaries: StoredFlowSummary[]
  flowFolders: StoredFlowFolder[]
  onProjectSnapshotReplace?: (snapshot: StoredFlowProjectSnapshot) => void
  getCurrentProjectSnapshot?: () => StoredFlowProjectSnapshot
  onDirectoryRuntimeLoad?: (
    state: DirectoryRuntimeState,
    options?: { replaceEditorDocument?: boolean },
  ) => void
  onDirectoryBindingStatusChange?: (status: ProjectDirectoryBindingStatus) => void
  onLegacyProjectLoad?: (snapshot: StoredFlowProjectSnapshot) => void
  onNavigateToBoard?: (nextFlowId: string | null, replace?: boolean) => void
  onDocumentPersist?: (document: StoredFlowDocument) => void
  onLocalFileStateChange?: (state: {
    projectId: string
    fileName: string
    lastFlowId?: string
  }) => RecentProjectRegistrationResult
  onFileActionHandleChange?: (handle: LocalFileActionHandle | null) => void
  onCreateBoardRequest?: () => void
  onRestoreBoardsRequest?: (snapshot: StoredFlowProjectSnapshot) => Promise<void>
  collaborationBackup?: CollaborationBackupController
  onCollaborationContentChange?: () => void
  onHistoryBoardLocate?: (boardId: string, nodeId: string) => Promise<void>
  historyLocateRequest?: {projectId: string; sourceEpoch: number; boardId: string; nodeId: string; token: string} | null
  onHistoryLocateConsumed?: (token: string) => void
  currentProjectInfo?: PersistedProjectInfo
  documentSourceEpoch?: number
  initialProjectInfoOverride?: PersistedProjectInfo
  transientProjectLaunch?: boolean
  hasPersistedRecovery?: boolean
  boardRenameSyncToken?: number
  shellFontScale: number
  shellSizeScale: number
  onShellFontScaleChange: (nextScale: number) => void
  onShellSizeScaleChange: (nextScale: number) => void
}) {
  const { theme, toggleTheme } = useAppTheme()
  const webSaveCapability = useMemo(() => detectWebSaveCapability(), [])
  const desktopHost = useMemo(() => getDesktopHost(), [])
  const isTauriDesktop = desktopHost.runtime === 'tauri'
  const canvasRef = useRef<HTMLDivElement>(null)
  const projectFileInputRef = useRef<HTMLInputElement>(null)
  const boardFileInputRef = useRef<HTMLInputElement>(null)
  const imageFileInputRef = useRef<HTMLInputElement>(null)
  const videoFileInputRef = useRef<HTMLInputElement>(null)
  const canvasPaletteRef = useRef<HTMLDivElement>(null)
  const quickCanvasPaletteRef = useRef<HTMLDivElement>(null)
  const tonePaletteRef = useRef<HTMLDivElement>(null)
  const hasDraggedRef = useRef(false)
  const connectStartRef = useRef<{ nodeId: string; handleType?: string | null; handleId?: string | null; completed: boolean } | null>(null)
  const edgeToolbarClickAnchorRef = useRef<{ edgeId: string; flowPosition: XYPosition } | null>(null)
  const lastHostDirectorySelectionErrorRef = useRef<LinkedProjectSaveError | null>(null)
  const mediaPerformanceSettleTimerRef = useRef<number | null>(null)
  const mediaViewportMoveEndTimerRef = useRef<number | null>(null)
  const pendingViewportRef = useRef<Viewport | null>(null)
  const mediaPerformanceFlagsRef = useRef({ dragging: false, viewportMoving: false })
  const viewportZoomInteractionRef = useRef(false)
  const exactVisibleNodeIdsRef = useRef<Set<string>>(new Set())
  const coarseVisibleNodeIdsRef = useRef<Set<string>>(new Set())
  const renderMountedNodeIdsRef = useRef<Set<string>>(new Set())
  const runtimeVisibleNodeIdsRef = useRef<Set<string>>(new Set())
  const renderedNodesRef = useRef<Array<Node<FlowNodeData>>>([])
  const lastDirectReactFlowWriteNodesRef = useRef<Array<Node<FlowNodeData>> | null>(null)
  const renderedEdgesRef = useRef<Edge[]>([])
  const frozenRenderedNodesRef = useRef<Array<Node<FlowNodeData>> | null>(null)
  const frozenRenderedEdgesRef = useRef<Edge[] | null>(null)
  const renderedNodeIdsDebugRef = useRef<string[]>([])
  const renderedEdgeIdsDebugRef = useRef<string[]>([])
  const retainedRenderNodeIdsRef = useRef<Set<string>>(new Set())
  const recentCanvasDropRef = useRef<{ signature: string; timestamp: number } | null>(null)
  const hasInitializedRef = useRef(false)
  const projectIdRef = useRef('')
  const activeFlowIdRef = useRef('')
  const persistedImageAssetIdsRef = useRef<Set<string>>(new Set())
  const persistedVideoAssetIdsRef = useRef<Set<string>>(new Set())
  const persistedBinaryAssetsRef = useRef<PortableProjectBinaryAssetRecord[]>([])
  const persistedBinaryAssetIdsRef = useRef(new Set(persistedBinaryAssetsRef.current.map(asset => asset.id)))
  const runtimeKernelRef = useRef(webRuntimeKernel)
  const [projectLayers] = useState(() => createWebProjectLayerSystem({
    runtimeKernel: runtimeKernelRef.current,
  }))
  const projectLayersRef = useRef(projectLayers)
  const isReadonlyRef = useRef(isReadonly)
  const migratingLegacyImageNodeIdsRef = useRef<Set<string>>(new Set())
  const autoCreatedWorkspaceFileRef = useRef<string | null>(null)
  const lastAppliedBoardRenameSyncTokenRef = useRef(boardRenameSyncToken ?? 0)
  const dragOverlayFrameRef = useRef<number | null>(null)
  const dragDiagnosticNodeIdsRef = useRef<string[]>([])
  const nodeWriterRegistryRef = useRef(new Map<string, string>())
  const nextNodeWriterIdRef = useRef(2)
  const pendingAfterDragRenderStateCheckRef = useRef(false)
  const resizeHistoryActiveRef = useRef(false)
  const flowBoardRenderCountRef = useRef(0)
  const reactFlow = useReactFlow()
  const reactFlowStore = useStoreApi()
  const generationSessionRef = useRef('')
  const generationResultImportsRef = useRef(new Set<string>())
  const nodeTypesRef = useRef(flowNodeTypes)
  const edgeTypesRef = useRef(flowEdgeTypes)
  const defaultEdgeOptionsRef = useRef(flowDefaultEdgeOptions)
  const proOptionsRef = useRef(flowProOptions)
  const initialProjectInfo = useMemo(
    () => currentProjectInfo ?? initialProjectInfoOverride ?? readPersistedProjectInfo(),
    [currentProjectInfo, initialProjectInfoOverride],
  )
  const hasActiveBoard = typeof flowId === 'string' && flowId.trim().length > 0
  const activeFlowId = flowId ?? ''
  const projectBindingFlowId = requestedFlowId?.trim() || activeFlowId || undefined
  const initialDocument = useMemo(() => {
    if (!hasActiveBoard || (documentSourceEpoch !== undefined && documentSourceEpoch < 0)) {
      return emptyFlowDocument
    }

    return getFlowDocument(activeFlowId) ?? emptyFlowDocument
  }, [activeFlowId, documentSourceEpoch, hasActiveBoard])
  const {
    autosaveTimerRef, autosaveStartedAtRef, autosavePendingInteractionRef, autosaveRunningRef, autosaveConflictRef, hasUnsavedChangesRef, documentContentDirtyRef, projectStructureDirtyRef, documentRevisionRef, lastPersistedRevisionRef, lastRecoveryRevisionRef, saveInFlightRevisionRef,
    saveCoordinatorRef, documentDirtyVersion, documentContentVersion, clearAutosaveTimer,
    markDocumentChanged, markViewportChanged, markDocumentDirty, markProjectStructureDirty, keepDocumentDirty, resetDocumentRevisionState,
  } = useProjectSaveSession(projectIdRef)
  const latestBoardRuntimeSnapshotRef = useRef<BoardRuntimeSnapshot | null>(null)
  const lastRuntimeCommitSignatureRef = useRef<string | null | undefined>(undefined)
  // Initialize once; the hydration effect still resets signatures on source changes.
  if (lastRuntimeCommitSignatureRef.current === undefined) {
    lastRuntimeCommitSignatureRef.current = getDocumentSignature(initialDocument)
  }
  const runtimePatchedDocumentRevisionRef = useRef<number | null>(null)
  const commitCurrentBoardToRuntimeRef = useRef<(reason: string) => StoredFlowDocument | null>(() => null)
  const interactionStateRef = useRef<InteractionState>({ drag: null })
  const activeSelectionDragRef = useRef<ActiveSelectionDrag | null>(null)
  const [mediaRuntimeStore] = useState(createMediaRuntimeStore)
  const [nodeVisualInteractionStore] = useState(createNodeVisualInteractionStore)
  const mediaRuntimeStoreRef = useRef(mediaRuntimeStore)
  const nodeVisualInteractionStoreRef = useRef(nodeVisualInteractionStore)
  const clipboardPasteCountRef = useRef(0)
  const localClipboardPayloadRef = useRef<string | null>(null)
  const clipboardPrepareSequenceRef = useRef(0)
  const editorHandlersRef = useRef<AttachNodeHandlersOptions | null>(null)
  const [boardTitle, setBoardTitle] = useState(initialDocument.title)
  const [canvasColor, setCanvasColor] = useState<CanvasColorValue>(() => normalizeCanvasColorValue(initialDocument.canvasColor))
  const [customCanvasColor, setCustomCanvasColor] = useState<CustomCanvasColorState>(() =>
    buildCustomCanvasColorState(getCustomCanvasHex(initialDocument.canvasColor) ?? '#8c8c8c'),
  )
  const pendingNodeChangeCommitRef = useRef<{
    boardId: string
    markGeometryChanged: boolean
  } | null>(null)
  const [nodes, setNodesRaw] = useState<Array<Node<FlowNodeData>>>([])
  const setNodes = useCallback((action: SetStateAction<Array<Node<FlowNodeData>>>) => {
    const auditEnabled = isRuntimePathAuditEnabled()
    const callSite = auditEnabled ? getRuntimeAuditCallSite() : 'disabled'
    let writerId = 'WRITE_NODES_DISABLED'

    if (auditEnabled) {
      const existingWriterId = nodeWriterRegistryRef.current.get(callSite)
      writerId = existingWriterId ?? `WRITE_NODES_${String(nextNodeWriterIdRef.current++).padStart(2, '0')}`
      if (!existingWriterId) {
        nodeWriterRegistryRef.current.set(callSite, writerId)
        emitRuntimePathAudit('NODE_WRITER_REGISTERED', { writerId, callSite })
      }
    }

    setNodesRaw((currentNodes) => {
      const nextNodes = typeof action === 'function' ? action(currentNodes) : action

      if (auditEnabled) {
        const boardId = activeFlowIdRef.current
        const runtimeRevision = runtimeKernelRef.current.getState().boardState[boardId]?.revision ?? null
        for (const nodeId of dragDiagnosticNodeIdsRef.current.slice(0, 2)) {
          emitRuntimePathAudit(writerId, {
            writerId,
            callSite,
            boardId,
            nodeId,
            oldPosition: getAuditNodePosition(currentNodes, nodeId),
            newPosition: getAuditNodePosition(nextNodes, nodeId),
            runtimeRevision,
            timestamp: new Date().toISOString(),
          })
        }
      }

      return nextNodes
    })
  }, [])
  const [audioProductionNodeId, setAudioProductionNodeId] = useState<string | null>(null)
  const [edges, setEdges] = useState(initialDocument.edges)
  const [interactionState, setInteractionState] = useState<InteractionState>({ drag: null })
  const [viewportSnapshot, setViewportSnapshot] = useState(initialDocument.viewport)
  const [canvasDetailStore] = useState(() => createCanvasDetailStore(initialDocument.viewport.zoom))
  const canvasOverview = useSyncExternalStore(canvasDetailStore.subscribe, canvasDetailStore.getSnapshot, () => false)
  const applyMeasuredNodesRef = useRef<(changes: NodeChange[]) => void>(() => {})
  const [nodeMeasurements] = useState(() => createNodeMeasurementQueue({apply: changes => applyMeasuredNodesRef.current(changes)}))
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([])
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<string[]>([])
  const [gridVisible, setGridVisible] = useState(true)
  const [mediaTitlesHidden, setMediaTitlesHidden] = useState(() => {
    try {
      return window.localStorage.getItem('flow-whiteboard:hide-media-titles') === 'true'
    } catch {
      return false
    }
  })
  useEffect(() => {
    try {
      window.localStorage.setItem('flow-whiteboard:hide-media-titles', String(mediaTitlesHidden))
    } catch {
      // Keep the current display setting usable when browser storage is unavailable.
    }
  }, [mediaTitlesHidden])
  const [interactionRenderPhase, setInteractionRenderPhase] = useState<MediaPerformancePhase>('idle')
  const interactionRenderPhaseRef = useRef<MediaPerformancePhase>('idle')
  const [isSaving, setIsSaving] = useState(false)
  const history = useBoardHistory<FlowSnapshot>(initialDocument.title)
  const {
    pastSnapshots, futureSnapshots, pushHistoryEntry, recordNodeChange, recordTitle, syncTitle,
    clearPendingText, beginNodeEdit, endNodeEdit, beginTitleEdit, endTitleEdit, resetHistory
  } = history
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(
    !transientProjectLaunch && projectRuntimeMode === 'directory' ? initialDocument.updatedAt : null,
  )
  const [lastRecoveryAt, setLastRecoveryAt] = useState<string | null>(
    hasPersistedRecovery ? initialDocument.updatedAt : null,
  )
  const [autosaveStatus, setAutosaveStatus] = useState<AutosaveStatus>({ kind: 'idle' })
  const [saveSuccessFeedback, setSaveSuccessFeedback] = useState<ProjectSaveSuccessFeedback | null>(null)
  const saveSuccessFeedbackTimerRef = useRef<number | null>(null)
  const [edgeToolbar, setEdgeToolbar] = useState<EdgeToolbarState>(null)
  const [edgeLabelEdit, setEdgeLabelEdit] = useState<EdgeLabelEditState>(null)
  const [edgeLabelError, setEdgeLabelError] = useState('')
  const [connectionInteractionState, setConnectionInteractionState] = useState<ConnectionInteractionState>({
    previewTargetId: null,
  })

  flowBoardRenderCountRef.current += 1
  const media = useBoardMediaState(runtimeKernelRef)
  const {
    imageAssetMap, videoAssetMap, videoObjectUrlMap, imageAssetMapRef, videoAssetMapRef,
    videoObjectUrlMapRef, updateImageAssetMap, updateVideoAssetMap, resetMedia, mediaLoadError,
    retryMediaLoad
  } = media
  const [activeImageTool, setActiveImageTool] = useState<ActiveImageToolState | null>(null)
  const [hoverInteractionState, setHoverInteractionState] = useState<HoverInteractionState>({
    activeMediaNodeId: null,
    hoveredVideoNodeIds: [],
  })
  const [imageViewer, setImageViewer] = useState<ImageViewerState | null>(null)
  const [videoViewer, setVideoViewer] = useState<VideoViewerState | null>(null)
  const [boardViewer, setBoardViewer] = useState<BoardViewerState | null>(null)
  const [canvasViewportSize, setCanvasViewportSize] = useState({ width: 0, height: 0 })
  const [interactionRenderViewport, setInteractionRenderViewport] = useState<Viewport | null>(null)
  const finishViewportMoveRef = useRef<(viewport: Viewport) => void>(() => {})
  const frozenViewportRectRef = useRef<ViewportCullingRect | null>(null)
  const [canvasPaletteOpen, setCanvasPaletteOpen] = useState(false)
  const [tonePaletteOpen, setTonePaletteOpen] = useState(false)
  const [isDockOpen, setIsDockOpen] = useState(false)
  const [diagramDocumentNodeId, setDiagramDocumentNodeId] = useState<string | null>(null)
  const [activeEditingNodeId, setActiveEditingNodeId] = useState<string | null>(null)
  const [diagramSnapEnabled, setDiagramSnapEnabled] = useState(true)
  const [diagramGuides, setDiagramGuides] = useState<DiagramGuide[]>([])
  const diagramDragPositionsRef = useRef<Record<string, XYPosition>>({})
  const [interactionVisualSimplificationDisabled] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.localStorage.getItem(interactionVisualSimplificationFlag) === '1',
  )
  const [anytypeBinding, setAnytypeBinding] = useState<AnytypeFlowBinding>(() => readAnytypeFlowBinding(activeFlowId))
  const [anytypeStatus, setAnytypeStatus] = useState<AnytypeBridgeStatus | null>(null)
  const [anytypeSpaces, setAnytypeSpaces] = useState<AnytypeSpace[]>([])
  const [anytypeBusy, setAnytypeBusy] = useState(false)
  const [anytypeMessage, setAnytypeMessage] = useState<string>('')
  const [localFileMessage, setLocalFileMessage] = useState('')
  const [localFileHandle, setLocalFileHandleState] = useState<FileSystemFileHandle | null>(null)
  const [localFileName, setLocalFileName] = useState('')
  const [localFilePathLabel, setLocalFilePathLabel] = useState('')
  const [projectId, setProjectId] = useState(initialProjectInfo.id)
  const [projectTitle, setProjectTitle] = useState(initialProjectInfo.title)
  const [collaborationOpen, setCollaborationOpen] = useState(false)
  const [groupCollaborationOpen, setGroupCollaborationOpen] = useState(false)
  const [canvasSearchOpen, setCanvasSearchOpen] = useState(false)
  const aiScopeKey = `${projectId}:${activeFlowId}:${documentSourceEpoch ?? 0}`
  const [aiScope, setAIScope] = useState<{key: string; groupId: string | null; revision: number}>(() => ({key: aiScopeKey, groupId: null, revision: 0}))
  const effectiveAIScope = aiScope.key === aiScopeKey ? aiScope : {key: aiScopeKey, groupId: null, revision: 0}
  const aiScopeRef = useRef(effectiveAIScope)
  aiScopeRef.current = effectiveAIScope
  const aiGeometryFitRef = useRef<{nodeIds: Set<string>; groupIds: Set<string>} | null>(null)
  const [collaborationSelectedId, setCollaborationSelectedId] = useState<string | null>(null)
  const [collaborationBusy, setCollaborationBusy] = useState(false)
  const collaborationPromotionBaselineRef = useRef<{projectId:string; sourceEpoch:number; document:StoredFlowDocument} | null>(null)
  const collaborationPromotionRef = useRef<{from:string; to:string; boardIds:string[]; flush:()=>Promise<void>; running?:Promise<void>} | null>(null)
  const [collaborationMigrationError, setCollaborationMigrationError] = useState('')
  const collaboration = useCollaborationHistory({ projectId, boardId: activeFlowId,
    sourceEpoch: documentSourceEpoch ?? 0, initialDocument: collaborationPromotionBaselineRef.current?.projectId === projectId && collaborationPromotionBaselineRef.current.sourceEpoch === (documentSourceEpoch ?? 0) && collaborationPromotionBaselineRef.current.document.id === activeFlowId ? collaborationPromotionBaselineRef.current.document : initialDocument, readOnly: isReadonly || isEmbedMode || !hasActiveBoard })
  const { recordDocument: recordCollaborationDocument, beginAIChange: beginCollaborationAIChange, flush: flushCollaborationHistory, createCheckpoint: createCollaborationCheckpoint } = collaboration
  const collaborationLatestRef = useRef({collaboration, collaborationBackup})
  collaborationLatestRef.current = {collaboration, collaborationBackup}
  const synchronizeCollaborationPromotion = useCallback(async () => {
    const promotion = collaborationPromotionRef.current
    if (!promotion || promotion.to !== projectIdRef.current) return
    if (promotion.running) return promotion.running
    const work = async () => {
      try {
        await promotion.flush()
        await copyCollaborationProjectHistory(collaborationHistoryStore, promotion.from, promotion.to, promotion.boardIds)
        const currentDirectory = await getCollaborationBackupDirectory(promotion.to)
        if (!currentDirectory) {
          const previousDirectory = await getCollaborationBackupDirectory(promotion.from)
          if (previousDirectory) await setCollaborationBackupDirectory(promotion.to, previousDirectory)
        }
        if (projectIdRef.current === promotion.to) {
          await collaborationLatestRef.current.collaboration.refresh()
          // Reload the migrated directory association without requesting permissions.
          if (!currentDirectory) await collaborationLatestRef.current.collaborationBackup?.refreshBackups().catch(() => undefined)
          setCollaborationMigrationError('')
        }
        if (collaborationPromotionRef.current === promotion) collaborationPromotionRef.current = null
      } catch (error) {
        if (projectIdRef.current === promotion.to) setCollaborationMigrationError(`项目已保存，协作记录迁移待重试：${error instanceof Error ? error.message : '未知错误'}`)
      } finally { promotion.running = undefined }
    }
    promotion.running = work()
    return promotion.running
  }, [])
  const registerCollaborationPromotion = useCallback((from: string, target: StoredFlowProjectSnapshot) => {
    if (from === target.id) return
    const document = target.boards.find(board => board.document.id === activeFlowId)?.document
    if (document) collaborationPromotionBaselineRef.current = {projectId: target.id, sourceEpoch: documentSourceEpoch ?? 0, document}
    collaborationPromotionRef.current = {from, to: target.id, boardIds: target.boards.map(board => board.document.id), flush: flushCollaborationHistory}
  }, [activeFlowId, documentSourceEpoch, flushCollaborationHistory])
  useEffect(() => { void Promise.resolve().then(synchronizeCollaborationPromotion) }, [projectId, synchronizeCollaborationPromotion])
  const captureEditorOperation = useEditorOperationScope({
    projectId, boardId: activeFlowId, sourceEpoch: documentSourceEpoch ?? 0, isReadonly,
  })
  const captureMediaReadOperation = useEditorOperationScope({
    projectId, boardId: activeFlowId, sourceEpoch: documentSourceEpoch ?? 0, isReadonly: false,
  })
  useLayoutEffect(() => {
    nodeMeasurements.clear()
    connectStartRef.current = null
    return () => {
      nodeMeasurements.clear()
      connectStartRef.current = null
    }
  }, [activeFlowId, documentSourceEpoch, nodeMeasurements, projectId])
  const activeDirectoryBinding = projectRuntimeMode === 'directory'
    ? getActiveDirectoryBinding(directoryRuntimeState, projectId)
    : undefined
  const [workspaceDirectoryHandle, setWorkspaceDirectoryHandleState] = useState<FileSystemDirectoryHandle | null>(activeDirectoryBinding?.handle ?? null)
  const workspaceDirectoryHandleRef = useRef<FileSystemDirectoryHandle | null>(workspaceDirectoryHandle)
  const [directoryBindingState, setDirectoryBindingState] = useState<ProjectDirectoryBindingUiState>(() => ({
    status: transientProjectLaunch
      ? 'missing'
      : projectRuntimeMode === 'directory'
        ? 'linked'
        : isTauriDesktop
          ? 'missing'
          : 'checking',
  }))
  const directoryBindingRestoreKeyRef = useRef<string | null>(null)
  const [workspaceProjectRoot, setWorkspaceProjectRoot] = useState<ProjectRootToken | null>(null)
  const workspaceProjectRootRef = useRef<ProjectRootToken | null>(workspaceProjectRoot)
  const [workspaceHostManifestPath, setWorkspaceHostManifestPath] = useState('')
  const workspaceHostManifestPathRef = useRef(workspaceHostManifestPath)
  const [workspaceDirectoryName, setWorkspaceDirectoryName] = useState('')
  const lastWorkspaceDirectorySelectionOutcomeRef = useRef<'cancelled' | 'permission-denied' | 'unsupported' | 'failed' | null>(null)

  useEffect(() => {
    onDirectoryBindingStatusChange?.(directoryBindingState.status)
  }, [directoryBindingState.status, onDirectoryBindingStatusChange])

  const clearProjectSaveSuccessFeedback = useCallback(() => {
    if (saveSuccessFeedbackTimerRef.current !== null) {
      window.clearTimeout(saveSuccessFeedbackTimerRef.current)
      saveSuccessFeedbackTimerRef.current = null
    }
    setSaveSuccessFeedback(null)
  }, [])

  const showProjectSaveSuccessFeedback = useCallback((trigger: ProjectSaveSuccessFeedback['trigger']) => {
    if (saveSuccessFeedbackTimerRef.current !== null) {
      window.clearTimeout(saveSuccessFeedbackTimerRef.current)
    }
    setSaveSuccessFeedback(buildProjectSaveSuccessFeedback(trigger))
    saveSuccessFeedbackTimerRef.current = window.setTimeout(() => {
      saveSuccessFeedbackTimerRef.current = null
      setSaveSuccessFeedback(null)
    }, 3200)
  }, [])

  useEffect(() => () => {
    if (saveSuccessFeedbackTimerRef.current !== null) {
      window.clearTimeout(saveSuccessFeedbackTimerRef.current)
    }
  }, [])

  useEffect(() => {
    const capabilityMessage = getWebSaveCapabilityMessage(webSaveCapability)

    if (capabilityMessage) {
      setLocalFileMessage(capabilityMessage)
    }
  }, [webSaveCapability])

  const recentImageImportRef = useRef<{ signature: string; timestamp: number } | null>(null)
  const recentVideoImportRef = useRef<{ signature: string; timestamp: number } | null>(null)
  const lastPersistedSignatureRef = useRef<string | null>(null)
  const lastPersistedContentSignatureRef = useRef<string | null>(null)
  if (lastPersistedSignatureRef.current === null) {
    lastPersistedSignatureRef.current = getDocumentSignature(initialDocument)
  }
  if (lastPersistedContentSignatureRef.current === null) {
    lastPersistedContentSignatureRef.current = getDocumentContentSignature(initialDocument)
  }
  const effectiveProjectTitle = currentProjectInfo?.title.trim() || projectTitle
  const requiresProjectMigration = requiresCurrentProjectMigration(
    projectRuntimeMode,
    Object.values(directoryRuntimeState?.boardRuntimeById ?? {}).map((board) => board.doc),
  )
  const toolbarTitle = hasActiveBoard ? boardTitle : effectiveProjectTitle
  const boardSummaryMap = useMemo(
    () => Object.fromEntries(boardSummaries.map((summary) => [summary.id, summary])),
    [boardSummaries],
  )
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node] as const)), [nodes])
  const mediaNodes = useMemo(
    () => nodes.filter((node) => isImageNode(node) || isVideoNode(node)),
    [nodes],
  )
  const videoNodes = useMemo(() => nodes.filter((node) => isVideoNode(node)), [nodes])
  const nodeByIdRef = useRef(nodeById)
  const pendingDiagramDocumentsRef = useRef(new Map<string, DiagramDocument>())
  const stageUnpersistedProjectAssets = useCallback((options: {
    imageAssetIds?: Iterable<string>
    videoAssetIds?: Iterable<string>
  }) => {
    const imageAssetIds = Array.from(new Set(options.imageAssetIds ?? []))
      .filter((assetId) => !persistedImageAssetIdsRef.current.has(assetId))
    const videoAssetIds = Array.from(new Set(options.videoAssetIds ?? []))
      .filter((assetId) => !persistedVideoAssetIdsRef.current.has(assetId))
    if (imageAssetIds.length === 0 && videoAssetIds.length === 0) {
      return
    }
    stageProjectAssets({
      projectId: projectIdRef.current || projectId,
      imageAssetIds,
      videoAssetIds,
    })
  }, [projectId])

  useEffect(() => {
    void importAudioAssets(persistedBinaryAssetsRef.current).catch(error => setLocalFileMessage(error instanceof Error ? error.message : '音频缓存读取失败'))
  }, [projectId])

  useEffect(() => {
    projectIdRef.current = projectId
    projectSaveSession.projectId = projectId
  }, [projectId])

  useEffect(() => {
    activeFlowIdRef.current = activeFlowId
  }, [activeFlowId])

  const logRuntimeStateCheck = useCallback((
    phase: string,
    overlayOverride?: DragInteractionState | null,
  ) => {
    if (!isRuntimePathAuditEnabled()) {
      return
    }

    const boardId = activeFlowIdRef.current || activeFlowId
    const reactFlowNodes = reactFlow.getNodes() as Array<Node<FlowNodeData>>
    const documentNodes = runtimeKernelRef.current.getState().boardState[boardId]?.document.nodes ?? []
    const runtimeSnapshotNodes = latestBoardRuntimeSnapshotRef.current?.nodes ?? []
    const overlay = overlayOverride === undefined ? interactionStateRef.current.drag : overlayOverride

    for (const nodeId of dragDiagnosticNodeIdsRef.current.slice(0, 2)) {
      emitRuntimePathAudit('STATE_CHECK', {
        phase,
        boardId,
        nodeId,
        reactFlow: getAuditNodePosition(reactFlowNodes, nodeId),
        document: getAuditNodePosition(documentNodes, nodeId),
        runtimeSnapshot: getAuditNodePosition(runtimeSnapshotNodes, nodeId),
        overlay: overlay?.nodePositions[nodeId]
          ? { ...overlay.nodePositions[nodeId] }
          : null,
        runtimeRevision: runtimeKernelRef.current.getState().boardState[boardId]?.revision ?? null,
        timestamp: new Date().toISOString(),
      })
    }
  }, [activeFlowId, reactFlow])

  useEffect(() => {
    if (!import.meta.env.DEV) {
      return
    }

    emitRuntimePathAudit('APP_SOURCE_MARKER', {
      repo: import.meta.env.VITE_APP_SOURCE_REPO,
      head: import.meta.env.VITE_APP_SOURCE_HEAD,
      buildTime: import.meta.env.VITE_APP_SOURCE_BUILD_TIME,
      runtime: isTauriDesktop ? 'tauri' : 'web',
      currentRoute: window.location.href,
      projectMode: describeRuntimeProjectMode(projectRuntimeMode, transientProjectLaunch),
      runtimeProjectMode: projectRuntimeMode,
      packageCwd: import.meta.env.VITE_APP_SOURCE_REPO,
      projectId,
      boardId: activeFlowId,
    })
  }, [activeFlowId, isTauriDesktop, projectId, projectRuntimeMode, transientProjectLaunch])

  useEffect(() => {
    if (!pendingAfterDragRenderStateCheckRef.current) {
      return
    }

    pendingAfterDragRenderStateCheckRef.current = false
    logRuntimeStateCheck('next-react-render')
  }, [logRuntimeStateCheck, nodes])

  const draggedNodeIds = useMemo(
    () => new Set(interactionState.drag?.nodeIds ?? []),
    [interactionState.drag?.nodeIds],
  )
  const selectedSingleNode = selectedNodeIds.length === 1 ? nodeById.get(selectedNodeIds[0]) ?? null : null
  const mediaVisibleNodeIds = useMemo(() => {
    const collapsed = getCollapsedDescendantNodeIds(nodes)
    return computeViewportCulling({ nodes: nodes.filter(node => !collapsed.has(node.id)), viewport: interactionRenderViewport ?? viewportSnapshot,
      viewportSize: canvasViewportSize, forcedVisibleNodeIds: new Set(selectedNodeIds) }).visibleNodeIds
  }, [nodes, viewportSnapshot, interactionRenderViewport, canvasViewportSize, selectedNodeIds])
  const requiredImageAssetIds = useMemo(() => [
    ...(imageViewer?.assetId ? [imageViewer.assetId] : []),
    ...(selectedSingleNode?.type === 'videoGeneration' ? nodes.flatMap(node =>
      node.type === 'imageNode' && 'assetId' in node.data && node.data.assetId ? [node.data.assetId] : []) : []),
  ], [imageViewer?.assetId, selectedSingleNode?.type, nodes])
  const { ensureImageAssets } = useBoardMediaLoading({
    nodes, desktopHost, workspaceDirectoryHandle, workspaceProjectRoot, projectIdRef,
    persistedImageAssetIdsRef, persistedVideoAssetIdsRef, media,
    visibleNodeIds: mediaVisibleNodeIds, openedDocumentNodeId: diagramDocumentNodeId,
    requiredImageAssetIds, requiredVideoAssetIds: videoViewer?.assetId ? [videoViewer.assetId] : [],
    mediaScopeKey: `${projectId}:${activeFlowId}:${documentSourceEpoch ?? 0}:${currentSaveSessionId()}`,
  })
  const ensureVideoAssets = useCallback(async (ids: readonly string[]) => {
    const origin = captureMediaReadOperation()
    const missing = ids.filter(id => !videoAssetMapRef.current[id])
    const loaded = missing.length && workspaceProjectRoot && desktopHost.runtime === 'tauri'
      ? await loadHostProjectAssetsById({host: desktopHost, projectRoot: workspaceProjectRoot, videoAssetIds: missing, imageAssetIds: []})
      : missing.length && workspaceDirectoryHandle
        ? await loadProjectAssetsById(workspaceDirectoryHandle, {videoAssetIds: missing, imageAssetIds: []}) : {videoAssets: []}
    origin.assertCurrent()
    if (loaded.videoAssets.length) await importVideoAssetBundle(loaded.videoAssets)
    const records = await getVideoAssets([...ids])
    origin.assertCurrent()
    return Object.values(records)
  }, [captureMediaReadOperation, desktopHost, videoAssetMapRef, workspaceDirectoryHandle, workspaceProjectRoot])
  useEffect(() => { setActiveEditingNodeId(null) }, [activeFlowId, documentSourceEpoch])
  const hasSelectedGroupedNodes = selectedNodeIds.some((nodeId) => {
    const node = nodeById.get(nodeId)
    return isEditableNode(node) && !!node?.parentNode && isGroupNode(nodeById.get(node.parentNode))
  })
  const hasSelectedGroup = selectedNodeIds.some((nodeId) => isGroupNode(nodeById.get(nodeId)))
  const canUngroupSelection = !isReadonly && (hasSelectedGroupedNodes || hasSelectedGroup)
  const ungroupActionLabel = hasSelectedGroup && !hasSelectedGroupedNodes ? '解散组' : '移出组'
  const shouldSimplifyInteractionVisuals =
    !interactionVisualSimplificationDisabled &&
    interactionRenderPhase !== 'idle'
  const shouldFreezeRenderedCulling = interactionRenderPhase !== 'idle'
  const renderShellViewport = shouldFreezeRenderedCulling ? interactionRenderViewport : null
  const interactionRenderShellBuffer = useMemo(
    () => getInteractionRenderShellBuffer(canvasViewportSize),
    [canvasViewportSize],
  )

  const setViewportZoomInteraction = useCallback((active: boolean) => {
    if (viewportZoomInteractionRef.current === active) {
      return
    }

    viewportZoomInteractionRef.current = active
  }, [])

  useEffect(() => {
    nodeByIdRef.current = nodeById
    pendingDiagramDocumentsRef.current.clear()
    clearPendingText()
  }, [nodeById, clearPendingText])




  useEffect(() => {
    if (!currentProjectInfo) {
      return
    }

    const nextProjectId = currentProjectInfo.id.trim()
    const nextProjectTitle = currentProjectInfo.title.trim()

    if (nextProjectId) {
      setProjectId((currentProjectId) => currentProjectId === nextProjectId ? currentProjectId : nextProjectId)
    }

    if (nextProjectTitle) {
      setProjectTitle((currentProjectTitle) =>
        currentProjectTitle === nextProjectTitle ? currentProjectTitle : nextProjectTitle,
      )
    }
  }, [currentProjectInfo])

  useEffect(() => {
    if (interactionRenderPhase === 'idle') {
      clearPanRenderVerification(pendingViewportRef.current ?? undefined)
      setViewportZoomInteraction(false)
    }
  }, [interactionRenderPhase, setViewportZoomInteraction])

  useEffect(() => {
    setPanRenderVerificationPhase(interactionRenderPhase)
    recordCanvasPerformanceDiagnostic(
      {
        kind: 'interaction-visual-mode',
        component: 'FlowBoardPage',
        phase: interactionRenderPhase,
        simplified: shouldSimplifyInteractionVisuals,
        zoomShellFreeze: false,
      },
      {
        state: {
          interactionVisualPhase: interactionRenderPhase,
          interactionVisualSimplified: shouldSimplifyInteractionVisuals,
          interactionZoomShellFreeze: false,
        },
      },
    )
  }, [interactionRenderPhase, shouldSimplifyInteractionVisuals])

  useEffect(() => {
    recordCanvasPerformanceDiagnostic(
      {
        kind: 'interaction-render-layer',
        component: 'FlowBoardPage',
        phase: interactionRenderPhase,
        renderedNodeCount: renderedNodeIdsDebugRef.current.length,
        renderedEdgeCount: renderedEdgeIdsDebugRef.current.length,
        renderedCullingMode: shouldFreezeRenderedCulling ? 'bounded-shell' : 'exact',
        renderedEdgeCullingMode: shouldFreezeRenderedCulling ? 'frozen-shell' : 'exact',
        renderedShellBuffer: renderShellViewport ? interactionRenderShellBuffer : null,
        controlsVisible: !isEmbedMode,
        backgroundVisible: gridVisible,
        internalVisibleElementCulling: false,
      },
      {
        state: {
          interactionRenderLayerPhase: interactionRenderPhase,
          interactionRenderedNodeCount: renderedNodeIdsDebugRef.current.length,
          interactionRenderedEdgeCount: renderedEdgeIdsDebugRef.current.length,
          interactionRenderedCullingMode: shouldFreezeRenderedCulling ? 'bounded-shell' : 'exact',
          interactionRenderedEdgeCullingMode: shouldFreezeRenderedCulling ? 'frozen-shell' : 'exact',
          interactionRenderedShellBufferX: renderShellViewport ? interactionRenderShellBuffer.x : 0,
          interactionRenderedShellBufferY: renderShellViewport ? interactionRenderShellBuffer.y : 0,
          interactionInternalVisibleElementCulling: false,
        },
      },
    )
  }, [
    gridVisible,
    renderShellViewport,
    interactionRenderShellBuffer,
    interactionRenderPhase,
    isEmbedMode,
    shouldFreezeRenderedCulling,
    shouldSimplifyInteractionVisuals,
  ])

  const directUrl = useMemo(() => {
    if (typeof window === 'undefined') {
      return activeFlowId ? `/flow?id=${activeFlowId}` : '/flow'
    }

    const nextUrl = new URL(window.location.href)
    if (activeFlowId) {
      nextUrl.searchParams.set('id', activeFlowId)
    } else {
      nextUrl.searchParams.delete('id')
    }
    nextUrl.searchParams.delete('embed')
    nextUrl.searchParams.delete('readonly')
    return nextUrl.toString()
  }, [activeFlowId])

  const readonlyEmbedUrl = useMemo(() => {
    if (typeof window === 'undefined') {
      return `${directUrl}&embed=1&readonly=1`
    }

    const nextUrl = new URL(directUrl)
    nextUrl.searchParams.set('embed', '1')
    nextUrl.searchParams.set('readonly', '1')
    return nextUrl.toString()
  }, [directUrl])

  useEffect(() => {
    const canvasElement = canvasRef.current

    if (!canvasElement) {
      return
    }

    const updateCanvasSize = () => {
      const width = canvasElement.clientWidth, height = canvasElement.clientHeight
      setCanvasViewportSize(current => current.width === width && current.height === height ? current : {width, height})
    }

    updateCanvasSize()

    return observeResizeInFrame(canvasElement, updateCanvasSize)
  }, [])

  useEffect(() => {
    recordCanvasPerformanceDiagnostic(
      {
        kind: 'flow-board-render',
        component: 'FlowBoardPage',
        count: flowBoardRenderCountRef.current,
        dragging: !!interactionStateRef.current.drag,
        phase: mediaRuntimeStoreRef.current.getPerformanceSnapshot().phase,
      },
      {
        counter: 'flowBoardRenders',
        state: {
          flowBoardRenderCount: flowBoardRenderCountRef.current,
        },
      },
    )
  })

  const clearMediaPerformanceSettleTimer = useCallback(() => {
    if (mediaPerformanceSettleTimerRef.current !== null) {
      window.clearTimeout(mediaPerformanceSettleTimerRef.current)
      mediaPerformanceSettleTimerRef.current = null
    }
  }, [])

  const clearMediaViewportMoveEndTimer = useCallback(() => {
    if (mediaViewportMoveEndTimerRef.current !== null) {
      window.clearTimeout(mediaViewportMoveEndTimerRef.current)
      mediaViewportMoveEndTimerRef.current = null
    }
  }, [])

  const clearDragOverlayFrame = useCallback(() => {
    if (dragOverlayFrameRef.current === null) {
      return
    }

    window.cancelAnimationFrame(dragOverlayFrameRef.current)
    dragOverlayFrameRef.current = null
  }, [])

  const freezeRenderedInteractionLayer = useCallback((reason: string) => {
    if (frozenRenderedNodesRef.current) {
      return
    }

    frozenRenderedNodesRef.current = renderedNodesRef.current
    frozenRenderedEdgesRef.current = renderedEdgesRef.current
    recordCanvasPerformanceDiagnostic({
      kind: 'rendered-layer-freeze',
      component: 'FlowBoardPage',
      reason,
      renderedNodeCount: frozenRenderedNodesRef.current.length,
      renderedEdgeCount: frozenRenderedEdgesRef.current?.length ?? 0,
    })
  }, [])

  const releaseRenderedInteractionLayerFreeze = useCallback((reason: string) => {
    if (!frozenRenderedNodesRef.current && !frozenRenderedEdgesRef.current) {
      return
    }

    const renderedNodeCount = frozenRenderedNodesRef.current?.length ?? 0
    const renderedEdgeCount = frozenRenderedEdgesRef.current?.length ?? 0
    frozenRenderedNodesRef.current = null
    frozenRenderedEdgesRef.current = null
    recordCanvasPerformanceDiagnostic({
      kind: 'rendered-layer-unfreeze',
      component: 'FlowBoardPage',
      reason,
      renderedNodeCount,
      renderedEdgeCount,
    })
  }, [])

  const applyDragOverlayToReactFlowStore = useCallback((dragInteraction: DragInteractionState | null) => {
    if (!dragInteraction) {
      return
    }

    const sourceNodes = frozenRenderedNodesRef.current ?? renderedNodesRef.current
    const nextNodes = applyDragOverlay(sourceNodes, dragInteraction)

    if (nextNodes === sourceNodes) {
      return
    }

    if (isRuntimePathAuditEnabled()) {
      const boardId = activeFlowIdRef.current
      const runtimeRevision = runtimeKernelRef.current.getState().boardState[boardId]?.revision ?? null
      for (const nodeId of dragDiagnosticNodeIdsRef.current.slice(0, 2)) {
        emitRuntimePathAudit('WRITE_NODES_01', {
          writerId: 'WRITE_NODES_01',
          callSite: 'applyDragOverlayToReactFlowStore',
          boardId,
          nodeId,
          oldPosition: getAuditNodePosition(sourceNodes, nodeId),
          newPosition: getAuditNodePosition(nextNodes, nodeId),
          runtimeRevision,
          timestamp: new Date().toISOString(),
        })
      }
      lastDirectReactFlowWriteNodesRef.current = nextNodes
    }

    reactFlowStore.getState().setNodes(nextNodes)
  }, [reactFlowStore])

  const commitDragOverlayToRenderedRefs = useCallback((dragInteraction: DragInteractionState | null) => {
    if (!dragInteraction) {
      return
    }

    renderedNodesRef.current = applyDragOverlay(renderedNodesRef.current, dragInteraction)

    if (frozenRenderedNodesRef.current) {
      frozenRenderedNodesRef.current = applyDragOverlay(frozenRenderedNodesRef.current, dragInteraction)
    }
  }, [])

  const scheduleDragOverlayFrame = useCallback(() => {
    if (dragOverlayFrameRef.current !== null) {
      return
    }

    dragOverlayFrameRef.current = window.requestAnimationFrame(() => {
      dragOverlayFrameRef.current = null
      applyDragOverlayToReactFlowStore(interactionStateRef.current.drag)
      recordCanvasPerformanceDiagnostic(
        {
          kind: 'drag-overlay-frame',
          component: 'FlowBoardPage',
          trackedCount: interactionStateRef.current.drag?.nodeIds.length ?? 0,
        },
        {
          counter: 'dragOverlayFrames',
          state: {
            dragTrackedNodeCount: interactionStateRef.current.drag?.nodeIds.length ?? 0,
          },
        },
      )
    })
  }, [applyDragOverlayToReactFlowStore])

  const setMediaPerformancePhase = useCallback((
    phase: MediaPerformancePhase,
    viewportZoom?: number,
    options?: { notifyMediaRuntime?: boolean },
  ) => {
    const currentSnapshot = mediaRuntimeStoreRef.current.getPerformanceSnapshot()
    const nextZoom = viewportZoom ?? currentSnapshot.viewportZoom
    const shouldNotifyMediaRuntime = options?.notifyMediaRuntime ?? true
    const runtimeSnapshotChanged = currentSnapshot.phase !== phase || currentSnapshot.viewportZoom !== nextZoom
    const interactionPhaseChanged = interactionRenderPhaseRef.current !== phase

    if (!runtimeSnapshotChanged && !interactionPhaseChanged) {
      return
    }

    if (runtimeSnapshotChanged) {
      mediaRuntimeStoreRef.current.setPerformanceSnapshot(
        {
          phase,
          viewportZoom: nextZoom,
        },
        { notify: shouldNotifyMediaRuntime },
      )
    }

    if (interactionPhaseChanged) {
      interactionRenderPhaseRef.current = phase
      setInteractionRenderPhase(phase)
    }

    recordCanvasInteractionPhaseDiagnostic(phase, {
      viewportZoom: Number(nextZoom.toFixed(4)),
      dragging: mediaPerformanceFlagsRef.current.dragging,
      viewportMoving: mediaPerformanceFlagsRef.current.viewportMoving,
      mediaRuntimeNotified: runtimeSnapshotChanged && shouldNotifyMediaRuntime,
    })
  }, [])

  const syncMediaPerformanceMode = useCallback((viewportZoom?: number) => {
    const {
    dragging, viewportMoving
  } = mediaPerformanceFlagsRef.current
    const nextZoom = viewportZoom ?? mediaRuntimeStoreRef.current.getPerformanceSnapshot().viewportZoom

    if (dragging || viewportMoving) {
      clearMediaPerformanceSettleTimer()
      setMediaPerformancePhase('interactive', nextZoom, { notifyMediaRuntime: false })
      return
    }

    clearMediaPerformanceSettleTimer()
    setMediaPerformancePhase('settling', nextZoom, { notifyMediaRuntime: false })
    mediaPerformanceSettleTimerRef.current = window.setTimeout(() => {
      mediaPerformanceSettleTimerRef.current = null
      setMediaPerformancePhase('idle', nextZoom)
    }, mediaInteractionSettleDelayMs)
  }, [clearMediaPerformanceSettleTimer, setMediaPerformancePhase])

  const setMediaDraggingActive = useCallback((active: boolean) => {
    if (mediaPerformanceFlagsRef.current.dragging === active) {
      return
    }

    mediaPerformanceFlagsRef.current = {
      ...mediaPerformanceFlagsRef.current,
      dragging: active,
    }
    syncMediaPerformanceMode()
  }, [syncMediaPerformanceMode])

  const setMediaViewportMovingActive = useCallback((active: boolean, viewportZoom?: number) => {
    if (
      mediaPerformanceFlagsRef.current.viewportMoving === active &&
      viewportZoom === undefined
    ) {
      return
    }

    mediaPerformanceFlagsRef.current = {
      ...mediaPerformanceFlagsRef.current,
      viewportMoving: active,
    }
    syncMediaPerformanceMode(viewportZoom)
  }, [syncMediaPerformanceMode])

  const visibleVideoNodeIds = useMemo(() => {
    if (canvasViewportSize.width <= 0 || canvasViewportSize.height <= 0) {
      return new Set<string>()
    }

    const minX = -viewportSnapshot.x / viewportSnapshot.zoom
    const minY = -viewportSnapshot.y / viewportSnapshot.zoom
    const maxX = (canvasViewportSize.width - viewportSnapshot.x) / viewportSnapshot.zoom
    const maxY = (canvasViewportSize.height - viewportSnapshot.y) / viewportSnapshot.zoom
    return new Set(
      videoNodes
        .filter((node) => {
          const absolutePosition = getNodeAbsolutePosition(node, nodeById)
          const size = getNodeSize(node)
          const right = absolutePosition.x + size.width
          const bottom = absolutePosition.y + size.height

          return right >= minX && absolutePosition.x <= maxX && bottom >= minY && absolutePosition.y <= maxY
        })
        .map((node) => node.id),
    )
  }, [canvasViewportSize.height, canvasViewportSize.width, nodeById, videoNodes, viewportSnapshot.x, viewportSnapshot.y, viewportSnapshot.zoom])

  const autoplayVideoNodeIds = useMemo(() => {
    const visibleHoveredIds = hoverInteractionState.hoveredVideoNodeIds.filter((nodeId) => visibleVideoNodeIds.has(nodeId))
    return new Set(visibleHoveredIds.slice(-videoPreviewConcurrencyLimit))
  }, [hoverInteractionState.hoveredVideoNodeIds, visibleVideoNodeIds])

  const applyNodeVisualInteractionSnapshot = useCallback((
    runtimeVisibleNodeIds = runtimeVisibleNodeIdsRef.current,
    renderMountedNodeIds = renderMountedNodeIdsRef.current,
  ) => {
    nodeVisualInteractionStoreRef.current.setSnapshot({
      previewTargetId: connectionInteractionState.previewTargetId,
      activeImageTool,
      autoplayVideoNodeIds,
      renderMountedNodeIds,
      runtimeVisibleNodeIds,
    })
  }, [activeImageTool, autoplayVideoNodeIds, connectionInteractionState.previewTargetId])

  const commitRuntimeVisibleNodeIds = useCallback(({
    nextVisibleNodeIds,
    mode,
    reason,
    viewport,
  }: {
    nextVisibleNodeIds: Set<string>
    mode: 'coarse' | 'exact'
    reason: string
    viewport: Viewport
  }) => {
    const previousVisibleNodeIds = runtimeVisibleNodeIdsRef.current
    const enteredNodeIds = Array.from(nextVisibleNodeIds).filter((nodeId) => !previousVisibleNodeIds.has(nodeId))
    const exitedNodeIds = Array.from(previousVisibleNodeIds).filter((nodeId) => !nextVisibleNodeIds.has(nodeId))
    const didChange = !areNodeIdSetsEqual(previousVisibleNodeIds, nextVisibleNodeIds)

    runtimeVisibleNodeIdsRef.current = nextVisibleNodeIds

    if (!didChange) {
      return
    }

    recordCanvasVisibilityDiagnostic({
      mode,
      reason,
      total: nextVisibleNodeIds.size,
      entered: enteredNodeIds,
      exited: exitedNodeIds,
      viewport,
      phase: mediaRuntimeStoreRef.current.getPerformanceSnapshot().phase,
    })

    applyNodeVisualInteractionSnapshot(nextVisibleNodeIds)
  }, [applyNodeVisualInteractionSnapshot])

  const applyExactRuntimeVisibleNodeIds = useCallback((viewport?: Viewport, reason = 'idle-sync') => {
    const nextViewport = viewport ?? (
      reactFlow.viewportInitialized
        ? reactFlow.getViewport()
        : viewportSnapshot
    )
    const nextVisibleNodeIds = computeRuntimeVisibleNodeIds({
      nodes: mediaNodes,
      viewport: nextViewport,
      viewportSize: canvasViewportSize,
      forcedVisibleNodeIds: draggedNodeIds,
    })

    exactVisibleNodeIdsRef.current = nextVisibleNodeIds
    commitRuntimeVisibleNodeIds({
      nextVisibleNodeIds,
      mode: 'exact',
      reason,
      viewport: nextViewport,
    })
  }, [
    canvasViewportSize,
    commitRuntimeVisibleNodeIds,
    draggedNodeIds,
    mediaNodes,
    reactFlow,
    viewportSnapshot,
  ])

  const applyCoarseRuntimeVisibleNodeIds = useCallback((viewport?: Viewport, reason = 'interaction-freeze') => {
    const nextViewport = viewport ?? (
      reactFlow.viewportInitialized
        ? reactFlow.getViewport()
        : viewportSnapshot
    )
    const nextVisibleNodeIds = computeInteractionVisibleNodeIds({
      nodes: mediaNodes,
      viewport: nextViewport,
      viewportSize: canvasViewportSize,
      forcedVisibleNodeIds: draggedNodeIds,
    })

    coarseVisibleNodeIdsRef.current = nextVisibleNodeIds
    commitRuntimeVisibleNodeIds({
      nextVisibleNodeIds,
      mode: 'coarse',
      reason,
      viewport: nextViewport,
    })
  }, [
    canvasViewportSize,
    commitRuntimeVisibleNodeIds,
    draggedNodeIds,
    mediaNodes,
    reactFlow,
    viewportSnapshot,
  ])

  useLayoutEffect(() => {
    mediaRuntimeStoreRef.current.setImageAssetMap(imageAssetMap)
  }, [imageAssetMap])

  useLayoutEffect(() => {
    mediaRuntimeStoreRef.current.setVideoAssetMap(videoAssetMap)
  }, [videoAssetMap])

  useLayoutEffect(() => {
    mediaRuntimeStoreRef.current.setVideoObjectUrlMap(videoObjectUrlMap)
  }, [videoObjectUrlMap])

  useLayoutEffect(() => {
    applyNodeVisualInteractionSnapshot()
  }, [applyNodeVisualInteractionSnapshot])

  useLayoutEffect(() => {
    if (mediaPerformanceFlagsRef.current.dragging || mediaPerformanceFlagsRef.current.viewportMoving) {
      return
    }

    applyExactRuntimeVisibleNodeIds()
  }, [applyExactRuntimeVisibleNodeIds])

  useEffect(() => {
    const activeVideoIds = new Set(videoNodes.map((node) => node.id))
    setHoverInteractionState((currentState) => {
      const nextIds = currentState.hoveredVideoNodeIds.filter((nodeId) => activeVideoIds.has(nodeId))

      if (nextIds.length === currentState.hoveredVideoNodeIds.length) {
        return currentState
      }

      return {
        ...currentState,
        hoveredVideoNodeIds: nextIds,
      }
    })
  }, [videoNodes])

  useEffect(() => () => {
    clearDragOverlayFrame()
    clearMediaViewportMoveEndTimer()
    pendingViewportRef.current = null
    clearMediaPerformanceSettleTimer()
    mediaRuntimeStoreRef.current.reset()
    nodeVisualInteractionStoreRef.current.reset()
  }, [clearDragOverlayFrame, clearMediaPerformanceSettleTimer, clearMediaViewportMoveEndTimer])

  useEffect(() => {
    if (transientProjectLaunch) {
      return
    }

    let cancelled = false

    async function restoreProjectFileHandle() {
      const nextHandle = await getProjectFileHandle()

      if (cancelled) {
        return
      }

      if (!nextHandle) {
        setLocalFileHandleState(null)
        setLocalFileName('')
        setLocalFilePathLabel('')
        return
      }

      try {
        const file = await nextHandle.getFile()

        if (cancelled) {
          return
        }

        setLocalFileHandleState(nextHandle)
        setLocalFileName(file.name)
        setLocalFilePathLabel(file.name)
      } catch {
        await deleteProjectFileHandle()

        if (!cancelled) {
          setLocalFileHandleState(null)
          setLocalFileName('')
          setLocalFilePathLabel('')
        }
      }
    }

    void restoreProjectFileHandle()

    return () => {
      cancelled = true
    }
  }, [transientProjectLaunch])

  useEffect(() => {
    if (transientProjectLaunch && !localFileHandle && !workspaceDirectoryHandle) {
      return
    }

    writePersistedProjectInfo({
      id: projectId,
      title: effectiveProjectTitle,
    })
  }, [effectiveProjectTitle, localFileHandle, projectId, transientProjectLaunch, workspaceDirectoryHandle])

  useEffect(() => {
    setIsDockOpen(false)
    setCanvasPaletteOpen(false)
    setTonePaletteOpen(false)
  }, [activeFlowId])

  const editableEmbedUrl = useMemo(() => {
    if (typeof window === 'undefined') {
      return `${directUrl}&embed=1`
    }

    const nextUrl = new URL(directUrl)
    nextUrl.searchParams.set('embed', '1')
    nextUrl.searchParams.delete('readonly')
    return nextUrl.toString()
  }, [directUrl])

  const attachNodeHandlers = useCallback(
    (
      sourceNodes: Array<Node<StoredNodeData>>,
      options: AttachNodeHandlersOptions,
      reusableNodes?: ReadonlyMap<string, Node<FlowNodeData>>,
    ): Array<Node<FlowNodeData>> =>
      sanitizeStoredNodeHierarchy(sourceNodes).map((node) => {
        const reusable = reusableNodes?.get(node.id)
        if (reusable && reusable.parentNode === node.parentNode) return reusable

        if (isGroupNode(node)) {
          const groupData = node.data as StoredGroupNodeData

          return {
            ...node,
            connectable: false,
            dragHandle: '.group-frame__drag-handle',
            zIndex: groupFrameZIndex,
            data: {
              title: groupData.title,
              diagram: groupData.diagram,
              aiProtected: groupData.aiProtected === true,
              fill: groupData.fill,
              collapsed: groupData.collapsed ?? false,
              expandedWidth: groupData.expandedWidth,
              expandedHeight: groupData.expandedHeight,
              onTitleChange: (nextValue: string) => options.onGroupTitleChange(node.id, nextValue),
              onFillChange: (nextValue: string) => options.onGroupFillChange(node.id, nextValue),
              onToggleCollapse: () => options.onGroupCollapseToggle(node.id),
              onAddDiagramNode: (kind: DiagramNodeKind) => editorHandlersRef.current?.onAddDiagramNode(node.id, kind),
              readOnly: options.readOnly,
            },
          }
        }

        if (node.type === 'imageNode') {
          return buildAttachedImageNode(node as Node<StoredImageNodeData>, {
            readOnly: options.readOnly,
            groupedChildZIndex,
            onTitleChange: options.onImageTitleChange,
            onOverlayChange: options.onImageOverlayChange,
            onToolChange: options.onImageToolChange,
            // Memoized image nodes can outlive an asset-loading source. Resolve
            // the current handler when opening instead of retaining that source.
            onOpenViewer: (nodeId) => editorHandlersRef.current?.onImageViewerOpen(nodeId),
            onResizeStateChange: options.onImageResizeStateChange,
            onEditStart: options.onEditStart,
            onEditEnd: options.onEditEnd,
          })
        }

        if (node.type === 'audioNode') {
          return buildAttachedAudioNode({ ...node, data: { ...node.data, audioSrc: persistedBinaryAssetsRef.current.find(asset => asset.id === (node.data as StoredAudioNodeData).assetId)?.dataUrl ?? (node.data as StoredAudioNodeData).audioSrc } } as Node<StoredAudioNodeData>, {
            readOnly: options.readOnly,
            groupedChildZIndex,
            onTitleChange: options.onAudioTitleChange,
            onEditStart: options.onEditStart,
            onEditEnd: options.onEditEnd,
          })
        }

        if (node.type === 'videoNode') {
          const storedVideoNode = node as Node<StoredVideoNodeData>
          const posterSrc = storedVideoNode.data.assetId
            ? videoAssetMapRef.current[storedVideoNode.data.assetId]?.posterSrc ?? storedVideoNode.data.posterSrc
            : storedVideoNode.data.posterSrc
          return buildAttachedVideoNode({
            ...storedVideoNode,
            data: {
              ...storedVideoNode.data,
              posterSrc,
            },
          }, {
            readOnly: options.readOnly,
            groupedChildZIndex,
            onTitleChange: options.onVideoTitleChange,
            onOpenViewer: options.onVideoViewerOpen,
            onHoverChange: options.onVideoHoverChange,
            onResizeStateChange: options.onVideoResizeStateChange,
            onEditStart: options.onEditStart,
            onEditEnd: options.onEditEnd,
          })
        }

        if (node.type === 'audioProduction') return { ...node, dragHandle: '.audio-production-node__drag', data: { ...normalizeAudioProduction(node.data as Partial<AudioProductionData>), onOpen: () => setAudioProductionNodeId(node.id), readOnly: options.readOnly } }

        if (node.type === 'videoGeneration') return { ...node, data: normalizeVideoGeneration(node.data as Partial<VideoGenerationData>) }

        if (node.type === 'codexNode') {
          const storedData = normalizeStoredCodexNodeData(node.data as Partial<StoredCodexNodeData>)
          const codexData = options.resetCodexExecution || !options.isCodexExecutionActive?.(node.id)
            ? restoreCodexNodeAfterSessionEnd(storedData) : storedData

          return {
            ...node,
            zIndex: node.parentNode ? groupedChildZIndex : node.zIndex,
            data: {
              ...codexData,
              onRun: options.readOnly ? undefined : () => editorHandlersRef.current?.onCodexRun(node.id),
              onDataChange: options.readOnly
                ? undefined
                : (patch: Partial<CodexNodeData>) => editorHandlersRef.current?.onCodexDataChange(node.id, patch),
            },
          }
        }

        if (isBoardNode(node)) {
          const boardData = node.data as StoredBoardNodeData

          return {
            ...node,
            zIndex: node.parentNode ? groupedChildZIndex : node.zIndex,
            data: {
              title: boardData.title,
              boardId: boardData.boardId,
              canvasColor: boardData.canvasColor,
              onPreviewBoard: () => options.onBoardPreview(boardData.boardId),
              onOpenBoard: () => options.onBoardOpen(boardData.boardId),
              readOnly: options.readOnly,
            },
          }
        }

        if (node.type === 'diagramNode') {
          const diagramData = normalizeDiagramNodeData(node.data as StoredDiagramNodeData)
          return {
            ...node,
            zIndex: node.parentNode ? groupedChildZIndex : node.zIndex,
            data: {
              title: diagramData.title,
              kind: diagramData.kind,
              document: diagramData.document,
              onOpenDocument: () => editorHandlersRef.current?.onOpenDiagramDocument(node.id),
              onTitleChange: (nextValue: string) => options.onTitleChange(node.id, nextValue),
              onEditStart: () => options.onEditStart(node.id),
              onEditEnd: options.onEditEnd,
              readOnly: options.readOnly,
            },
          }
        }

        const editableData = normalizeEditableData(node.data as StoredEditableNodeData)
        const promptBlocks = normalizePromptTextBlocks(editableData.promptBlocks, editableData.contentHtml)

        return {
          ...node,
          zIndex: node.parentNode ? groupedChildZIndex : node.zIndex,
          data: {
            title: editableData.title,
            contentHtml: editableData.contentHtml,
            promptBlocks,
            tone: editableData.tone,
            onTitleChange: (nextValue: string) => options.onTitleChange(node.id, nextValue),
            onContentChange: (nextValue: string) => options.onContentChange(node.id, nextValue),
            onPromptBlocksChange: (nextValue: PromptTextBlock[]) => options.onPromptBlocksChange(node.id, nextValue),
            onEditStart: () => options.onEditStart(node.id),
            onEditEnd: options.onEditEnd,
            readOnly: options.readOnly,
          },
        }
      }),
    [videoAssetMapRef],
  )

  const toStoredNodes = useCallback(
    (sourceNodes: Array<Node<FlowNodeData>>): Array<Node<StoredNodeData>> =>
      normalizePersistentNodes(sourceNodes.map((node) => {
        if (isGroupNode(node)) {
          const groupData = node.data as GroupFrameNodeData

          return {
            ...node,
            data: {
              title: groupData.title,
              diagram: groupData.diagram,
              aiProtected: groupData.aiProtected === true,
              fill: groupData.fill,
              collapsed: groupData.collapsed,
              expandedWidth: groupData.expandedWidth,
              expandedHeight: groupData.expandedHeight,
            },
          }
        }

        if (isImageNode(node)) {
          return toStoredImageNode(node as Node<ImageNodeData>)
        }

        if (isAudioNode(node)) {
          return toStoredAudioNode(node as Node<AudioNodeData>)
        }

        if (isVideoNode(node)) {
          return toStoredVideoNode(node as Node<VideoNodeData>)
        }

        if (node.type === 'audioProduction') return { ...node, data: normalizeAudioProduction(node.data as Partial<AudioProductionData>) }

        if (node.type === 'videoGeneration') return { ...node, data: normalizeVideoGeneration(node.data as Partial<VideoGenerationData>) }

        if (isCodexNode(node)) {
          return {
            ...node,
            data: toStoredCodexNodeData(node.data as CodexNodeData),
          }
        }

        if (isBoardNode(node)) {
          const boardData = node.data as BoardReferenceNodeData

          return {
            ...node,
            data: {
              title: boardData.title,
              boardId: boardData.boardId,
              canvasColor: boardData.canvasColor,
            },
          }
        }

        if (node.type === 'diagramNode') {
          const diagramData = node.data as DiagramNodeData
          return { ...node, data: normalizeDiagramNodeData(diagramData) }
        }

        const editableData = normalizeEditableData(node.data as EditableTextNodeData)
        const promptBlocks = normalizePromptTextBlocks(editableData.promptBlocks, editableData.contentHtml)

        return {
          ...node,
          data: {
            title: editableData.title,
            contentHtml: mergePromptTextBlocksContent(promptBlocks),
            promptBlocks,
            tone: editableData.tone,
          },
        }
      })),
    [],
  )
  useEffect(() => { syncTitle(boardTitle) }, [boardTitle, syncTitle])

  const recordNodeTextChange = useCallback((
    nodeId: string, patch: HistoryDataPatch | ((data: HistoryDataPatch) => HistoryDataPatch),
    mergeKey: string, structural = false,
  ): HistoryDataPatch | null => {
    if (isReadonlyRef.current) return null
    const node = nodeByIdRef.current.get(nodeId)
    if (!node) return null
    return recordNodeChange(nodeId, toStoredNodes([node])[0].data as HistoryDataPatch, patch, mergeKey, structural)
  }, [recordNodeChange, toStoredNodes])

  const projectStoredNodes = useMemo(() => {
    const storedLeaves = new WeakMap<Node<FlowNodeData>, Node<StoredNodeData>>()
    return (editorNodes: Array<Node<FlowNodeData>>) => editorNodes.map(node => {
      // React Flow can expand parent frames in place. Leaf edits replace their
      // controlled node, so its detached storage projection can be reused.
      if (isGroupNode(node)) return toStoredNodes([node])[0]
      const cached = storedLeaves.get(node)
      if (cached) return cached
      const stored = toStoredNodes([node])[0]
      storedLeaves.set(node, stored)
      return stored
    })
  }, [toStoredNodes])
  const storedCanvasNodes = useMemo(() => projectStoredNodes(nodes), [nodes, projectStoredNodes])
  const storedCanvasEdges = useMemo(() => normalizePersistentEdges(edges), [edges])

  const commitBoardRuntimeSnapshot = useCallback((reason: string, snapshot: BoardRuntimeSnapshot): StoredFlowDocument | null => {
    if (isReadonlyRef.current) {
      return null
    }

    if (!snapshot.hasActiveBoard || !snapshot.activeBoardId) {
      return null
    }

    const document = buildBoardDocumentSnapshot({
      boardId: snapshot.activeBoardId,
      title: snapshot.title,
      fallbackTitle: snapshot.fallbackTitle,
      canvasColor: snapshot.canvasColor,
      nodes: snapshot.nodes,
      edges: snapshot.edges,
      viewport: snapshot.viewport,
    })
    const nextSignature = getDocumentSignature(document)

    if (nextSignature === lastRuntimeCommitSignatureRef.current) {
      return document
    }

    if (isRuntimePathAuditEnabled()) {
      const previousDocument = runtimeKernelRef.current.getState().boardState[document.id]?.document
      const runtimeRevision = runtimeKernelRef.current.getState().boardState[document.id]?.revision ?? null
      for (const nodeId of dragDiagnosticNodeIdsRef.current.slice(0, 2)) {
        emitRuntimePathAudit('WRITE_NODES_90', {
          writerId: 'WRITE_NODES_90',
          callSite: 'commitBoardRuntimeSnapshot/UPDATE_BOARD',
          reason,
          boardId: document.id,
          nodeId,
          oldPosition: getAuditNodePosition(previousDocument?.nodes ?? [], nodeId),
          newPosition: getAuditNodePosition(document.nodes, nodeId),
          runtimeRevision,
          timestamp: new Date().toISOString(),
        })
      }
    }

    commitBoardDocumentSnapshotToRuntime({
      runtimeKernel: runtimeKernelRef.current,
      document,
      reason,
      writeDocument: projectRuntimeMode === 'directory' ? setFlowDocument : undefined,
      onDocumentCommit: onDocumentPersist,
    })
    if (import.meta.env.DEV) {
      console.info('[flow-whiteboard] operation', {
        projectId: abbreviateProjectId(projectIdRef.current),
        boardId: document.id,
        operation: reason,
        revision: projectSaveSession.revision,
      })
    }
    recordCollaborationDocument(document, reason)
    onCollaborationContentChange?.()
    lastRuntimeCommitSignatureRef.current = nextSignature
    return document
  }, [onDocumentPersist, projectRuntimeMode, recordCollaborationDocument, onCollaborationContentChange])

  const commitCurrentBoardToRuntime = useCallback((reason: string): StoredFlowDocument | null => {
    const snapshot = latestBoardRuntimeSnapshotRef.current

    if (!snapshot) {
      return null
    }

    return commitBoardRuntimeSnapshot(reason, snapshot)
  }, [commitBoardRuntimeSnapshot])

  const commitNextBoardNodesToRuntime = useCallback((
    reason: string,
    nextNodes: Array<Node<StoredNodeData>>,
  ): StoredFlowDocument | null => {
    const snapshot = latestBoardRuntimeSnapshotRef.current

    if (!snapshot) {
      return null
    }

    const nextSnapshot = {
      ...snapshot,
      nodes: nextNodes,
    }

    latestBoardRuntimeSnapshotRef.current = nextSnapshot
    return commitBoardRuntimeSnapshot(reason, nextSnapshot)
  }, [commitBoardRuntimeSnapshot])

  const commitDragPatchToRuntime = useCallback((
    reason: string,
    patch: NodeDragRuntimePatch | null,
  ): StoredFlowDocument | null => {
    const snapshot = latestBoardRuntimeSnapshotRef.current

    if (!patch || !snapshot?.hasActiveBoard || !snapshot.activeBoardId) {
      return null
    }

    try {
      const document = commitBoardNodePositionsPatchToRuntime({
        runtimeKernel: runtimeKernelRef.current,
        boardId: snapshot.activeBoardId,
        ...patch,
        reason,
        writeDocument: projectRuntimeMode === 'directory' ? setFlowDocument : undefined,
        onDocumentCommit: onDocumentPersist,
      })
      latestBoardRuntimeSnapshotRef.current = {
        ...snapshot,
        nodes: document.nodes,
      }
      lastRuntimeCommitSignatureRef.current = null
      runtimePatchedDocumentRevisionRef.current = documentRevisionRef.current
      recordCollaborationDocument(document, reason)
      onCollaborationContentChange?.()
      return document
    } catch (error) {
      if (import.meta.env.DEV) {
        console.warn('[flow-whiteboard] node position runtime patch fell back to full snapshot', error)
      }
      return null
    }
  }, [documentRevisionRef, onDocumentPersist, projectRuntimeMode, recordCollaborationDocument, onCollaborationContentChange])

  const withCollaborationAI = useCallback((action: () => void, reason: string) => {
    const finish = beginCollaborationAIChange()
    try {
      flushSync(action)
      commitCurrentBoardToRuntime(reason)
    } finally { finish() }
  }, [beginCollaborationAIChange, commitCurrentBoardToRuntime])

  const commitBoardViewportToRuntime = useCallback((reason: string, viewport: Viewport): StoredFlowDocument | null => {
    const snapshot = latestBoardRuntimeSnapshotRef.current

    if (!snapshot?.hasActiveBoard || !snapshot.activeBoardId) {
      return null
    }

    const documentBeforePatch = runtimeKernelRef.current.getState().boardState[snapshot.activeBoardId]?.document
    const document = commitBoardViewportPatchToRuntime({
      runtimeKernel: runtimeKernelRef.current,
      boardId: snapshot.activeBoardId,
      viewport,
      reason,
      writeDocument: projectRuntimeMode === 'directory' ? setFlowDocument : undefined,
      onDocumentCommit: onDocumentPersist,
    })

    latestBoardRuntimeSnapshotRef.current = {
      ...snapshot,
      title: document.title,
      canvasColor: normalizeCanvasColorValue(document.canvasColor),
      nodes: document.nodes,
      edges: document.edges,
      viewport: { ...viewport },
    }
    if (isRuntimePathAuditEnabled()) {
      const runtimeRevision = runtimeKernelRef.current.getState().boardState[document.id]?.revision ?? null
      for (const nodeId of dragDiagnosticNodeIdsRef.current.slice(0, 2)) {
        emitRuntimePathAudit('WRITE_NODES_91', {
          writerId: 'WRITE_NODES_91',
          callSite: 'commitBoardViewportToRuntime/UPDATE_BOARD_VIEWPORT',
          reason,
          boardId: document.id,
          nodeId,
          oldPosition: getAuditNodePosition(documentBeforePatch?.nodes ?? [], nodeId),
          newPosition: getAuditNodePosition(document.nodes, nodeId),
          runtimeRevision,
          timestamp: new Date().toISOString(),
        })
      }
    }
    logNodePositionDiagnostic('VIEWPORT_PATCH', {
      boardId: document.id,
      revision: projectSaveSession.revision,
      nodeIds: dragDiagnosticNodeIdsRef.current,
      nodes: document.nodes,
      details: { viewport: { ...viewport } },
    })
    pendingViewportRef.current = null
    // A viewport patch invalidates the previous signature without serializing board content.
    lastRuntimeCommitSignatureRef.current = null
    return document
  }, [onDocumentPersist, projectRuntimeMode])

  const handleNodeTitleChange = useCallback((nodeId: string, nextTitle: string) => {
    if (isReadonly) {
      return
    }

    if (!recordNodeTextChange(nodeId, { title: nextTitle }, 'title')) return
    markDocumentDirty()
    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.id === nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                title: nextTitle,
              },
            }
          : node,
      ),
    )
  }, [markDocumentDirty, isReadonly, recordNodeTextChange, setNodes])

  const handleImageTitleChange = useCallback((nodeId: string, nextTitle: string) => {
    if (isReadonly) {
      return
    }

    if (!recordNodeTextChange(nodeId, { title: nextTitle }, 'title')) return
    markDocumentDirty()
    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.id === nodeId && isImageNode(node)
          ? {
              ...node,
              data: {
                ...node.data,
                title: nextTitle,
              },
            }
          : node,
      ),
    )
  }, [markDocumentDirty, isReadonly, recordNodeTextChange, setNodes])

  const handleAudioTitleChange = useCallback((nodeId: string, nextTitle: string) => {
    if (isReadonly) {
      return
    }

    if (!recordNodeTextChange(nodeId, { title: nextTitle }, 'title')) return
    markDocumentDirty()
    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.id === nodeId && isAudioNode(node)
          ? {
              ...node,
              data: {
                ...node.data,
                title: nextTitle,
              },
            }
          : node,
      ),
    )
  }, [markDocumentDirty, isReadonly, recordNodeTextChange, setNodes])

  const handleVideoTitleChange = useCallback((nodeId: string, nextTitle: string) => {
    if (isReadonly) {
      return
    }

    if (!recordNodeTextChange(nodeId, { title: nextTitle }, 'title')) return
    markDocumentDirty()
    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.id === nodeId && isVideoNode(node)
          ? {
              ...node,
              data: {
                ...node.data,
                title: nextTitle,
              },
            }
          : node,
      ),
    )
  }, [markDocumentDirty, isReadonly, recordNodeTextChange, setNodes])

  const handleCodexDataChange = useCallback((nodeId: string, patch: Partial<CodexNodeData>) => {
    if (isReadonly) {
      return
    }

    markDocumentDirty()
    setNodes((currentNodes) =>
      currentNodes.map((node) => {
        if (node.id !== nodeId || !isCodexNode(node)) {
          return node
        }

        const interactiveData = node.data as CodexNodeData
        const nextData = normalizeStoredCodexNodeData({
          ...toStoredCodexNodeData(interactiveData),
          ...patch,
        })

        return {
          ...node,
          data: {
            ...nextData,
            onRun: interactiveData.onRun,
            onDataChange: interactiveData.onDataChange,
          },
        }
      }),
    )
  }, [isReadonly, markDocumentDirty, setNodes])

  const handleGroupTitleChange = useCallback((nodeId: string, nextTitle: string) => {
    if (isReadonly) {
      return
    }

    if (!recordNodeTextChange(nodeId, { title: nextTitle }, 'title')) return
    markDocumentDirty()
    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.id === nodeId && isGroupNode(node)
          ? {
              ...node,
              data: {
                ...(node.data as GroupFrameNodeData),
                title: nextTitle,
              },
            }
          : node,
      ),
    )
  }, [markDocumentDirty, isReadonly, recordNodeTextChange, setNodes])

  const handleGroupFillChange = useCallback((nodeId: string, nextFill: string) => {
    if (isReadonly) {
      return
    }

    markDocumentDirty()
    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.id === nodeId && isGroupNode(node)
          ? {
              ...node,
              data: {
                ...(node.data as GroupFrameNodeData),
                fill: nextFill,
              },
            }
          : node,
      ),
    )
  }, [isReadonly, markDocumentDirty, setNodes])

  const handleNodeContentChange = useCallback((nodeId: string, nextContentHtml: string) => {
    if (isReadonly) return
    const patch = recordNodeTextChange(nodeId, data => {
      const promptBlocks = normalizePromptTextBlocks(data.promptBlocks as PromptTextBlock[] | undefined, nextContentHtml)
        .map((block, index) => index === 0 ? { ...block, contentHtml: nextContentHtml } : block)
      return { contentHtml: mergePromptTextBlocksContent(promptBlocks), promptBlocks }
    }, 'text-content')
    if (!patch) return
    markDocumentDirty()
    setNodes(current => current.map(node => node.id === nodeId
      ? { ...node, data: { ...node.data, ...patch } } : node))
  }, [isReadonly, markDocumentDirty, recordNodeTextChange, setNodes])

  const handleNodePromptBlocksChange = useCallback((nodeId: string, nextBlocks: PromptTextBlock[]) => {
    if (isReadonly) return
    const promptBlocks = normalizePromptTextBlocks(nextBlocks, '<div><br></div>')
    const patch = recordNodeTextChange(nodeId, {
      contentHtml: mergePromptTextBlocksContent(promptBlocks), promptBlocks,
    }, 'text-content')
    if (!patch) return
    markDocumentDirty()
    setNodes(current => current.map(node => node.id === nodeId
      ? { ...node, data: { ...node.data, ...patch } } : node))
  }, [isReadonly, markDocumentDirty, recordNodeTextChange, setNodes])

  const handleImageOverlayChange = useCallback((nodeId: string, nextOverlayStrokes: StoredImageOverlayStroke[]) => {
    if (isReadonly) {
      return
    }

    markDocumentDirty()
    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.id === nodeId && isImageNode(node)
          ? {
              ...node,
              data: {
                ...node.data,
                overlayStrokes: nextOverlayStrokes,
              },
        }
          : node,
      ),
    )
  }, [isReadonly, markDocumentDirty, setNodes])

  const handleImageToolChange = useCallback((nodeId: string, nextValue: ImageToolMode) => {
    if (isReadonly) {
      return
    }

    setActiveImageTool(nextValue ? { nodeId, mode: nextValue } : null)
  }, [isReadonly])

  const handleImageResizeStateChange = useCallback((nodeId: string, nextValue: boolean) => {
    setHoverInteractionState((currentState) => {
      const nextActiveMediaNodeId = nextValue
        ? nodeId
        : currentState.activeMediaNodeId === nodeId
          ? null
          : currentState.activeMediaNodeId

      return nextActiveMediaNodeId === currentState.activeMediaNodeId
        ? currentState
        : {
            ...currentState,
            activeMediaNodeId: nextActiveMediaNodeId,
          }
    })
  }, [])

  const handleVideoResizeStateChange = useCallback((nodeId: string, nextValue: boolean) => {
    setHoverInteractionState((currentState) => {
      const nextActiveMediaNodeId = nextValue
        ? nodeId
        : currentState.activeMediaNodeId === nodeId
          ? null
          : currentState.activeMediaNodeId

      return nextActiveMediaNodeId === currentState.activeMediaNodeId
        ? currentState
        : {
            ...currentState,
            activeMediaNodeId: nextActiveMediaNodeId,
          }
    })
  }, [])

  const handleOpenImageViewer = useCallback(async (nodeId: string) => {
    const activeNode = nodeByIdRef.current.get(nodeId)

    if (!activeNode || !isImageNode(activeNode)) {
      return
    }

    const imageData = activeNode.data as ImageNodeData
    const origin = captureMediaReadOperation()
    let ensured: StoredImageAssetRecord[] = []
    try { if (imageData.assetId) ensured = await ensureImageAssets([imageData.assetId]) } catch { return }
    if (!origin.isCurrent()) return
    const src = imageData.assetId
      ? ensured[0]?.variants.full ?? imageAssetMapRef.current[imageData.assetId]?.variants.full ?? imageData.imageSrc ?? ''
      : imageData.imageSrc ?? ''

    if (!src) {
      return
    }

    setImageViewer({
      nodeId,
      assetId: imageData.assetId,
      src,
      title: imageData.title,
    })
  }, [captureMediaReadOperation, ensureImageAssets, imageAssetMapRef])

  const handleCanvasDoubleClickCapture = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    if (!(event.target instanceof Element) || !event.target.closest('.react-flow__nodesselection-rect')) return

    // The multi-selection rectangle receives clicks above the node layer. Only
    // forward a double-click on the topmost node's image body; keep selection
    // dragging and double-clicks on titles, handles or covered nodes unchanged.
    const canvas = event.currentTarget
    const hit = canvas.ownerDocument.elementsFromPoint?.(event.clientX, event.clientY)
      .find(element => canvas.contains(element) && element.closest('.react-flow__node'))
    const frame = hit?.closest('.image-node__media-frame')
    const nodeId = frame?.closest('.react-flow__node-imageNode')?.getAttribute('data-id')
    if (!nodeId || activeImageTool?.nodeId === nodeId) return

    event.preventDefault()
    event.stopPropagation()
    void handleOpenImageViewer(nodeId)
  }, [activeImageTool?.nodeId, handleOpenImageViewer])

  const handleOpenVideoViewer = useCallback((nodeId: string) => {
    const activeNode = nodeByIdRef.current.get(nodeId)

    if (!activeNode || !isVideoNode(activeNode)) {
      return
    }

    const videoData = activeNode.data as VideoNodeData
    const src = videoData.assetId ? videoObjectUrlMapRef.current[videoData.assetId] ?? '' : ''

    if (!src) {
      return
    }

    setVideoViewer({
      nodeId,
      assetId: videoData.assetId,
      src,
      title: videoData.title,
      posterSrc: videoAssetMapRef.current[videoData.assetId ?? '']?.posterSrc ?? videoData.posterSrc,
      duration: videoData.duration,
    })
  }, [videoAssetMapRef, videoObjectUrlMapRef])

  const handleVideoHoverChange = useCallback((nodeId: string, hovered: boolean) => {
    setHoverInteractionState((currentState) => {
      const isAlreadyHovered = currentState.hoveredVideoNodeIds.includes(nodeId)

      if (hovered && isAlreadyHovered) {
        return currentState
      }

      if (!hovered && !isAlreadyHovered) {
        return currentState
      }

      const nextHoveredVideoNodeIds = currentState.hoveredVideoNodeIds.filter((currentNodeId) => currentNodeId !== nodeId)

      if (!hovered) {
        return {
          ...currentState,
          hoveredVideoNodeIds: nextHoveredVideoNodeIds,
        }
      }

      return {
        ...currentState,
        hoveredVideoNodeIds: [...nextHoveredVideoNodeIds, nodeId],
      }
    })
  }, [])

  const handlePreviewBoardReference = useCallback((boardId: string) => {
    if (typeof window === 'undefined') {
      return
    }

    const summary = boardSummaryMap[boardId]
    const nextUrl = new URL(window.location.href)
    nextUrl.searchParams.set('id', boardId)
    nextUrl.searchParams.set('embed', '1')
    nextUrl.searchParams.set('readonly', '1')

    setBoardViewer({
      boardId,
      title: summary?.title ?? boardId,
      src: nextUrl.toString(),
    })
  }, [boardSummaryMap])

  const handleOpenBoardReference = useCallback((boardId: string) => {
    if (typeof window === 'undefined') {
      return
    }

    const nextUrl = new URL(window.location.href)
    nextUrl.searchParams.set('id', boardId)
    nextUrl.searchParams.delete('embed')
    nextUrl.searchParams.delete('readonly')
    window.open(nextUrl.toString(), '_blank', 'noopener,noreferrer')
  }, [])

  const snapshotFromCurrentState = useCallback((): FlowSnapshot => ({
    title: boardTitle,
    canvasColor,
    nodes: toStoredNodes(nodes),
    edges: normalizePersistentEdges(edges),
  }), [boardTitle, canvasColor, edges, nodes, toStoredNodes])

  const pushHistory = useCallback((snapshot = snapshotFromCurrentState()) => {
    pushHistoryEntry({ kind: 'snapshot', snapshot })
  }, [pushHistoryEntry, snapshotFromCurrentState])

  const pushNodeDragHistory = useCallback((
    beforeNodes: Array<Node<StoredNodeData>>,
    afterNodes: Array<Node<StoredNodeData>>,
  ) => {
    const plan = createNodePositionHistoryPlan(beforeNodes, afterNodes)

    if (plan.kind === 'unchanged') {
      return plan
    }

    if (plan.kind === 'node-positions') {
      pushHistoryEntry(plan)
      return plan
    }

    const runtimeSnapshot = latestBoardRuntimeSnapshotRef.current
    pushHistory({
      title: runtimeSnapshot?.title ?? boardTitle,
      canvasColor: runtimeSnapshot?.canvasColor ?? canvasColor,
      nodes: normalizePersistentNodes(beforeNodes),
      edges: normalizePersistentEdges(runtimeSnapshot?.edges ?? edges),
    })
    return plan
  }, [boardTitle, canvasColor, edges, pushHistory, pushHistoryEntry])

  const handleGroupCollapseToggle = useCallback((nodeId: string) => {
    if (isReadonly) {
      return
    }

    pushHistory()
    markDocumentDirty()
    setNodes((currentNodes) => {
      const group = currentNodes.find(node => node.id === nodeId && isGroupNode(node))
      if (!group) return currentNodes
      const groupData = group.data as GroupFrameNodeData
      const isExpanding = !!groupData.collapsed
      const currentSize = getNodeSize(group)
      const expandedWidth = isExpanding ? groupData.expandedWidth ?? defaultGroupWidth : currentSize.width
      const expandedHeight = isExpanding ? groupData.expandedHeight ?? defaultGroupHeight : currentSize.height
      const width = isExpanding ? expandedWidth : Math.max(
        collapsedGroupMinWidth,
        Math.min(collapsedGroupMaxWidth, Math.round(currentSize.width * 0.76)),
      )
      const height = isExpanding ? expandedHeight : Math.max(
        collapsedGroupMinHeight,
        Math.min(collapsedGroupMaxHeight, Math.round(currentSize.height * 0.5)),
      )
      const nextNodes = currentNodes.map(node => node.id === nodeId ? {
        ...node,
        width,
        height,
        style: { ...node.style, width, height },
        data: { ...groupData, collapsed: !groupData.collapsed, expandedWidth, expandedHeight },
      } : node)
      return fitGroupsAroundChildren(nextNodes, isExpanding
        ? [nodeId]
        : getParentGroupIds(currentNodes, [nodeId]))
    })
  }, [isReadonly, pushHistory, markDocumentDirty, setNodes])

  const handleNodeEditStart = useCallback((nodeId: string) => {
    aiGeometryFitRef.current = null
    if (!isReadonly) { setActiveEditingNodeId(nodeId); beginNodeEdit(nodeId) }
  }, [beginNodeEdit, isReadonly])
  const handleNodeEditEnd = useCallback(() => { setActiveEditingNodeId(null); endNodeEdit() }, [endNodeEdit])

  const handleImageAnnotationSave = useCallback((viewer: ImageViewerState, next: ImageAnnotations, expected?: ImageAnnotations) => {
    if (isReadonlyRef.current) return false
    const node = nodeByIdRef.current.get(viewer.nodeId)
    if (node?.type !== 'imageNode') return false
    const data = node.data as ImageNodeData
    if (data.assetId !== viewer.assetId || (!data.assetId && data.imageSrc !== viewer.src)) return false
    const currentSignature = JSON.stringify(data.imageAnnotations)
    if (currentSignature !== JSON.stringify(expected)) return false
    const imageAnnotations = normalizeImageAnnotations(next)
    if (currentSignature === JSON.stringify(imageAnnotations)) return true

    pushHistory()
    markDocumentDirty()
    setNodes(current => current.map(item => item.id === node.id && item.type === 'imageNode'
      ? { ...item, data: { ...item.data, imageAnnotations } }
      : item))
    return true
  }, [markDocumentDirty, pushHistory, setNodes])

  const handleOpenDiagramDocument = useCallback((nodeId: string) => {
    setDiagramDocumentNodeId(nodeId)
    setNodes((current) => current.map((node) => ({ ...node, selected: node.id === nodeId })))
    setSelectedNodeIds([nodeId])
    setSelectedEdgeIds([])
  }, [setNodes])

  const handleDiagramDocumentChange = useCallback((nodeId: string, nextDocument: DiagramDocument, structural = false, expectedDocument?: DiagramDocument) => {
    if (isReadonly) return false
    const node = nodeByIdRef.current.get(nodeId)
    if (node?.type !== 'diagramNode') return false
    const currentDocument = pendingDiagramDocumentsRef.current.get(nodeId)
      ?? normalizeDiagramDocument((node.data as DiagramNodeData).document)
    if (expectedDocument && !diagramDocumentsMatch(currentDocument, expectedDocument)) return false
    const normalized = normalizeDiagramDocument(nextDocument)
    if (!recordNodeTextChange(nodeId, { document: normalized }, 'diagram-document', structural)) return true
    pendingDiagramDocumentsRef.current.set(nodeId, normalized)
    markDocumentDirty()
    setNodes((current) => current.map((currentNode) => currentNode.id === nodeId && currentNode.type === 'diagramNode'
      ? { ...currentNode, data: { ...currentNode.data, document: normalized } } : currentNode))
    return true
  }, [isReadonly, markDocumentDirty, recordNodeTextChange, setNodes])

  const handleDiagramImageImport = useCallback(async (nodeId: string, files: File[]) => {
    if (isReadonly) return
    const requestBoardId = activeFlowIdRef.current
    const requestProjectId = projectIdRef.current
    const sessionId = currentSaveSessionId()
    const assets = await Promise.all(files.map((file) => createImageAssetFromFile(file)))
    if (activeFlowIdRef.current !== requestBoardId || !isCurrentSaveSession(requestProjectId, sessionId)
      || !nodeByIdRef.current.has(nodeId)) throw new Error('白板已切换或节点已删除，请在目标节点重新导入')
    pushHistory()
    stageUnpersistedProjectAssets({ imageAssetIds: assets.map((asset) => asset.id) })
    updateImageAssetMap((current) => ({ ...current, ...Object.fromEntries(assets.map((asset) => [asset.id, asset])) }))
    markDocumentDirty()
    setNodes((current) => current.map((node) => {
      if (node.id !== nodeId || node.type !== 'diagramNode') return node
      const blocks = (node.data as DiagramNodeData).document?.blocks ?? []
      const lastBlock = blocks.at(-1)
      const placeholder = document.createElement('div')
      if (lastBlock?.type === 'text') placeholder.innerHTML = normalizeDiagramDocument({ blocks: [lastBlock] }).blocks
        .map(block => block.type === 'text' ? block.html : '').join('')
      const trailingText = lastBlock?.type === 'text' && !placeholder.textContent?.trim()
        && Array.from(placeholder.querySelectorAll('*')).every(element => ['DIV', 'P', 'BR', 'SPAN'].includes(element.tagName))
        ? lastBlock : null
      return { ...node, data: { ...node.data, document: { blocks: [
        ...(trailingText ? blocks.slice(0, -1) : blocks),
        ...assets.map((asset, index) => ({ id: nanoid(8), type: 'image' as const, assetId: asset.id,
          alt: files[index].name, widthPreset: 'half' as const })),
        trailingText ?? { id: nanoid(8), type: 'text' as const, html: '' },
      ] } } }
    }))
  }, [isReadonly, markDocumentDirty, pushHistory, setNodes, stageUnpersistedProjectAssets, updateImageAssetMap])

  useEffect(() => {
    setDiagramDocumentNodeId(null)
    setDiagramGuides([])
    diagramDragPositionsRef.current = {}
  }, [activeFlowId, projectId])

  useEffect(() => {
    if (diagramDocumentNodeId && !nodes.some((node) => node.id === diagramDocumentNodeId && node.type === 'diagramNode')) setDiagramDocumentNodeId(null)
  }, [diagramDocumentNodeId, nodes])

  const updateCodexExecutionStatus = useCallback((nodeId: string, patch: Partial<StoredCodexNodeData>) => {
    withCollaborationAI(() => {
    markDocumentDirty()
    setNodes((currentNodes) => currentNodes.map((node) => {
      if (node.id !== nodeId || !isCodexNode(node)) return node
      const interactiveData = node.data as CodexNodeData
      return {
        ...node,
        data: {
          ...normalizeStoredCodexNodeData({ ...toStoredCodexNodeData(interactiveData), ...patch }),
          onRun: interactiveData.onRun,
          onDataChange: interactiveData.onDataChange,
        },
      }
    }))
    }, 'ai-codex-status')
  }, [markDocumentDirty, setNodes, withCollaborationAI])

  const { runNode: handleRunCodexNode, isPending: isCodexExecutionActive } = useCodexNodeController({
    ensureImageAssets,
    projectId, boardId: activeFlowId, sourceEpoch: documentSourceEpoch ?? 0, isReadonly, nodes, edges,
    readImageAssets: () => imageAssetMapRef.current,
    onImageAssets: (loaded) => {
      imageAssetMapRef.current = { ...imageAssetMapRef.current, ...loaded }
      updateImageAssetMap(imageAssetMapRef.current)
    },
    onStart: (nodeId) => {
      pushHistory()
      edgeToolbarClickAnchorRef.current = null
      updateCodexExecutionStatus(nodeId, { status: 'running', error: null })
    },
    onFailure: (nodeId, error, finishedAt) => {
      updateCodexExecutionStatus(nodeId, { status: 'failed', lastRunAt: finishedAt, error })
    },
    onOutput: ({ nodeId, finishedAt, nodes: outputNodes, edges: outputEdges, imageAssetIds }) => {
      const handlers = editorHandlersRef.current
      if (!handlers) return
      withCollaborationAI(() => {
      const outputNodeIds = outputNodes.map(node => node.id)
      stageUnpersistedProjectAssets({ imageAssetIds })
      markDocumentDirty()
      setNodes((currentNodes) => {
        const storedNodes = toStoredNodes(currentNodes).map((node) => {
          if (node.id !== nodeId || node.type !== 'codexNode') return { ...node, selected: false }
          const data = normalizeStoredCodexNodeData(node.data as Partial<StoredCodexNodeData>)
          return {
            ...node,
            selected: false,
            data: normalizeStoredCodexNodeData({
              ...data, status: 'succeeded', lastRunAt: finishedAt, error: null,
              lastOutputNodeIds: Array.from(new Set([...data.lastOutputNodeIds, ...outputNodeIds])),
            }),
          }
        })
        return attachNodeHandlers([...storedNodes, ...outputNodes], handlers)
      })
      setEdges((currentEdges) => outputEdges.reduce(
        (nextEdges, edge) => addEdge({ ...flowDefaultEdgeOptions, ...edge }, nextEdges), currentEdges,
      ))
      setSelectedNodeIds(outputNodeIds)
      setSelectedEdgeIds([])
      }, 'ai-codex-output')
    },
  })

  const handleAddDiagramNode = useCallback((groupId: string, kind: DiagramNodeKind) => {
    if (isReadonly) return
    const handlers = editorHandlersRef.current
    if (!handlers) return
    const group = nodes.find((node) => node.id === groupId && isGroupNode(node))
    if (!group || !(group.data as GroupFrameNodeData).diagram) return

    const childCount = nodes.filter((node) => node.parentNode === groupId && node.type === 'diagramNode').length
    const id = nanoid(8)
    const titles: Record<DiagramNodeKind, string> = {
      terminal: '起止',
      process: '新步骤',
      decision: '判断条件',
      data: '数据',
    }
    pushHistory()
    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()
    setNodes((currentNodes) => attachNodeHandlers([
      ...toStoredNodes(currentNodes).map((node) => ({ ...node, selected: false })),
      {
        id,
        type: 'diagramNode',
        parentNode: groupId,
        position: { x: 75 + (childCount % 2) * 300, y: 170 + Math.floor(childCount / 2) * 135 },
        extent: 'parent',
        expandParent: true,
        zIndex: groupedChildZIndex,
        selected: true,
        data: { title: titles[kind], kind },
      },
    ], handlers))
    setSelectedNodeIds([id])
    setSelectedEdgeIds([])
  }, [attachNodeHandlers, isReadonly, markDocumentDirty, nodes, pushHistory, setNodes, toStoredNodes])

  const editorHandlers = useMemo(
    () => ({
      readOnly: isReadonly,
      onTitleChange: handleNodeTitleChange,
      onAudioTitleChange: handleAudioTitleChange,
      onContentChange: handleNodeContentChange,
      onPromptBlocksChange: handleNodePromptBlocksChange,
      onImageTitleChange: handleImageTitleChange,
      onImageOverlayChange: handleImageOverlayChange,
      onImageToolChange: handleImageToolChange,
      onImageViewerOpen: handleOpenImageViewer,
      onVideoTitleChange: handleVideoTitleChange,
      onVideoViewerOpen: handleOpenVideoViewer,
      onVideoHoverChange: handleVideoHoverChange,
      onVideoResizeStateChange: handleVideoResizeStateChange,
      onImageResizeStateChange: handleImageResizeStateChange,
      onBoardPreview: handlePreviewBoardReference,
      onBoardOpen: handleOpenBoardReference,
      onEditStart: handleNodeEditStart,
      onEditEnd: handleNodeEditEnd,
      onGroupTitleChange: handleGroupTitleChange,
      onGroupFillChange: handleGroupFillChange,
      onAddDiagramNode: handleAddDiagramNode,
      onOpenDiagramDocument: handleOpenDiagramDocument,
      onGroupCollapseToggle: handleGroupCollapseToggle,
      onCodexRun: handleRunCodexNode,
      isCodexExecutionActive,
      onCodexDataChange: handleCodexDataChange,
    }),
    [handleOpenDiagramDocument, handleAddDiagramNode, handleAudioTitleChange, handleCodexDataChange, handleGroupCollapseToggle, handleGroupFillChange, handleGroupTitleChange, handleImageOverlayChange, handleImageResizeStateChange, handleImageTitleChange, handleImageToolChange, handleNodeContentChange, handleNodeEditEnd, handleNodeEditStart, handleNodePromptBlocksChange, handleNodeTitleChange, handleOpenBoardReference, handleOpenImageViewer, handleOpenVideoViewer, handlePreviewBoardReference, handleRunCodexNode, isCodexExecutionActive, handleVideoHoverChange, handleVideoResizeStateChange, handleVideoTitleChange, isReadonly],
  )
  editorHandlersRef.current = editorHandlers

  useEffect(() => {
    const coordinatorState = saveCoordinatorRef.current.getState({
      projectId: projectSaveSession.projectId,
      sessionId: currentSaveSessionId(),
    })
    const conflictError = coordinatorState.status === 'conflict' ? coordinatorState.errors[0] : undefined
    const conflictMessage = conflictError
      ? formatSaveFailureMessage(conflictError, webSaveCapability)
      : '保存冲突：请重新加载磁盘版本，或将当前项目另存为副本。'
    const hasUnresolvedConflict = coordinatorState.status === 'conflict'

    hasInitializedRef.current = false
    hasUnsavedChangesRef.current = hasUnresolvedConflict
    documentContentDirtyRef.current = false
    projectStructureDirtyRef.current = false
    edgeToolbarClickAnchorRef.current = null
    lastPersistedSignatureRef.current = getDocumentSignature(initialDocument)
    lastPersistedContentSignatureRef.current = getDocumentContentSignature(initialDocument)
    lastRuntimeCommitSignatureRef.current = getDocumentSignature(initialDocument)
    autosaveStartedAtRef.current = null
    autosavePendingInteractionRef.current = false
    autosaveConflictRef.current = hasUnresolvedConflict
    clearDragOverlayFrame()
    nodeMeasurements.clear()
    canvasDetailStore.reset(initialDocument.viewport.zoom)
    interactionStateRef.current = { drag: null }
    activeSelectionDragRef.current = null
    mediaPerformanceFlagsRef.current = { dragging: false, viewportMoving: false }
    viewportZoomInteractionRef.current = false
    exactVisibleNodeIdsRef.current = new Set()
    coarseVisibleNodeIdsRef.current = new Set()
    renderMountedNodeIdsRef.current = new Set()
    runtimeVisibleNodeIdsRef.current = new Set()
    renderedNodeIdsDebugRef.current = []
    renderedEdgeIdsDebugRef.current = []
    retainedRenderNodeIdsRef.current = new Set()
    renderedNodesRef.current = []
    renderedEdgesRef.current = []
    frozenRenderedNodesRef.current = null
    frozenRenderedEdgesRef.current = null
    frozenViewportRectRef.current = null
    setInteractionRenderViewport(null)
    clearMediaViewportMoveEndTimer()
    clearMediaPerformanceSettleTimer()
    mediaRuntimeStoreRef.current.reset()
    setMediaPerformancePhase('idle', initialDocument.viewport.zoom)
    setBoardTitle(initialDocument.title)
    setCanvasColor(normalizeCanvasColorValue(initialDocument.canvasColor))
    setCustomCanvasColor(buildCustomCanvasColorState(getCustomCanvasHex(initialDocument.canvasColor) ?? '#8c8c8c'))
    setEdges(initialDocument.edges)
    setInteractionState({ drag: null })
    setViewportSnapshot(initialDocument.viewport)
    setLastSavedAt(!transientProjectLaunch && projectRuntimeMode === 'directory' ? initialDocument.updatedAt : null)
    setLastRecoveryAt(projectRuntimeMode === 'legacy' || hasPersistedRecovery ? initialDocument.updatedAt : null)
    setAutosaveStatus(hasUnresolvedConflict
      ? { kind: 'conflict', message: conflictMessage }
      : { kind: 'idle' })
    if (hasUnresolvedConflict) {
      setLocalFileMessage(conflictMessage)
    }
    setSelectedNodeIds([])
    setSelectedEdgeIds([])
    setActiveImageTool(null)
    connectStartRef.current = null
    setConnectionInteractionState({ previewTargetId: null })
    setHoverInteractionState({
      activeMediaNodeId: null,
      hoveredVideoNodeIds: [],
    })
    resetMedia()
    setImageViewer(null)
    setVideoViewer(null)
    setBoardViewer(null)
    resetHistory(initialDocument.title)
    setNodes(attachNodeHandlers(initialDocument.nodes, { ...editorHandlers, resetCodexExecution: true }))
    window.requestAnimationFrame(() => {
      hasInitializedRef.current = true
    })
    // The parent advances documentSourceEpoch when the runtime source changes for the same flow id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDocument])

  useEffect(() => {
    const nextToken = boardRenameSyncToken ?? 0

    if (nextToken === lastAppliedBoardRenameSyncTokenRef.current) {
      return
    }

    lastAppliedBoardRenameSyncTokenRef.current = nextToken

    if (!hasActiveBoard) {
      return
    }

    const renamedDocument = getFlowDocument(activeFlowId)

    if (!renamedDocument) {
      return
    }

    markDocumentDirty()
    setBoardTitle(renamedDocument.title)
  }, [markDocumentDirty, activeFlowId, boardRenameSyncToken, hasActiveBoard])

  useEffect(() => {
    setAnytypeBinding(readAnytypeFlowBinding(activeFlowId))
  }, [activeFlowId])


  useEffect(() => {
    const legacyImageNodes = nodes.filter((node) => {
      if (!isImageNode(node)) {
        return false
      }

      const imageData = node.data as ImageNodeData
      return !imageData.assetId && typeof imageData.imageSrc === 'string' && imageData.imageSrc.length > 0
    })

    if (legacyImageNodes.length === 0) {
      return
    }

    for (const legacyNode of legacyImageNodes) {
      if (migratingLegacyImageNodeIdsRef.current.has(legacyNode.id)) {
        continue
      }

      migratingLegacyImageNodeIdsRef.current.add(legacyNode.id)
      const imageData = legacyNode.data as ImageNodeData

      void createImageAssetFromDataUrl(imageData.imageSrc as string)
        .then((asset) => {
          stageUnpersistedProjectAssets({ imageAssetIds: [asset.id] })
          updateImageAssetMap((currentMap) => ({
            ...currentMap,
            [asset.id]: asset,
          }))
          markDocumentDirty()
          setNodes((currentNodes) =>
            currentNodes.map((node) =>
              node.id === legacyNode.id && isImageNode(node)
                ? {
                    ...node,
                    data: {
                      ...node.data,
                      assetId: asset.id,
                      imageSrc: undefined,
                    },
                  }
                : node,
            ),
          )
        })
        .finally(() => {
          migratingLegacyImageNodeIdsRef.current.delete(legacyNode.id)
        })
    }
  }, [markDocumentDirty, nodes, setNodes, stageUnpersistedProjectAssets, updateImageAssetMap])

  useEffect(() => {
    if (!imageViewer) {
      return
    }

    const activeNode = nodeById.get(imageViewer.nodeId)

    if (!activeNode || !isImageNode(activeNode)) {
      setImageViewer(null)
      return
    }

    const imageData = activeNode.data as ImageNodeData
    const nextSrc = imageData.assetId ? imageAssetMap[imageData.assetId]?.variants.full ?? imageData.imageSrc ?? '' : imageData.imageSrc ?? ''

    if (!nextSrc) {
      return
    }

    if (imageViewer.src !== nextSrc || imageViewer.title !== imageData.title || imageViewer.assetId !== imageData.assetId) {
      setImageViewer({
        nodeId: activeNode.id,
        assetId: imageData.assetId,
        src: nextSrc,
        title: imageData.title,
      })
    }
  }, [imageAssetMap, imageViewer, nodeById])

  useEffect(() => {
    if (!videoViewer) {
      return
    }

    const activeNode = nodeById.get(videoViewer.nodeId)

    if (!activeNode || !isVideoNode(activeNode)) {
      setVideoViewer(null)
      return
    }

    const videoData = activeNode.data as VideoNodeData
    const nextSrc = videoData.assetId ? videoObjectUrlMap[videoData.assetId] ?? '' : ''

    if (!nextSrc) {
      setVideoViewer(null)
      return
    }

    const nextPosterSrc = videoAssetMap[videoData.assetId ?? '']?.posterSrc ?? videoData.posterSrc

    if (
      videoViewer.src !== nextSrc ||
      videoViewer.title !== videoData.title ||
      videoViewer.assetId !== videoData.assetId ||
      videoViewer.posterSrc !== nextPosterSrc ||
      videoViewer.duration !== videoData.duration
    ) {
      setVideoViewer({
        nodeId: activeNode.id,
        assetId: videoData.assetId,
        src: nextSrc,
        title: videoData.title,
        posterSrc: nextPosterSrc,
        duration: videoData.duration,
      })
    }
  }, [nodeById, videoAssetMap, videoObjectUrlMap, videoViewer])

  useEffect(() => {
    if (!boardViewer) {
      return
    }

    const summary = boardSummaryMap[boardViewer.boardId]

    if (!summary) {
      setBoardViewer(null)
      return
    }

    if (typeof window === 'undefined') {
      return
    }

    const nextUrl = new URL(window.location.href)
    nextUrl.searchParams.set('id', boardViewer.boardId)
    nextUrl.searchParams.set('embed', '1')
    nextUrl.searchParams.set('readonly', '1')

    if (boardViewer.title !== summary.title || boardViewer.src !== nextUrl.toString()) {
      setBoardViewer({
        boardId: boardViewer.boardId,
        title: summary.title,
        src: nextUrl.toString(),
      })
    }
  }, [boardSummaryMap, boardViewer])

  const hasAnytypeSetup = useMemo(
    () =>
      anytypeBinding.syncEnabled ||
      anytypeBinding.spaceId.trim().length > 0 ||
      (anytypeBinding.objectId?.trim().length ?? 0) > 0,
    [anytypeBinding],
  )

  const refreshAnytypeStatus = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setAnytypeMessage('')
    }

    try {
      const status = await getAnytypeStatus()
      setAnytypeStatus(status)

      if (status.connected) {
        const spaces = await listAnytypeSpaces()
        setAnytypeSpaces(spaces)
      } else {
        setAnytypeSpaces([])
      }
    } catch (error) {
      setAnytypeStatus(null)
      setAnytypeSpaces([])
      if (!options?.silent) {
        setAnytypeMessage(error instanceof Error ? error.message : 'Anytype bridge 不可用')
      }
    }
  }, [])

  const anytypeStatusHint = useMemo(() => {
    if (anytypeStatus?.connected) {
      return `已连接 Anytype API${anytypeBinding.objectId ? ` · 对象 ${anytypeBinding.objectId}` : ''}`
    }

    if (hasAnytypeSetup) {
      return 'Anytype 未连接。请启动 Anytype Desktop 和本地 bridge，或点击“刷新状态”。'
    }

    return 'Anytype 状态未检查。需要时点击“连接 Anytype”或“刷新状态”。'
  }, [anytypeBinding.objectId, anytypeStatus?.connected, hasAnytypeSetup])

  useEffect(() => {
    if (isEmbedMode || isReadonly || !hasAnytypeSetup) {
      return
    }

    void refreshAnytypeStatus({ silent: true })
  }, [hasAnytypeSetup, isEmbedMode, isReadonly, refreshAnytypeStatus])

  const collapsedDescendantNodeIds = useMemo(
    () => getCollapsedDescendantNodeIds(nodes),
    [nodes],
  )

  const preparedNodes = useMemo(
    () =>
      nodes.map((sourceNode) => {
        const node = mediaNodePresentation(sourceNode, mediaTitlesHidden)
        return collapsedDescendantNodeIds.has(node.id)
          ? {
              ...node,
              hidden: true,
              selected: false,
            }
          : node.hidden
            ? {
                ...node,
                hidden: false,
              }
            : node
      }),
    [collapsedDescendantNodeIds, mediaTitlesHidden, nodes],
  )

  const preparedEdges = useMemo(
      () =>
        edges.map((edge) =>
          collapsedDescendantNodeIds.has(edge.source) || collapsedDescendantNodeIds.has(edge.target)
            ? {
                ...edge,
                hidden: true,
                selected: false,
                interactionWidth: 24,
                zIndex: groupedEdgeZIndex,
              }
            : edge.hidden
              ? {
                  ...edge,
                  hidden: false,
                  interactionWidth: 24,
                  zIndex: groupedEdgeZIndex,
                }
              : {
                  ...edge,
                  interactionWidth: 24,
                  zIndex: groupedEdgeZIndex,
                },
        ),
    [collapsedDescendantNodeIds, edges],
  )

  const protectedRenderNodeIds = useMemo(() => new Set([
    ...draggedNodeIds, ...selectedNodeIds, ...(diagramDocumentNodeId ? [diagramDocumentNodeId] : []), ...(activeEditingNodeId ? [activeEditingNodeId] : []),
  ]), [draggedNodeIds, selectedNodeIds, diagramDocumentNodeId, activeEditingNodeId])
  const resetInteractionRendering = useCallback(() => {
    clearMediaViewportMoveEndTimer()
    clearMediaPerformanceSettleTimer()
    mediaPerformanceFlagsRef.current = { dragging: false, viewportMoving: false }
    viewportZoomInteractionRef.current = false
    frozenRenderedNodesRef.current = null
    frozenRenderedEdgesRef.current = null
    frozenViewportRectRef.current = null
    setInteractionRenderViewport(null)
    setMediaPerformancePhase('idle', pendingViewportRef.current?.zoom)
  }, [clearMediaPerformanceSettleTimer, clearMediaViewportMoveEndTimer, setMediaPerformancePhase])
  const viewportCulling = useMemo(
    () =>
      computeViewportCulling({
        nodes: preparedNodes,
        viewport: renderShellViewport ?? viewportSnapshot,
        viewportSize: canvasViewportSize,
        forcedVisibleNodeIds: protectedRenderNodeIds,
        buffer: renderShellViewport ? interactionRenderShellBuffer : undefined,
        retainedVisibleNodeIds: retainedRenderNodeIdsRef.current,
      }),
    [canvasViewportSize, protectedRenderNodeIds, interactionRenderShellBuffer, renderShellViewport, preparedNodes, viewportSnapshot],
  )

  const renderedNodes = useMemo(
    () => {
      const frozenNodes = frozenRenderedNodesRef.current
      const sourceNodes = shouldFreezeRenderedCulling && frozenNodes
        ? frozenNodes
        : viewportCulling.visibleNodes

      return applyDragOverlay(sourceNodes, interactionState.drag)
    },
    [interactionState.drag, shouldFreezeRenderedCulling, viewportCulling.visibleNodes],
  )

  useEffect(() => {
    retainedRenderNodeIdsRef.current = new Set(viewportCulling.visibleNodeIds)
  }, [viewportCulling.visibleNodeIds])

  useEffect(() => {
    recordCanvasMemoryDiagnostic({
      nodes,
      edgeCount: edges.length,
      renderedNodeCount: renderedNodes.length,
      visibleNodeCount: viewportCulling.visibleNodeIds.size,
      retainedRenderedNodeCount: retainedRenderNodeIdsRef.current.size,
      imageAssetMap,
      videoAssetMap,
      videoObjectUrlCount: Object.keys(videoObjectUrlMap).length,
      contentHistoryEntryCount: [...pastSnapshots, ...futureSnapshots].filter(entry => entry.kind === 'node-data' || entry.kind === 'board-title').length,
      pastSnapshots: pastSnapshots.flatMap((entry) => entry.kind === 'snapshot' ? [entry.snapshot] : []),
      futureSnapshots: futureSnapshots.flatMap((entry) => entry.kind === 'snapshot' ? [entry.snapshot] : []),
    })
  }, [
    edges.length,
    futureSnapshots,
    imageAssetMap,
    nodes,
    pastSnapshots,
    renderedNodes.length,
    videoAssetMap,
    videoObjectUrlMap,
    viewportCulling.visibleNodeIds,
  ])

  useEffect(() => {
    const directReactFlowNodes = lastDirectReactFlowWriteNodesRef.current
    if (isRuntimePathAuditEnabled() && directReactFlowNodes) {
      const boardId = activeFlowIdRef.current
      const runtimeRevision = runtimeKernelRef.current.getState().boardState[boardId]?.revision ?? null
      let controlledRenderChangedTrackedPosition = false

      for (const nodeId of dragDiagnosticNodeIdsRef.current.slice(0, 2)) {
        const oldPosition = getAuditNodePosition(directReactFlowNodes, nodeId)
        const newPosition = getAuditNodePosition(renderedNodes, nodeId)
        const changed = oldPosition?.x !== newPosition?.x || oldPosition?.y !== newPosition?.y
        controlledRenderChangedTrackedPosition ||= changed
        emitRuntimePathAudit('WRITE_NODES_00', {
          writerId: 'WRITE_NODES_00',
          callSite: 'ReactFlow controlled nodes prop / renderedNodes',
          boardId,
          nodeId,
          oldPosition,
          newPosition,
          changed,
          runtimeRevision,
          timestamp: new Date().toISOString(),
        })
      }

      if (controlledRenderChangedTrackedPosition) {
        logRuntimeStateCheck('controlled-reactflow-render')
      }
      lastDirectReactFlowWriteNodesRef.current = renderedNodes
    }

    const nextIds = renderedNodes.map((node) => node.id)
    const previousIds = renderedNodeIdsDebugRef.current
    const previousSet = new Set(previousIds)
    const nextSet = new Set(nextIds)
    const added = nextIds.filter((id) => !previousSet.has(id))
    const removed = previousIds.filter((id) => !nextSet.has(id))

    if (added.length > 0 || removed.length > 0) {
      recordCanvasPerformanceDiagnostic(
        {
          kind: 'rendered-nodes-change',
          component: 'FlowBoardPage',
          total: nextIds.length,
          added,
          removed,
        },
        {
          counter: 'renderedNodeSetChanges',
        },
      )
    }

    renderedNodeIdsDebugRef.current = nextIds
    renderedNodesRef.current = renderedNodes
    renderMountedNodeIdsRef.current = nextSet
    applyNodeVisualInteractionSnapshot(runtimeVisibleNodeIdsRef.current, nextSet)
  }, [applyNodeVisualInteractionSnapshot, logRuntimeStateCheck, renderedNodes])

  useEffect(() => {
    if (viewportCulling.retainedNodeIds.length === 0) {
      return
    }

    recordCanvasPerformanceDiagnostic(
      {
        kind: 'rendered-node-retain',
        component: 'FlowBoardPage',
        total: viewportCulling.retainedNodeIds.length,
        nodeIds: viewportCulling.retainedNodeIds,
      },
      {
        counter: 'renderedNodeRetains',
      },
    )
  }, [viewportCulling.retainedNodeIds])

  const renderedEdges = useMemo(
    () => {
      const frozenEdges = frozenRenderedEdgesRef.current

      if (shouldFreezeRenderedCulling && frozenEdges) {
        return frozenEdges
      }

      return preparedEdges.filter(
        (edge) =>
          viewportCulling.visibleNodeIds.has(edge.source) ||
          viewportCulling.visibleNodeIds.has(edge.target),
      )
    },
    [preparedEdges, shouldFreezeRenderedCulling, viewportCulling.visibleNodeIds],
  )

  useEffect(() => {
    const nextIds = renderedEdges.map((edge) => edge.id)
    const previousIds = renderedEdgeIdsDebugRef.current
    const previousSet = new Set(previousIds)
    const nextSet = new Set(nextIds)
    const added = nextIds.filter((id) => !previousSet.has(id))
    const removed = previousIds.filter((id) => !nextSet.has(id))

    if (added.length > 0 || removed.length > 0) {
      recordCanvasPerformanceDiagnostic(
        {
          kind: 'rendered-edges-change',
          component: 'FlowBoardPage',
          total: nextIds.length,
          added,
          removed,
        },
        {
          counter: 'renderedEdgeSetChanges',
        },
      )
    }

    renderedEdgeIdsDebugRef.current = nextIds
    renderedEdgesRef.current = renderedEdges
  }, [renderedEdges])

  useEffect(() => {
    if (!activeImageTool) {
      return
    }

    const activeNode = nodeById.get(activeImageTool.nodeId)

    if (!activeNode || !isImageNode(activeNode) || !selectedNodeIds.includes(activeImageTool.nodeId)) {
      setActiveImageTool(null)
    }
  }, [activeImageTool, nodeById, selectedNodeIds])

  function restoreTextHistory(entry: ContentHistoryEntry, direction: 'before' | 'after') {
    markDocumentDirty()
    if (entry.kind === 'board-title') {
      syncTitle(entry[direction])
      setBoardTitle(entry[direction])
    } else {
      // Preserve live callbacks, positions, edges, selection and other nodes.
      setNodes(current => applyNodeDataHistory(current, entry, direction))
    }
  }

  function restoreSnapshot(snapshot: FlowSnapshot) {
    resetInteractionRendering()
    syncTitle(snapshot.title)
    setDiagramGuides([])
    diagramDragPositionsRef.current = {}
    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()
    clearDragOverlayFrame()
    interactionStateRef.current = { drag: null }
    activeSelectionDragRef.current = null
    mediaPerformanceFlagsRef.current = { dragging: false, viewportMoving: false }
    viewportZoomInteractionRef.current = false
    exactVisibleNodeIdsRef.current = new Set()
    coarseVisibleNodeIdsRef.current = new Set()
    renderMountedNodeIdsRef.current = new Set()
    runtimeVisibleNodeIdsRef.current = new Set()
    renderedNodeIdsDebugRef.current = []
    renderedEdgeIdsDebugRef.current = []
    retainedRenderNodeIdsRef.current = new Set()
    renderedNodesRef.current = []
    renderedEdgesRef.current = []
    frozenRenderedNodesRef.current = null
    frozenRenderedEdgesRef.current = null
    clearMediaViewportMoveEndTimer()
    clearMediaPerformanceSettleTimer()
    setMediaPerformancePhase('idle', viewportSnapshot.zoom)
    clearDragRenderVerification()
    setBoardTitle(snapshot.title)
    setCanvasColor(snapshot.canvasColor)
    setNodes(attachNodeHandlers(snapshot.nodes, editorHandlers))
    setEdges(snapshot.edges)
    setInteractionState({ drag: null })
    setSelectedNodeIds([])
    setSelectedEdgeIds([])
    setActiveImageTool(null)
    setConnectionInteractionState({ previewTargetId: null })
    setHoverInteractionState({
      activeMediaNodeId: null,
      hoveredVideoNodeIds: [],
    })
    setImageViewer(null)
    setVideoViewer(null)
  }

  function restoreNodePositions(positions: NodePositionHistoryEntry['before']) {
    resetInteractionRendering()
    setDiagramGuides([])
    diagramDragPositionsRef.current = {}
    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()
    clearDragOverlayFrame()
    interactionStateRef.current = { drag: null }
    activeSelectionDragRef.current = null
    mediaPerformanceFlagsRef.current = { dragging: false, viewportMoving: false }
    frozenRenderedNodesRef.current = null
    frozenRenderedEdgesRef.current = null
    clearDragRenderVerification()
    setNodes((currentNodes) => applyNodePositionHistory(currentNodes, positions))
    setInteractionState({ drag: null })
    setSelectedNodeIds([])
    setSelectedEdgeIds([])
    setActiveImageTool(null)
    setEdgeToolbar(null)
  }

  const updateEditorNodesAfterDrag = useCallback((
    before: Array<Node<StoredNodeData>>,
    after: Array<Node<StoredNodeData>>,
    plan: ReturnType<typeof createNodePositionHistoryPlan>,
  ) => {
    if (plan.kind === 'unchanged') return
    if (plan.kind === 'node-positions') {
      setNodes(current => applyNodePositionHistory(current, plan.after))
      return
    }

    // Group fitting and reparenting can change several nodes. Keep the other
    // mounted nodes, their measurements, and their media handlers intact.
    const unchanged = new Set(after.filter((node, index) => node === before[index]).map(node => node.id))
    setNodes(current => {
      const reusable = new Map(current.filter(node => unchanged.has(node.id)).map(node => [node.id, node]))
      return attachNodeHandlers(after, editorHandlers, reusable)
    })
  }, [attachNodeHandlers, editorHandlers, setNodes])

  const applyNodesChange = useCallback((incomingChanges: NodeChange[]) => {
    let changes = incomingChanges
    const positionChanges = changes.filter((change): change is PositionNodeChange => change.type === 'position' && !!change.position)
    if (diagramSnapEnabled && positionChanges.length) {
      const liveNodes = reactFlow.getNodes()
      const draggedIds = interactionStateRef.current.drag?.nodeIds
        ?? activeSelectionDragRef.current?.selectedNodeIds
        ?? positionChanges.map((change) => change.id)
      const aligned = alignDiagramChanges({ nodes: liveNodes, changes, draggedIds, zoom: reactFlow.getViewport().zoom })
      changes = aligned.changes
      diagramDragPositionsRef.current = aligned.positions
      const nextGuides = positionChanges.some((change) => change.dragging) ? aligned.guides : []
      setDiagramGuides(current => !current.length && !nextGuides.length ? current : nextGuides)
    }
    const hasActiveDragInteraction = !!interactionStateRef.current.drag
    const hadActiveSelectionDrag = !!activeSelectionDragRef.current
    const dragPositionChanges = changes.filter(
      (change): change is PositionNodeChange =>
        change.type === 'position' && (change.dragging || hasActiveDragInteraction || hadActiveSelectionDrag),
    )

    if (isRuntimePathAuditEnabled() && dragPositionChanges.length > 0) {
      if (dragDiagnosticNodeIdsRef.current.length === 0) {
        dragDiagnosticNodeIdsRef.current = dragPositionChanges.map((change) => change.id).slice(0, 2)
      }
      emitRuntimePathAudit('REAL_ON_NODES_CHANGE_V2', {
        handler: 'FlowEditor.handleNodesChange',
        source: 'src/pages/FlowEditor.tsx',
        boardId: activeFlowIdRef.current,
        hadActiveDragInteraction: hasActiveDragInteraction,
        changes: dragPositionChanges.map((change) => ({
          id: change.id,
          dragging: change.dragging,
          position: change.position ? { ...change.position } : null,
        })),
        timestamp: new Date().toISOString(),
      })
      logRuntimeStateCheck('onNodesChange-before')
    }

    if (!hasActiveDragInteraction) {
      const draggingPositionChanges = dragPositionChanges.filter((change) => change.dragging === true && !!change.position)
      let activeSelectionDrag = activeSelectionDragRef.current

      if (!activeSelectionDrag && draggingPositionChanges.length > 0) {
        const changedNodeIdSet = new Set(draggingPositionChanges.map((change) => change.id))
        const controlledSelectedNodeIds = selectedNodeIds.length > 1
          ? selectedNodeIds
          : nodes.filter((node) => node.selected).map((node) => node.id)
        const selectionNodeIds = controlledSelectedNodeIds.filter((nodeId) => changedNodeIdSet.has(nodeId))
        const canonicalNodes = latestBoardRuntimeSnapshotRef.current?.nodes ?? toStoredNodes(nodes)

        activeSelectionDrag = createActiveSelectionDrag({
          interactionId: `selection-drag-${nanoid(8)}`,
          boardId: activeFlowIdRef.current,
          selectedNodeIds: selectionNodeIds,
          canonicalNodes,
          positionChanges: draggingPositionChanges,
        })

        if (activeSelectionDrag) {
          activeSelectionDragRef.current = activeSelectionDrag
          dragDiagnosticNodeIdsRef.current = activeSelectionDrag.selectedNodeIds
          emitRuntimePathAudit('SELECTION_DRAG_START', {
            interactionId: activeSelectionDrag.interactionId,
            boardId: activeSelectionDrag.boardId,
            selectedNodeIds: activeSelectionDrag.selectedNodeIds,
            anchorNodeId: activeSelectionDrag.anchorNodeId,
            startPositions: activeSelectionDrag.startPositions,
            runtimeRevision: runtimeKernelRef.current.getState().boardState[activeSelectionDrag.boardId]?.revision ?? null,
            timestamp: new Date().toISOString(),
          })
        }
      }

      if (activeSelectionDrag) {
        activeSelectionDrag = updateActiveSelectionDrag(activeSelectionDrag, dragPositionChanges)
        activeSelectionDragRef.current = activeSelectionDrag
        const endingSelectionDrag = activeSelectionDrag

        if (draggingPositionChanges.length > 0) {
          applyDragOverlayToReactFlowStore({
            nodeIds: endingSelectionDrag.selectedNodeIds,
            nodePositions: endingSelectionDrag.latestOverlayPositions,
            nodeStartPositions: endingSelectionDrag.startPositions,
            primaryNodeId: endingSelectionDrag.anchorNodeId,
          })
        }

        if (isRuntimePathAuditEnabled()) {
          logRuntimeStateCheck('selection-drag-overlay', {
            nodeIds: endingSelectionDrag.selectedNodeIds,
            nodePositions: endingSelectionDrag.latestOverlayPositions,
            nodeStartPositions: endingSelectionDrag.startPositions,
            primaryNodeId: endingSelectionDrag.anchorNodeId,
          })
        }

        if (hasSelectionDragEndSignal(endingSelectionDrag, dragPositionChanges)) {
          emitRuntimePathAudit('SELECTION_DRAG_END_SIGNAL', {
            interactionId: endingSelectionDrag.interactionId,
            boardId: endingSelectionDrag.boardId,
            selectedNodeIds: endingSelectionDrag.selectedNodeIds,
            anchorNodeId: endingSelectionDrag.anchorNodeId,
            timestamp: new Date().toISOString(),
          })

          const anchorStorePosition = reactFlow.getNodes()
            .find((node) => node.id === endingSelectionDrag.anchorNodeId)
            ?.position
          const anchorOverlayPosition = endingSelectionDrag.latestOverlayPositions[endingSelectionDrag.anchorNodeId]
          const anchorFinalPosition = diagramDragPositionsRef.current[endingSelectionDrag.anchorNodeId] ?? anchorStorePosition ?? anchorOverlayPosition
          const canonicalNodes = latestBoardRuntimeSnapshotRef.current?.nodes ?? toStoredNodes(nodes)
          const finalizedSelection = anchorFinalPosition
            ? finalizeSelectionDragNodes({
                interaction: endingSelectionDrag,
                canonicalNodes,
                anchorFinalPosition,
              })
            : null

          activeSelectionDragRef.current = null
          setDiagramGuides([])
          diagramDragPositionsRef.current = {}
          clearDragOverlayFrame()
          clearDragRenderVerification()

          if (!anchorFinalPosition || !finalizedSelection) {
            if (import.meta.env.DEV) {
              console.warn('[flow-whiteboard] SELECTION_DRAG_COMMIT_SKIPPED', {
                interactionId: endingSelectionDrag.interactionId,
                boardId: endingSelectionDrag.boardId,
                anchorNodeId: endingSelectionDrag.anchorNodeId,
                hasStorePosition: !!anchorStorePosition,
                hasOverlayPosition: !!anchorOverlayPosition,
              })
            }
            return
          }

          const fittedNodes = fitGroupsAroundChildren(
            finalizedSelection.nodes,
            getParentGroupIds(finalizedSelection.nodes, endingSelectionDrag.selectedNodeIds),
          )
          const dragHistoryPlan = pushNodeDragHistory(canonicalNodes, fittedNodes)
          markDocumentChanged('node-drag-end')
          const dragPatch = createNodeDragRuntimePatch(canonicalNodes, fittedNodes, dragHistoryPlan)
          const patchedDocument = commitDragPatchToRuntime('selection-drag-end', dragPatch)
          const committedDocument = patchedDocument
            ?? commitNextBoardNodesToRuntime('selection-drag-end', fittedNodes)
          pendingAfterDragRenderStateCheckRef.current = true
          if (isRuntimePathAuditEnabled()) {
            lastDirectReactFlowWriteNodesRef.current = reactFlow.getNodes() as Array<Node<FlowNodeData>>
          }
          updateEditorNodesAfterDrag(canonicalNodes, fittedNodes, dragHistoryPlan)
          emitRuntimePathAudit('SELECTION_DRAG_COMMIT', {
            interactionId: endingSelectionDrag.interactionId,
            boardId: endingSelectionDrag.boardId,
            selectedNodeIds: endingSelectionDrag.selectedNodeIds,
            anchorNodeId: endingSelectionDrag.anchorNodeId,
            anchorFinalPosition: { ...anchorFinalPosition },
            delta: finalizedSelection.delta,
            revision: projectSaveSession.revision,
            runtimeRevision: runtimeKernelRef.current.getState().boardState[endingSelectionDrag.boardId]?.revision ?? null,
            documentCommitted: !!committedDocument,
            timestamp: new Date().toISOString(),
          })
          logRuntimeStateCheck('selection-drag-after-commit', null)
        }

        return
      }
    }

    if (hasActiveDragInteraction && dragPositionChanges.length > 0) {
      const currentState = interactionStateRef.current
      const currentNodeIds = currentState.drag?.nodeIds ?? []
      let nextNodeIds = currentNodeIds
      let nextNodeIdSet = new Set(currentNodeIds)
      const nextNodePositions = { ...(currentState.drag?.nodePositions ?? {}) }
      const explicitPositionChanges: Array<{ id: string; position: XYPosition }> = []
      let changed = false

      for (const change of dragPositionChanges) {
        if (!change.position) {
          continue
        }

        explicitPositionChanges.push({ id: change.id, position: change.position })

        if (!nextNodeIdSet.has(change.id)) {
          if (nextNodeIds === currentNodeIds) {
            nextNodeIds = [...currentNodeIds]
            nextNodeIdSet = new Set(nextNodeIds)
          }

          nextNodeIdSet.add(change.id)
          nextNodeIds.push(change.id)
          changed = true
        }

        const currentPosition = nextNodePositions[change.id]

        if (
          currentPosition &&
          currentPosition.x === change.position.x &&
          currentPosition.y === change.position.y
        ) {
          continue
        }

        nextNodePositions[change.id] = change.position
        changed = true
      }

      const activeDrag = currentState.drag
      const startPositions = activeDrag?.nodeStartPositions

      if (activeDrag && startPositions && activeDrag.nodeIds.length > 1 && explicitPositionChanges.length > 0) {
        const explicitNodeIds = new Set(explicitPositionChanges.map((change) => change.id))
        const anchorChange =
          explicitPositionChanges.find((change) => change.id === activeDrag.primaryNodeId && !!startPositions[change.id]) ??
          explicitPositionChanges.find((change) => nextNodeIdSet.has(change.id) && !!startPositions[change.id])

        if (anchorChange) {
          const anchorStartPosition = startPositions[anchorChange.id]
          const delta = {
            x: anchorChange.position.x - anchorStartPosition.x,
            y: anchorChange.position.y - anchorStartPosition.y,
          }

          if (delta.x !== 0 || delta.y !== 0) {
            for (const draggedNodeId of activeDrag.nodeIds) {
              if (explicitNodeIds.has(draggedNodeId)) {
                continue
              }

              const draggedStartPosition = startPositions[draggedNodeId]

              if (!draggedStartPosition) {
                continue
              }

              const inferredPosition = {
                x: draggedStartPosition.x + delta.x,
                y: draggedStartPosition.y + delta.y,
              }
              const currentPosition = nextNodePositions[draggedNodeId]

              if (
                currentPosition &&
                currentPosition.x === inferredPosition.x &&
                currentPosition.y === inferredPosition.y
              ) {
                continue
              }

              nextNodePositions[draggedNodeId] = inferredPosition
              changed = true
            }
          }
        }
      }

      if (changed) {
        const nextState: InteractionState = {
          ...currentState,
          drag: {
            nodeIds: nextNodeIds,
            nodePositions: nextNodePositions,
            nodeStartPositions: startPositions,
            primaryNodeId: activeDrag?.primaryNodeId,
          },
        }

        interactionStateRef.current = nextState
        if (isRuntimePathAuditEnabled()) {
          logRuntimeStateCheck('onNodesChange-after-overlay', nextState.drag)
          if (dragPositionChanges.some((change) => change.dragging === false)) {
            emitRuntimePathAudit('GROUP_DRAG_END_WITHOUT_NODE_STOP', {
              boardId: activeFlowIdRef.current,
              nodeIds: dragDiagnosticNodeIdsRef.current.slice(0, 2),
              timestamp: new Date().toISOString(),
            })
          }
        }
        updateDragRenderVerification(nextNodeIds)
        scheduleDragOverlayFrame()
      }
    }

    if (hasActiveDragInteraction) {
      return
    }

    const persistentChanges = changes.filter(
      (change) => !(change.type === 'position' && (change.dragging || hasActiveDragInteraction)),
    )

    if (persistentChanges.length === 0) {
      return
    }

    const hasNodeMutation = hasPersistentNodeMutation(persistentChanges)
    const hasResizeStart = persistentChanges.some(
      (change) => change.type === 'dimensions' && change.resizing === true,
    )
    const hasResizeEnd = persistentChanges.some(
      (change) => change.type === 'dimensions' && change.resizing === false,
    )

    if (hasResizeStart && !resizeHistoryActiveRef.current) {
      resizeHistoryActiveRef.current = true
      pushHistory()
    }

    if (persistentChanges.some(change => change.type === 'dimensions' && change.resizing === true)) aiGeometryFitRef.current = null
    if (hasResizeEnd) {
      resizeHistoryActiveRef.current = false
    }

    if (hasNodeMutation) {
      markDocumentChanged('node-data')
    }

    setNodes((currentNodes) => {
      const currentById = new Map(currentNodes.map(node => [node.id, node]))
      const effectiveChanges = persistentChanges.filter(change => {
        if (change.type !== 'dimensions' || change.resizing !== undefined || change.updateStyle) return true
        const node = currentById.get(change.id)
        return !!node && !!change.dimensions && (node.width !== change.dimensions.width || node.height !== change.dimensions.height)
      })
      if (!effectiveChanges.length) return currentNodes
      const changedNodes = applyNodeChanges(effectiveChanges, currentNodes)
      // Rebase the group origin only after resize/drag completion, never during a gesture.
      // Measurement updates also cover text layout changes and nested group collapse.
      const geometryNodeIds = isReadonly || resizeHistoryActiveRef.current ? [] : effectiveChanges.flatMap(change =>
        change.type === 'select' || (change.type === 'dimensions' && change.resizing === true)
          ? []
          : [change.type === 'add' || change.type === 'reset' ? change.item.id : change.id],
      )
      const nextNodes = geometryNodeIds.length ? fitGroupsAroundChildren(changedNodes, [
        ...getParentGroupIds(currentNodes, geometryNodeIds),
        ...getParentGroupIds(changedNodes, geometryNodeIds),
      ], geometryNodeIds.some(id => aiGeometryFitRef.current?.nodeIds.has(id)) ? aiGeometryFitRef.current?.groupIds : undefined) : changedNodes
      const groupBoundsChanged = nextNodes !== changedNodes

      if (hasNodeMutation || groupBoundsChanged) {
        // The state updater can run during render. Publish only the nodes that
        // actually commit, after React has finished rendering this board.
        pendingNodeChangeCommitRef.current = {
          boardId: activeFlowIdRef.current,
          markGeometryChanged: groupBoundsChanged && !hasNodeMutation,
        }
      }

      return nextNodes
    })
  }, [diagramSnapEnabled, applyDragOverlayToReactFlowStore, updateEditorNodesAfterDrag, clearDragOverlayFrame, commitNextBoardNodesToRuntime, commitDragPatchToRuntime, isReadonly, logRuntimeStateCheck, markDocumentChanged, nodes, pushHistory, pushNodeDragHistory, reactFlow, scheduleDragOverlayFrame, selectedNodeIds, setNodes, toStoredNodes])

  applyMeasuredNodesRef.current = changes => {
    if (interactionStateRef.current.drag) return
    applyNodesChange(changes)
  }
  const handleNodesChange = useCallback((changes: NodeChange[]) => {
    const immediate = changes.filter(change => change.type !== 'dimensions' || change.resizing !== undefined || change.updateStyle)
    const explicitIds = new Set(immediate.flatMap(change => change.type === 'remove' || change.type === 'dimensions' ? [change.id]
      : change.type === 'add' || change.type === 'reset' ? [change.item.id] : []))
    nodeMeasurements.discard(explicitIds)
    if (immediate.length) applyNodesChange(immediate)
    nodeMeasurements.enqueue(changes.filter(change => change.type === 'dimensions' && change.resizing === undefined && !change.updateStyle && !explicitIds.has(change.id)))
  }, [applyNodesChange, nodeMeasurements])

  useLayoutEffect(() => {
    const pending = pendingNodeChangeCommitRef.current
    pendingNodeChangeCommitRef.current = null
    if (!pending || isReadonly || pending.boardId !== activeFlowIdRef.current) return
    if (pending.markGeometryChanged) markDocumentChanged('node-data')
    if (commitNextBoardNodesToRuntime('nodes-change', storedCanvasNodes)) {
      runtimePatchedDocumentRevisionRef.current = documentRevisionRef.current
    }
  }, [commitNextBoardNodesToRuntime, documentRevisionRef, isReadonly, markDocumentChanged, storedCanvasNodes])

  const handleEdgesChange = useCallback((changes: EdgeChange[]) => {
    if (isReadonly) {
      return
    }

    const hasEdgeMutation = hasPersistentEdgeMutation(changes)

    if (hasEdgeMutation) {
      edgeToolbarClickAnchorRef.current = null
      markDocumentDirty()
    }
    setEdges((currentEdges) => applyEdgeChanges(changes, currentEdges))
  }, [markDocumentDirty, isReadonly])

  const handleSelectionChange = useCallback((params: OnSelectionChangeParams) => {
    setSelectedNodeIds(params.nodes.map((node) => node.id))
    setSelectedEdgeIds(params.edges.map((edge) => edge.id))
  }, [])

  const handleConnect = useCallback((connection: Connection) => {
    if (isReadonly) {
      return
    }

    const sourceNode = connection.source ? nodeByIdRef.current.get(connection.source) : undefined
    const targetNode = connection.target ? nodeByIdRef.current.get(connection.target) : undefined

    if (!sourceNode || !targetNode || isGroupNode(sourceNode) || isGroupNode(targetNode)
      || sourceNode.hidden || targetNode.hidden || sourceNode.connectable === false || targetNode.connectable === false) {
      return
    }

    // Native handle snapping can succeed even when mouseup targets the pane.
    // This gesture is handled even if addEdge correctly rejects a duplicate.
    if (connectStartRef.current) connectStartRef.current.completed = true
    const nextEdges = addEdge({
      ...flowDefaultEdgeOptions,
      ...connection,
      markerEnd: sourceNode.type === 'diagramNode' ? { type: MarkerType.ArrowClosed } : undefined,
    }, edges)
    if (nextEdges === edges) return

    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()
    pushHistory()
    setEdges(nextEdges)
  }, [markDocumentDirty, isReadonly, edges, pushHistory])

  const handleReconnect = useCallback((oldEdge: Edge, newConnection: Connection) => {
    if (isReadonly) {
      return
    }

    const sourceNode = nodes.find((node) => node.id === newConnection.source)
    const targetNode = nodes.find((node) => node.id === newConnection.target)

    if (isGroupNode(sourceNode) || isGroupNode(targetNode)) {
      return
    }

    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()
    pushHistory()
    setEdges((currentEdges) => {
      const currentEdge = currentEdges.find(edge => edge.id === oldEdge.id)
      return currentEdge ? reconnectEdge(currentEdge, { ...flowDefaultEdgeOptions, ...newConnection }, currentEdges) : currentEdges
    })
  }, [markDocumentDirty, isReadonly, nodes, pushHistory])

  const handleEdgeClick = useCallback((event: ReactMouseEvent, edge: Edge) => {
    if (isReadonly) {
      return
    }

    event.stopPropagation()
    edgeToolbarClickAnchorRef.current = {
      edgeId: edge.id,
      flowPosition: reactFlow.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      }),
    }
    setEdgeToolbar({
      edgeId: edge.id,
      left: event.clientX,
      top: event.clientY - 14,
    })
  }, [isReadonly, reactFlow])

  const cancelEdgeLabelEdit = useCallback(() => {
    setEdgeLabelEdit(null)
    setEdgeLabelError('')
  }, [])

  const startEdgeLabelEdit = useCallback((edgeId: string) => {
    if (isReadonly) return
    if (edgeLabelEdit?.edgeId === edgeId && edgeLabelEdit.projectId === projectId && edgeLabelEdit.boardId === activeFlowId) return
    const edge = edges.find(candidate => candidate.id === edgeId)
    if (!edge) return
    setEdgeLabelError('')
    setEdgeLabelEdit({ edgeId, initialValue: typeof edge.label === 'string' ? edge.label : '',
      source: edge.source, target: edge.target, sourceHandle: edge.sourceHandle, targetHandle: edge.targetHandle,
      projectId, boardId: activeFlowId })
  }, [activeFlowId, edgeLabelEdit, edges, isReadonly, projectId])

  const handleEdgeDoubleClick = useCallback((event: ReactMouseEvent, edge: Edge) => {
    if (isReadonly) return
    handleEdgeClick(event, edge)
    startEdgeLabelEdit(edge.id)
  }, [handleEdgeClick, isReadonly, startEdgeLabelEdit])

  const confirmEdgeLabelEdit = useCallback((value: string) => {
    if (!edgeLabelEdit || isReadonly || edgeLabelEdit.projectId !== projectId || edgeLabelEdit.boardId !== activeFlowId) return
    const edge = edges.find(candidate => candidate.id === edgeLabelEdit.edgeId)
    if (!edge) { cancelEdgeLabelEdit(); return }
    if ((typeof edge.label === 'string' ? edge.label : '') !== edgeLabelEdit.initialValue
      || edge.source !== edgeLabelEdit.source || edge.target !== edgeLabelEdit.target
      || edge.sourceHandle !== edgeLabelEdit.sourceHandle || edge.targetHandle !== edgeLabelEdit.targetHandle) {
      setEdgeLabelError('这条连线已被更新，请取消后重新编辑。')
      return
    }
    if (value.length > 500) { setEdgeLabelError('连线说明最多500字。'); return }
    const label = value.trim()
    if (label !== edgeLabelEdit.initialValue) {
      pushHistory()
      markDocumentDirty()
      setEdges(current => current.map(candidate => candidate.id === edge.id ? { ...candidate, label } : candidate))
    }
    cancelEdgeLabelEdit()
  }, [activeFlowId, cancelEdgeLabelEdit, edgeLabelEdit, edges, isReadonly, markDocumentDirty, projectId, pushHistory])

  useEffect(() => {
    if (edgeLabelEdit && (isReadonly || edgeLabelEdit.projectId !== projectId || edgeLabelEdit.boardId !== activeFlowId
      || !edgeToolbar || edgeToolbar.edgeId !== edgeLabelEdit.edgeId
      || !edges.some(edge => edge.id === edgeLabelEdit.edgeId))) cancelEdgeLabelEdit()
  }, [activeFlowId, cancelEdgeLabelEdit, edgeLabelEdit, edgeToolbar, edges, isReadonly, projectId])

  const handleEdgeTypeChange = useCallback((edgeId: string, nextType: 'default' | 'smoothstep' | 'straight') => {
    if (isReadonly) {
      return
    }

    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()
    pushHistory()
    setEdges((currentEdges) =>
      currentEdges.map((edge) =>
        edge.id === edgeId
          ? {
              ...edge,
              type: nextType,
            }
          : edge,
      ),
    )
  }, [markDocumentDirty, isReadonly, pushHistory])

  const handleDeleteEdge = useCallback((edgeId: string) => {
    if (isReadonly) {
      return
    }

    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()
    pushHistory()
    setEdges((currentEdges) => currentEdges.filter((edge) => edge.id !== edgeId))
    setSelectedEdgeIds((currentIds) => currentIds.filter((currentId) => currentId !== edgeId))
    setEdgeToolbar(null)
  }, [markDocumentDirty, isReadonly, pushHistory])

  const handleConnectStart = useCallback((_: React.MouseEvent | React.TouchEvent, params: OnConnectStartParams) => {
    connectStartRef.current = {
      nodeId: params.nodeId ?? '',
      handleType: params.handleType,
      handleId: params.handleId,
      completed: false,
    }
    setConnectionInteractionState({ previewTargetId: null })
  }, [])

  const onConnectionPointerMove = useEffectEvent((event: MouseEvent | TouchEvent) => {
    const startConfig = connectStartRef.current

    if (
      !startConfig ||
      startConfig.handleType !== 'source' ||
      !reactFlow.viewportInitialized
    ) {
      setConnectionInteractionState((currentState) =>
        currentState.previewTargetId
          ? { previewTargetId: null }
          : currentState,
      )
      return
    }

    const clientPosition = getEventClientPosition(event)

    if (!clientPosition) {
      return
    }

    const pointerPosition = reactFlow.screenToFlowPosition(clientPosition)
    const hit = canvasRef.current?.ownerDocument.elementFromPoint?.(clientPosition.x, clientPosition.y)
      ?? (event.target instanceof Element ? event.target : null)
    const nearbyTarget = getNearbyConnectionTarget({
      point: pointerPosition,
      nodes: preparedNodes,
      sourceNodeId: startConfig.nodeId,
      preferredNodeId: hit?.closest('.react-flow__node')?.getAttribute('data-id'),
      zoom: reactFlow.getZoom(),
      getSize: getNodeSize,
    })

    setConnectionInteractionState((currentState) => {
      const nextId = nearbyTarget?.nodeId ?? null
      return currentState.previewTargetId === nextId
        ? currentState
        : { previewTargetId: nextId }
    })
  })

  useEffect(() => {
    if (isReadonly) {
      return
    }

    function handleMouseMove(event: MouseEvent) {
      onConnectionPointerMove(event)
    }

    function handleTouchMove(event: TouchEvent) {
      onConnectionPointerMove(event)
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('touchmove', handleTouchMove)

    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('touchmove', handleTouchMove)
    }
  }, [isReadonly])

  const handleConnectEnd = useCallback((event: MouseEvent | TouchEvent) => {
    if (isReadonly) {
      connectStartRef.current = null
      setConnectionInteractionState({ previewTargetId: null })
      return
    }

    const startConfig = connectStartRef.current
    connectStartRef.current = null
    setConnectionInteractionState({ previewTargetId: null })

    if (!startConfig || startConfig.handleType !== 'source' || startConfig.completed) {
      return
    }

    const clientPosition = getEventClientPosition(event)
    const sourceNode = preparedNodes.find((node) => node.id === startConfig.nodeId) ?? nodes.find((node) => node.id === startConfig.nodeId)
    const pointerPosition =
      clientPosition && reactFlow.viewportInitialized
        ? reactFlow.screenToFlowPosition(clientPosition)
        : null

    if (!sourceNode || isGroupNode(sourceNode) || sourceNode.hidden || sourceNode.connectable === false || !pointerPosition) return

    // Touch events retain the original source target. Hit-test the actual
    // release position before deciding whether this was a node or blank space.
    const targetElement = (clientPosition
      ? canvasRef.current?.ownerDocument.elementFromPoint?.(clientPosition.x, clientPosition.y)
      : null) ?? (event.target instanceof Element ? event.target : null)
    if (!targetElement || !canvasRef.current?.contains(targetElement)) return
    const droppedNodeElement = targetElement.closest('.react-flow__node')
    const droppedNodeId = droppedNodeElement?.getAttribute('data-id')
    const droppedNode = preparedNodes.find(node => node.id === droppedNodeId)
    if (isCollapsedGroupNode(droppedNode)) return

    if (droppedNodeElement && !isGroupNode(droppedNode)) {
      // An existing node consumes the drop, including a cancelled self-drop or
      // an unavailable target. Never reinterpret its body as a create gesture.
      if (!droppedNode || droppedNode.id === sourceNode.id || droppedNode.hidden || droppedNode.connectable === false) return
      const rect = droppedNodeElement.getBoundingClientRect()
      const absolutePosition = getAbsoluteNodePosition(droppedNode, nodeById)
      const measured = getNodeSize(droppedNode)
      const bounds = rect.width > 0 && rect.height > 0 && clientPosition
        ? { ...reactFlow.screenToFlowPosition({ x: rect.left, y: rect.top }),
            width: rect.width / reactFlow.getZoom(), height: rect.height / reactFlow.getZoom() }
        : { ...absolutePosition, width: droppedNode.width ?? measured.width, height: droppedNode.height ?? measured.height }
      const droppedHandle = targetElement.closest('.react-flow__handle')
      handleConnect({
        source: sourceNode.id, sourceHandle: startConfig.handleId ?? null,
        target: droppedNode.id,
        targetHandle: getConnectionTargetHandle(droppedNode, pointerPosition, bounds, droppedHandle?.getAttribute('data-handleid')),
      })
      setSelectedNodeIds([])
      setSelectedEdgeIds([])
      return
    }

    if (targetElement.closest('button, input, textarea, select, [contenteditable="true"], .react-flow__controls, .group-frame__header, .group-frame__palette, .group-frame__diagram-tools, .group-frame__actions')) return

    const nearbyTarget = getNearbyConnectionTarget({
      point: pointerPosition,
      nodes: preparedNodes,
      sourceNodeId: startConfig.nodeId,
      preferredNodeId: droppedNodeId,
      zoom: reactFlow.getZoom(),
      getSize: getNodeSize,
    })

    if (nearbyTarget) {
      handleConnect({ source: sourceNode.id, sourceHandle: startConfig.handleId ?? null,
        target: nearbyTarget.nodeId, targetHandle: nearbyTarget.targetHandle })
      setSelectedNodeIds([])
      setSelectedEdgeIds([])
      return
    }

    // Pane ancestors also wrap every node and control. Only an actual blank
    // pane or the group's background drag surface can intentionally create.
    if (!targetElement.matches('.react-flow__pane, .group-frame__drag-handle, .group-frame__body')) return

    const basePosition = getNewNodePositionFromConnection({
      handleId: startConfig.handleId,
      sourceNode,
      pointerPosition,
    })
    const nextNodeId = nanoid(8)
    const targetHandle = getOppositeTargetHandle(startConfig.handleId)
    const sourceParentNode =
      sourceNode?.parentNode
        ? nodes.find((node) => node.id === sourceNode.parentNode && isGroupNode(node))
        : undefined
    const nextNodeSize = sourceNode?.type === 'diagramNode'
      ? { width: 190, height: 86 }
      : { width: defaultNodeWidth, height: defaultNodeHeight }
    const nodeMap = new Map(nodes.map((node) => [node.id, node]))
    const nextNodeParentId = sourceParentNode?.id
    const nextNodePosition =
      sourceParentNode
        ? getChildNodePlacement({
            parentNode: sourceParentNode,
            absolutePosition: basePosition,
            nodeSize: nextNodeSize,
            nodeMap,
          })
        : basePosition

    pushHistory()
    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()

    setNodes((currentNodes) =>
      attachNodeHandlers(
        [
          ...toStoredNodes(currentNodes).map((node) => ({
            ...node,
            selected: false,
          })),
          {
            id: nextNodeId,
            type: sourceNode?.type === 'diagramNode' ? 'diagramNode' : 'editableText',
            position: nextNodePosition,
            parentNode: nextNodeParentId,
            extent: nextNodeParentId ? ('parent' as const) : undefined,
            expandParent: nextNodeParentId ? true : undefined,
            zIndex: nextNodeParentId ? groupedChildZIndex : undefined,
            selected: true,
            data: sourceNode?.type === 'diagramNode'
              ? { title: '新步骤', kind: 'process' as const }
              : createNodeData(),
          },
        ],
        editorHandlers,
      ),
    )

    setEdges((currentEdges) =>
      addEdge(
        {
          ...flowDefaultEdgeOptions,
          id: `${startConfig.nodeId}-${nextNodeId}`,
          source: startConfig.nodeId,
          sourceHandle: startConfig.handleId ?? undefined,
          target: nextNodeId,
          targetHandle,
          markerEnd: sourceNode?.type === 'diagramNode' ? { type: MarkerType.ArrowClosed } : undefined,
        },
        currentEdges,
      ),
    )
    setSelectedNodeIds([nextNodeId])
    setSelectedEdgeIds([])
  }, [isReadonly, preparedNodes, nodes, nodeById, reactFlow, handleConnect, pushHistory, markDocumentDirty, setNodes, attachNodeHandlers, toStoredNodes, editorHandlers])

  function handleAddNode() {
    if (isReadonly) {
      return
    }

    pushHistory()
    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()

    const bounds = canvasRef.current?.getBoundingClientRect()
    const fallbackPosition = {
      x: 200 + nodes.length * 26,
      y: 160 + nodes.length * 22,
    }
    const centeredPosition =
      bounds && reactFlow.viewportInitialized
        ? reactFlow.screenToFlowPosition({
            x: bounds.left + bounds.width / 2,
            y: bounds.top + bounds.height / 2,
          })
        : fallbackPosition
    const nodeId = nanoid(8)

    setNodes((currentNodes) =>
      attachNodeHandlers(
        [
          ...toStoredNodes(currentNodes).map((node) => ({
            ...node,
            selected: false,
          })),
          {
            id: nodeId,
            type: 'editableText',
            position: centeredPosition,
            selected: true,
            data: createNodeData(),
          },
        ],
        editorHandlers,
      ),
    )
    setSelectedNodeIds([nodeId])
    setSelectedEdgeIds([])
  }

  function handleAddDiagramFrame() {
    if (isReadonly) return

    const width = 680
    const height = 430
    const bounds = canvasRef.current?.getBoundingClientRect()
    const center = bounds && reactFlow.viewportInitialized
      ? reactFlow.screenToFlowPosition({ x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 })
      : { x: 540, y: 380 }
    const frameId = nanoid(8)
    const startId = nanoid(8)
    const stepId = nanoid(8)
    const frame: Node<StoredNodeData> = {
      id: frameId,
      type: 'groupFrame',
      position: { x: center.x - width / 2, y: center.y - height / 2 },
      selected: true,
      connectable: false,
      zIndex: groupFrameZIndex,
      style: { width, height },
      data: {
        ...createGroupData('流程架构图'),
        diagram: true,
        fill: '#d9e4ef',
        expandedWidth: width,
        expandedHeight: height,
      },
    }
    const child = (id: string, title: string, kind: DiagramNodeKind, x: number): Node<StoredNodeData> => ({
      id,
      type: 'diagramNode',
      position: { x, y: 170 },
      parentNode: frameId,
      extent: 'parent',
      expandParent: true,
      zIndex: groupedChildZIndex,
      data: { title, kind },
    })

    pushHistory()
    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()
    setNodes((currentNodes) => attachNodeHandlers([
      ...toStoredNodes(currentNodes).map((node) => ({ ...node, selected: false })),
      frame,
      child(startId, '开始', 'terminal', 85),
      child(stepId, '处理步骤', 'process', 390),
    ], editorHandlers))
    setEdges((currentEdges) => [...currentEdges, {
      id: `${startId}-${stepId}`,
      source: startId,
      sourceHandle: 'right-source',
      target: stepId,
      targetHandle: 'left-target',
      type: 'smoothstep',
      markerEnd: { type: MarkerType.ArrowClosed },
      style: flowDefaultEdgeOptions.style,
    }])
    setSelectedNodeIds([frameId])
    setSelectedEdgeIds([])
    window.requestAnimationFrame(() => {
      void reactFlow.fitBounds({
        x: center.x - width / 2,
        y: center.y - height / 2,
        width,
        height,
      }, { padding: 0.12, duration: 250 })
    })
  }

  useEffect(() => { setAudioProductionNodeId(null) }, [projectId, activeFlowId, documentSourceEpoch])
  const rawAudioProductionSource = audioProductionNodeId ? nodes.find(node => node.id === audioProductionNodeId && node.type === 'audioProduction') : null
  const audioProductionSource = rawAudioProductionSource ? { ...rawAudioProductionSource, data: {
    ...normalizeAudioProduction(rawAudioProductionSource.data as AudioProductionData),
    candidates: normalizeAudioProduction(rawAudioProductionSource.data as AudioProductionData).candidates.map(candidate => candidate.publishedNodeId && !nodes.some(node => node.id === candidate.publishedNodeId)
      ? { ...candidate, publishedNodeId: undefined } : candidate),
  } } : null
  const handleAudioProductionChange = useCallback((nodeId: string, patch: Partial<AudioProductionData>) => {
    if (isReadonly) return
    const publish = () => {
    markDocumentDirty()
    setNodes(current => current.map(node => node.id === nodeId && node.type === 'audioProduction'
      ? { ...node, data: { ...node.data, ...normalizeAudioProduction({ ...node.data as AudioProductionData, ...patch }) } } : node))
    }
    if (patch.candidates) withCollaborationAI(publish, 'ai-audio-candidates')
    else publish()
  }, [isReadonly, markDocumentDirty, setNodes, withCollaborationAI])
  const audioProduction = useAudioProductionController({ projectId, boardId: activeFlowId, sourceEpoch: documentSourceEpoch ?? 0, isReadonly, nodes, onChange: handleAudioProductionChange })
  function handleAddAudioProduction() {
    if (isReadonly || !hasActiveBoard) return
    const bounds = canvasRef.current?.getBoundingClientRect()
    const position = bounds ? reactFlow.screenToFlowPosition({ x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }) : { x: 240, y: 180 }
    const id = nanoid(8)
    const source: Node<StoredNodeData> = { id, type: 'audioProduction', position, dragHandle: '.audio-production-node__drag', style: { width: 300, height: 188 }, selected: true, data: normalizeAudioProduction(null) }
    pushHistory(); markDocumentDirty()
    setNodes(current => attachNodeHandlers([...toStoredNodes(current).map(node => ({ ...node, selected: false })), source], editorHandlers))
    setSelectedNodeIds([id]); setSelectedEdgeIds([])
  }
  function handlePublishAudioCandidate(candidateId: string) {
    if (isReadonly || !audioProductionSource) return
    const position = getAbsoluteNodePosition(audioProductionSource, new Map(nodes.map(node => [node.id, node])))
    const output = buildAudioCandidateOutput(audioProductionSource as Node<AudioProductionData>, candidateId, position)
    if (!output || nodes.some(node => node.id === output.node.id)) return
    pushHistory(); markDocumentDirty()
    setNodes(current => {
      if (current.some(node => node.id === output.node.id)) return current
      const source = current.find(node => node.id === audioProductionSource.id && node.type === 'audioProduction')
      if (!source) return current
      return attachNodeHandlers([...toStoredNodes(current).map(node => node.id === source.id ? { ...node, selected: false, data: output.sourceData } : { ...node, selected: false }), output.node], editorHandlers)
    })
    setEdges(current => current.some(edge => edge.id === output.edge.id) ? current : [...current, { ...output.edge, ...flowDefaultEdgeOptions }])
    setSelectedNodeIds([output.node.id]); setSelectedEdgeIds([])
  }

  const generationSession = `${projectId}:${activeFlowId}:${documentSourceEpoch ?? 0}:${currentSaveSessionId()}`
  generationSessionRef.current = generationSession
  useEffect(() => () => { generationSessionRef.current = 'closed' }, [])

  function handleGenerationChange(nodeId: string, patch: Partial<VideoGenerationData>) {
    if (isReadonly || generationSessionRef.current !== generationSession) return
    markDocumentDirty()
    setNodes((current) => current.map((node) => node.id === nodeId && node.type === 'videoGeneration' ? { ...node, data: normalizeVideoGeneration({ ...node.data as VideoGenerationData, ...patch }) } : node))
  }

  async function handleGenerationResult(nodeId: string, jobId: string, blob: Blob) {
    const importKey = `${generationSession}:${jobId}`
    if (generationResultImportsRef.current.has(importKey)) return
    generationResultImportsRef.current.add(importKey)
    try {
      const operation = captureEditorOperation()
      const assertJobCurrent = () => {
        operation.assertCurrent()
        const source = nodeByIdRef.current.get(nodeId)
        if (generationSessionRef.current !== generationSession || source?.type !== 'videoGeneration'
          || !(source.data as VideoGenerationData).jobs.some(job => job.jobId === jobId)) {
          throw new Error('白板或视频任务已变化，请在原任务重新取回结果。')
        }
      }
      assertJobCurrent()
      const resultNodeId = `jimeng-result-${jobId}`
      if (nodeByIdRef.current.has(resultNodeId)) return
      const asset = await createVideoAssetFromFile(blob, { mimeType: blob.type || 'video/mp4', assetId: `video-jimeng-${jobId}` })
      assertJobCurrent()
      if (nodeByIdRef.current.has(resultNodeId)) return
      withCollaborationAI(() => {
      stageUnpersistedProjectAssets({ videoAssetIds: [asset.id] })
      updateVideoAssetMap((current) => ({ ...current, [asset.id]: asset }))
      pushHistory()
      markDocumentDirty()
      setNodes((current) => {
        const source = current.find((n) => n.id === nodeId && n.type === 'videoGeneration')
        if (!source) return current
        const updated = current.map((n) => n.id === nodeId ? { ...n, data: { ...n.data, jobs: (n.data as VideoGenerationData).jobs.map((j) => j.jobId === jobId ? { ...j, resultNodeId, state: 'succeeded' as const } : j) } } : n)
        if (current.some((n) => n.id === resultNodeId)) return updated
        const position = getAbsoluteNodePosition(source, new Map(current.map((n) => [n.id, n])))
        const size = fitVideoNodeSize(asset.naturalWidth, asset.naturalHeight)
        return attachNodeHandlers([...toStoredNodes(updated), { id: resultNodeId, type: 'videoNode', position: { x: position.x + 420, y: position.y }, style: { width: size.width, height: size.height }, data: { ...createStoredVideoNodeData(asset.id, asset.posterSrc, asset.naturalWidth, asset.naturalHeight, asset.duration), title: `${(source.data as VideoGenerationData).title} · 结果` } }], editorHandlers)
      })
      setEdges((current) => current.some((e) => e.id === resultNodeId) ? current : [...current, { id: resultNodeId, source: nodeId, target: resultNodeId, sourceHandle: 'right-source', targetHandle: 'left-target', ...flowDefaultEdgeOptions }])
      }, 'ai-video-result')
    } finally { generationResultImportsRef.current.delete(importKey) }
  }

  function handleAddVideoGeneration() {
    if (isReadonly) return
    pushHistory()
    markDocumentDirty()
    const bounds = canvasRef.current?.getBoundingClientRect()
    const position = bounds ? reactFlow.screenToFlowPosition({ x: bounds.left + bounds.width / 2 - 180, y: bounds.top + 8 }) : { x: 200, y: 80 }
    const id = nanoid(8)
    setNodes((current) => [...current.map((n) => ({ ...n, selected: false })), { id, type: 'videoGeneration', position, selected: true, style: { width: 360, height: 200 }, data: normalizeVideoGeneration(null) }])
    setSelectedNodeIds([id]); setSelectedEdgeIds([])
  }

  function handleAddCodexNode() {
    if (isReadonly) {
      return
    }

    pushHistory()
    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()

    const bounds = canvasRef.current?.getBoundingClientRect()
    const fallbackPosition = {
      x: 240 + nodes.length * 26,
      y: 0 + nodes.length * 22,
    }
    const centeredPosition =
      bounds && reactFlow.viewportInitialized
        ? reactFlow.screenToFlowPosition({
            x: bounds.left + bounds.width / 2 - 140,
            y: bounds.top + bounds.height / 2 - 420,
          })
        : fallbackPosition
    const nodeId = nanoid(8)

    setNodes((currentNodes) =>
      attachNodeHandlers(
        [
          ...toStoredNodes(currentNodes).map((node) => ({
            ...node,
            selected: false,
          })),
          {
            id: nodeId,
            type: 'codexNode',
            position: centeredPosition,
            selected: true,
            data: {
              ...DEFAULT_CODEX_NODE_DATA,
            },
          },
        ],
        editorHandlers,
      ),
    )
    setSelectedNodeIds([nodeId])
    setSelectedEdgeIds([])
  }

  const insertBoardReferenceNode = useCallback((summary: StoredFlowSummary, position: XYPosition) => {
    if (isReadonly || summary.id === activeFlowId) {
      return
    }

    pushHistory()
    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()

    const nodeId = nanoid(8)

    setNodes((currentNodes) =>
      attachNodeHandlers(
        [
          ...toStoredNodes(currentNodes).map((node) => ({
            ...node,
            selected: false,
          })),
          {
            id: nodeId,
            type: 'boardReference',
            position,
            selected: true,
            data: createStoredBoardNodeData(summary.id, summary.title, summary.canvasColor),
            style: {
              width: 264,
              height: 186,
            },
          },
        ],
        editorHandlers,
      ),
    )

    setSelectedNodeIds([nodeId])
    setSelectedEdgeIds([])
  }, [isReadonly, activeFlowId, pushHistory, markDocumentDirty, setNodes, attachNodeHandlers, toStoredNodes, editorHandlers])

  const insertImageNodes = useCallback((images: ClipboardImagePayload[], basePosition?: XYPosition) => {
    if (isReadonly || images.length === 0) {
      return
    }

    pushHistory()
    edgeToolbarClickAnchorRef.current = null
    stageUnpersistedProjectAssets({
      imageAssetIds: images.flatMap((image) => image.assetId ? [image.assetId] : []),
    })
    markDocumentDirty()

    const bounds = canvasRef.current?.getBoundingClientRect()
    const viewportCenter =
      basePosition ?? (bounds && reactFlow.viewportInitialized
        ? reactFlow.screenToFlowPosition({
            x: bounds.left + bounds.width / 2,
            y: bounds.top + bounds.height / 2,
          })
        : { x: 240, y: 180 })

    const createdNodeIds: string[] = []

    setNodes((currentNodes) =>
      attachNodeHandlers(
        [
          ...toStoredNodes(currentNodes).map((node) => ({
            ...node,
            selected: false,
          })),
          ...images.map((image, index) => {
            const nodeId = nanoid(8)
            const size = fitImageNodeSize(image.naturalWidth, image.naturalHeight)
            createdNodeIds.push(nodeId)

            return {
              id: nodeId,
              type: 'imageNode',
              position: {
                x: viewportCenter.x + index * 36,
                y: viewportCenter.y + index * 30,
              },
              style: {
                width: size.width,
                height: size.height,
              },
              selected: true,
              data: image.assetId
                ? createStoredImageNodeData(image.assetId, image.naturalWidth, image.naturalHeight)
                : {
                    title: '',
                    imageSrc: image.imageSrc,
                    naturalWidth: image.naturalWidth,
                    naturalHeight: image.naturalHeight,
                    overlayStrokes: [],
                  },
            }
          }),
        ],
        editorHandlers,
      ),
    )

    setSelectedNodeIds(createdNodeIds)
    setSelectedEdgeIds([])
  }, [isReadonly, pushHistory, stageUnpersistedProjectAssets, markDocumentDirty, reactFlow, setNodes, attachNodeHandlers, toStoredNodes, editorHandlers])

  const insertVideoNodes = useCallback((videos: ClipboardVideoPayload[], basePosition?: XYPosition) => {
    if (isReadonly || videos.length === 0) {
      return
    }

    pushHistory()
    edgeToolbarClickAnchorRef.current = null
    stageUnpersistedProjectAssets({
      videoAssetIds: videos.map((video) => video.assetId),
    })
    markDocumentDirty()

    const bounds = canvasRef.current?.getBoundingClientRect()
    const viewportCenter =
      basePosition ??
      (bounds && reactFlow.viewportInitialized
        ? reactFlow.screenToFlowPosition({
            x: bounds.left + bounds.width / 2,
            y: bounds.top + bounds.height / 2,
          })
        : { x: 320, y: 220 })

    const createdNodeIds: string[] = []

    setNodes((currentNodes) =>
      attachNodeHandlers(
        [
          ...toStoredNodes(currentNodes).map((node) => ({
            ...node,
            selected: false,
          })),
          ...videos.map((video, index) => {
            const nodeId = nanoid(8)
            const size = fitVideoNodeSize(video.naturalWidth, video.naturalHeight)
            createdNodeIds.push(nodeId)

            return {
              id: nodeId,
              type: 'videoNode',
              position: {
                x: viewportCenter.x + index * 40,
                y: viewportCenter.y + index * 34,
              },
              style: {
                width: size.width,
                height: size.height,
              },
              selected: true,
              data: createStoredVideoNodeData(
                video.assetId,
                video.posterSrc,
                video.naturalWidth,
                video.naturalHeight,
                video.duration,
              ),
            }
          }),
        ],
        editorHandlers,
      ),
    )

    setSelectedNodeIds(createdNodeIds)
    setSelectedEdgeIds([])
  }, [isReadonly, pushHistory, stageUnpersistedProjectAssets, markDocumentDirty, reactFlow, setNodes, attachNodeHandlers, toStoredNodes, editorHandlers])

  const importImageFiles = useCallback(async (files: File[], basePosition?: XYPosition) => {
    if (isReadonly) {
      return
    }
    const operation = captureEditorOperation()

    const candidateFiles = pickImportableImageFiles(files)

    if (candidateFiles.length === 0) {
      setLocalFileMessage('没有检测到可导入的图片文件')
      return
    }

    const batchSignature = candidateFiles
      .map((file) => `${file.name}:${file.size}:${file.lastModified}`)
      .sort()
      .join('|')
    const now = Date.now()

    if (
      recentImageImportRef.current &&
      recentImageImportRef.current.signature === batchSignature &&
      now - recentImageImportRef.current.timestamp < 1200
    ) {
      return
    }

    recentImageImportRef.current = {
      signature: batchSignature,
      timestamp: now,
    }

    const settledResults = await Promise.allSettled(
      candidateFiles.map((file, index) => createDroppedImageAsset(file, index)),
    )

    const successfulImages = settledResults
      .filter((result): result is PromiseFulfilledResult<ClipboardImagePayload> => result.status === 'fulfilled')
      .map((result) => result.value)

    if (!operation.isCurrent()) return

    if (successfulImages.length > 0) {
      insertImageNodes(successfulImages, basePosition)
      setLocalFileMessage(`已导入 ${successfulImages.length} 个图片节点`)
      return
    }

    const firstFailure = settledResults.find((result) => result.status === 'rejected')
    setLocalFileMessage(
      firstFailure && firstFailure.status === 'rejected' && firstFailure.reason instanceof Error
        ? firstFailure.reason.message
        : '图片导入失败',
    )
  }, [insertImageNodes, isReadonly, captureEditorOperation])

  const importImageUrls = useCallback(async (urls: string[], basePosition?: XYPosition) => {
    if (isReadonly) {
      return
    }
    const operation = captureEditorOperation()

    const candidateUrls = Array.from(new Set(urls.filter((url) => url.trim().length > 0)))

    if (candidateUrls.length === 0) {
      setLocalFileMessage('没有检测到可导入的网页图片')
      return
    }

    const batchSignature = candidateUrls.slice().sort().join('|')
    const now = Date.now()

    if (
      recentImageImportRef.current &&
      recentImageImportRef.current.signature === batchSignature &&
      now - recentImageImportRef.current.timestamp < 1200
    ) {
      return
    }

    recentImageImportRef.current = {
      signature: batchSignature,
      timestamp: now,
    }

    const settledResults = await Promise.allSettled(
      candidateUrls.map((url, index) => createDraggedImageAssetFromUrl(url, index)),
    )

    const successfulImages = settledResults
      .filter((result): result is PromiseFulfilledResult<ClipboardImagePayload> => result.status === 'fulfilled')
      .map((result) => result.value)

    if (!operation.isCurrent()) return

    if (successfulImages.length > 0) {
      insertImageNodes(successfulImages, basePosition)
      setLocalFileMessage(`已导入 ${successfulImages.length} 个网页图片节点`)
      return
    }

    const firstFailure = settledResults.find((result) => result.status === 'rejected')
    setLocalFileMessage(
      firstFailure && firstFailure.status === 'rejected' && firstFailure.reason instanceof Error
        ? firstFailure.reason.message
        : '网页图片导入失败',
    )
  }, [insertImageNodes, isReadonly, captureEditorOperation])

  const importVideoFiles = useCallback(async (files: File[], basePosition?: XYPosition) => {
    if (isReadonly) {
      return
    }
    const operation = captureEditorOperation()

    const candidateFiles = pickImportableVideoFiles(files)

    if (candidateFiles.length === 0) {
      setLocalFileMessage('没有检测到可导入的视频文件')
      return
    }

    const batchSignature = candidateFiles
      .map((file) => `${file.name}:${file.size}:${file.lastModified}`)
      .sort()
      .join('|')
    const now = Date.now()

    if (
      recentVideoImportRef.current &&
      recentVideoImportRef.current.signature === batchSignature &&
      now - recentVideoImportRef.current.timestamp < 1200
    ) {
      return
    }

    recentVideoImportRef.current = {
      signature: batchSignature,
      timestamp: now,
    }

    const settledResults = await Promise.allSettled(
      candidateFiles.map((file, index) => createDroppedVideoAsset(file, index)),
    )

    const successfulVideos = settledResults
      .filter((result): result is PromiseFulfilledResult<ClipboardVideoPayload> => result.status === 'fulfilled')
      .map((result) => result.value)

    if (!operation.isCurrent()) return

    if (successfulVideos.length > 0) {
      insertVideoNodes(successfulVideos, basePosition)
      setLocalFileMessage(`已导入 ${successfulVideos.length} 个视频节点`)
      return
    }

    const firstFailure = settledResults.find((result) => result.status === 'rejected')
    setLocalFileMessage(
      firstFailure && firstFailure.status === 'rejected' && firstFailure.reason instanceof Error
        ? firstFailure.reason.message
        : '视频导入失败',
    )
  }, [insertVideoNodes, isReadonly, captureEditorOperation])

  const handleCanvasDragOver = useCallback((event: ReactDragEvent<HTMLDivElement>) => {
    if (isReadonly) {
      return
    }

    const hasBoardPayload = event.dataTransfer.types.includes(boardDragMimeType)
    const hasVideoPayload = getVideoDragPayload(event.dataTransfer.items, event.dataTransfer.files).length > 0
    const hasImagePayload =
      getImageDragPayload(event.dataTransfer.items, event.dataTransfer.files).length > 0 ||
      event.dataTransfer.types.includes('text/uri-list') ||
      event.dataTransfer.types.includes('text/html') ||
      event.dataTransfer.types.includes('text/plain')

    if (!hasBoardPayload && !hasVideoPayload && !hasImagePayload) {
      return
    }

    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }, [isReadonly])

  const handleCanvasDrop = useCallback((event: ReactDragEvent<HTMLDivElement>) => {
    if (isReadonly) {
      return
    }

    const droppedVideoFiles = getVideoDragPayload(event.dataTransfer.items, event.dataTransfer.files)
    const droppedImageFiles = getImageDragPayload(event.dataTransfer.items, event.dataTransfer.files)
    const draggedImageUrls = droppedImageFiles.length === 0 ? getDraggedImageUrls(event.dataTransfer) : []
    const droppedBoardId = event.dataTransfer.getData(boardDragMimeType)

    if (!droppedBoardId && droppedVideoFiles.length === 0 && droppedImageFiles.length === 0 && draggedImageUrls.length === 0) {
      return
    }

    event.preventDefault()
    event.stopPropagation()

    const dropPosition = reactFlow.screenToFlowPosition({
      x: event.clientX,
      y: event.clientY,
    })

    if (droppedVideoFiles.length > 0) {
      const dropSignature = droppedVideoFiles
        .map((file) => `${file.name}:${file.size}:${file.lastModified}`)
        .sort()
        .join('|')
      const now = Date.now()

      if (
        recentCanvasDropRef.current &&
        recentCanvasDropRef.current.signature === dropSignature &&
        now - recentCanvasDropRef.current.timestamp < 1200
      ) {
        return
      }

      recentCanvasDropRef.current = {
        signature: dropSignature,
        timestamp: now,
      }

      void importVideoFiles(droppedVideoFiles, dropPosition)
    } else if (droppedImageFiles.length > 0) {
      const dropSignature = droppedImageFiles
        .map((file) => `${file.name}:${file.size}:${file.lastModified}`)
        .sort()
        .join('|')
      const now = Date.now()

      if (
        recentCanvasDropRef.current &&
        recentCanvasDropRef.current.signature === dropSignature &&
        now - recentCanvasDropRef.current.timestamp < 1200
      ) {
        return
      }

      recentCanvasDropRef.current = {
        signature: dropSignature,
        timestamp: now,
      }

      void importImageFiles(droppedImageFiles, dropPosition)
    } else if (draggedImageUrls.length > 0) {
      const dropSignature = draggedImageUrls.slice().sort().join('|')
      const now = Date.now()

      if (
        recentCanvasDropRef.current &&
        recentCanvasDropRef.current.signature === dropSignature &&
        now - recentCanvasDropRef.current.timestamp < 1200
      ) {
        return
      }

      recentCanvasDropRef.current = {
        signature: dropSignature,
        timestamp: now,
      }

      void importImageUrls(draggedImageUrls, dropPosition)
    }

    if (!droppedBoardId) {
      return
    }

    const summary = boardSummaryMap[droppedBoardId]

    if (!summary || summary.id === activeFlowId) {
      return
    }

    insertBoardReferenceNode(summary, dropPosition)
  }, [activeFlowId, boardSummaryMap, importImageFiles, importImageUrls, importVideoFiles, insertBoardReferenceNode, isReadonly, reactFlow])

  const handleWindowFileDragOver = useEffectEvent((event: DragEvent) => {
    if (isReadonly) {
      return
    }

    const dataTransfer = event.dataTransfer
    const canvasBounds = canvasRef.current?.getBoundingClientRect()

    if (!dataTransfer || !canvasBounds || !Array.from(dataTransfer.types).includes('Files')) {
      return
    }

    const isInsideCanvas =
      event.clientX >= canvasBounds.left &&
      event.clientX <= canvasBounds.right &&
      event.clientY >= canvasBounds.top &&
      event.clientY <= canvasBounds.bottom

    if (!isInsideCanvas) {
      return
    }

    event.preventDefault()
    dataTransfer.dropEffect = 'copy'
  })

  const handleWindowFileDrop = useEffectEvent((event: DragEvent) => {
    if (isReadonly) {
      return
    }

    const dataTransfer = event.dataTransfer
    const canvasBounds = canvasRef.current?.getBoundingClientRect()

    if (!dataTransfer || !canvasBounds || !Array.from(dataTransfer.types).includes('Files')) {
      return
    }

    const isInsideCanvas =
      event.clientX >= canvasBounds.left &&
      event.clientX <= canvasBounds.right &&
      event.clientY >= canvasBounds.top &&
      event.clientY <= canvasBounds.bottom

    if (!isInsideCanvas) {
      return
    }

    event.preventDefault()
  })

  useEffect(() => {
    const handleDragOver = (event: DragEvent) => {
      handleWindowFileDragOver(event)
    }
    const handleDrop = (event: DragEvent) => {
      handleWindowFileDrop(event)
    }

    window.addEventListener('dragover', handleDragOver, true)
    window.addEventListener('drop', handleDrop, true)

    return () => {
      window.removeEventListener('dragover', handleDragOver, true)
      window.removeEventListener('drop', handleDrop, true)
    }
  }, [])

  function handleGroupSelection() {
    if (isReadonly || selectedNodeIds.length < 2) {
      return
    }

    const selectedSet = new Set(selectedNodeIds)
    const selectedNodes = nodes.filter((node) => selectedSet.has(node.id) && isEditableNode(node))

    if (selectedNodes.length < 2) {
      return
    }

    const parentNodeId = selectedNodes[0]?.parentNode ?? undefined

    if (!selectedNodes.every((node) => node.parentNode === parentNodeId)) {
      return
    }

    const selectedIdSet = new Set(selectedNodes.map((node) => node.id))

    if (selectedNodes.some((node) => node.parentNode && selectedIdSet.has(node.parentNode))) {
      return
    }

    pushHistory()
    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()

    const nodeMap = new Map(nodes.map((node) => [node.id, node]))
    const parentNode = parentNodeId ? nodeMap.get(parentNodeId) : null
    const parentAbsolutePosition = parentNode ? getAbsoluteNodePosition(parentNode, nodeMap) : { x: 0, y: 0 }
    const absoluteSelectedNodes = selectedNodes.map((node) => ({
      node,
      absolutePosition: getAbsoluteNodePosition(node, nodeMap),
      size: getNodeSize(node),
    }))
    const absoluteBounds = absoluteSelectedNodes.reduce(
      (bounds, entry) => ({
        minX: Math.min(bounds.minX, entry.absolutePosition.x),
        minY: Math.min(bounds.minY, entry.absolutePosition.y),
        maxX: Math.max(bounds.maxX, entry.absolutePosition.x + entry.size.width),
        maxY: Math.max(bounds.maxY, entry.absolutePosition.y + entry.size.height),
      }),
      {
        minX: Number.POSITIVE_INFINITY,
        minY: Number.POSITIVE_INFINITY,
        maxX: Number.NEGATIVE_INFINITY,
        maxY: Number.NEGATIVE_INFINITY,
      },
    )
    const groupAbsolutePosition = {
      x: absoluteBounds.minX - groupPaddingX,
      y: absoluteBounds.minY - groupPaddingTop,
    }
    const groupWidth = Math.max(220, absoluteBounds.maxX - absoluteBounds.minX + groupPaddingX * 2)
    const groupHeight = Math.max(180, absoluteBounds.maxY - absoluteBounds.minY + groupPaddingTop + groupPaddingBottom)
    const nextGroupId = nanoid(8)
    const nextGroupNode: Node<StoredNodeData> = {
      id: nextGroupId,
      type: 'groupFrame',
      position: {
        x: groupAbsolutePosition.x - parentAbsolutePosition.x,
        y: groupAbsolutePosition.y - parentAbsolutePosition.y,
      },
      parentNode: parentNodeId,
      data: createGroupData(),
      selected: true,
      draggable: true,
      selectable: true,
      connectable: false,
      zIndex: groupFrameZIndex,
      style: {
        width: groupWidth,
        height: groupHeight,
      },
    }

    const nextNodes = toStoredNodes(nodes).map((node) => {
      if (!selectedSet.has(node.id)) {
        return {
          ...node,
          selected: false,
        }
      }

      const absolutePosition = getAbsoluteNodePosition(node, nodeMap)

      return {
        ...node,
        parentNode: nextGroupId,
        extent: 'parent' as const,
        expandParent: true,
        zIndex: groupedChildZIndex,
        selected: false,
        position: {
          x: absolutePosition.x - groupAbsolutePosition.x,
          y: absolutePosition.y - groupAbsolutePosition.y,
        },
      }
    })

    setNodes(
      attachNodeHandlers(
        [...nextNodes, nextGroupNode],
        editorHandlers,
      ),
    )
    setSelectedNodeIds([nextGroupId])
    setSelectedEdgeIds([])
  }

  function handleUngroupSelection() {
    if (isReadonly || selectedNodeIds.length === 0) {
      return
    }

    const selectedSet = new Set(selectedNodeIds)
    const selectedChildNodes = nodes.filter((node) => {
      if (!selectedSet.has(node.id) || !isEditableNode(node) || !node.parentNode) {
        return false
      }

      return nodes.some((candidate) => candidate.id === node.parentNode && isGroupNode(candidate))
    })

    if (selectedChildNodes.length > 0) {
      pushHistory()
      edgeToolbarClickAnchorRef.current = null
      markDocumentDirty()

      const nodeMap = new Map(nodes.map((node) => [node.id, node]))
      const releasedNodeIds: string[] = []
      const nextNodes = toStoredNodes(nodes).map((node) => {
        if (!selectedSet.has(node.id) || !node.parentNode || !isEditableNode(node)) {
          return {
            ...node,
            selected: false,
          }
        }

        const parentGroupExists = nodes.some((candidate) => candidate.id === node.parentNode && isGroupNode(candidate))

        if (!parentGroupExists) {
          return {
            ...node,
            selected: false,
          }
        }

        const absolutePosition = getAbsoluteNodePosition(node, nodeMap)
        releasedNodeIds.push(node.id)

        return {
          ...node,
          parentNode: undefined,
          extent: undefined,
          expandParent: undefined,
          zIndex: undefined,
          selected: true,
          position: absolutePosition,
        }
      })

      const parentGroupIds = new Set(selectedChildNodes.map((node) => node.parentNode).filter((value): value is string => !!value))
      setNodes(attachNodeHandlers(fitGroupsAroundChildren(nextNodes, parentGroupIds), editorHandlers))
      setSelectedNodeIds(releasedNodeIds)
      setSelectedEdgeIds([])
      return
    }

    const groupIds = new Set(
      nodes
        .filter((node) => selectedSet.has(node.id) && isGroupNode(node))
        .map((node) => node.id),
    )

    if (groupIds.size === 0) {
      const parentGroupIds = new Set(
        nodes
          .filter((node) => selectedSet.has(node.id) && node.parentNode)
          .map((node) => node.parentNode)
          .filter((value): value is string => !!value && nodes.some((node) => node.id === value && isGroupNode(node))),
      )

      parentGroupIds.forEach((groupId) => groupIds.add(groupId))
    }

    if (groupIds.size === 0) {
      return
    }

    pushHistory()
    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()

    const nodeMap = new Map(nodes.map((node) => [node.id, node]))
    const groupIdSet = new Set(groupIds)
    const releasedNodeIds: string[] = []
    const nextNodes = toStoredNodes(nodes)
      .filter((node) => !groupIdSet.has(node.id))
      .map((node) => {
        if (!node.parentNode || !groupIdSet.has(node.parentNode)) {
          return {
            ...node,
            selected: false,
          }
        }

        const absolutePosition = getAbsoluteNodePosition(node, nodeMap)
        releasedNodeIds.push(node.id)

        return {
          ...node,
          parentNode: undefined,
          extent: undefined,
          expandParent: undefined,
          zIndex: undefined,
          selected: true,
          position: absolutePosition,
        }
      })

    setNodes(attachNodeHandlers(fitGroupsAroundChildren(
      nextNodes,
      getParentGroupIds(nodes, groupIdSet),
    ), editorHandlers))
    setSelectedNodeIds(releasedNodeIds)
    setSelectedEdgeIds([])
  }

  function handleDuplicateSelection() {
    if (isReadonly || selectedNodeIds.length === 0) {
      return
    }

    pushHistory()
    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()

    const selectedSet = new Set(selectedNodeIds)
    const duplicatedIds: string[] = []

    setNodes((currentNodes) =>
      attachNodeHandlers(
        [
          ...toStoredNodes(currentNodes).map((node) => ({
            ...node,
            selected: false,
          })),
          ...toStoredNodes(currentNodes)
            .filter((node) => selectedSet.has(node.id) && isEditableNode(node) && !node.parentNode)
            .map((node) => {
              const nextId = nanoid(8)
              duplicatedIds.push(nextId)
              return {
                ...node,
                id: nextId,
                position: {
                  x: node.position.x + 48,
                  y: node.position.y + 48,
                },
                selected: true,
              }
            }),
        ],
        editorHandlers,
      ),
    )

    setSelectedNodeIds(duplicatedIds)
    setSelectedEdgeIds([])
  }

  function buildSelectionClipboardPayload(): FlowClipboardPayload | null {
    if (selectedNodeIds.length === 0) {
      return null
    }

    const selectedNodeSet = collectDescendantNodeIds(selectedNodeIds, nodes)

    if (selectedNodeSet.size === 0) {
      return null
    }

    const nodeMap = new Map(nodes.map((node) => [node.id, node] as const))
    const storedNodes = toStoredNodes(nodes)
    const selectedStoredNodes = storedNodes.filter((node) => selectedNodeSet.has(node.id))

    if (selectedStoredNodes.length === 0) {
      return null
    }

    const selectedNodeEntries = selectedStoredNodes.map((node) => {
      const runtimeNode = nodeMap.get(node.id)
      const absolutePosition = runtimeNode
        ? getAbsoluteNodePosition(runtimeNode, nodeMap)
        : node.position
      const size = getNodeSize(runtimeNode ?? node)

      return {
        node,
        absolutePosition,
        size,
      }
    })
    const bounds = selectedNodeEntries.reduce(
      (currentBounds, entry) => ({
        minX: Math.min(currentBounds.minX, entry.absolutePosition.x),
        minY: Math.min(currentBounds.minY, entry.absolutePosition.y),
        maxX: Math.max(currentBounds.maxX, entry.absolutePosition.x + entry.size.width),
        maxY: Math.max(currentBounds.maxY, entry.absolutePosition.y + entry.size.height),
      }),
      {
        minX: Number.POSITIVE_INFINITY,
        minY: Number.POSITIVE_INFINITY,
        maxX: Number.NEGATIVE_INFINITY,
        maxY: Number.NEGATIVE_INFINITY,
      },
    )

    if (
      !Number.isFinite(bounds.minX) ||
      !Number.isFinite(bounds.minY) ||
      !Number.isFinite(bounds.maxX) ||
      !Number.isFinite(bounds.maxY)
    ) {
      return null
    }

    const normalizedNodes = selectedNodeEntries.map(({ node, absolutePosition }) => {
      const nextNode = cloneClipboardNode(node)
      const parentCopied = !!nextNode.parentNode && selectedNodeSet.has(nextNode.parentNode)

      return {
        ...nextNode,
        selected: false,
        dragging: false,
        positionAbsolute: undefined,
        parentNode: parentCopied ? nextNode.parentNode : undefined,
        extent: parentCopied ? nextNode.extent : undefined,
        expandParent: parentCopied ? nextNode.expandParent : undefined,
        position: parentCopied
          ? nextNode.position
          : {
              x: absolutePosition.x - bounds.minX,
              y: absolutePosition.y - bounds.minY,
            },
      }
    })
    const internalEdges = edges
      .filter((edge) => selectedNodeSet.has(edge.source) && selectedNodeSet.has(edge.target))
      .map((edge) => ({
        ...structuredClone(edge),
        selected: false,
      }))

    return {
      format: 'flow-whiteboard-selection-v1',
      sourceFlowId: activeFlowId,
      copiedAt: new Date().toISOString(),
      bounds: {
        x: bounds.minX,
        y: bounds.minY,
        width: bounds.maxX - bounds.minX,
        height: bounds.maxY - bounds.minY,
      },
      nodes: normalizedNodes,
      edges: internalEdges,
    }
  }

  function writeSelectionClipboardPayload(event?: ClipboardEvent, preparedPayload?: FlowClipboardPayload) {
    const payload = preparedPayload ?? buildSelectionClipboardPayload()

    if (!payload) {
      return false
    }

    const serializedPayload = serializeFlowClipboardPayload(payload)

    try {
      window.localStorage.setItem(flowClipboardStorageKey, serializedPayload)
      localClipboardPayloadRef.current = serializedPayload
    } catch {
      localClipboardPayloadRef.current = serializedPayload
      // Best-effort fallback only.
    }

    event?.clipboardData?.setData(flowClipboardMimeType, serializedPayload)
    event?.clipboardData?.setData('text/plain', `${flowClipboardTextPrefix}${serializedPayload}`)
    event?.preventDefault()
    clipboardPasteCountRef.current = 0
    return true
  }

  async function writeSelectedImageToSystemClipboard() {
    if (selectedNodeIds.length !== 1 || typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      return false
    }

    const selectedNode = nodes.find((node) => node.id === selectedNodeIds[0])

    if (!selectedNode || !isImageNode(selectedNode)) {
      return false
    }

    const imageData = selectedNode.data as StoredImageNodeData | ImageNodeData
    const origin = captureMediaReadOperation()
    let ensured: StoredImageAssetRecord[] = []
    try {
      ensured = imageData.assetId ? await ensureImageAssets([imageData.assetId]) : []
      origin.assertCurrent()
    } catch { return false }
    const imageSrc = imageData.assetId
      ? ensured[0]?.variants.full ?? imageAssetMapRef.current[imageData.assetId]?.variants.full ?? imageData.imageSrc
      : imageData.imageSrc

    if (!imageSrc) {
      return false
    }

    try {
      const pngBlob = await imageSourceToPngBlob(imageSrc)
      await navigator.clipboard.write([
        new ClipboardItem({
          [pngBlob.type || 'image/png']: pngBlob,
        }),
      ])
      return true
    } catch {
      return false
    }
  }

  async function writeSelectionClipboardPayloadFromShortcut() {
    const payload = buildSelectionClipboardPayload()
    if (!payload) return false
    const origin = captureMediaReadOperation()
    const sequence = ++clipboardPrepareSequenceRef.current
    try {
      await prepareClipboardMedia(payload.nodes, { ensureImageAssets, ensureVideoAssets, assertCurrent: origin.assertCurrent })
      if (sequence !== clipboardPrepareSequenceRef.current) return false
      origin.assertCurrent()
    } catch (error) {
      if (origin.isCurrent()) setLocalFileMessage(`复制未完成：${error instanceof Error ? error.message : '素材读取失败'}`)
      return false
    }
    const payloadWritten = writeSelectionClipboardPayload(undefined, payload)

    if (!payloadWritten) {
      return false
    }

    const selectedNode = selectedNodeIds.length === 1
      ? nodes.find((node) => node.id === selectedNodeIds[0])
      : null
    const isCopyingSingleImageNode = isImageNode(selectedNode)

    if (isCopyingSingleImageNode) {
      await writeSelectedImageToSystemClipboard()
      return true
    }

    const serializedPayload = localClipboardPayloadRef.current

    if (!serializedPayload || !navigator.clipboard?.writeText) {
      return true
    }

    try {
      await navigator.clipboard.writeText(`${flowClipboardTextPrefix}${serializedPayload}`)
    } catch {
      // The in-app fallback in localStorage is already written.
    }

    return true
  }

  function getClipboardPasteOrigin(payload: FlowClipboardPayload): XYPosition {
    const canvasBounds = canvasRef.current?.getBoundingClientRect()
    const fallbackPosition = {
      x: 220 + clipboardPasteCountRef.current * 34,
      y: 180 + clipboardPasteCountRef.current * 34,
    }

    if (!canvasBounds || !reactFlow.viewportInitialized) {
      return fallbackPosition
    }

    const viewportCenter = reactFlow.screenToFlowPosition({
      x: canvasBounds.left + canvasBounds.width / 2,
      y: canvasBounds.top + canvasBounds.height / 2,
    })
    const offset = clipboardPasteCountRef.current * 34

    return {
      x: viewportCenter.x - payload.bounds.width / 2 + offset,
      y: viewportCenter.y - payload.bounds.height / 2 + offset,
    }
  }

  function pasteSelectionClipboardPayload(payload: FlowClipboardPayload) {
    if (isReadonly || payload.nodes.length === 0) {
      return false
    }

    const idMap = new Map(payload.nodes.map((node) => [node.id, nanoid(8)] as const))
    const pasteOrigin = getClipboardPasteOrigin(payload)
    const nextSelectedNodeIds: string[] = []
    const pastedNodes = payload.nodes.map((node): Node<StoredNodeData> => {
      const nextId = idMap.get(node.id) ?? nanoid(8)
      const remappedParentId = node.parentNode ? idMap.get(node.parentNode) : undefined
      const isRootNode = !remappedParentId
      nextSelectedNodeIds.push(nextId)

      return {
        ...cloneClipboardNode(node),
        ...(node.type === 'audioProduction' ? { data: { ...normalizeAudioProduction(node.data as AudioProductionData), job: undefined, candidates: normalizeAudioProduction(node.data as AudioProductionData).candidates.map(candidate => ({ ...candidate, publishedNodeId: undefined })) } } : {}),
        ...(node.type === 'videoGeneration' ? { data: { ...normalizeVideoGeneration(node.data as VideoGenerationData), parts: normalizeVideoGeneration(node.data as VideoGenerationData).parts.map((p) => p.type === 'image' ? { ...p, id: crypto.randomUUID(), nodeId: idMap.get(p.nodeId) ?? p.nodeId } : p), templates: normalizeVideoGeneration(node.data as VideoGenerationData).templates.map((t) => ({ ...t, nodeId: idMap.get(t.nodeId) ?? t.nodeId })), jobs: [] } } : {}),
        id: nextId,
        parentNode: remappedParentId,
        extent: remappedParentId ? node.extent : undefined,
        expandParent: remappedParentId ? node.expandParent : undefined,
        selected: true,
        dragging: false,
        positionAbsolute: undefined,
        position: isRootNode
          ? {
              x: pasteOrigin.x + node.position.x,
              y: pasteOrigin.y + node.position.y,
            }
          : node.position,
        zIndex: remappedParentId
          ? groupedChildZIndex
          : isGroupNode(node)
            ? groupFrameZIndex
            : node.zIndex,
      }
    })
    const pastedNodeIdSet = new Set(nextSelectedNodeIds)
    const pastedEdges = payload.edges
      .map((edge): Edge | null => {
        const source = idMap.get(edge.source)
        const target = idMap.get(edge.target)

        if (!source || !target) {
          return null
        }

        return {
          ...structuredClone(edge),
          id: `${source}-${target}-${nanoid(4)}`,
          source,
          target,
          selected: false,
          hidden: false,
        }
      })
      .filter((edge): edge is Edge => !!edge)

    pushHistory()
    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()
    clipboardPasteCountRef.current += 1

    setNodes((currentNodes) =>
      attachNodeHandlers(
        sanitizeStoredNodeHierarchy([
          ...toStoredNodes(currentNodes).map((node) => ({
            ...node,
            selected: false,
          })),
          ...pastedNodes,
        ]),
        editorHandlers,
      ),
    )
    setEdges((currentEdges) => [
      ...currentEdges.map((edge) => ({ ...edge, selected: false })),
      ...pastedEdges,
    ])
    setSelectedNodeIds(Array.from(pastedNodeIdSet))
    setSelectedEdgeIds([])
    setEdgeToolbar(null)
    return true
  }

  function readSelectionClipboardPayload(event?: ClipboardEvent) {
    const clipboardData = event?.clipboardData
    const payloadFromCustomType = parseFlowClipboardPayload(clipboardData?.getData(flowClipboardMimeType))

    if (payloadFromCustomType) {
      return payloadFromCustomType
    }

    const payloadFromText = parseFlowClipboardPayload(clipboardData?.getData('text/plain'))

    if (payloadFromText) {
      return payloadFromText
    }

    return null
  }

  function handleDeleteSelection() {
    if (isReadonly || (selectedNodeIds.length === 0 && selectedEdgeIds.length === 0)) {
      return
    }

    pushHistory()
    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()

    const selectedNodeSet = collectDescendantNodeIds(selectedNodeIds, nodes)
    const selectedEdgeSet = new Set(selectedEdgeIds)

    setNodes((currentNodes) => fitGroupsAroundChildren(
      currentNodes.filter((node) => !selectedNodeSet.has(node.id)),
      getParentGroupIds(currentNodes, selectedNodeSet),
    ))
    setEdges((currentEdges) =>
      currentEdges.filter(
        (edge) =>
          !selectedEdgeSet.has(edge.id) &&
          !selectedNodeSet.has(edge.source) &&
          !selectedNodeSet.has(edge.target),
      ),
    )
    setSelectedNodeIds([])
    setSelectedEdgeIds([])
    setEdgeToolbar(null)
  }

  function handleApplyTone(tone: NodeTone) {
    if (isReadonly || selectedNodeIds.length === 0) {
      return
    }

    pushHistory()
    edgeToolbarClickAnchorRef.current = null
    markDocumentDirty()
    const selectedSet = new Set(selectedNodeIds)

    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        selectedSet.has(node.id) && isTextNode(node)
          ? {
              ...node,
              data: {
                ...node.data,
                tone,
              },
            }
          : node,
      ),
    )
  }

  function restoreHistoryEntry(entry: FlowHistoryEntry, direction: 'before' | 'after') {
    if (entry.kind === 'node-positions') restoreNodePositions(entry[direction])
    else if (entry.kind === 'node-data' || entry.kind === 'board-title') restoreTextHistory(entry, direction)
    else restoreSnapshot(entry.snapshot)
  }

  function handleUndo() {
    if (history.undo(snapshotFromCurrentState, restoreHistoryEntry)) setEdgeToolbar(null)
  }

  function handleRedo() {
    if (history.redo(snapshotFromCurrentState, restoreHistoryEntry)) setEdgeToolbar(null)
  }

  const buildDocument = useCallback((updatedAt = new Date().toISOString()): StoredFlowDocument | null => {
    if (!hasActiveBoard) {
      return null
    }

    return {
      id: activeFlowId,
      schemaVersion: initialDocument.schemaVersion ?? 1,
      title: boardTitle.trim() || initialDocument.title,
      updatedAt,
      canvasColor,
      nodes: storedCanvasNodes,
      edges: storedCanvasEdges,
      viewport: viewportSnapshot,
    }
  }, [activeFlowId, boardTitle, canvasColor, hasActiveBoard, initialDocument.schemaVersion, initialDocument.title, storedCanvasEdges, storedCanvasNodes, viewportSnapshot])

  latestBoardRuntimeSnapshotRef.current = {
    activeBoardId: activeFlowId,
    fallbackTitle: initialDocument.title,
    title: boardTitle,
    canvasColor,
    nodes: storedCanvasNodes,
    edges: storedCanvasEdges,
    viewport: viewportSnapshot,
    hasActiveBoard,
  }

  commitCurrentBoardToRuntimeRef.current = commitCurrentBoardToRuntime

  const commitContentEdit = useEffectEvent(() => {
    if (!documentContentDirtyRef.current) {
      return
    }

    if (runtimePatchedDocumentRevisionRef.current !== null) {
      const patchCoversCurrentRevision = runtimePatchedDocumentRevisionRef.current === documentRevisionRef.current
      runtimePatchedDocumentRevisionRef.current = null
      if (patchCoversCurrentRevision) {
        return
      }
    }

    commitCurrentBoardToRuntime('document-change')
  })
  useEffect(() => {
    commitContentEdit()
  }, [documentContentVersion])

  const buildPortableFlowFile = useCallback(async (document: StoredFlowDocument): Promise<PortableFlowFile> => {
    const origin = captureMediaReadOperation()
    const imageIds = collectDocumentImageAssetIds(document), videoIds = collectDocumentVideoAssetIds(document)
    await prepareClipboardMedia(document.nodes, { ensureImageAssets, ensureVideoAssets, assertCurrent: origin.assertCurrent })
    origin.assertCurrent()
    return { format: 'role-flow-file-v2', document,
      assets: await exportImageAssetBundle(imageIds), videoAssets: await exportVideoAssetBundle(videoIds) }
  }, [captureMediaReadOperation, ensureImageAssets, ensureVideoAssets])

  const buildProjectSnapshot = useCallback((document?: StoredFlowDocument | null): StoredFlowProjectSnapshot => {
    const boards = boardSummaries.flatMap((summary) => {
      const boardDocument = summary.id === document?.id
        ? document
        : getFlowDocument(summary.id)
      if (!boardDocument) {
        return []
      }
      return [{
        summary: {
          ...summary,
          title: boardDocument.title,
          updatedAt: boardDocument.updatedAt,
          canvasColor: boardDocument.canvasColor,
          nodeCount: boardDocument.nodes.length,
          edgeCount: boardDocument.edges.length,
        },
        document: boardDocument,
      }]
    })

    return {
      id: projectId,
      title: effectiveProjectTitle,
      updatedAt: new Date().toISOString(),
      lastFlowId: hasActiveBoard ? activeFlowId : undefined,
      folders: flowFolders,
      boards,
    }
  }, [activeFlowId, boardSummaries, effectiveProjectTitle, flowFolders, hasActiveBoard, projectId])

  const latestBuildDocumentRef = useRef(buildDocument)
  const latestBuildProjectSnapshotRef = useRef(buildProjectSnapshot)

  useEffect(() => {
    isReadonlyRef.current = isReadonly
  }, [isReadonly])

  useEffect(() => {
    workspaceDirectoryHandleRef.current = workspaceDirectoryHandle
  }, [workspaceDirectoryHandle])

  useEffect(() => {
    workspaceProjectRootRef.current = workspaceProjectRoot
  }, [workspaceProjectRoot])

  useEffect(() => {
    workspaceHostManifestPathRef.current = workspaceHostManifestPath
  }, [workspaceHostManifestPath])

  useEffect(() => {
    latestBuildDocumentRef.current = buildDocument
  }, [buildDocument])

  useEffect(() => {
    latestBuildProjectSnapshotRef.current = buildProjectSnapshot
  }, [buildProjectSnapshot])

  useEffect(() => () => {
    if (isReadonlyRef.current) {
      return
    }

    commitCurrentBoardToRuntimeRef.current('switch-board')
    const document = latestBuildDocumentRef.current()

    if (!document) {
      return
    }

    const nextSignature = getDocumentSignature(document)

    if (nextSignature === lastPersistedSignatureRef.current) {
      return
    }

    try {
      projectLayersRef.current.recovery.persistBrowserRecoverySnapshot({
        currentDocument: document,
        snapshot: latestBuildProjectSnapshotRef.current(document),
      })
    } catch (error) {
      console.warn('[flow-whiteboard] failed to stage board draft before navigation', error)
    }
  }, [])

  const buildProjectDocuments = useCallback((currentDocument?: StoredFlowDocument | null) => {
    const activeDocument = currentDocument ?? buildDocument()
    const documents = boardSummaries
      .map((summary) => (summary.id === activeDocument?.id ? activeDocument : getFlowDocument(summary.id)))
      .filter((document): document is StoredFlowDocument => !!document)

    if (activeDocument && !documents.some((document) => document.id === activeDocument.id)) {
      documents.unshift(activeDocument)
    }

    return documents
  }, [boardSummaries, buildDocument])

  const persistBrowserRecoverySnapshot = useCallback((currentDocument?: StoredFlowDocument | null, recoveryRevision = documentRevisionRef.current) => {
    const activeDocument = currentDocument ?? buildDocument()

    try {
      const currentProject = getCurrentProjectSnapshot?.() ?? buildProjectSnapshot(activeDocument)
      if (currentProject.id !== projectIdRef.current) return false
      const snapshot = { ...currentProject, boards: currentProject.boards.map(board => board.document.id === activeDocument?.id ? { ...board, document: activeDocument } : board) }
      projectLayersRef.current.recovery.persistBrowserRecoverySnapshot({ currentDocument: activeDocument, snapshot })
      lastRecoveryRevisionRef.current = Math.max(lastRecoveryRevisionRef.current, recoveryRevision)
      return true
    } catch (error) {
      console.warn('[flow-whiteboard] failed to persist browser recovery snapshot', error)
      return false
    }
  }, [buildDocument, buildProjectSnapshot, documentRevisionRef, getCurrentProjectSnapshot, lastRecoveryRevisionRef])

  const flushActiveBoardRuntime = useCallback((reason = 'flush-active-board') => {
    if (nodeMeasurements.pendingCount && !interactionStateRef.current.drag) flushSync(() => nodeMeasurements.flush())
    let snapshot = latestBoardRuntimeSnapshotRef.current

    if (!snapshot?.hasActiveBoard || !snapshot.activeBoardId || isReadonlyRef.current) {
      return
    }

    clearDragOverlayFrame()
    resetInteractionRendering()
    activeSelectionDragRef.current = null

    const liveNodes = reactFlow.getNodes() as Array<Node<FlowNodeData>>
    const pendingDrag = interactionStateRef.current.drag
    const primaryLiveNode = pendingDrag
      ? liveNodes.find((candidate) => candidate.id === (pendingDrag.primaryNodeId ?? pendingDrag.nodeIds[0]))
      : undefined
    const activeDrag = pendingDrag && primaryLiveNode
      ? finalizeDragInteraction(pendingDrag, primaryLiveNode)
      : null

    if (activeDrag) {
      snapshot = {
        ...snapshot,
        nodes: normalizePersistentNodes(applyDragOverlay(snapshot.nodes, activeDrag)),
      }
      markDocumentChanged('node-drag-end')
    }
    if (pendingDrag) {
      interactionStateRef.current = { drag: null }
      clearDragRenderVerification()
      releaseRenderedInteractionLayerFreeze('flush-active-board')
      setMediaDraggingActive(false)
      setInteractionState({ drag: null })
    }

    const pendingViewport = pendingViewportRef.current
    if (
      pendingViewport &&
      (snapshot.viewport.x !== pendingViewport.x ||
        snapshot.viewport.y !== pendingViewport.y ||
        snapshot.viewport.zoom !== pendingViewport.zoom)
    ) {
      snapshot = {
        ...snapshot,
        viewport: { ...pendingViewport },
      }
      markViewportChanged()
    }

    latestBoardRuntimeSnapshotRef.current = snapshot
    pendingViewportRef.current = null
    setViewportSnapshot(snapshot.viewport)
    const document = commitBoardRuntimeSnapshot(reason, snapshot)

    if (document) {
      persistBrowserRecoverySnapshot(document)
    }
  }, [
    clearDragOverlayFrame,
    commitBoardRuntimeSnapshot,
    markDocumentChanged,
    markViewportChanged,
    persistBrowserRecoverySnapshot,
    reactFlow,
    releaseRenderedInteractionLayerFreeze,
    setMediaDraggingActive,
    resetInteractionRendering,
    nodeMeasurements,
  ])

  const applyLoadedProjectDirectory = useCallback(async (
    loadedProject: LoadedProjectDirectory,
    directoryHandle: FileSystemDirectoryHandle,
    options?: { message?: string; preferredFlowId?: string; diagnoseOrphanHandle?: boolean },
  ) => {
    const loadedBinaryAssets = loadedProject.binaryAssets ?? []
    await importAudioAssets(loadedBinaryAssets)
    const loadedRuntimeSnapshot = hydrateProjectBinaryAssetSources(loadedProject.snapshot, loadedBinaryAssets)
    persistedImageAssetIdsRef.current = new Set(loadedProject.imageAssets.map((asset) => asset.id))
    persistedVideoAssetIdsRef.current = new Set(loadedProject.videoAssets.map((asset) => asset.id))
    persistedBinaryAssetsRef.current = loadedBinaryAssets
    persistedBinaryAssetIdsRef.current = new Set(loadedBinaryAssets.map(asset => asset.id))
    const loadedProjectStaging = snapshotProjectAssetStaging({ projectId: loadedProject.snapshot.id })
    acknowledgeProjectAssetStaging({
      ...loadedProjectStaging,
      imageAssets: loadedProjectStaging.imageAssets.filter((asset) => persistedImageAssetIdsRef.current.has(asset.id)),
      videoAssets: loadedProjectStaging.videoAssets.filter((asset) => persistedVideoAssetIdsRef.current.has(asset.id)),
    })
    const nextPathLabel = buildLinkedFileLabel(loadedProject.manifestHandle.name, directoryHandle.name)
    const nextFlowId =
      options?.preferredFlowId ||
      loadedRuntimeSnapshot.lastFlowId ||
      loadedRuntimeSnapshot.boards[0]?.document.id ||
      activeFlowId
    const { handleRegistration, recentRegistration } = await registerProjectDirectoryBinding({
      projectId: loadedProject.snapshot.id,
      handle: directoryHandle,
      registerRecent: () => onLocalFileStateChange?.({
        projectId: loadedProject.snapshot.id,
        fileName: nextPathLabel,
        lastFlowId: nextFlowId,
      }) ?? {
        status: 'registered' as const,
        entries: [],
        wasMissing: false,
      },
    })
    const registrationDiagnostics = [
      handleRegistration.status === 'storage-error'
        ? `per-project handle 写入失败：${handleRegistration.error.message}`
        : '',
      recentRegistration?.status === 'storage-error'
        ? `最近项目注册写入失败：${recentRegistration.error.message}`
        : '',
      options?.diagnoseOrphanHandle && recentRegistration?.wasMissing
        ? '已诊断并修复孤立目录绑定：有效 handle 已补回最近项目注册表。'
        : '',
    ].filter(Boolean)

    await setProjectFileHandle(loadedProject.manifestHandle)
    await setRecentProjectFileHandle(loadedProject.snapshot.id, loadedProject.manifestHandle)

    if (loadedProject.imageAssets.length > 0) {
      const normalizedAssets = await importImageAssetBundle(loadedProject.imageAssets)
      updateImageAssetMap((currentMap) => ({
        ...currentMap,
        ...Object.fromEntries(normalizedAssets.map((asset) => [asset.id, asset])),
      }))
    }

    if (loadedProject.videoAssets.length > 0) {
      await importVideoAssetBundle(loadedProject.videoAssets)
      const storedVideoAssets = await getVideoAssets(loadedProject.videoAssets.map((asset) => asset.id))
      updateVideoAssetMap((currentMap) => ({
        ...currentMap,
        ...storedVideoAssets,
      }))
    }

    onDirectoryRuntimeLoad?.({
      directoryBinding: {
        projectId: loadedProject.snapshot.id,
        handle: directoryHandle,
        manifestHandle: loadedProject.manifestHandle,
        updatedAt: loadedProject.snapshot.updatedAt,
      },
      boardRuntimeById: Object.fromEntries(
        loadedRuntimeSnapshot.boards.map((board) => [
          board.document.id,
          {
            doc: board.document,
            dirty: false,
            lastSavedAt: Number.isFinite(Date.parse(board.document.updatedAt))
              ? Date.parse(board.document.updatedAt)
              : undefined,
          },
        ]),
      ),
      boardPathById: loadedProject.boardPathMap,
    }, { replaceEditorDocument: true })
    onProjectSnapshotReplace?.(loadedRuntimeSnapshot)
    workspaceProjectRootRef.current = null
    workspaceHostManifestPathRef.current = ''
    workspaceDirectoryHandleRef.current = directoryHandle
    setWorkspaceProjectRoot(null)
    setWorkspaceHostManifestPath('')

    autoCreatedWorkspaceFileRef.current = loadedProject.snapshot.id
    resetDocumentRevisionState(loadedProject.manifest.revision, loadedProject.snapshot.id)
    hasUnsavedChangesRef.current = false
    documentContentDirtyRef.current = false
    projectStructureDirtyRef.current = false
    runtimeKernelRef.current.dispatchRuntimeAction({
      type: 'HYDRATE_RUNTIME',
      documents: loadedRuntimeSnapshot.boards.map((board) => board.document),
      snapshot: loadedRuntimeSnapshot,
    })
    setWorkspaceDirectoryHandleState(directoryHandle)
    setWorkspaceDirectoryName(directoryHandle.name)
    setProjectId(loadedProject.snapshot.id)
    setProjectTitle(loadedProject.snapshot.title)
    writePersistedProjectInfo({
      id: loadedProject.snapshot.id,
      title: loadedProject.snapshot.title,
    })
    setLocalFileHandleState(loadedProject.manifestHandle)
    setLocalFileName(nextPathLabel)
    setLocalFilePathLabel(nextPathLabel)
    setLastSavedAt(loadedProject.snapshot.updatedAt)
    setLocalFileMessage([
      options?.message ?? `已打开项目目录：${directoryHandle.name}`,
      ...registrationDiagnostics,
    ].filter(Boolean).join('\n'))
    if (onNavigateToBoard) {
      onNavigateToBoard(nextFlowId ?? null, true)
      return
    }

    const nextUrl = new URL(window.location.href)

    if (nextFlowId) {
      nextUrl.searchParams.set('id', nextFlowId)
    } else {
      nextUrl.searchParams.delete('id')
    }

    nextUrl.searchParams.delete('embed')
    nextUrl.searchParams.delete('readonly')
    window.location.assign(nextUrl.toString())
  }, [activeFlowId, documentContentDirtyRef, hasUnsavedChangesRef, onDirectoryRuntimeLoad, onLocalFileStateChange, onNavigateToBoard, onProjectSnapshotReplace, projectStructureDirtyRef, resetDocumentRevisionState, updateImageAssetMap, updateVideoAssetMap])

  const openProjectDirectoryWithoutPermissionPrompt = useCallback(
    (
      directoryHandle: FileSystemDirectoryHandle,
      identity?: Pick<OpenProjectDirectoryOptions, 'expectedProjectId' | 'expectedFlowId'>,
    ) =>
      projectLayersRef.current.read.openProjectDirectory(directoryHandle, {
        skipPermissionCheck: true,
        assetScope: 'none',
        ...identity,
        onRecoveryRequired: async (error) => {
          const session = currentSaveSessionId()
          const canComplete = error.decision.status === 'all-boards-replaced'
          const answer = window.prompt(canComplete
            ? '上次保存中断。输入 1 恢复上次完整保存；输入 2 完成上次保存。取消将保留现场。'
            : '上次保存中断。输入 1 恢复上次完整保存，放弃未提交的修改。取消将保留现场。', '1')
          if (session !== currentSaveSessionId() || answer === null) return null
          if (answer.trim() === '1') return 'restore-base'
          return canComplete && answer.trim() === '2' ? 'complete-target' : null
        },
      }),
    [],
  )

  const applyProjectDirectoryBindingResult = useCallback(async (
    result: ProjectDirectoryBindingResult,
    options?: { message?: string; preferredFlowId?: string; diagnoseOrphanHandle?: boolean },
  ) => {
    if (result.status !== 'linked') {
      const resultMessage = result.status === 'project-id-mismatch' && result.expectedProjectId === 'role-flow-project'
        ? `${result.message ?? '项目目录 ID 与当前旧项目不匹配。'}\n当前旧项目使用默认 ID“role-flow-project”，不能据此静默绑定。你可以：A. 从“打开项目”选择并打开目录项目；B. 使用“选择保存位置”把当前旧项目另存到空目录并创建正式项目身份；C. 取消。`
        : result.message
      setDirectoryBindingState({
        status: result.status,
        handle: result.handle,
        message: resultMessage,
      })
      if (!result.cancelled && resultMessage) {
        setLocalFileMessage(resultMessage)
      }
      return false
    }

    await applyLoadedProjectDirectory(result.project, result.handle, options)
    setDirectoryBindingState({
      status: 'linked',
      handle: result.handle,
    })
    return true
  }, [applyLoadedProjectDirectory])

  useEffect(() => {
    if (transientProjectLaunch) {
      setDirectoryBindingState({ status: 'missing' })
      return
    }

    if (isTauriDesktop) {
      setDirectoryBindingState({
        status: projectRuntimeMode === 'directory' && workspaceProjectRootRef.current ? 'linked' : 'missing',
      })
      return
    }

    if (!projectId) {
      setDirectoryBindingState({ status: 'missing' })
      return
    }

    const restoreKey = `${projectId}:${projectBindingFlowId || ''}`
    if (activeDirectoryBinding) {
      // The picker/open path already validated this project. Reopening every
      // asset from a shared drive here can hang and is unnecessary for saving.
      const { handle, manifestHandle, updatedAt } = activeDirectoryBinding
      const pathLabel = buildLinkedFileLabel(manifestHandle.name, handle.name)
      directoryBindingRestoreKeyRef.current = restoreKey
      workspaceDirectoryHandleRef.current = handle
      setWorkspaceDirectoryHandleState(handle)
      setWorkspaceDirectoryName(handle.name)
      setLocalFileHandleState(manifestHandle)
      setLocalFileName(pathLabel)
      setLocalFilePathLabel(pathLabel)
      setLastSavedAt(updatedAt)
      setDirectoryBindingState({ status: 'linked', handle })
      return
    }
    if (directoryBindingRestoreKeyRef.current === restoreKey) {
      return
    }
    directoryBindingRestoreKeyRef.current = restoreKey
    let cancelled = false
    let restoreCompleted = false
    setDirectoryBindingState({ status: 'checking' })

    void restoreProjectDirectoryBinding({
      projectId,
      flowId: projectBindingFlowId,
      openProjectDirectory: openProjectDirectoryWithoutPermissionPrompt,
    }).then(async (result) => {
      if (cancelled) {
        return
      }

      restoreCompleted = true
      if (result.status === 'linked') {
        if (projectRuntimeMode === 'directory') {
          const nextPathLabel = buildLinkedFileLabel(
            result.project.manifestHandle.name,
            result.handle.name,
          )
          workspaceDirectoryHandleRef.current = result.handle
          setWorkspaceDirectoryHandleState(result.handle)
          setWorkspaceDirectoryName(result.handle.name)
          setLocalFileHandleState(result.project.manifestHandle)
          setLocalFileName(nextPathLabel)
          setLocalFilePathLabel(nextPathLabel)
          setLastSavedAt(result.project.snapshot.updatedAt)
          setDirectoryBindingState({ status: 'linked', handle: result.handle })
          return
        }
        await applyProjectDirectoryBindingResult(result, {
          message: '',
          preferredFlowId: projectBindingFlowId,
          diagnoseOrphanHandle: true,
        })
        return
      }

      await applyProjectDirectoryBindingResult(result)
    }).catch((error) => {
      if (cancelled) {
        return
      }
      restoreCompleted = true
      setDirectoryBindingState({
        status: 'invalid-project',
        message: error instanceof Error ? error.message : '恢复项目目录失败',
      })
      setLocalFileMessage(error instanceof Error ? error.message : '恢复项目目录失败')
    })

    return () => {
      cancelled = true
      // A dependency change can cancel a pending restore. Let the next effect retry.
      if (!restoreCompleted && directoryBindingRestoreKeyRef.current === restoreKey) {
        directoryBindingRestoreKeyRef.current = null
      }
    }
  }, [
    activeDirectoryBinding,
    applyProjectDirectoryBindingResult,
    isTauriDesktop,
    openProjectDirectoryWithoutPermissionPrompt,
    projectId,
    projectBindingFlowId,
    projectRuntimeMode,
    transientProjectLaunch,
  ])

  const applyLoadedHostProjectDirectory = useCallback(async (
    loadedProject: LoadedHostProjectDirectory,
    options?: { message?: string; preferredFlowId?: string },
  ) => {
    persistedBinaryAssetsRef.current = loadedProject.binaryAssets ?? []
    persistedBinaryAssetIdsRef.current = new Set(persistedBinaryAssetsRef.current.map(asset => asset.id))
    await importAudioAssets(persistedBinaryAssetsRef.current)
    persistedImageAssetIdsRef.current = new Set(loadedProject.imageAssets.map((asset) => asset.id))
    persistedVideoAssetIdsRef.current = new Set(loadedProject.videoAssets.map((asset) => asset.id))
    const loadedProjectStaging = snapshotProjectAssetStaging({ projectId: loadedProject.snapshot.id })
    acknowledgeProjectAssetStaging({
      ...loadedProjectStaging,
      imageAssets: loadedProjectStaging.imageAssets.filter((asset) => persistedImageAssetIdsRef.current.has(asset.id)),
      videoAssets: loadedProjectStaging.videoAssets.filter((asset) => persistedVideoAssetIdsRef.current.has(asset.id)),
    })
    if (loadedProject.imageAssets.length > 0) {
      const normalizedAssets = await importImageAssetBundle(loadedProject.imageAssets)
      updateImageAssetMap((currentMap) => ({
        ...currentMap,
        ...Object.fromEntries(normalizedAssets.map((asset) => [asset.id, asset])),
      }))
    }

    if (loadedProject.videoAssets.length > 0) {
      await importVideoAssetBundle(loadedProject.videoAssets)
      const storedVideoAssets = await getVideoAssets(loadedProject.videoAssets.map((asset) => asset.id))
      updateVideoAssetMap((currentMap) => ({
        ...currentMap,
        ...storedVideoAssets,
      }))
    }

    onDirectoryRuntimeLoad?.({
      boardRuntimeById: Object.fromEntries(
        loadedProject.snapshot.boards.map((board) => [
          board.document.id,
          {
            doc: board.document,
            dirty: false,
            lastSavedAt: Number.isFinite(Date.parse(board.document.updatedAt))
              ? Date.parse(board.document.updatedAt)
              : undefined,
          },
        ]),
      ),
      boardPathById: loadedProject.boardPathMap,
    }, { replaceEditorDocument: true })
    onProjectSnapshotReplace?.(loadedProject.snapshot)
    await deleteWorkspaceDirectoryHandle()
    await deleteProjectFileHandle()

    const nextPathLabel = buildLinkedFileLabel(loadedProject.manifestPath, loadedProject.directoryName)
    const nextFlowId =
      options?.preferredFlowId ||
      loadedProject.snapshot.lastFlowId ||
      loadedProject.snapshot.boards[0]?.document.id ||
      activeFlowId

    autoCreatedWorkspaceFileRef.current = loadedProject.snapshot.id
    resetDocumentRevisionState(loadedProject.manifest.revision, loadedProject.snapshot.id)
    hasUnsavedChangesRef.current = false
    documentContentDirtyRef.current = false
    projectStructureDirtyRef.current = false
    runtimeKernelRef.current.dispatchRuntimeAction({
      type: 'HYDRATE_RUNTIME',
      documents: loadedProject.snapshot.boards.map((board) => board.document),
      snapshot: loadedProject.snapshot,
    })
    workspaceDirectoryHandleRef.current = null
    workspaceProjectRootRef.current = loadedProject.projectRoot
    workspaceHostManifestPathRef.current = loadedProject.manifestPath
    setWorkspaceDirectoryHandleState(null)
    setWorkspaceProjectRoot(loadedProject.projectRoot)
    setWorkspaceHostManifestPath(loadedProject.manifestPath)
    setWorkspaceDirectoryName(loadedProject.directoryName)
    setDirectoryBindingState({ status: 'linked' })
    setProjectId(loadedProject.snapshot.id)
    setProjectTitle(loadedProject.snapshot.title)
    setLocalFileHandleState(null)
    setLocalFileName(nextPathLabel)
    setLocalFilePathLabel(nextPathLabel)
    setLastSavedAt(loadedProject.snapshot.updatedAt)
    onLocalFileStateChange?.({
      projectId: loadedProject.snapshot.id,
      fileName: nextPathLabel,
      lastFlowId: nextFlowId,
    })
    setLocalFileMessage(options?.message ?? `Opened desktop project directory: ${loadedProject.directoryName}`)
    if (onNavigateToBoard) {
      onNavigateToBoard(nextFlowId ?? null, true)
      return
    }

    const nextUrl = new URL(window.location.href)

    if (nextFlowId) {
      nextUrl.searchParams.set('id', nextFlowId)
    } else {
      nextUrl.searchParams.delete('id')
    }

    nextUrl.searchParams.delete('embed')
    nextUrl.searchParams.delete('readonly')
    window.location.assign(nextUrl.toString())
  }, [activeFlowId, documentContentDirtyRef, hasUnsavedChangesRef, onDirectoryRuntimeLoad, onLocalFileStateChange, onNavigateToBoard, onProjectSnapshotReplace, projectStructureDirtyRef, resetDocumentRevisionState, updateImageAssetMap, updateVideoAssetMap])

  const persistDocument = useCallback((document: StoredFlowDocument, saveRevision = documentRevisionRef.current) => {
    const recoveryPersisted = persistBrowserRecoverySnapshot(document, saveRevision)
    if (!recoveryPersisted) {
      keepDocumentDirty()
      setAutosaveStatus({ kind: 'failed', message: '浏览器恢复副本写入失败' })
      setLocalFileMessage('保存失败：浏览器恢复副本写入失败')
      return false
    }
    keepDocumentDirty()
    setLastRecoveryAt(document.updatedAt)
    onDocumentPersist?.(document)
    return true
  }, [documentRevisionRef, keepDocumentDirty, onDocumentPersist, persistBrowserRecoverySnapshot])

  async function generatePngDataUrl() {
    if (!canvasRef.current) {
      return null
    }

    const { toPng } = await import('html-to-image')

    return toPng(canvasRef.current, {
      backgroundColor: activeCanvasColor.exportColor,
      cacheBust: true,
      filter: (node) => {
        if (!(node instanceof HTMLElement)) {
          return true
        }

        return !(
          node.classList.contains('react-flow__controls') ||
          node.classList.contains('react-flow__minimap') ||
          node.classList.contains('flow-dock')
        )
      },
      pixelRatio: 2,
    })
  }

  async function exportPngFile(filename = `${activeFlowId || 'whiteboard'}.png`) {
    const pngUrl = await generatePngDataUrl()

    if (!pngUrl) {
      return null
    }

    downloadFile(pngUrl, filename)
    return pngUrl
  }

  async function copyToClipboard(value: string) {
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      // Ignore clipboard errors to avoid blocking the editor.
    }
  }

  function updateAnytypeBinding(nextBinding: AnytypeFlowBinding) {
    setAnytypeBinding(nextBinding)
    if (hasActiveBoard) {
      writeAnytypeFlowBinding(activeFlowId, nextBinding)
    }
  }

  async function handleAnytypeConnect() {
    setAnytypeBusy(true)
    setAnytypeMessage('')

    try {
      const { challengeId } = await startAnytypeAuth()
      const code = window.prompt('请查看 Anytype 桌面端里的 4 位授权码，然后输入到这里。')

      if (!code) {
        setAnytypeMessage('已取消 Anytype 授权。')
        return
      }

      await completeAnytypeAuth(challengeId, code.trim())
      await refreshAnytypeStatus()
      setAnytypeMessage('Anytype 已连接，现在可以选择空间并开启自动同步。')
    } catch (error) {
      setAnytypeMessage(error instanceof Error ? error.message : 'Anytype 授权失败')
    } finally {
      setAnytypeBusy(false)
    }
  }

  async function handleAnytypeSync(document: StoredFlowDocument) {
    if (!anytypeBinding.spaceId) {
      throw new Error('请先选择一个 Anytype space。')
    }

    const result = await syncFlowToAnytype({
      flowId: activeFlowId,
      title: document.title,
      directUrl,
      embedUrl: editableEmbedUrl,
      spaceId: anytypeBinding.spaceId,
      objectId: anytypeBinding.objectId,
      document,
    })

    updateAnytypeBinding({
      ...anytypeBinding,
      syncEnabled: true,
      spaceId: result.spaceId,
      objectId: result.objectId,
      lastSyncedAt: result.syncedAt,
    })

    setAnytypeMessage(['已同步到 Anytype，对象中包含继续编辑链接和最新 JSON。', ...(result.warnings ?? [])].join(' '))
  }

  async function handleManualAnytypeSync() {
    setAnytypeBusy(true)
    setAnytypeMessage('')

    try {
      const document = buildDocument()
      if (!document) {
        setAnytypeMessage('当前没有可同步的白板。')
        return
      }
      persistDocument(document)
      await handleAnytypeSync(document)
    } catch (error) {
      setAnytypeMessage(error instanceof Error ? error.message : '同步到 Anytype 失败')
    } finally {
      setAnytypeBusy(false)
    }
  }

  async function handleSave() {
    if (isReadonly) {
      return
    }

    let validatedWebDirectoryHandle: FileSystemDirectoryHandle | undefined

    if (!isTauriDesktop) {
      switch (directoryBindingState.status) {
        case 'restore-timeout':
          await handleRelinkProjectDirectory()
          return
        case 'permission-required':
          await handleReauthorizeProjectDirectory()
          return
        case 'permission-denied':
        case 'invalid-handle':
        case 'invalid-project':
          await handleChooseSaveLocation()
          return
        case 'missing':
          await handleChooseSaveLocation()
          return
        case 'storage-error':
          setLocalFileMessage('目录绑定读取失败。当前本地恢复副本已保留，请重新关联项目目录。')
          return
        case 'project-id-mismatch':
        case 'board-id-mismatch':
          await handleChooseSaveLocation()
          return
        case 'checking':
          setLocalFileMessage('正在检查目录绑定，请稍后再试。')
          return
        case 'linked':
          break
      }

      const linkedDirectoryHandle = directoryBindingState.handle ?? workspaceDirectoryHandleRef.current
      if (!linkedDirectoryHandle) {
        setDirectoryBindingState({ status: 'missing' })
        return
      }
      const permission = await queryDirectoryWritePermission(linkedDirectoryHandle)
      if (permission !== 'granted') {
        const nextStatus = permission === 'prompt'
          ? 'permission-required'
          : permission === 'denied'
            ? 'permission-denied'
            : 'invalid-handle'
        setDirectoryBindingState({
          status: nextStatus,
          handle: linkedDirectoryHandle,
        })
        setLocalFileMessage(nextStatus === 'permission-required'
          ? '需要重新授权原项目目录。'
          : nextStatus === 'permission-denied'
            ? '项目目录权限已被拒绝，请重新选择目录。'
            : '项目目录句柄不可用，请重新关联项目目录。')
        return
      }

      workspaceDirectoryHandleRef.current = linkedDirectoryHandle
      validatedWebDirectoryHandle = linkedDirectoryHandle
    }

    if (webSaveCapability.status === 'unsupported') {
      setLocalFileMessage(formatWebSaveFailureMessage({
        kind: 'unsupported',
        capability: webSaveCapability,
      }))
      return
    }

    clearProjectSaveSuccessFeedback()
    setIsSaving(true)

    const savePerf = createSavePerfLogger('manual-save', {
      projectId,
      activeBoardId: activeFlowId,
      boardCount: boardSummaries.length,
    })
    let saveCompleted = false

    try {
      const document = savePerf.measureSync('build-active-document-for-anytype', () => buildDocument())
      clearAutosaveTimer()
      autosaveStartedAtRef.current = null
      autosavePendingInteractionRef.current = false
      const saveSessionId = currentSaveSessionId()
      const saveProjectId = projectSaveSession.projectId
      const saveResult = await saveWebProjectSession('manual', {
        allowDirectoryPicker: false,
        directoryHandleOverride: validatedWebDirectoryHandle,
        perfLogger: savePerf,
      })
      if (saveResult.stale || !isCurrentSaveSession(saveProjectId, saveSessionId)) return
      saveCompleted = saveResult.status === 'success'
      if (saveResult.status !== 'success') {
        setLocalFileMessage(formatSaveFailureMessage(saveResult.errors[0], webSaveCapability))
        return
      }
      setLocalFileMessage((currentMessage) => (
        ['保存失败', '文件写入失败', '磁盘文件不一致', '项目被锁定'].includes(formatToolbarFileMessage(currentMessage))
          ? '项目目录已是最新状态。'
          : currentMessage
      ))
      if (!saveResult.stale) {
        showProjectSaveSuccessFeedback('manual')
      }

      if (document && anytypeBinding.syncEnabled && anytypeStatus?.connected) {
        try {
          savePerf.skip('anytype-export-png', { reason: 'durable-upload-unavailable' })
          await savePerf.measure('anytype-sync', () => handleAnytypeSync(document), {
            spaceId: anytypeBinding.spaceId,
          })
        } catch (error) {
          setAnytypeMessage(error instanceof Error ? error.message : '同步到 Anytype 失败')
        }
      } else {
        savePerf.skip('anytype-export-png', {
          reason: anytypeBinding.syncEnabled ? 'not-connected' : 'sync-disabled',
        })
        savePerf.skip('anytype-sync', {
          reason: anytypeBinding.syncEnabled ? 'not-connected' : 'sync-disabled',
        })
      }
    } finally {
      savePerf.end({ ok: saveCompleted })
      setIsSaving(false)
    }
  }

  function handleExportJson() {
    const document = buildDocument()

    if (!document) {
      setLocalFileMessage('当前没有可导出的白板。')
      return
    }

    downloadJson(document)
  }

  async function canWriteToDirectoryHandle(handle: FileSystemDirectoryHandle) {
    try {
      const permissionHandle = handle as FileSystemDirectoryHandle & {
        queryPermission?: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>
        requestPermission?: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>
      }
      const permissionState = await permissionHandle.queryPermission?.({ mode: 'readwrite' })

      if (permissionState === 'granted') {
        return true
      }

      const nextPermissionState = await permissionHandle.requestPermission?.({ mode: 'readwrite' })
      return nextPermissionState === 'granted'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error
      }
      return false
    }
  }

  async function queryDirectoryWritePermission(handle: FileSystemDirectoryHandle): Promise<PermissionState | 'unavailable'> {
    try {
      const permissionHandle = handle as FileSystemDirectoryHandle & {
        queryPermission?: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>
      }

      if (!permissionHandle.queryPermission) {
        return 'unavailable'
      }

      return await permissionHandle.queryPermission({ mode: 'readwrite' })
    } catch {
      return 'unavailable'
    }
  }

  async function writeDocumentToHandle(handle: FileSystemFileHandle, payload: string) {
    const writable = await handle.createWritable()
    await writable.write(payload)
    await writable.close()
  }

  function getSuggestedFlowFileName(document: StoredFlowDocument) {
    return `${sanitizeFilename(document.title || document.id)}-${document.id}.roleflow.json`
  }

  function formatProjectConflicts(conflicts: ProjectPathConflict[]) {
    return conflicts.map((conflict) => `${conflict.path}: ${conflict.message}`).join('\n')
  }

  function formatCreateProjectResult(result: Exclude<CreateProjectResult, { status: 'success' | 'cancelled' }>) {
    switch (result.status) {
      case 'conflict':
        return `Project directory conflict:\n${formatProjectConflicts(result.conflicts)}`
      case 'permission-denied':
        return 'Directory permission was denied. Choose the parent folder again and allow read/write access.'
      case 'failed':
        return result.errors.map((error) => error.message).join('\n') || 'Create project failed.'
      default:
        return 'Create project failed.'
    }
  }

  function formatOpenProjectResult(result: Exclude<OpenProjectResult, { status: 'success' | 'cancelled' }>) {
    switch (result.status) {
      case 'not-a-project':
        return 'The selected folder is not a Flow Whiteboard project.'
      case 'invalid':
        return `Project validation failed:\n${result.errors.map((error) => `${error.path ? `${error.path}: ` : ''}${error.message}`).join('\n')}`
      case 'incomplete-creation':
        return 'Project creation is incomplete. Existing files were preserved; do not overwrite this folder.'
      case 'migration-required':
        return `This project version requires migration before it can be opened: ${result.version}`
      case 'newer-version':
        return `This project version is newer than this app supports: ${result.version}`
      case 'permission-denied':
        return 'Directory permission was denied. Re-authorize the folder and try again.'
      case 'failed':
        return result.errors.map((error) => error.message).join('\n') || 'Open project failed.'
      default:
        return 'Open project failed.'
    }
  }

  async function handleSaveToLocalFile() {
    await handleSave()
  }

  const selectWorkspaceDirectory = useCallback(async (options?: { announce?: boolean; link?: boolean; purpose?: 'save' | 'open' }) => {
    lastWorkspaceDirectorySelectionOutcomeRef.current = null

    try {
      const pickerWindow = window as FilePickerWindow

      if (!pickerWindow.showDirectoryPicker) {
        lastWorkspaceDirectorySelectionOutcomeRef.current = 'unsupported'
        setLocalFileMessage(formatWebSaveFailureMessage({
          kind: 'unsupported',
          capability: webSaveCapability,
        }))
        return null
      }

      const selection = await pickProjectDirectory(() => pickerWindow.showDirectoryPicker!({
        mode: 'readwrite',
      }))
      if (selection.status === 'cancelled') {
        lastWorkspaceDirectorySelectionOutcomeRef.current = 'cancelled'
        return null
      }
      if (selection.status === 'failed') {
        throw selection.error
      }
      const directoryHandle = selection.handle

      const writePermission = await requestProjectDirectoryWritePermission(directoryHandle)
      if (writePermission.status === 'cancelled') {
        lastWorkspaceDirectorySelectionOutcomeRef.current = 'cancelled'
        return null
      }
      if (writePermission.status !== 'granted') {
        lastWorkspaceDirectorySelectionOutcomeRef.current = 'permission-denied'
        setLocalFileMessage(options?.purpose === 'save'
          ? formatWebSaveFailureMessage({ kind: 'permission-denied' })
          : '目录未授予写入权限')
        return null
      }

      return directoryHandle
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        lastWorkspaceDirectorySelectionOutcomeRef.current = 'cancelled'
        return null
      }

      lastWorkspaceDirectorySelectionOutcomeRef.current = 'failed'
      setLocalFileMessage(options?.purpose === 'save'
        ? formatWebSaveFailureMessage({
            kind: 'unknown',
            detail: error instanceof Error ? error.message : undefined,
          })
        : error instanceof Error ? error.message : '选择工作目录失败')
      return null
    }
  }, [webSaveCapability])

  const selectHostWorkspaceDirectory = useCallback(async (options?: { announce?: boolean; link?: boolean }) => {
    lastHostDirectorySelectionErrorRef.current = null
    const result = await desktopHost.selectProjectDirectory()

    if (result.status === 'cancelled') {
      return null
    }

    if (result.status !== 'success') {
      const failure: LinkedProjectSaveError = {
        code: result.error?.code ?? 'select-project-directory',
        stage: 'resolve-project-directory',
        message: result.error?.message ?? 'Select project directory failed',
        path: result.error?.path,
      }
      lastHostDirectorySelectionErrorRef.current = failure
      logSaveFailureDiagnostic(failure)
      setLocalFileMessage(formatSaveFailureMessage(failure))
      return null
    }

    if (options?.link !== false) {
      workspaceDirectoryHandleRef.current = null
      workspaceProjectRootRef.current = result.projectRoot
      workspaceHostManifestPathRef.current = ''
      setWorkspaceDirectoryHandleState(null)
      setWorkspaceProjectRoot(result.projectRoot)
      setWorkspaceHostManifestPath('')
      setWorkspaceDirectoryName(result.name)
    }
    if (options?.announce !== false) {
      setLocalFileMessage(`Desktop project directory selected: ${result.name}`)
    }
    return result
  }, [desktopHost])

  const performProjectSave = useCallback(async (
    options?: PersistProjectToLinkedFileOptions,
    saveRevision = documentRevisionRef.current,
    requestContext?: { projectId: string; generation: number },
  ): Promise<LinkedProjectSaveResult> => {
    const saveMode = options?.mode ?? 'manual'
    const canApplySaveResult = () =>
      !requestContext ||
      (projectSaveSession.generation === requestContext.generation && projectSaveSession.projectId === requestContext.projectId)
    if (!canApplySaveResult()) return buildLinkedProjectSaveFailure(saveMode, saveRevision, 'save-aborted', new Error('保存会话已切换。'))
    const latestDocument = latestBuildDocumentRef.current()
    const liveProjectAtSaveStart = structuredClone(getCurrentProjectSnapshot?.() ?? buildProjectSnapshot(latestDocument))
    const boardSummaries = liveProjectAtSaveStart.boards.map(board => board.summary)
    const flowFolders = liveProjectAtSaveStart.folders
    const activeDocumentAtSaveStart = latestDocument && boardSummaries.some(board => board.id === latestDocument.id)
      ? latestDocument : null
    const currentStructureForResult = () => {
      const live = getCurrentProjectSnapshot?.()
      return live && options?.projectTitleOverride && live.title === liveProjectAtSaveStart.title
        ? { ...live, title: options.projectTitleOverride.trim() } : live
    }
    const ownsPerfLogger = !options?.perfLogger
    const savePerf = options?.perfLogger ?? createSavePerfLogger(options?.perfLabel ?? (saveMode === 'auto' ? 'autosave' : 'manual-save'), {
      projectId,
      activeBoardId: activeFlowId,
      mode: saveMode,
      boardCount: boardSummaries.length,
    })
    let saveCompleted = false

    const document = savePerf.measureSync('build-active-document', () => activeDocumentAtSaveStart)
    const projectTitleForSave = options?.projectTitleOverride?.trim() || liveProjectAtSaveStart.title
    const project = savePerf.measureSync('build-project-snapshot', () => {
      const snapshot = {
        ...liveProjectAtSaveStart,
        boards: liveProjectAtSaveStart.boards.map(board => document?.id === board.document.id
          ? { ...board, document } : board),
      }
      return {
        ...snapshot,
        id: options?.projectIdOverride?.trim() || snapshot.id,
        title: projectTitleForSave,
      }
    })
    const documents = savePerf.measureSync('build-project-documents', () => project.boards.map(board => board.document), {
      boardCount: boardSummaries.length,
    })
    const persistenceRevisionPlan = createPersistenceRevisionPlan(projectSaveSession.persistedRevision, options?.saveAs)
    const expectedPreviousPersistenceRevision = persistenceRevisionPlan.expectedPreviousRevision
    const targetPersistenceRevision = persistenceRevisionPlan.targetRevision
    if (import.meta.env.DEV) {
      emitRuntimePathAudit('SAVE_PATH', {
        adapter: isTauriDesktop ? 'tauri' : 'web',
        projectMode: describeRuntimeProjectMode(projectRuntimeMode, transientProjectLaunch),
        runtimeProjectMode: projectRuntimeMode,
        saveCoordinatorVersion: 'save-coordinator-v2-persisted-revision',
        persistedRevision: projectSaveSession.persistedRevision,
        expectedPreviousRevision: expectedPreviousPersistenceRevision,
        targetRevision: targetPersistenceRevision,
        runtimeMutationRevision: projectSaveSession.revision,
        requestRevision: saveRevision,
        saveMode,
        route: window.location.href,
        timestamp: new Date().toISOString(),
      })
    }
    let boardRevisionsAtSaveStart: Record<string, number> = {}
    const runtimeBoardStateAtSnapshot = runtimeKernelRef.current.getState().boardState
    const dirtyBoardIds = new Set(options?.saveAs
      ? documents.map((candidate) => candidate.id)
      : [
          ...Object.entries(directoryRuntimeState?.boardRuntimeById ?? {})
            .filter(([, board]) => board.dirty)
            .map(([boardId]) => boardId),
          ...Object.entries(runtimeBoardStateAtSnapshot)
            .filter(([, board]) => board.dirty)
            .map(([boardId]) => boardId),
        ])
    const activeRuntimeDocument = document
      ? runtimeBoardStateAtSnapshot[document.id]?.document
      : null
    const activeDocumentChanged = !!document && (
      !activeRuntimeDocument || getDocumentSignature(activeRuntimeDocument) !== getDocumentSignature(document)
    )
    if (document && (documentContentDirtyRef.current || activeDocumentChanged)) {
      dirtyBoardIds.add(document.id)
    }
    const savingDocuments = documents.map((candidate) =>
      dirtyBoardIds.has(candidate.id) ? structuredClone(candidate) : candidate,
    )
    const savingActiveDocument = document
      ? savingDocuments.find((candidate) => candidate.id === document.id) ?? structuredClone(document)
      : null
    const sourceAssetDirectoryHandle = options?.saveAs ? workspaceDirectoryHandleRef.current : null
    const sourceAssetIds = sourceAssetDirectoryHandle
      ? await readProjectAssetIdsFromDirectory(sourceAssetDirectoryHandle)
      : null
    const allImageAssetIds = Array.from(new Set([
      ...collectProjectImageAssetIds(project),
      ...(sourceAssetIds?.imageIds ?? []),
    ]))
    let savingBinaryAssets: PortableProjectBinaryAssetRecord[]
    try { savingBinaryAssets = await collectAudioAssetsForSave(project, persistedBinaryAssetsRef.current) }
    catch (error) { return buildLinkedProjectSaveFailure(saveMode, saveRevision, 'write-assets', error) }
    if (!canApplySaveResult()) return buildLinkedProjectSaveFailure(saveMode, saveRevision, 'write-assets', new Error('音频归档时项目已切换。'))
    const binaryAssetIds = new Set(savingBinaryAssets.map((asset) => asset.id))
    if (!options?.saveAs) savingBinaryAssets = savingBinaryAssets.filter(asset => !persistedBinaryAssetIdsRef.current.has(asset.id))
    const allVideoAssetIds = Array.from(new Set([
      ...collectProjectVideoAssetIds(project),
      ...(sourceAssetIds?.videoIds ?? []),
    ])).filter((assetId) => !binaryAssetIds.has(assetId))
    const stagingProjectId = projectIdRef.current || projectId
    const savingAssetStaging = snapshotProjectAssetStaging({
      projectId: stagingProjectId,
      referencedImageAssetIds: allImageAssetIds,
      referencedVideoAssetIds: allVideoAssetIds,
    })
    const {
      imageAssetIds,
      videoAssetIds,
    } = selectProjectAssetIdsForSave({
      saveKind: options?.saveAs ? 'full-copy' : 'incremental',
      referencedImageAssetIds: allImageAssetIds,
      referencedVideoAssetIds: allVideoAssetIds,
      stagingSnapshot: savingAssetStaging,
    })
    savePerf.updateContext({
      projectId: project.id,
      activeBoardId: document?.id ?? activeFlowId,
      boardCount: documents.length,
      assetCount: imageAssetIds.length + videoAssetIds.length,
      imageAssetCount: imageAssetIds.length,
      videoAssetCount: videoAssetIds.length,
      changedBoardCount: dirtyBoardIds.size,
      changedAssetCount: imageAssetIds.length + videoAssetIds.length,
      requestRevision: saveRevision,
      expectedPreviousPersistenceRevision,
      targetPersistenceRevision,
    })

    try {
      if (shouldSkipIncrementalProjectSave({
        saveAs: !!options?.saveAs,
        dirtyBoardCount: dirtyBoardIds.size,
        stagedAssetCount: imageAssetIds.length + videoAssetIds.length,
        projectStructureDirty: projectStructureDirtyRef.current,
      })) {
        savePerf.skip('saveCurrentProject', { reason: 'no-incremental-changes' })
        savePerf.updateContext({
          dirtyBoardCount: 0,
          writtenBoardCount: 0,
          stagedAssetCount: 0,
          writtenAssetCount: 0,
          skippedExistingAssetCount: 0,
          bytesWritten: 0,
        })
        saveCompleted = true
        return {
          status: 'success',
          ok: true,
          mode: saveMode,
          saveRevision,
          errors: [],
        }
      }
      if (document) {
        const currentRuntimeDocument = runtimeKernelRef.current.getState().boardState[document.id]?.document
        if (!currentRuntimeDocument || getDocumentSignature(currentRuntimeDocument) !== getDocumentSignature(document)) {
          savePerf.measureSync('stage-active-document-cache', () => {
            runtimeKernelRef.current.dispatchRuntimeAction({
              type: 'UPDATE_BOARD',
              document,
              markDirty: true,
            })
          }, {
            activeBoardId: document.id,
          })
        } else {
          savePerf.skip('stage-active-document-cache', { reason: 'runtime-current' })
        }
      }
      boardRevisionsAtSaveStart = Object.fromEntries(
        Object.entries(runtimeKernelRef.current.getState().boardState).map(([boardId, board]) => [boardId, board.revision]),
      )
      if (document) {
        logNodePositionDiagnostic('SAVE_START', {
          boardId: document.id,
          revision: targetPersistenceRevision,
          nodeIds: dragDiagnosticNodeIdsRef.current,
          nodes: document.nodes,
          details: { requestRevision: saveRevision },
        })
      }

      if (isTauriDesktop) {
        const sourceHostProjectRoot = workspaceProjectRootRef.current
        let hostProjectRoot = options?.saveAs ? null : sourceHostProjectRoot
        let hostDirectoryName = workspaceDirectoryName
        let hostManifestPath = options?.saveAs ? '' : workspaceHostManifestPathRef.current
        let hostDirectorySelectionError: LinkedProjectSaveError | null = null

        if (!hostProjectRoot && saveMode !== 'auto' && options?.allowDirectoryPicker !== false) {
          const selection = await savePerf.measure('select-host-workspace-directory', () => selectHostWorkspaceDirectory({
            announce: false,
            link: !options?.saveAs,
          }))

          if (selection) {
            hostProjectRoot = selection.projectRoot
            hostDirectoryName = selection.name
            hostManifestPath = ''
          } else {
            hostDirectorySelectionError = lastHostDirectorySelectionErrorRef.current
          }
        }

        if (!hostProjectRoot) {
          savePerf.skip('saveCurrentProjectToHost', {
            reason: 'no-project-root-token',
          })
          if (saveMode !== 'auto' && canApplySaveResult()) {
            setLocalFileMessage(formatWebSaveFailureMessage({
              kind: webSaveCapability.status === 'unsupported' && webSaveCapability.reason === 'tauri-runtime'
                ? 'tauri-baseline'
                : 'directory-lost',
              capability: webSaveCapability,
            }))
          }
          if (saveMode === 'auto') {
            setAutosaveStatus({ kind: 'failed', message: 'Project root is not available' })
          }
          if (hostDirectorySelectionError) {
            return {
              status: 'failed',
              ok: false,
              mode: saveMode,
              saveRevision,
              errors: [hostDirectorySelectionError],
            }
          }
          return buildLinkedProjectSaveFailure(
            saveMode,
            saveRevision,
            'resolve-project-directory',
            new Error('Project root is not available'),
          )
        }

        let imageAssets: StoredImageAssetRecord[] | undefined
        let videoAssets: PortableVideoAssetRecord[] | undefined
        const saveWarnings: SaveWarning[] = []

        if (imageAssetIds.length > 0 || videoAssetIds.length > 0) {
          try {
            if (options?.saveAs && sourceHostProjectRoot) {
              const sourceAssets = await loadHostProjectAssetsById({
                host: desktopHost,
                projectRoot: sourceHostProjectRoot,
                imageAssetIds,
                videoAssetIds,
              })
              if (sourceAssets.imageAssets.length > 0) {
                await importImageAssetBundle(sourceAssets.imageAssets)
              }
              if (sourceAssets.videoAssets.length > 0) {
                await importVideoAssetBundle(sourceAssets.videoAssets)
              }
            }
            const assetArchive = await savePerf.measure(
              'exportDirtyProjectAssets',
              async () => {
                const [nextImageAssets, nextVideoAssets] = await Promise.all([
                  imageAssetIds.length > 0 ? exportImageAssetBundle(imageAssetIds) : Promise.resolve([]),
                  videoAssetIds.length > 0 ? exportVideoAssetBundle(videoAssetIds) : Promise.resolve([]),
                ])

                assertProjectAssetArchiveComplete({
                  imageAssetIds,
                  imageAssets: nextImageAssets,
                  videoAssetIds,
                  videoAssets: nextVideoAssets,
                })

                return {
                  imageAssets: nextImageAssets,
                  videoAssets: nextVideoAssets,
                }
              },
              {
                imageAssetCount: imageAssetIds.length,
                videoAssetCount: videoAssetIds.length,
              },
            )
            imageAssets = assetArchive.imageAssets
            videoAssets = assetArchive.videoAssets
          } catch (error) {
            const failureMessage = error instanceof Error ? error.message : 'Project asset export failed'
            setLocalFileMessage(formatWebSaveFailureMessage({
              kind: 'write-failed',
              detail: failureMessage,
            }))
            if (saveMode === 'auto') {
              setAutosaveStatus({ kind: 'failed', message: failureMessage })
            }
            return {
              status: 'failed',
              ok: false,
              mode: saveMode,
              saveRevision,
              errors: [buildLinkedProjectSaveError('write-assets', error)],
            }
          }
        } else {
          savePerf.skip('exportDirtyProjectAssets', {
            reason: 'no-dirty-assets',
            imageAssetCount: 0,
            videoAssetCount: 0,
          })
        }

        const saveResult = await savePerf.measure(
          'saveCurrentProjectToHost',
          () => saveCurrentProjectToHost({
            host: desktopHost,
            projectRoot: hostProjectRoot,
            manifestPath: hostManifestPath || undefined,
            projectId: project.id,
            projectTitle: project.title,
            activeBoardId: document?.id ?? activeFlowId,
            activeDocument: savingActiveDocument,
            allDocuments: savingDocuments,
            folders: flowFolders,
            boardSummaries,
            boardPathMap: directoryRuntimeState?.boardPathById,
            imageAssets,
            videoAssets,
            binaryAssets: savingBinaryAssets,
            dirtyBoardIds: Array.from(dirtyBoardIds),
            saveKind: options?.saveAs ? 'full-copy' : 'incremental',
            revision: targetPersistenceRevision,
            expectedPreviousRevision: expectedPreviousPersistenceRevision,
            warnings: saveWarnings,
            perfLogger: savePerf,
          }),
          {
            boardCount: documents.length,
            imageAssetCount: imageAssets?.length ?? 0,
            videoAssetCount: videoAssets?.length ?? 0,
          },
        )

        if (!saveResult.ok) {
          if (canApplySaveResult()) {
            setLocalFileMessage(formatSaveFailureMessage(saveResult))
          }
          if (saveMode === 'auto' && canApplySaveResult()) {
            setAutosaveStatus({ kind: 'failed', message: formatSaveFailureMessage(saveResult) })
          }
          savePerf.updateContext({
            failureStage: saveResult.stage,
            failurePath: saveResult.path,
          })
          return buildLinkedProjectSaveResultFromService(saveMode, saveRevision, saveResult)
        }

        if (options?.saveAs) {
          try {
            const reloadedProject = await loadProjectFromHostRoot({
              assetScope: 'none',
              host: desktopHost,
              projectRoot: hostProjectRoot,
              directoryName: hostDirectoryName,
              manifestPath: saveResult.manifestPath,
            })
            if (
              reloadedProject.snapshot.id !== project.id ||
              reloadedProject.snapshot.boards.length !== project.boards.length ||
              savingBinaryAssets.some(asset => !(reloadedProject.binaryAssets ?? []).some(saved => saved.id === asset.id))
            ) {
              throw new Error('另存为目录完整重载验证失败。')
            }
            const reloadedAssets = await loadHostProjectAssetsById({
              host: desktopHost,
              projectRoot: hostProjectRoot,
              imageAssetIds,
              videoAssetIds,
            })
            assertProjectAssetArchiveComplete({
              imageAssetIds,
              imageAssets: reloadedAssets.imageAssets,
              videoAssetIds,
              videoAssets: reloadedAssets.videoAssets,
            })
          } catch (error) {
            return buildLinkedProjectSaveFailure(saveMode, saveRevision, 'verify-save-as', error)
          }
        }

        savePerf.updateContext(saveResult.performance)
        if (canApplySaveResult()) {
          const records = new Map(persistedBinaryAssetsRef.current.map(asset => [asset.id, asset]))
          for (const asset of savingBinaryAssets) { records.set(asset.id, asset); persistedBinaryAssetIdsRef.current.add(asset.id) }
          persistedBinaryAssetsRef.current = Array.from(records.values())
        }
        acknowledgeProjectAssetStaging(savingAssetStaging)
        for (const assetId of imageAssetIds) persistedImageAssetIdsRef.current.add(assetId)
        for (const assetId of videoAssetIds) persistedVideoAssetIdsRef.current.add(assetId)

        if (!canApplySaveResult()) {
          return {
            status: 'success',
            ok: true,
            mode: saveMode,
            saveRevision,
            errors: [],
            stale: true,
          }
        }

        const savedDocumentsById = savePerf.measureSync(
          'build-saved-document-map',
          () => new Map(saveResult.documents.map((savedDocument) => [savedDocument.id, savedDocument])),
          {
            boardCount: saveResult.documents.length,
          },
        )
        const savedBoards: StoredFlowProjectSnapshot['boards'] = []

        savePerf.measureSync('build-saved-project-boards', () => {
          for (const summary of boardSummaries) {
            const savedDocument = savedDocumentsById.get(summary.id)

            if (!savedDocument) {
              continue
            }

            savedBoards.push({
              summary: {
                ...summary,
                title: savedDocument.title,
                updatedAt: savedDocument.updatedAt,
                canvasColor: savedDocument.canvasColor,
                nodeCount: savedDocument.nodes.length,
                edgeCount: savedDocument.edges.length,
              },
              document: savedDocument,
            })
          }

          for (const savedDocument of saveResult.documents) {
            if (!savedBoards.some((board) => board.document.id === savedDocument.id)) {
              savedBoards.push({
                summary: buildBoardSummaryFromDocument(savedDocument, {
                  order: savedBoards.length,
                }),
                document: savedDocument,
              })
            }
          }
        })

        const savedProject: StoredFlowProjectSnapshot = {
          id: saveResult.projectId,
          title: saveResult.projectTitle,
          updatedAt: saveResult.manifest.updatedAt,
          lastFlowId: saveResult.activeBoardId,
          folders: flowFolders,
          boards: savedBoards,
        }
        const canMarkSaveClean = projectSaveSession.revision === saveRevision
        const reconciledProject = reconcileSavedProjectWithRuntime({
          savedProject,
          currentProject: currentStructureForResult(),
          sourceProjectId: requestContext?.projectId ?? projectId,
          savedBoardIds: saveResult.savedBoardIds,
          boardRevisionsAtSaveStart,
          currentBoardState: runtimeKernelRef.current.getState().boardState,
        })
        const projectForRuntime = reconciledProject.project
        const savedBoardIdSet = new Set(reconciledProject.cleanSavedBoardIds)
        const reconciledActiveDocument = projectForRuntime.boards.find((board) => board.document.id === document?.id)?.document
        if (reconciledActiveDocument) {
          logNodePositionDiagnostic('SAVE_RECONCILE', {
            boardId: reconciledActiveDocument.id,
            revision: targetPersistenceRevision,
            nodeIds: dragDiagnosticNodeIdsRef.current,
            nodes: reconciledActiveDocument.nodes,
            details: {
              requestRevision: saveRevision,
              runtimeRevisionAtStart: boardRevisionsAtSaveStart[reconciledActiveDocument.id],
              runtimeRevisionNow: runtimeKernelRef.current.getState().boardState[reconciledActiveDocument.id]?.revision,
            },
          })
        }

        await savePerf.measure('update-host-project-link', async () => {
          await deleteWorkspaceDirectoryHandle()
          await deleteProjectFileHandle()
          workspaceDirectoryHandleRef.current = null
          workspaceProjectRootRef.current = hostProjectRoot
          workspaceHostManifestPathRef.current = saveResult.manifestPath
        })

        const nextDirectoryName = hostDirectoryName || workspaceDirectoryName || 'Desktop project'
        const nextPathLabel = buildLinkedFileLabel(saveResult.manifestPath, nextDirectoryName)
        savePerf.measureSync('update-directory-runtime-state', () => {
          onDirectoryRuntimeLoad?.({
            boardRuntimeById: Object.fromEntries(
              projectForRuntime.boards.map((board) => [
                board.document.id,
                (() => {
                  const currentRuntimeBoard = runtimeKernelRef.current.getState().boardState[board.document.id]
                  const wasDirty = currentRuntimeBoard?.dirty
                    ?? directoryRuntimeState?.boardRuntimeById[board.document.id]?.dirty
                    ?? false
                  const wasSavedThisRun = savedBoardIdSet.has(board.document.id)
                  const dirty = (!canMarkSaveClean && board.document.id === document?.id) || (!wasSavedThisRun && wasDirty)
                  const savedAt = Number.isFinite(Date.parse(board.document.updatedAt))
                    ? Date.parse(board.document.updatedAt)
                    : Date.now()

                  return {
                    doc: board.document,
                    dirty,
                    lastSavedAt: wasSavedThisRun && !dirty
                      ? savedAt
                      : currentRuntimeBoard?.lastSavedAt
                        ?? directoryRuntimeState?.boardRuntimeById[board.document.id]?.lastSavedAt,
                  }
                })(),
              ]),
            ),
            boardPathById: saveResult.boardPathMap,
          })
          onProjectSnapshotReplace?.(projectForRuntime)
        })
        savePerf.measureSync('apply-runtime-save-result', () => {
          runtimeKernelRef.current.dispatchRuntimeAction({
            type: 'APPLY_SAVE_RESULT',
            documents: projectForRuntime.boards
              .filter((board) => savedBoardIdSet.has(board.document.id) || (!canMarkSaveClean && board.document.id === document?.id))
              .map((board) => board.document),
            savedBoardIds: reconciledProject.cleanSavedBoardIds,
            snapshot: projectForRuntime,
          })
        }, {
          boardCount: savedBoardIdSet.size,
        })
        savePerf.measureSync('update-ui-state', () => {
          setWorkspaceDirectoryHandleState(null)
          setWorkspaceProjectRoot(hostProjectRoot)
          setWorkspaceHostManifestPath(saveResult.manifestPath)
          setWorkspaceDirectoryName(nextDirectoryName)
          setLocalFileHandleState(null)
          setLocalFileName(nextPathLabel)
          setLocalFilePathLabel(nextPathLabel)
          registerCollaborationPromotion(requestContext?.projectId ?? projectId, projectForRuntime)
        setProjectId(projectForRuntime.id)
          setProjectTitle(projectForRuntime.title)
        })
        if (document) {
          lastPersistedSignatureRef.current = getDocumentSignature(document)
          lastPersistedContentSignatureRef.current = getDocumentContentSignature(document)
        }
        projectSaveSession.persistedRevision = saveResult.manifest.revision
        if (canMarkSaveClean) {
          setAutosaveStatus({ kind: 'idle' })
          lastPersistedRevisionRef.current = saveRevision
          saveInFlightRevisionRef.current = null
          autosaveStartedAtRef.current = null
          autosavePendingInteractionRef.current = false
          hasUnsavedChangesRef.current = false
          documentContentDirtyRef.current = false
          projectStructureDirtyRef.current = false
        } else {
          lastPersistedRevisionRef.current = saveRevision
          saveInFlightRevisionRef.current = null
          keepDocumentDirty()
        }
        setLastSavedAt(document?.updatedAt ?? projectForRuntime.updatedAt)
        onLocalFileStateChange?.({
          projectId: projectForRuntime.id,
          fileName: nextPathLabel,
          lastFlowId: hasActiveBoard ? activeFlowId : undefined,
        })
        const assetWarningMessage = buildAssetWarningMessage(saveResult.warnings)
        savePerf.measureSync('update-save-message', () => {
          setLocalFileMessage(
            !canMarkSaveClean
              ? `Saved desktop project to: ${nextPathLabel}; newer edits arrived during save, saving latest content.`
              : assetWarningMessage
                ? `Saved desktop project to: ${nextPathLabel}; active board written to ${saveResult.activeBoardPath}; boards saved: ${saveResult.savedBoardCount}; asset warnings: ${saveResult.warnings.length}: ${assetWarningMessage}`
                : `Saved desktop project to: ${nextPathLabel}; active board written to ${saveResult.activeBoardPath}; boards saved: ${saveResult.savedBoardCount}`,
          )
          if (saveMode === 'auto' && canMarkSaveClean) {
            setAutosaveStatus({ kind: 'idle' })
          }
        })

        if (transientProjectLaunch && hasActiveBoard) {
          onNavigateToBoard?.(activeFlowId, true)
        }
        autosaveConflictRef.current = false
        if (reconciledActiveDocument) {
          logNodePositionDiagnostic('SAVE_SUCCESS', {
            boardId: reconciledActiveDocument.id,
            revision: saveResult.manifest.revision,
            nodeIds: dragDiagnosticNodeIdsRef.current,
            nodes: reconciledActiveDocument.nodes,
            details: { requestRevision: saveRevision },
          })
        }
        saveCompleted = true
        return {
          status: 'success',
          ok: true,
          mode: saveMode,
          saveRevision,
          errors: [],
          stale: !canMarkSaveClean,
        }
      }

      let directoryHandle = options?.directoryHandleOverride
        ?? (options?.saveAs ? null : workspaceDirectoryHandleRef.current)

      if (directoryHandle) {
        const permission = await savePerf.measure(
          'check-directory-permission',
          () => queryDirectoryWritePermission(directoryHandle as FileSystemDirectoryHandle),
        )
        if (permission !== 'granted') {
          setDirectoryBindingState({
            status: permission === 'prompt'
              ? 'permission-required'
              : permission === 'denied'
                ? 'permission-denied'
                : 'invalid-handle',
            handle: directoryHandle,
          })
          directoryHandle = null
        }
      }

      if (!directoryHandle) {
        savePerf.skip('saveCurrentProject', {
          reason: 'no-directory-handle',
        })
        return buildLinkedProjectSaveFailure(
          saveMode,
          saveRevision,
          'directory-binding-required',
          new Error('项目目录尚未关联或未获得写入权限'),
        )
      }

      if (options?.saveAs) {
        const unportableAssetReferences = findUnportableAssetReferences(project)
        if (unportableAssetReferences.length > 0) {
          const warning = formatUnportableAssetWarning(unportableAssetReferences)
          setLocalFileMessage(`保存失败：${warning}`)
          if (saveMode === 'auto') {
            setAutosaveStatus({ kind: 'failed', message: warning })
          }
          return buildLinkedProjectSaveFailure(
            saveMode,
            saveRevision,
            'unportable-assets',
            new Error(warning),
          )
        }
      }

      let imageAssets: StoredImageAssetRecord[] | undefined
      let videoAssets: PortableVideoAssetRecord[] | undefined
      const binaryAssets = savingBinaryAssets
      const saveWarnings: SaveWarning[] = []

      if (imageAssetIds.length > 0 || videoAssetIds.length > 0) {
        try {
          const assetArchive = await savePerf.measure(
            'exportDirtyProjectAssets',
            async () => {
              let [nextImageAssets, nextVideoAssets] = await Promise.all([
                imageAssetIds.length > 0 ? exportImageAssetBundle(imageAssetIds) : Promise.resolve([]),
                videoAssetIds.length > 0 ? exportVideoAssetBundle(videoAssetIds) : Promise.resolve([]),
              ])
              if (sourceAssetDirectoryHandle) {
                const stagedImageIds = new Set(savingAssetStaging.imageAssets.map(asset => asset.id))
                const stagedVideoIds = new Set(savingAssetStaging.videoAssets.map(asset => asset.id))
                const sourceAssets = await loadProjectAssetsById(sourceAssetDirectoryHandle, {
                  imageAssetIds: imageAssetIds.filter(id => !stagedImageIds.has(id)),
                  videoAssetIds: videoAssetIds.filter(id => !stagedVideoIds.has(id)),
                })
                const sourceImageIds = new Set(sourceAssets.imageAssets.map(asset => asset.id))
                const sourceVideoIds = new Set(sourceAssets.videoAssets.map(asset => asset.id))
                nextImageAssets = [...nextImageAssets.filter(asset => !sourceImageIds.has(asset.id)), ...sourceAssets.imageAssets]
                nextVideoAssets = [...nextVideoAssets.filter(asset => !sourceVideoIds.has(asset.id)), ...sourceAssets.videoAssets]
              }

              assertProjectAssetArchiveComplete({
                imageAssetIds,
                imageAssets: nextImageAssets,
                videoAssetIds,
                videoAssets: nextVideoAssets,
              })

              return {
                imageAssets: nextImageAssets,
                videoAssets: nextVideoAssets,
              }
            },
            {
              imageAssetCount: imageAssetIds.length,
              videoAssetCount: videoAssetIds.length,
            },
          )
          imageAssets = assetArchive.imageAssets
          videoAssets = assetArchive.videoAssets
        } catch (error) {
          const failureMessage = error instanceof Error ? error.message : '项目资产归档失败'
          setLocalFileMessage(formatWebSaveFailureMessage({
            kind: 'write-failed',
            detail: failureMessage,
          }))
          if (saveMode === 'auto') {
            setAutosaveStatus({ kind: 'failed', message: failureMessage })
          }
          return {
            status: 'failed',
            ok: false,
            mode: saveMode,
            saveRevision,
            errors: [buildLinkedProjectSaveError('write-assets', error)],
          }
        }
      } else {
        savePerf.skip('exportDirtyProjectAssets', {
          reason: 'no-dirty-assets',
          imageAssetCount: 0,
          videoAssetCount: 0,
        })
      }

      if (!canApplySaveResult()) {
        return buildLinkedProjectSaveFailure(saveMode, saveRevision, 'write-assets', new Error('保存会话已切换，已取消本次素材复制。'))
      }

      const saveResult = await savePerf.measure(
        'saveCurrentProject',
        () => projectLayersRef.current.write.saveCurrentProject({
          directoryHandle,
          projectId: project.id,
          projectTitle: project.title,
          activeBoardId: document?.id ?? activeFlowId,
          activeDocument: savingActiveDocument,
          allDocuments: savingDocuments,
          folders: flowFolders,
          boardSummaries,
          boardPathMap: directoryRuntimeState?.boardPathById,
          imageAssets,
          videoAssets,
          binaryAssets,
          dirtyBoardIds: Array.from(dirtyBoardIds),
          saveKind: options?.saveAs ? 'full-copy' : 'incremental',
          revision: targetPersistenceRevision,
          expectedPreviousRevision: expectedPreviousPersistenceRevision,
          warnings: saveWarnings,
          perfLogger: savePerf,
        }),
        {
          boardCount: documents.length,
          imageAssetCount: imageAssets?.length ?? 0,
          videoAssetCount: videoAssets?.length ?? 0,
          binaryAssetCount: binaryAssets?.length ?? 0,
        },
      )

      if (!saveResult.ok) {
        if (canApplySaveResult()) {
          setLocalFileMessage(formatSaveFailureMessage(saveResult))
        }
        if (saveMode === 'auto' && canApplySaveResult()) {
          setAutosaveStatus({ kind: 'failed', message: formatSaveFailureMessage(saveResult) })
        }
        savePerf.updateContext({
          failureStage: saveResult.stage,
          failurePath: saveResult.path,
        })
        return buildLinkedProjectSaveResultFromService(saveMode, saveRevision, saveResult)
      }

      if (options?.saveAs) {
        const reopenResult = await projectLayersRef.current.read.openProjectDirectory(directoryHandle, {
          skipPermissionCheck: true,
          expectedProjectId: project.id,
          expectedFlowId: document?.id ?? activeFlowId,
        })
        if (reopenResult.status !== 'success') {
          return buildLinkedProjectSaveFailure(
            saveMode,
            saveRevision,
            'verify-save-as',
            new Error('另存为目录完整重载验证失败，当前项目目录未切换。'),
          )
        }
        const reloadedImageIds = new Set(reopenResult.project.imageAssets.map((asset) => asset.id))
        const reloadedVideoIds = new Set(reopenResult.project.videoAssets.map((asset) => asset.id))
        const reloadedBinaryIds = new Set((reopenResult.project.binaryAssets ?? []).map((asset) => asset.id))
        if (
          reopenResult.project.snapshot.boards.length !== project.boards.length ||
          imageAssetIds.some((assetId) => !reloadedImageIds.has(assetId)) ||
          videoAssetIds.some((assetId) => !reloadedVideoIds.has(assetId))
          || (binaryAssets ?? []).some((asset) => !reloadedBinaryIds.has(asset.id))
        ) {
          return buildLinkedProjectSaveFailure(
            saveMode,
            saveRevision,
            'verify-save-as',
            new Error('另存为目录缺少白板或引用资产，当前项目目录未切换。'),
          )
        }
      }

      savePerf.updateContext(saveResult.performance)
      if (canApplySaveResult()) {
        const records = new Map(persistedBinaryAssetsRef.current.map(asset => [asset.id, asset]))
        for (const asset of savingBinaryAssets) { records.set(asset.id, asset); persistedBinaryAssetIdsRef.current.add(asset.id) }
        persistedBinaryAssetsRef.current = Array.from(records.values())
      }
      acknowledgeProjectAssetStaging(savingAssetStaging)
      for (const assetId of imageAssetIds) persistedImageAssetIdsRef.current.add(assetId)
      for (const assetId of videoAssetIds) persistedVideoAssetIdsRef.current.add(assetId)

      const savedDocumentsById = savePerf.measureSync(
        'build-saved-document-map',
        () => new Map(saveResult.documents.map((savedDocument) => [savedDocument.id, savedDocument])),
        {
          boardCount: saveResult.documents.length,
        },
      )
      const savedBoards: StoredFlowProjectSnapshot['boards'] = []

      savePerf.measureSync('build-saved-project-boards', () => {
        for (const summary of boardSummaries) {
          const savedDocument = savedDocumentsById.get(summary.id)

          if (!savedDocument) {
            continue
          }

          savedBoards.push({
            summary: {
              ...summary,
              title: savedDocument.title,
              updatedAt: savedDocument.updatedAt,
              canvasColor: savedDocument.canvasColor,
              nodeCount: savedDocument.nodes.length,
              edgeCount: savedDocument.edges.length,
            },
            document: savedDocument,
          })
        }

        for (const savedDocument of saveResult.documents) {
          if (!savedBoards.some((board) => board.document.id === savedDocument.id)) {
            savedBoards.push({
              summary: buildBoardSummaryFromDocument(savedDocument, {
                order: savedBoards.length,
              }),
              document: savedDocument,
            })
          }
        }
      })

      const savedProject: StoredFlowProjectSnapshot = {
        id: saveResult.projectId,
        title: saveResult.projectTitle,
        updatedAt: saveResult.manifest.updatedAt,
        lastFlowId: saveResult.activeBoardId,
        folders: flowFolders,
        boards: savedBoards,
      }

      if (!canApplySaveResult()) {
        return {
          status: 'success',
          ok: true,
          mode: saveMode,
          saveRevision,
          errors: [],
          stale: true,
        }
      }
      const canMarkSaveClean = projectSaveSession.revision === saveRevision
      const reconciledProject = reconcileSavedProjectWithRuntime({
        savedProject,
        currentProject: currentStructureForResult(),
          sourceProjectId: requestContext?.projectId ?? projectId,
        savedBoardIds: saveResult.savedBoardIds,
        boardRevisionsAtSaveStart,
        currentBoardState: runtimeKernelRef.current.getState().boardState,
      })
      const projectForRuntime = reconciledProject.project
      const savedBoardIdSet = new Set(reconciledProject.cleanSavedBoardIds)
      const reconciledActiveDocument = projectForRuntime.boards.find((board) => board.document.id === document?.id)?.document
      if (reconciledActiveDocument) {
        logNodePositionDiagnostic('SAVE_RECONCILE', {
          boardId: reconciledActiveDocument.id,
          revision: targetPersistenceRevision,
          nodeIds: dragDiagnosticNodeIdsRef.current,
          nodes: reconciledActiveDocument.nodes,
          details: {
            requestRevision: saveRevision,
            runtimeRevisionAtStart: boardRevisionsAtSaveStart[reconciledActiveDocument.id],
            runtimeRevisionNow: runtimeKernelRef.current.getState().boardState[reconciledActiveDocument.id]?.revision,
          },
        })
      }

      const nextPathLabel = buildLinkedFileLabel(saveResult.manifestHandle.name, directoryHandle.name)
      const { handleRegistration, recentRegistration } = await savePerf.measure('update-recent-project', async () => {
        await setProjectFileHandle(saveResult.manifestHandle)
        await setRecentProjectFileHandle(saveResult.projectId, saveResult.manifestHandle)
        workspaceDirectoryHandleRef.current = directoryHandle
        return registerProjectDirectoryBinding({
          projectId: saveResult.projectId,
          handle: directoryHandle,
          registerRecent: () => onLocalFileStateChange?.({
            projectId: projectForRuntime.id,
            fileName: nextPathLabel,
            lastFlowId: hasActiveBoard ? activeFlowId : undefined,
          }) ?? {
            status: 'registered' as const,
            entries: [],
            wasMissing: false,
          },
        })
      })

      const registrationDiagnostics = [
        handleRegistration.status === 'storage-error'
          ? `per-project handle 写入失败：${handleRegistration.error.message}`
          : '',
        recentRegistration?.status === 'storage-error'
          ? `最近项目注册写入失败：${recentRegistration.error.message}`
          : '',
      ].filter(Boolean)
      savePerf.measureSync('update-directory-runtime-state', () => {
        onDirectoryRuntimeLoad?.({
          directoryBinding: {
            projectId: projectForRuntime.id,
            handle: directoryHandle,
            manifestHandle: saveResult.manifestHandle,
            updatedAt: projectForRuntime.updatedAt,
          },
          boardRuntimeById: Object.fromEntries(
            projectForRuntime.boards.map((board) => [
              board.document.id,
              (() => {
                const currentRuntimeBoard = runtimeKernelRef.current.getState().boardState[board.document.id]
                const wasDirty = currentRuntimeBoard?.dirty
                  ?? directoryRuntimeState?.boardRuntimeById[board.document.id]?.dirty
                  ?? false
                const wasSavedThisRun = savedBoardIdSet.has(board.document.id)
                const dirty = (!canMarkSaveClean && board.document.id === document?.id) || (!wasSavedThisRun && wasDirty)
                const savedAt = Number.isFinite(Date.parse(board.document.updatedAt))
                  ? Date.parse(board.document.updatedAt)
                  : Date.now()

                return {
                  doc: board.document,
                  dirty,
                  lastSavedAt: wasSavedThisRun && !dirty
                    ? savedAt
                    : currentRuntimeBoard?.lastSavedAt
                      ?? directoryRuntimeState?.boardRuntimeById[board.document.id]?.lastSavedAt,
                }
              })(),
            ]),
          ),
          boardPathById: saveResult.boardPathMap,
        })
        onProjectSnapshotReplace?.(projectForRuntime)
      })
      savePerf.measureSync('apply-runtime-save-result', () => {
        runtimeKernelRef.current.dispatchRuntimeAction({
          type: 'APPLY_SAVE_RESULT',
          documents: projectForRuntime.boards
            .filter((board) => savedBoardIdSet.has(board.document.id) || (!canMarkSaveClean && board.document.id === document?.id))
            .map((board) => board.document),
          savedBoardIds: reconciledProject.cleanSavedBoardIds,
          snapshot: projectForRuntime,
        })
      }, {
        boardCount: savedBoardIdSet.size,
      })
      savePerf.measureSync('update-ui-state', () => {
        setWorkspaceDirectoryHandleState(directoryHandle)
        setDirectoryBindingState({ status: 'linked', handle: directoryHandle })
        setWorkspaceDirectoryName(directoryHandle.name)
        setLocalFileHandleState(saveResult.manifestHandle)
        setLocalFileName(nextPathLabel)
        setLocalFilePathLabel(nextPathLabel)
        registerCollaborationPromotion(requestContext?.projectId ?? projectId, projectForRuntime)
        setProjectId(projectForRuntime.id)
        setProjectTitle(projectForRuntime.title)
        writePersistedProjectInfo({
          id: projectForRuntime.id,
          title: projectForRuntime.title,
        })
      })
      if (document) {
        lastPersistedSignatureRef.current = getDocumentSignature(document)
        lastPersistedContentSignatureRef.current = getDocumentContentSignature(document)
      }
      projectSaveSession.persistedRevision = saveResult.manifest.revision
      if (canMarkSaveClean) {
        setAutosaveStatus({ kind: 'idle' })
        lastPersistedRevisionRef.current = saveRevision
        saveInFlightRevisionRef.current = null
        autosaveStartedAtRef.current = null
        autosavePendingInteractionRef.current = false
        hasUnsavedChangesRef.current = false
        documentContentDirtyRef.current = false
        projectStructureDirtyRef.current = false
        if (projectLayersRef.current.recovery.clearBrowserRecoverySnapshot(projectForRuntime.id)) {
          setLastRecoveryAt(null)
        }
      } else {
        lastPersistedRevisionRef.current = saveRevision
        saveInFlightRevisionRef.current = null
        keepDocumentDirty()
      }
      setLastSavedAt(document?.updatedAt ?? projectForRuntime.updatedAt)
      const assetWarningMessage = buildAssetWarningMessage(saveResult.warnings)
      savePerf.measureSync('update-save-message', () => {
        const saveMessage = !canMarkSaveClean
            ? `Saved project to: ${nextPathLabel}; newer edits arrived during save, saving latest content.`
            : assetWarningMessage
              ? `Saved project to: ${nextPathLabel}; active board written to ${saveResult.activeBoardPath}; boards saved: ${saveResult.savedBoardCount}; asset warnings: ${saveResult.warnings.length}: ${assetWarningMessage}`
              : `Saved project to: ${nextPathLabel}; active board written to ${saveResult.activeBoardPath}; boards saved: ${saveResult.savedBoardCount}`
        setLocalFileMessage([saveMessage, ...registrationDiagnostics].join('\n'))
        if (saveMode === 'auto' && canMarkSaveClean) {
          setAutosaveStatus({ kind: 'idle' })
        }
      })

      if (transientProjectLaunch && hasActiveBoard) {
        onNavigateToBoard?.(activeFlowId, true)
      }
      autosaveConflictRef.current = false
      if (reconciledActiveDocument) {
        logNodePositionDiagnostic('SAVE_SUCCESS', {
          boardId: reconciledActiveDocument.id,
          revision: saveResult.manifest.revision,
          nodeIds: dragDiagnosticNodeIdsRef.current,
          nodes: reconciledActiveDocument.nodes,
          details: { requestRevision: saveRevision },
        })
      }
      saveCompleted = true
      return {
        status: 'success',
        ok: true,
        mode: saveMode,
        saveRevision,
        errors: [],
        stale: !canMarkSaveClean,
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        if (canApplySaveResult()) {
          setLocalFileMessage(formatWebSaveFailureMessage({ kind: 'cancelled' }))
        }
        return buildLinkedProjectSaveFailure(saveMode, saveRevision, 'save-aborted', error)
      }

      console.warn('[flow-whiteboard] save project directory failed', error)
      if (canApplySaveResult()) {
        setLocalFileMessage(formatWebSaveFailureMessage({
          kind: 'unknown',
          detail: error instanceof Error ? error.message : undefined,
        }))
      }
      if (saveMode === 'auto' && canApplySaveResult()) {
        setAutosaveStatus({
          kind: 'failed',
          message: formatWebSaveFailureMessage({
            kind: 'unknown',
            detail: error instanceof Error ? error.message : undefined,
          }),
        })
      }
      return buildLinkedProjectSaveFailure(saveMode, saveRevision, 'save-project', error)
    } finally {
      if (ownsPerfLogger) {
        savePerf.end({ ok: saveCompleted })
      }
    }
  }, [documentRevisionRef, getCurrentProjectSnapshot, buildProjectSnapshot, projectId, activeFlowId, directoryRuntimeState?.boardRuntimeById, directoryRuntimeState?.boardPathById, documentContentDirtyRef, isTauriDesktop, projectRuntimeMode, transientProjectLaunch, projectStructureDirtyRef, hasActiveBoard, autosaveConflictRef, workspaceDirectoryName, onLocalFileStateChange, selectHostWorkspaceDirectory, webSaveCapability, desktopHost, onDirectoryRuntimeLoad, onProjectSnapshotReplace, registerCollaborationPromotion, lastPersistedRevisionRef, saveInFlightRevisionRef, autosaveStartedAtRef, autosavePendingInteractionRef, hasUnsavedChangesRef, keepDocumentDirty, onNavigateToBoard])

  const persistProjectToLinkedFile = useCallback((options?: PersistProjectToLinkedFileOptions): Promise<LinkedProjectSaveResult> => {
    const saveRevision = projectSaveSession.revision
    const saveMode = options?.mode ?? 'manual'
    const requestProjectId = projectIdRef.current || projectId
    const requestBoardId = activeFlowIdRef.current || activeFlowId || 'no-active-board'
    const requestGeneration = projectSaveSession.generation
    const sessionId = currentSaveSessionId()
    const snapshotId = `${requestGeneration}:${requestProjectId}:${requestBoardId}:${saveRevision}:${saveMode}`

    saveInFlightRevisionRef.current = saveRevision

    const savePromise = saveCoordinatorRef.current.request({
      projectId: requestProjectId,
      sessionId,
      boardId: requestBoardId,
      revision: saveRevision,
      snapshotId,
      operationKey: options?.saveAs ? `save-as:${nanoid(12)}` : undefined,
      mode: saveMode,
      resolveConflict: options?.saveAs === true,
      isCurrent: () => isCurrentSaveSession(requestProjectId, sessionId),
      run: async (pending: PendingSave) => {
        if (!isCurrentSaveSession(requestProjectId, sessionId)) {
          return { ...buildLinkedProjectSaveFailure(
            pending.mode === 'structure' ? 'manual' : pending.mode,
            pending.revision,
            'save-project',
            new Error('保存会话已切换'),
          ), stale: true }
        }
        const result = await performProjectSave({
          ...options,
          mode: pending.mode === 'structure' ? 'manual' : pending.mode,
        }, pending.revision, {
          projectId: pending.projectId,
          generation: requestGeneration,
        })
        const firstError = result.errors[0]

        if (isCurrentSaveSession(requestProjectId, sessionId) && result.status !== 'success' && firstError) {
          logSaveFailureDiagnostic(firstError)
          const message = formatSaveFailureMessage(firstError, webSaveCapability)
          setLocalFileMessage(message)
          if (firstError.stage === 'revision-conflict' || firstError.code === 'revision-conflict') {
            if (autosaveTimerRef.current) {
              window.clearTimeout(autosaveTimerRef.current)
              autosaveTimerRef.current = null
            }
            autosaveConflictRef.current = true
            autosaveStartedAtRef.current = null
            autosavePendingInteractionRef.current = false
            hasUnsavedChangesRef.current = true
            setAutosaveStatus({ kind: 'conflict', message })
          }
        }

        if (saveInFlightRevisionRef.current === pending.revision) {
          saveInFlightRevisionRef.current = null
        }

        if (isCurrentSaveSession(requestProjectId, sessionId) && result.status === 'success' && projectSaveSession.revision !== result.saveRevision) {
          keepDocumentDirty()
          setAutosaveStatus({ kind: 'deferred', reason: 'newer-edits' })
          window.setTimeout(() => {
            void (latestProjectSaveRequest ?? persistProjectToLinkedFile)({
              mode: 'auto',
              allowDirectoryPicker: false,
              perfLabel: 'autosave',
            })
          }, 0)
        }

        return result
      },
    })

    return savePromise.finally(() => {
      if (saveInFlightRevisionRef.current === saveRevision) {
        saveInFlightRevisionRef.current = null
      }
    })
  }, [activeFlowId, autosaveConflictRef, autosavePendingInteractionRef, autosaveStartedAtRef, autosaveTimerRef, hasUnsavedChangesRef, keepDocumentDirty, performProjectSave, projectId, saveCoordinatorRef, saveInFlightRevisionRef, webSaveCapability])
  latestProjectSaveRequest = persistProjectToLinkedFile

  const saveWebProjectSession = useCallback((
    reason: WebProjectSaveReason,
    options?: Omit<PersistProjectToLinkedFileOptions, 'mode'>,
  ) => {
    const mode = reason === 'autosave' ? 'auto' : 'manual'
    if (isTauriDesktop) {
      return Promise.resolve(buildLinkedProjectSaveFailure(
        mode,
        documentRevisionRef.current,
        'resolve-project-directory',
        new Error('Tauri 项目持久化已暂停维护；当前仅支持 Web File System Access 保存。'),
      ))
    }
    return persistProjectToLinkedFile({
      ...options,
      mode,
      perfLabel: options?.perfLabel
        ?? (reason === 'autosave'
          ? 'autosave'
          : reason === 'board-switch'
            ? 'save-before-board-switch'
            : 'manual-save'),
    })
  }, [documentRevisionRef, isTauriDesktop, persistProjectToLinkedFile])

  const handleSaveProjectIfLinked = useCallback(async () => {
    const directoryHandle = directoryBindingState.status === 'linked'
      ? directoryBindingState.handle ?? workspaceDirectoryHandleRef.current
      : null
    if (!directoryHandle || await queryDirectoryWritePermission(directoryHandle) !== 'granted') {
      return
    }

    await saveWebProjectSession('board-switch', {
      allowDirectoryPicker: false,
    })
  }, [directoryBindingState.handle, directoryBindingState.status, saveWebProjectSession])

  const prepareCollaborationNavigation = useCallback(async () => {
    const origin = captureEditorOperation()
    flushActiveBoardRuntime('collaboration-navigation')
    await flushCollaborationHistory()
    origin.assertCurrent()
    const directoryHandle = directoryBindingState.status === 'linked' ? directoryBindingState.handle ?? workspaceDirectoryHandleRef.current : null
    if (directoryHandle || (isTauriDesktop && workspaceProjectRootRef.current)) {
      if (directoryHandle && await queryDirectoryWritePermission(directoryHandle) !== 'granted') throw new Error('当前项目目录需要授权，请先保存当前修改')
      const saved = await saveWebProjectSession('board-switch', {allowDirectoryPicker:false})
      origin.assertCurrent()
      if (!saved.ok || saved.status !== 'success' || saved.stale) throw new Error(saved.errors.map(error => error.message).join('；') || '当前修改尚未保存，未继续恢复或定位')
    } else if (!persistBrowserRecoverySnapshot()) throw new Error('当前内容的恢复副本写入失败，未继续恢复或定位')
  }, [captureEditorOperation, directoryBindingState.handle, directoryBindingState.status, flushActiveBoardRuntime, flushCollaborationHistory, isTauriDesktop, persistBrowserRecoverySnapshot, saveWebProjectSession])

  const buildCollaborationBundle = useCallback(async (snapshotOverride?: StoredFlowProjectSnapshot) => {
    const sourceProjectId = projectIdRef.current
    const assertProjectCurrent = () => {
      if (projectSaveSession.projectId !== sourceProjectId) throw new Error('项目已切换，已停止素材收集')
    }
    await flushCollaborationHistory()
    assertProjectCurrent()
    const activeDocument = latestBuildDocumentRef.current()
    const current = getCurrentProjectSnapshot?.() ?? latestBuildProjectSnapshotRef.current(activeDocument)
    const snapshot = snapshotOverride ?? { ...current,
      boards: current.boards.map(board => board.document.id === activeDocument?.id ? { ...board, document: activeDocument } : board) }
    const staged = snapshotProjectAssetStaging({ projectId: snapshot.id })
    return collectCollaborationMedia(snapshot, { stagedImageIds: new Set(staged.imageAssets.map(asset => asset.id)), stagedVideoIds: new Set(staged.videoAssets.map(asset => asset.id)), directoryHandle: workspaceDirectoryHandleRef.current,
      host: desktopHost, projectRoot: workspaceProjectRootRef.current, images: imageAssetMapRef.current,
      binaryAssets: persistedBinaryAssetsRef.current, assertCurrent: assertProjectCurrent })
  }, [flushCollaborationHistory, desktopHost, getCurrentProjectSnapshot, imageAssetMapRef])

  const restoreCollaborationBundle = useCallback(async (bundle: CollaborationBackupBundle) => {
    if (!onRestoreBoardsRequest || isReadonly) throw new Error('当前入口不能创建恢复副本')
    const origin = captureEditorOperation()
    const restored = cloneCollaborationRecovery(bundle, { targetProjectId: projectId })
    if (!restored.snapshot.boards.length) throw new Error('这个恢复点不含白板，无需创建副本')
    if (restored.imageAssets.length) await importImageAssetBundle(restored.imageAssets)
    origin.assertCurrent()
    if (restored.videoAssets.length) await importVideoAssetBundle(restored.videoAssets)
    origin.assertCurrent()
    if (restored.binaryAssets.length) await importAudioAssets(restored.binaryAssets)
    origin.assertCurrent()
    stageUnpersistedProjectAssets({ imageAssetIds: restored.imageAssets.map(asset => asset.id), videoAssetIds: restored.videoAssets.map(asset => asset.id) })
    updateImageAssetMap(current => ({ ...current, ...Object.fromEntries(restored.imageAssets.map(asset => [asset.id, asset])) }))
    persistedBinaryAssetsRef.current = [...persistedBinaryAssetsRef.current, ...restored.binaryAssets]
    setCollaborationOpen(false)
    await onRestoreBoardsRequest(restored.snapshot)
  }, [captureEditorOperation, isReadonly, onRestoreBoardsRequest, projectId, stageUnpersistedProjectAssets, updateImageAssetMap])

  const handleCollaborationRestore = useCallback(async (entry: CollaborationHistoryEntry, phase: 'before' | 'after') => {
    if (entry.projectId !== projectId) throw new Error('恢复记录不属于当前项目')
    setCollaborationBusy(true)
    const origin = captureEditorOperation()
    try {
      const document = entry[phase]
      const snapshot: StoredFlowProjectSnapshot = { id: projectId, title: entry.boardTitle, updatedAt: document.updatedAt,
        folders: [], lastFlowId: document.id, boards: [{ document, summary: buildBoardSummaryFromDocument(document) }] }
      const bundle = await buildCollaborationBundle(snapshot)
      origin.assertCurrent()
      await restoreCollaborationBundle(bundle)
    } finally { if (origin.isCurrent()) setCollaborationBusy(false) }
  }, [buildCollaborationBundle, captureEditorOperation, projectId, restoreCollaborationBundle])

  const handleCollaborationCheckpoint = useCallback(async () => {
    flushActiveBoardRuntime('manual-checkpoint')
    const document = latestBuildDocumentRef.current()
    if (!document) throw new Error('请先新建或打开一张白板')
    await createCollaborationCheckpoint(document)
  }, [createCollaborationCheckpoint, flushActiveBoardRuntime])

  const locateCollaborationNode = useCallback(async (nodeId: string) => {
    const currentNodes = nodeByIdRef.current
    const node = currentNodes.get(nodeId)
    if (!node) throw new Error('节点已不在当前白板中，请刷新后重新查找')
    const ancestorIds = new Set<string>()
    let parent = node.parentNode
    while (parent && !ancestorIds.has(parent)) { ancestorIds.add(parent); parent = currentNodes.get(parent)?.parentNode }
    const collapsed = [...ancestorIds].filter(id => (currentNodes.get(id)?.data as GroupFrameNodeData | undefined)?.collapsed)
    if (collapsed.length) {
      if (!isReadonly) { pushHistory(); markDocumentDirty() }
      setNodes(current => current.map(item => {
        if (!collapsed.includes(item.id) || item.type !== 'groupFrame') return item
        const data = item.data as GroupFrameNodeData
        const width = data.expandedWidth ?? defaultGroupWidth, height = data.expandedHeight ?? defaultGroupHeight
        return { ...item, width, height, style: { ...item.style, width, height }, data: { ...data, collapsed: false } }
      }))
    }
    setNodes(current => current.map(item => item.selected === (item.id === nodeId) ? item : { ...item, selected: item.id === nodeId }))
    setSelectedNodeIds([nodeId]); setSelectedEdgeIds([]); setCollaborationOpen(false); setCanvasSearchOpen(false); setGroupCollaborationOpen(false)
    const position = getAbsoluteNodePosition(node, currentNodes), size = getNodeSize(node)
    await reactFlow.setCenter(position.x + size.width / 2, position.y + size.height / 2, { zoom: Math.max(reactFlow.getZoom(), 0.8), duration: 220 })
  }, [isReadonly, markDocumentDirty, pushHistory, reactFlow, setNodes])

  const handleCollaborationLocate = useCallback(async (nodeId: string, entry: CollaborationHistoryEntry) => {
    if (entry.projectId !== projectId) throw new Error('记录不属于当前项目')
    if (entry.boardId === activeFlowId) { await locateCollaborationNode(nodeId); return }
    if (!onHistoryBoardLocate) throw new Error('当前入口不支持跨白板定位')
    await flushCollaborationHistory()
    setCollaborationOpen(false)
    await onHistoryBoardLocate(entry.boardId, nodeId)
  }, [activeFlowId, flushCollaborationHistory, locateCollaborationNode, onHistoryBoardLocate, projectId])

  useEffect(() => {
    if (!historyLocateRequest || historyLocateRequest.boardId !== activeFlowId || historyLocateRequest.projectId !== projectId || historyLocateRequest.sourceEpoch !== (documentSourceEpoch ?? 0)) return
    const request = historyLocateRequest
    const origin = captureMediaReadOperation()
    const frame = window.requestAnimationFrame(() => {
      if (!origin.isCurrent()) return
      void locateCollaborationNode(request.nodeId)
        .catch(error => setLocalFileMessage(error instanceof Error ? error.message : '节点定位失败'))
        .finally(() => onHistoryLocateConsumed?.(request.token))
    })
    return () => window.cancelAnimationFrame(frame)
  }, [activeFlowId, captureMediaReadOperation, documentSourceEpoch, historyLocateRequest, locateCollaborationNode, onHistoryLocateConsumed, projectId])

  async function handleRenameProject(nextProjectTitleInput: string) {
    if (isReadonly) {
      return
    }

    const nextProjectTitle = nextProjectTitleInput.trim()

    if (!nextProjectTitle) {
      setLocalFileMessage('项目名称不能为空')
      return
    }

    if (nextProjectTitle === projectTitle) {
      setLocalFileMessage('项目名称没有变化')
      return
    }

    const hasLinkedProjectDirectory = isTauriDesktop
      ? !!workspaceProjectRoot
      : directoryBindingState.status === 'linked' && !!(
          directoryBindingState.handle ?? workspaceDirectoryHandleRef.current
        )

    if (hasLinkedProjectDirectory) {
      markProjectStructureDirty()
      const renameSessionId = currentSaveSessionId()
      const renameProjectId = projectSaveSession.projectId
      const renameProjectResult = await saveWebProjectSession('project-structure', {
        projectTitleOverride: nextProjectTitle,
      })

      if (renameProjectResult.stale || !isCurrentSaveSession(renameProjectId, renameSessionId)) return

      if (renameProjectResult.status === 'success') {
        setProjectTitle(nextProjectTitle)
        writePersistedProjectInfo({
          id: projectId,
          title: nextProjectTitle,
        })
        setLocalFileMessage(`项目名称已修改为：${nextProjectTitle}`)
      }
      return
    }

    const document = buildDocument()
    const nextSnapshot = {
      ...buildProjectSnapshot(document),
      title: nextProjectTitle,
      updatedAt: new Date().toISOString(),
    }

    setProjectTitle(nextProjectTitle)
    writePersistedProjectInfo({
      id: projectId,
      title: nextProjectTitle,
    })
    onProjectSnapshotReplace?.(nextSnapshot)
    runtimeKernelRef.current.dispatchRuntimeAction({
      type: 'SYNC_CACHE',
      snapshot: nextSnapshot,
    })
    markProjectStructureDirty()
    setLocalFileMessage('项目名称已修改，保存项目时会写入项目目录。')
  }

  function persistRecoveryBeforeDirectoryAction() {
    const document = buildDocument()
    if (!document) {
      return true
    }
    if (persistBrowserRecoverySnapshot(document)) {
      setLastRecoveryAt(document.updatedAt)
      return true
    } else {
      setLocalFileMessage('保存失败：浏览器恢复副本写入失败，未开始目录操作。')
      return false
    }
  }

  async function handleReauthorizeProjectDirectory() {
    const directoryHandle = directoryBindingState.handle
    if (!directoryHandle) {
      setDirectoryBindingState({ status: 'invalid-handle' })
      setLocalFileMessage('原项目目录句柄不可用，请重新关联项目目录。')
      return
    }

    if (!persistRecoveryBeforeDirectoryAction()) {
      return
    }
    const result = await reauthorizeProjectDirectoryBinding({
      handle: directoryHandle,
      projectId,
      flowId: projectBindingFlowId,
      openProjectDirectory: openProjectDirectoryWithoutPermissionPrompt,
    })
    if (result.status !== 'linked') {
      await applyProjectDirectoryBindingResult(result)
      return
    }

    const nextPathLabel = buildLinkedFileLabel(result.project.manifestHandle.name, directoryHandle.name)
    await setProjectFileHandle(result.project.manifestHandle)
    await setRecentProjectFileHandle(projectId, result.project.manifestHandle)
    await registerProjectDirectoryBinding({
      projectId,
      handle: directoryHandle,
      registerRecent: () => onLocalFileStateChange?.({
        projectId,
        fileName: nextPathLabel,
        lastFlowId: projectBindingFlowId,
      }) ?? { status: 'registered', entries: [], wasMissing: false },
    })
    workspaceDirectoryHandleRef.current = directoryHandle
    setWorkspaceDirectoryHandleState(directoryHandle)
    setWorkspaceDirectoryName(directoryHandle.name)
    setLocalFileHandleState(result.project.manifestHandle)
    setLocalFileName(nextPathLabel)
    setLocalFilePathLabel(nextPathLabel)
    setDirectoryBindingState({ status: 'linked', handle: directoryHandle })
    setLocalFileMessage(`已重新授权项目目录：${directoryHandle.name}`)
    await saveWebProjectSession('manual', { allowDirectoryPicker: false })
  }

  async function handleRelinkProjectDirectory() {
    if (!persistRecoveryBeforeDirectoryAction()) {
      return
    }
    const directoryHandle = await selectWorkspaceDirectory({ announce: false, link: false, purpose: 'open' })
    if (!directoryHandle) {
      return
    }

    const result = await validateProjectDirectoryBinding({
      handle: directoryHandle,
      expectedProjectId: projectId,
      expectedFlowId: projectBindingFlowId,
      openProjectDirectory: openProjectDirectoryWithoutPermissionPrompt,
    })
    await applyProjectDirectoryBindingResult(result, {
      message: `已重新关联项目目录：${directoryHandle.name}`,
      preferredFlowId: projectBindingFlowId,
    })
  }

  async function performLegacyProjectMigration(targetDirectoryHandle: FileSystemDirectoryHandle) {
    if (isTauriDesktop) {
      setLocalFileMessage('旧项目迁移当前仅支持 Web File System Access。')
      return
    }
    if (!persistRecoveryBeforeDirectoryAction()) return
    flushActiveBoardRuntime('legacy-project-migration')
    const activeDocument = buildDocument()
    if (!activeDocument) {
      setLocalFileMessage('迁移失败：当前项目没有可迁移的白板。')
      return
    }
    const sourceSnapshot = structuredClone(buildProjectSnapshot(activeDocument))
    if (!(await isDirectoryHandleEmpty(targetDirectoryHandle))) {
      setLocalFileMessage('迁移失败：请选择新的空目录。旧项目不会被原地修改或覆盖。')
      return
    }

    const imageAssetIds = collectProjectImageAssetIds(sourceSnapshot)
    const videoAssetIds = collectProjectVideoAssetIds(sourceSnapshot)
    const [sourceImageAssets, sourceVideoAssets] = await Promise.all([
      imageAssetIds.length > 0 ? exportImageAssetBundle(imageAssetIds) : Promise.resolve([]),
      videoAssetIds.length > 0 ? exportVideoAssetBundle(videoAssetIds) : Promise.resolve([]),
    ])
    const targetProjectId = `project-${nanoid(8)}`
    const sourceProjectId = sourceSnapshot.id

    const runMigration = (replacements: LegacyMigrationReplacementMap, missingPolicy: 'fail' | 'placeholder') =>
      migrateLegacyProjectToCurrentFormat({
        sourceSnapshot,
        targetDirectoryHandle,
        targetProjectId,
        targetProjectTitle: sourceSnapshot.title,
        sourceDirectoryHandle: workspaceDirectoryHandleRef.current,
        imageAssets: sourceImageAssets,
        videoAssets: sourceVideoAssets,
        binaryAssets: persistedBinaryAssetsRef.current,
        replacements,
        missingPolicy,
      })

    let migrationResult
    let replacements: LegacyMigrationReplacementMap = {}
    try {
      migrationResult = await runMigration(replacements, 'fail')
    } catch (error) {
      if (!(error instanceof LegacyMigrationMissingAssetsError)) throw error
      const missingDetails = formatLegacyMigrationMissingAssets(error.missingAssets)
      setLocalFileMessage(`迁移失败：存在缺失资产，原项目保持不变。\n${missingDetails}`)
      const pickerWindow = window as FilePickerWindow
      const shouldRelocate = window.confirm(
        `迁移发现 ${error.missingAssets.length} 个缺失资产，默认已停止。\n\n确定：逐个重新定位文件\n取消：继续选择是否生成缺失占位`,
      )
      if (shouldRelocate) {
        if (!pickerWindow.showOpenFilePicker) {
          setLocalFileMessage(`迁移失败：当前浏览器不支持重新定位文件。\n${missingDetails}`)
          return
        }
        try {
          for (const issue of error.missingAssets) {
            const [fileHandle] = await pickerWindow.showOpenFilePicker({ multiple: false })
            if (!fileHandle) return
            replacements = {
              ...replacements,
              [legacyMigrationMissingAssetKey(issue)]: await fileHandle.getFile(),
            }
          }
          migrationResult = await runMigration(replacements, 'fail')
        } catch (relocationError) {
          if (relocationError instanceof DOMException && relocationError.name === 'AbortError') return
          if (relocationError instanceof LegacyMigrationMissingAssetsError) {
            setLocalFileMessage(`迁移失败：重新定位后仍有缺失资产，原项目保持不变。\n${formatLegacyMigrationMissingAssets(relocationError.missingAssets)}`)
            return
          }
          throw relocationError
        }
      } else {
        const shouldCreatePlaceholders = window.confirm(
          '是否跳过缺失资产并在新项目中生成明确的缺失占位？\n确定：生成占位并继续\n取消：取消迁移',
        )
        if (!shouldCreatePlaceholders) return
        migrationResult = await runMigration({}, 'placeholder')
      }
    }

    if (!migrationResult || migrationResult.status !== 'success') {
      setLocalFileMessage(`迁移失败：${migrationResult?.message ?? '未知错误'}。原项目 session 保持不变。`)
      return
    }
    const sourceStaging = snapshotProjectAssetStaging({ projectId: sourceProjectId })
    await applyLoadedProjectDirectory(migrationResult.project, targetDirectoryHandle, {
      message: `已另存为新版本项目：${targetDirectoryHandle.name}；迁移 ${migrationResult.assetCount} 个资产${migrationResult.placeholderCount > 0 ? `，其中 ${migrationResult.placeholderCount} 个为明确缺失占位` : ''}`,
      preferredFlowId: activeFlowId,
    })
    acknowledgeProjectAssetStaging(sourceStaging)
    projectLayersRef.current.recovery.clearBrowserRecoverySnapshot(sourceProjectId)
    setLastRecoveryAt(null)
    setAutosaveStatus({ kind: 'idle' })
    showProjectSaveSuccessFeedback('manual')
  }

  async function handleMigrateLegacyProject(targetDirectoryHandle: FileSystemDirectoryHandle) {
    clearProjectSaveSuccessFeedback()
    setIsSaving(true)
    try {
      await performLegacyProjectMigration(targetDirectoryHandle)
    } catch (error) {
      setLocalFileMessage(`迁移失败：${error instanceof Error ? error.message : '未知错误'}。原项目 session 保持不变。`)
    } finally {
      setIsSaving(false)
    }
  }

  async function handleChooseSaveLocation(selectedDirectoryHandle?: FileSystemDirectoryHandle) {
    if (!persistRecoveryBeforeDirectoryAction()) {
      return
    }
    const directoryHandle = selectedDirectoryHandle
      ?? await selectWorkspaceDirectory({ announce: false, link: false, purpose: 'save' })
    if (!directoryHandle) {
      return
    }

    const validationResult = await validateProjectDirectoryBinding({
      handle: directoryHandle,
      expectedProjectId: projectId,
      expectedFlowId: projectBindingFlowId,
      openProjectDirectory: openProjectDirectoryWithoutPermissionPrompt,
    })

    if (validationResult.status === 'linked') {
      setLocalFileMessage(
        `所选目录“${directoryHandle.name}”已包含现有项目，本次未打开也未写入。请选择：从“打开项目”打开该目录、选择其他空目录，或取消。`,
      )
      return
    }

    if (validationResult.status !== 'invalid-project') {
      await applyProjectDirectoryBindingResult(validationResult)
      return
    }

    let emptyDirectory = false
    try {
      emptyDirectory = await isDirectoryHandleEmpty(directoryHandle)
    } catch {
      emptyDirectory = false
    }
    if (!emptyDirectory) {
      await applyProjectDirectoryBindingResult(validationResult)
      return
    }

    const formalProjectId = projectId === 'role-flow-project'
      ? `project-${nanoid(8)}`
      : projectId
    clearProjectSaveSuccessFeedback()
    setIsSaving(true)
    try {
      const saveSessionId = currentSaveSessionId()
      const saveProjectId = projectSaveSession.projectId
      const saveResult = await saveWebProjectSession(
        workspaceDirectoryHandleRef.current ? 'save-as' : 'first-save', {
        saveAs: true,
        allowDirectoryPicker: false,
        directoryHandleOverride: directoryHandle,
        projectIdOverride: formalProjectId,
      })
      if (saveResult.stale || (!isCurrentSaveSession(saveProjectId, saveSessionId) && projectSaveSession.projectId !== formalProjectId)) return
      if (saveResult.status !== 'success') {
        setLocalFileMessage(formatSaveFailureMessage(saveResult.errors[0], webSaveCapability))
      } else if (!saveResult.stale) {
        showProjectSaveSuccessFeedback('manual')
      }
    } finally {
      setIsSaving(false)
    }
  }

  async function completeWebSaveAsProject(
    directorySelection: Promise<FileSystemDirectoryHandle | null>,
  ) {
    const targetDirectoryHandle = await directorySelection
    if (!targetDirectoryHandle) {
      return
    }

    const sourceDirectoryHandle = workspaceDirectoryHandleRef.current
    if (sourceDirectoryHandle) {
      try {
        const sourceBinaryAssets = await readProjectBinaryAssetsFromDirectory(sourceDirectoryHandle)
        if (sourceBinaryAssets) persistedBinaryAssetsRef.current = sourceBinaryAssets
      } catch (error) {
        setLocalFileMessage(`另存为已停止：无法读取原项目的文件资产。${error instanceof Error ? error.message : '未知错误'}`)
        return
      }
    }

    if (requiresProjectMigration) {
      await handleMigrateLegacyProject(targetDirectoryHandle)
      return
    }

    await handleChooseSaveLocation(targetDirectoryHandle)
  }

  function handleSaveAsProject() {
    clearProjectSaveSuccessFeedback()
    if (isTauriDesktop) {
      void handleChooseSaveLocation()
      return
    }

    // File System Access pickers must be opened synchronously from the original
    // user gesture. Capture the picker promise before recovery, flush or snapshot
    // work; the selected handle is only consumed after the user has chosen it.
    const directorySelection = selectWorkspaceDirectory({
      announce: false,
      link: false,
      purpose: 'save',
    })
    void completeWebSaveAsProject(directorySelection)
  }

  async function handleChooseWorkspaceDirectory() {
    try {
      if (isTauriDesktop) {
        const selection = await selectHostWorkspaceDirectory({ announce: false })

        if (!selection) {
          return
        }

        const loadedProject = await loadProjectFromHostRoot({
              assetScope: 'none',
          host: desktopHost,
          projectRoot: selection.projectRoot,
          directoryName: selection.name,
          entryFileNames: selection.entryFileNames,
        })
        await applyLoadedHostProjectDirectory(loadedProject, {
          message: `Opened desktop project: ${selection.name}`,
        })
        return
      }

      const directoryHandle = await selectWorkspaceDirectory({ announce: false, link: false })

      if (!directoryHandle) {
        return
      }

      const bindingResult = await validateProjectDirectoryBinding({
        handle: directoryHandle,
        openProjectDirectory: openProjectDirectoryWithoutPermissionPrompt,
      })
      await applyProjectDirectoryBindingResult(bindingResult, {
        message: `已打开项目：${directoryHandle.name}`,
      })
    } catch (error) {
      setLocalFileMessage(error instanceof Error ? error.message : '打开项目目录失败')
    }
  }

  async function handleCreateBlankProject() {
    if (isReadonly) {
      return
    }

    if (
      hasUnsavedChangesRef.current &&
      !window.confirm('当前项目有未保存修改，继续创建空白项目会替换当前项目内容，是否继续？')
    ) {
      return
    }

    if (isTauriDesktop) {
      const selection = await selectHostWorkspaceDirectory({ announce: false })

      if (!selection) {
        return
      }

      const nextProjectId = `project-${nanoid(8)}`
      const nextFlowId = `flow-${nanoid(8)}`
      const nextTimestamp = new Date().toISOString()
      const nextProjectTitle = selection.name || 'Flow Whiteboard Project'
      const nextBoardTitle = 'New flow board'
      const nextDocument: StoredFlowDocument = {
        id: nextFlowId,
        title: nextBoardTitle,
        updatedAt: nextTimestamp,
        canvasColor: 'mist',
        nodes: [],
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      }

      try {
        const loadedProject = await initializeHostProjectDirectory({
          host: desktopHost,
          projectRoot: selection.projectRoot,
          directoryName: selection.name,
          projectId: nextProjectId,
          projectTitle: nextProjectTitle,
          initialDocument: nextDocument,
        })

        hasUnsavedChangesRef.current = false
        documentContentDirtyRef.current = false
        projectStructureDirtyRef.current = false
        lastPersistedSignatureRef.current = getDocumentSignature(nextDocument)
        lastPersistedContentSignatureRef.current = getDocumentContentSignature(nextDocument)
        autosaveStartedAtRef.current = null
        autosavePendingInteractionRef.current = false
        setLastSavedAt(nextTimestamp)
        setAutosaveStatus({ kind: 'idle' })
        await applyLoadedHostProjectDirectory(loadedProject, {
          message: `Created desktop project: ${buildLinkedFileLabel(loadedProject.manifestPath, selection.name)}`,
          preferredFlowId: nextFlowId,
        })
      } catch (error) {
        setLocalFileMessage(error instanceof Error ? error.message : 'Create desktop project failed')
      }
      return
    }

    const parentDirectoryHandle = await selectWorkspaceDirectory({ announce: false, link: false })

    if (!parentDirectoryHandle) {
      return
    }

    const projectName = window.prompt('Enter a project name. It will be created as a new subdirectory in the selected parent folder.', projectTitle || 'Flow Whiteboard Project')

    if (projectName === null) {
      setLocalFileMessage('Project creation cancelled.')
      return
    }

    const nextProjectId = `project-${nanoid(8)}`
    const nextFlowId = `flow-${nanoid(8)}`
    const nextTimestamp = new Date().toISOString()
    const nextBoardTitle = '\u65b0\u5efa\u6d41\u7a0b\u767d\u677f'
    const nextDocument: StoredFlowDocument = {
      id: nextFlowId,
      title: nextBoardTitle,
      updatedAt: nextTimestamp,
      canvasColor: 'mist',
      nodes: [],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
    }
    try {
      let createResult = await projectLayersRef.current.init.createProjectInParentDirectory({
        parentDirectoryHandle,
        projectId: nextProjectId,
        projectName,
        initialDocument: nextDocument,
      })

      if (
        createResult.status === 'conflict' &&
        createResult.conflicts.some((conflict) => conflict.kind === 'empty-directory') &&
        window.confirm('A same-name empty directory already exists. Create the project there?')
      ) {
        createResult = await projectLayersRef.current.init.createProjectInParentDirectory({
          parentDirectoryHandle,
          projectId: nextProjectId,
          projectName,
          initialDocument: nextDocument,
          allowExistingEmptyDirectory: true,
        })
      }

      if (createResult.status === 'cancelled') {
        return
      }

      if (createResult.status !== 'success') {
        setLocalFileMessage(formatCreateProjectResult(createResult))
        return
      }

      hasUnsavedChangesRef.current = false
      documentContentDirtyRef.current = false
      projectStructureDirtyRef.current = false
      lastPersistedSignatureRef.current = getDocumentSignature(nextDocument)
      lastPersistedContentSignatureRef.current = getDocumentContentSignature(nextDocument)
      autosaveStartedAtRef.current = null
      autosavePendingInteractionRef.current = false
      setLastSavedAt(nextTimestamp)
      setAutosaveStatus({ kind: 'idle' })
      await applyLoadedProjectDirectory(createResult.project, createResult.directoryHandle, {
        message: `Created project: ${buildLinkedFileLabel(createResult.project.manifestHandle.name, createResult.directoryHandle.name)}`,
        preferredFlowId: nextFlowId,
      })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }

      setLocalFileMessage(error instanceof Error ? error.message : '新建空白项目失败')
    }
  }

  async function importBoardFile(file: File) {
    try {
      const rawText = await file.text()
      const parsedJson = JSON.parse(rawText) as Partial<StoredFlowDocument> | PortableFlowFile
      const sourceDocument: Partial<StoredFlowDocument> =
        parsedJson &&
        typeof parsedJson === 'object' &&
        'format' in parsedJson &&
        parsedJson.format === 'role-flow-file-v2' &&
        'document' in parsedJson
          ? parsedJson.document
          : (parsedJson as Partial<StoredFlowDocument>)
      const importedId =
        typeof sourceDocument.id === 'string' && sourceDocument.id.trim().length > 0
          ? sourceDocument.id.trim()
          : `flow-${nanoid(8)}`
      const nextDocument = parseFlowDocumentInput(importedId, sourceDocument)

      if (!nextDocument) {
        setLocalFileMessage('文件格式无效，无法打开')
        return
      }

      if (
        parsedJson &&
        typeof parsedJson === 'object' &&
        'format' in parsedJson &&
        parsedJson.format === 'role-flow-file-v2' &&
        Array.isArray(parsedJson.assets) &&
        parsedJson.assets.length > 0
      ) {
        const embeddedAssets = parsedJson.assets
        const normalizedAssets = await importImageAssetBundle(embeddedAssets)
        stageUnpersistedProjectAssets({
          imageAssetIds: normalizedAssets.map((asset) => asset.id),
        })
        updateImageAssetMap((currentMap) => ({
          ...currentMap,
          ...Object.fromEntries(normalizedAssets.map((asset) => [asset.id, asset])),
        }))
      }

      if (
        parsedJson &&
        typeof parsedJson === 'object' &&
        'format' in parsedJson &&
        parsedJson.format === 'role-flow-file-v2' &&
        Array.isArray(parsedJson.videoAssets) &&
        parsedJson.videoAssets.length > 0
      ) {
        const embeddedVideoAssets = parsedJson.videoAssets

        await importVideoAssetBundle(embeddedVideoAssets)
        stageUnpersistedProjectAssets({
          videoAssetIds: embeddedVideoAssets.map((asset) => asset.id),
        })
        const storedVideoAssets = await getVideoAssets(embeddedVideoAssets.map((asset) => asset.id))

        updateVideoAssetMap((currentMap) => ({
          ...currentMap,
          ...storedVideoAssets,
        }))
      }

      if (projectRuntimeMode === 'directory') {
        if (isTauriDesktop) {
          const hostProjectRoot = workspaceProjectRootRef.current

          if (!hostProjectRoot) {
            setLocalFileMessage('Desktop project is not linked to a project root.')
            return
          }

          const existingBoardIds = new Set(boardSummaries.map((summary) => summary.id))
          const importedDocument = existingBoardIds.has(nextDocument.id)
            ? {
                ...nextDocument,
                id: `flow-${nanoid(8)}`,
                updatedAt: new Date().toISOString(),
              }
            : {
                ...nextDocument,
                updatedAt: new Date().toISOString(),
              }
          const nextBoardSummaries = sortBoardSummariesForSidebar([
            ...boardSummaries,
            buildBoardSummaryFromDocument(importedDocument, {
              order: boardSummaries.reduce((maxOrder, summary) => Math.max(maxOrder, summary.order), -1) + 1,
            }),
          ])
          const activeDocument = buildDocument()
          const nextDocuments = [
            ...buildProjectDocuments(activeDocument),
            importedDocument,
          ]
          const nextDocumentsById = new Map(nextDocuments.map((document) => [document.id, document]))
          const nextProjectBoards = nextBoardSummaries
            .map((summary) => {
              const document = nextDocumentsById.get(summary.id)
              return document ? { summary, document } : null
            })
            .filter((board): board is StoredFlowProjectSnapshot['boards'][number] => !!board)
          const referencedProject = { boards: nextProjectBoards }
          const importAssetStaging = snapshotProjectAssetStaging({
            projectId,
            referencedImageAssetIds: collectProjectImageAssetIds(referencedProject),
            referencedVideoAssetIds: collectProjectVideoAssetIds(referencedProject),
          })
          const importImageAssetIds = importAssetStaging.imageAssets.map((asset) => asset.id)
          const importVideoAssetIds = importAssetStaging.videoAssets.map((asset) => asset.id)
          const [imageAssets, videoAssets] = await Promise.all([
            exportImageAssetBundle(importImageAssetIds),
            exportVideoAssetBundle(importVideoAssetIds),
          ])
          assertProjectAssetArchiveComplete({
            imageAssetIds: importImageAssetIds,
            imageAssets,
            videoAssetIds: importVideoAssetIds,
            videoAssets,
          })
          const directoryName = workspaceDirectoryName || 'Desktop project'
          markProjectStructureDirty()
          const importPersistencePlan = createPersistenceRevisionPlan(projectSaveSession.persistedRevision, false)
          const serviceResult = await saveCurrentProjectToHost({
            host: desktopHost,
            projectRoot: hostProjectRoot,
            manifestPath: workspaceHostManifestPathRef.current || undefined,
            projectId,
            projectTitle,
            activeBoardId: importedDocument.id,
            activeDocument: importedDocument,
            folders: flowFolders,
            boardSummaries: nextBoardSummaries,
            allDocuments: nextDocuments,
            boardPathMap: directoryRuntimeState?.boardPathById,
            imageAssets,
            videoAssets,
            dirtyBoardIds: [importedDocument.id],
            saveKind: 'incremental',
            revision: importPersistencePlan.targetRevision,
            expectedPreviousRevision: importPersistencePlan.expectedPreviousRevision,
          })
          if (!serviceResult.ok) {
            setLocalFileMessage(formatSaveFailureMessage(serviceResult))
            return
          }
          acknowledgeProjectAssetStaging(importAssetStaging)
          for (const assetId of importImageAssetIds) persistedImageAssetIdsRef.current.add(assetId)
          for (const assetId of importVideoAssetIds) persistedVideoAssetIdsRef.current.add(assetId)

          const loadedProject = await loadProjectFromHostRoot({
              assetScope: 'none',
            host: desktopHost,
            projectRoot: hostProjectRoot,
            directoryName,
            manifestPath: workspaceHostManifestPathRef.current || undefined,
          })
          await applyLoadedHostProjectDirectory(loadedProject, {
            message: `Imported board: ${file.name}`,
            preferredFlowId: importedDocument.id,
          })
          return
        }

        if (!workspaceDirectoryHandle) {
          setLocalFileMessage('当前目录项目未关联工作目录，无法导入白板')
          return
        }

        const existingBoardIds = new Set(boardSummaries.map((summary) => summary.id))
        const importedDocument = existingBoardIds.has(nextDocument.id)
          ? {
              ...nextDocument,
              id: `flow-${nanoid(8)}`,
              updatedAt: new Date().toISOString(),
            }
          : {
              ...nextDocument,
              updatedAt: new Date().toISOString(),
            }
        const nextBoardSummaries = sortBoardSummariesForSidebar([
          ...boardSummaries,
          buildBoardSummaryFromDocument(importedDocument, {
            order: boardSummaries.reduce((maxOrder, summary) => Math.max(maxOrder, summary.order), -1) + 1,
          }),
        ])
        const activeDocument = buildDocument()
        const nextDocuments = [
          ...buildProjectDocuments(activeDocument),
          importedDocument,
        ]
        const nextDocumentsById = new Map(nextDocuments.map((document) => [document.id, document]))
        const nextProjectBoards = nextBoardSummaries
          .map((summary) => {
            const document = nextDocumentsById.get(summary.id)
            return document ? { summary, document } : null
          })
          .filter((board): board is StoredFlowProjectSnapshot['boards'][number] => !!board)
        const referencedProject = { boards: nextProjectBoards }
        const importAssetStaging = snapshotProjectAssetStaging({
          projectId,
          referencedImageAssetIds: collectProjectImageAssetIds(referencedProject),
          referencedVideoAssetIds: collectProjectVideoAssetIds(referencedProject),
        })
        const importImageAssetIds = importAssetStaging.imageAssets.map((asset) => asset.id)
        const importVideoAssetIds = importAssetStaging.videoAssets.map((asset) => asset.id)
        const [imageAssets, videoAssets] = await Promise.all([
          exportImageAssetBundle(importImageAssetIds),
          exportVideoAssetBundle(importVideoAssetIds),
        ])
        assertProjectAssetArchiveComplete({
          imageAssetIds: importImageAssetIds,
          imageAssets,
          videoAssetIds: importVideoAssetIds,
          videoAssets,
        })
        markProjectStructureDirty()
        const importRevision = projectSaveSession.revision
        const importGeneration = projectSaveSession.generation
        const importSessionId = currentSaveSessionId()
        const importSnapshotId = `${importGeneration}:${projectId}:import-board:${importRevision}:manual`
        const importPersistencePlan = createPersistenceRevisionPlan(projectSaveSession.persistedRevision, false)

        const importSaveResult = await saveCoordinatorRef.current.request({
          projectId,
          sessionId: importSessionId,
          boardId: importedDocument.id,
          revision: importRevision,
          snapshotId: importSnapshotId,
          mode: 'manual',
          isCurrent: () => isCurrentSaveSession(projectId, importSessionId),
          run: async (pending) => {
            const startedAt = Date.now()

            if (!isCurrentSaveSession(projectId, importSessionId)) {
              return { ...buildLinkedProjectSaveFailure(
                'manual', pending.revision, 'save-project', new Error('保存会话已切换'),
              ), stale: true }
            }

            try {
              const serviceResult = await projectLayersRef.current.write.saveCurrentProject({
                directoryHandle: workspaceDirectoryHandle,
                projectId,
                projectTitle,
                activeBoardId: importedDocument.id,
                activeDocument: importedDocument,
                folders: flowFolders,
                boardSummaries: nextBoardSummaries,
                allDocuments: nextDocuments,
                boardPathMap: directoryRuntimeState?.boardPathById,
                imageAssets,
                videoAssets,
                dirtyBoardIds: [importedDocument.id],
                saveKind: 'incremental',
                revision: importPersistencePlan.targetRevision,
                expectedPreviousRevision: importPersistencePlan.expectedPreviousRevision,
              })

              if (!serviceResult.ok) {
                return buildLinkedProjectSaveResultFromService(
                  pending.mode === 'structure' ? 'manual' : pending.mode,
                  pending.revision,
                  serviceResult,
                )
              }
              acknowledgeProjectAssetStaging(importAssetStaging)
              for (const assetId of importImageAssetIds) persistedImageAssetIdsRef.current.add(assetId)
              for (const assetId of importVideoAssetIds) persistedVideoAssetIdsRef.current.add(assetId)

              return {
                status: 'success',
                ok: true,
                mode: pending.mode === 'structure' ? 'manual' : pending.mode,
                saveRevision: pending.revision,
                errors: [],
                durationMs: Date.now() - startedAt,
              } satisfies LinkedProjectSaveResult & { durationMs: number }
            } catch (error) {
              return {
                status: 'failed',
                ok: false,
                mode: pending.mode === 'structure' ? 'manual' : pending.mode,
                saveRevision: pending.revision,
                errors: [buildLinkedProjectSaveError('save-project', error)],
                durationMs: Date.now() - startedAt,
              } satisfies LinkedProjectSaveResult & { durationMs: number }
            }
          },
        })

        if (!isCurrentSaveSession(projectId, importSessionId)) return
        if (importSaveResult.status !== 'success') {
          setLocalFileMessage(importSaveResult.errors[0]?.message ?? 'Import board save failed')
          return
        }

        const reopenResult = await projectLayersRef.current.read.openProjectDirectory(workspaceDirectoryHandle)

        if (reopenResult.status === 'cancelled') {
          return
        }

        if (reopenResult.status !== 'success') {
          setLocalFileMessage(formatOpenProjectResult(reopenResult))
          return
        }

        await applyLoadedProjectDirectory(reopenResult.project, workspaceDirectoryHandle, {
          message: `已导入单白板：${file.name}`,
          preferredFlowId: importedDocument.id,
        })
        return
      }

      if (!listFlowDocuments().some((summary) => summary.id === importedId)) {
        createFlowDocument(importedId, nextDocument.title)
      }

      const importedDocumentForRuntime = {
        ...nextDocument,
        updatedAt: new Date().toISOString(),
      }
      runtimeKernelRef.current.dispatchRuntimeAction({
        type: 'SYNC_CACHE',
        documents: [importedDocumentForRuntime],
      })
      onDocumentPersist?.(importedDocumentForRuntime)
      setLocalFileMessage(`已导入单白板：${file.name}`)
      const nextUrl = new URL(window.location.href)
      nextUrl.searchParams.set('id', importedId)
      nextUrl.searchParams.delete('embed')
      nextUrl.searchParams.delete('readonly')
      window.location.assign(nextUrl.toString())
    } catch (error) {
      setLocalFileMessage(error instanceof Error ? error.message : '导入单白板失败')
    } finally {
      if (boardFileInputRef.current) {
        boardFileInputRef.current.value = ''
      }
    }
  }

  async function openProjectEntryFile(
    file: File,
    rawText: string,
    preferredFlowId?: string,
  ) {
    const manifest = parseProjectManifestContent(rawText)

    if (!manifest) {
      return false
    }

    if (isTauriDesktop) {
      setLocalFileMessage(`Select project directory for ${manifest.title}.`)
      const selection = await selectHostWorkspaceDirectory({ announce: false })

      if (!selection) {
        return true
      }

      const loadedProject = await loadProjectFromHostRoot({
              assetScope: 'none',
        host: desktopHost,
        projectRoot: selection.projectRoot,
        directoryName: selection.name,
        entryFileNames: selection.entryFileNames,
        manifestPath: file.name,
      })

      if (loadedProject.snapshot.id !== manifest.id) {
        setLocalFileMessage('Selected project directory does not match the project entry file.')
        return true
      }

      await applyLoadedHostProjectDirectory(loadedProject, {
        message: `Opened desktop project: ${file.name}`,
        preferredFlowId,
      })
      return true
    }

    const storedDirectoryHandle = await getRecentProjectDirectoryHandle(manifest.id)
    let directoryHandle: FileSystemDirectoryHandle | null = storedDirectoryHandle.status === 'found'
      ? storedDirectoryHandle.handle
      : null

    if (directoryHandle && !(await canWriteToDirectoryHandle(directoryHandle))) {
      directoryHandle = null
    }
    if (storedDirectoryHandle.status === 'storage-error') {
      setLocalFileMessage(`目录绑定读取失败：${storedDirectoryHandle.error.message}。请重新选择项目目录。`)
    }

    if (!directoryHandle) {
      setLocalFileMessage(`请选择“${manifest.title}”所在的项目目录，以读取白板和资产。`)
      directoryHandle = await selectWorkspaceDirectory({ announce: false, link: false })
    }

    if (!directoryHandle) {
      return true
    }

    const bindingResult = await validateProjectDirectoryBinding({
      handle: directoryHandle,
      expectedProjectId: manifest.id,
      expectedFlowId: preferredFlowId,
      openProjectDirectory: openProjectDirectoryWithoutPermissionPrompt,
    })
    await applyProjectDirectoryBindingResult(bindingResult, {
      message: `已打开项目：${file.name}`,
      preferredFlowId,
    })
    return true
  }

  async function openSnapshotProject(options: {
    file: File
    fileHandle?: FileSystemFileHandle | null
    snapshot: StoredFlowProjectSnapshot
    preferredFlowId?: string
  }) {
    const nextFlowId =
      options.preferredFlowId ||
      options.snapshot.lastFlowId ||
      options.snapshot.boards[0]?.document.id ||
      activeFlowId

    replaceFlowProjectSnapshot(options.snapshot)
    writePersistedProjectInfo({
      id: options.snapshot.id,
      title: options.snapshot.title,
    })
    await deleteWorkspaceDirectoryHandle()
    await deleteProjectFileHandle()
    workspaceProjectRootRef.current = null
    workspaceHostManifestPathRef.current = ''
    setWorkspaceDirectoryHandleState(null)
    setWorkspaceProjectRoot(null)
    setWorkspaceHostManifestPath('')
    setWorkspaceDirectoryName('')
    setDirectoryBindingState({ status: 'missing' })
    setLocalFileHandleState(null)
    setLocalFileName('')
    setLocalFilePathLabel('')
    setProjectId(options.snapshot.id)
    setProjectTitle(options.snapshot.title)
    setLastSavedAt(null)
    setLastRecoveryAt(options.snapshot.updatedAt)
    resetDocumentRevisionState(0, options.snapshot.id)
    hasUnsavedChangesRef.current = false
    documentContentDirtyRef.current = false
    projectStructureDirtyRef.current = false
    onLegacyProjectLoad?.(options.snapshot)

    if (options.fileHandle) {
      await setRecentProjectFileHandle(options.snapshot.id, options.fileHandle)
      onLocalFileStateChange?.({
        projectId: options.snapshot.id,
        fileName: options.file.name,
        lastFlowId: nextFlowId,
      })
    }

    setLocalFileMessage(`已打开项目：${options.file.name}`)
    if (onNavigateToBoard) {
      onNavigateToBoard(nextFlowId ?? null, true)
      return
    }

    const nextUrl = new URL(window.location.href)
    if (nextFlowId) {
      nextUrl.searchParams.set('id', nextFlowId)
    } else {
      nextUrl.searchParams.delete('id')
    }
    nextUrl.searchParams.delete('embed')
    nextUrl.searchParams.delete('readonly')
    window.location.assign(nextUrl.toString())
  }

  async function importProjectFile(file: File, fileHandle?: FileSystemFileHandle | null, preferredFlowId?: string) {
    try {
      const rawText = await file.text()

      if (await openProjectEntryFile(file, rawText, preferredFlowId)) {
        return
      }

      const parsedJson = JSON.parse(rawText) as PortableFlowProject | PortableFlowFile | Partial<StoredFlowDocument>

      if (
        parsedJson &&
        typeof parsedJson === 'object' &&
        'format' in parsedJson &&
        parsedJson.format === 'role-flow-file-v2'
      ) {
        const nextDocument = parseFlowDocumentInput(parsedJson.document.id, parsedJson.document)

        if (!nextDocument) {
          setLocalFileMessage('白板文件格式无效，无法打开项目')
          return
        }

        if (Array.isArray(parsedJson.assets) && parsedJson.assets.length > 0) {
          const normalizedAssets = await importImageAssetBundle(parsedJson.assets)
          updateImageAssetMap((currentMap) => ({
            ...currentMap,
            ...Object.fromEntries(normalizedAssets.map((asset) => [asset.id, asset])),
          }))
        }

        if (Array.isArray(parsedJson.videoAssets) && parsedJson.videoAssets.length > 0) {
          await importVideoAssetBundle(parsedJson.videoAssets)
          const storedVideoAssets = await getVideoAssets(parsedJson.videoAssets.map((asset) => asset.id))
          updateVideoAssetMap((currentMap) => ({
            ...currentMap,
            ...storedVideoAssets,
          }))
        }

        await openSnapshotProject({
          file,
          fileHandle,
          snapshot: {
            id: `project-${nextDocument.id}`,
            title: nextDocument.title,
            updatedAt: nextDocument.updatedAt,
            lastFlowId: nextDocument.id,
            folders: [],
            boards: [{
              summary: buildBoardSummaryFromDocument(nextDocument),
              document: nextDocument,
            }],
          },
          preferredFlowId: nextDocument.id,
        })
        return
      }

      const legacyProject = parseLegacyProjectFile(parsedJson)

      if (!legacyProject) {
        setLocalFileMessage('文件格式无效，无法打开项目')
        return
      }

      if (legacyProject.imageAssets.length > 0) {
        const normalizedAssets = await importImageAssetBundle(legacyProject.imageAssets)
        updateImageAssetMap((currentMap) => ({
          ...currentMap,
          ...Object.fromEntries(normalizedAssets.map((asset) => [asset.id, asset])),
        }))
      }

      if (legacyProject.videoAssets.length > 0) {
        await importVideoAssetBundle(legacyProject.videoAssets)
        const storedVideoAssets = await getVideoAssets(legacyProject.videoAssets.map((asset) => asset.id))
        updateVideoAssetMap((currentMap) => ({
          ...currentMap,
          ...storedVideoAssets,
        }))
      }

      await openSnapshotProject({
        file,
        fileHandle,
        snapshot: legacyProject.snapshot,
        preferredFlowId,
      })
    } catch (error) {
      setLocalFileMessage(error instanceof Error ? error.message : '打开项目失败')
    } finally {
      if (projectFileInputRef.current) {
        projectFileInputRef.current.value = ''
      }
    }
  }

  async function handleOpenProjectFile() {
    if (projectFileInputRef.current) {
      projectFileInputRef.current.click()
      return
    }

    try {
      const pickerWindow = window as FilePickerWindow

      if (pickerWindow.showOpenFilePicker) {
        const [fileHandle] = await pickerWindow.showOpenFilePicker({
          multiple: false,
          types: [
            {
              description: 'Flow Whiteboard Project',
              accept: {
                'application/json': [WHITEBOARD_PROJECT_ENTRY_EXTENSION, '.json', '.roleflow-project.json', '.roleflow.json'],
              },
            },
          ],
        })

        if (!fileHandle) {
          return
        }

        const file = await fileHandle.getFile()
        await importProjectFile(file, fileHandle)
        return
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }

      setLocalFileMessage(error instanceof Error ? error.message : '打开项目失败')
    }
  }

  async function handleOpenRecentProject(projectKey: string, lastFlowId?: string) {
    try {
      const recentDirectoryBinding = await getRecentProjectDirectoryHandle(projectKey)

      if (recentDirectoryBinding.status === 'found') {
        const recentDirectoryHandle = recentDirectoryBinding.handle
        if (!(await canWriteToDirectoryHandle(recentDirectoryHandle))) {
          setLocalFileMessage('最近项目目录权限已失效，请重新选择项目目录')
          return
        }

        const bindingResult = await validateProjectDirectoryBinding({
          handle: recentDirectoryHandle,
          expectedProjectId: projectKey,
          expectedFlowId: lastFlowId,
          openProjectDirectory: openProjectDirectoryWithoutPermissionPrompt,
        })
        await applyProjectDirectoryBindingResult(bindingResult, {
          message: `已打开项目：${recentDirectoryHandle.name}`,
          preferredFlowId: lastFlowId,
        })
        return
      }

      if (recentDirectoryBinding.status === 'storage-error') {
        setLocalFileMessage(`目录绑定读取失败：${recentDirectoryBinding.error.message}`)
      } else if (recentDirectoryBinding.status === 'invalid-handle') {
        setLocalFileMessage('最近项目目录句柄不可用，请重新选择项目目录。')
      }

      const handle = await getRecentProjectFileHandle(projectKey)

      if (!handle) {
        setLocalFileMessage('最近项目权限已失效，请重新打开项目文件。')
        return
      }

      const file = await handle.getFile()
      await importProjectFile(file, handle, lastFlowId)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }
      setLocalFileMessage(error instanceof Error ? error.message : '打开最近项目失败')
    }
  }

  async function handleExportBoardFile() {
    const document = buildDocument()

    if (!document) {
      setLocalFileMessage('当前没有可导出的白板。')
      return
    }

    const payload = JSON.stringify(await buildPortableFlowFile(document), null, 2)
    const pickerWindow = window as FilePickerWindow

    try {
      if (pickerWindow.showSaveFilePicker) {
        const fileHandle = await pickerWindow.showSaveFilePicker({
          suggestedName: getSuggestedFlowFileName(document),
          types: [
            {
              description: 'Flow Board JSON',
              accept: {
                'application/json': ['.json', '.roleflow.json'],
              },
            },
          ],
        })
        await writeDocumentToHandle(fileHandle, payload)
        setLocalFileMessage(`已导出当前白板：${document.title}`)
        return
      }

      const blob = new Blob([payload], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      downloadFile(url, getSuggestedFlowFileName(document))
      window.setTimeout(() => URL.revokeObjectURL(url), 0)
      setLocalFileMessage(`已导出当前白板：${document.title}`)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }

      setLocalFileMessage(error instanceof Error ? error.message : '导出单白板失败')
    }
  }

  async function handleImportBoardFile() {
    try {
      const pickerWindow = window as FilePickerWindow

      if (pickerWindow.showOpenFilePicker) {
        const [fileHandle] = await pickerWindow.showOpenFilePicker({
          multiple: false,
          types: [
            {
              description: 'Flow Board JSON',
              accept: {
                'application/json': ['.json', '.roleflow.json'],
              },
            },
          ],
        })

        if (!fileHandle) {
          return
        }

        const file = await fileHandle.getFile()
        await importBoardFile(file)
        return
      }

      boardFileInputRef.current?.click()
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }

      setLocalFileMessage(error instanceof Error ? error.message : '导入单白板失败')
    }
  }

  const onInvokeOpenLocalFile = useEffectEvent(() => {
    void handleOpenProjectFile()
  })

  const onInvokeCreateBlankProject = useEffectEvent(() => {
    void handleCreateBlankProject()
  })

  const onInvokeRenameProject = useEffectEvent((nextProjectTitle: string) => {
    void handleRenameProject(nextProjectTitle)
  })

  const onInvokeImportVideo = useEffectEvent(() => {
    videoFileInputRef.current?.click()
  })

  const onInvokeSaveLocalFile = useEffectEvent(() => {
    void handleSaveToLocalFile()
  })

  const saveAsProjectActionRef = useRef<() => void>(() => {})
  saveAsProjectActionRef.current = handleSaveAsProject
  const onInvokeSaveAsLocalFile = useCallback(() => {
    // Keep this as a plain synchronous event trampoline. React Effect Events are
    // intentionally not used here because File System Access requires the native
    // picker call to remain on the original click's transient activation stack.
    saveAsProjectActionRef.current()
  }, [])

  const onInvokeExportBoard = useEffectEvent(() => {
    void handleExportBoardFile()
  })

  const onInvokeImportBoard = useEffectEvent(() => {
    void handleImportBoardFile()
  })

  const openDirectoryActionRef = useRef<() => Promise<void>>(async () => {})
  openDirectoryActionRef.current = handleChooseWorkspaceDirectory
  const onInvokeChooseWorkspaceDirectory = useCallback(() => {
    // Keep the native picker on the user's click stack, including startup and
    // sidebar actions, and use the latest editor session after project switches.
    void openDirectoryActionRef.current()
  }, [])

  const onInvokeReauthorizeDirectory = useEffectEvent(() => {
    void handleReauthorizeProjectDirectory()
  })

  const onInvokeRelinkDirectory = useEffectEvent(() => {
    void handleRelinkProjectDirectory()
  })

  const onInvokeChooseSaveLocation = useEffectEvent(() => {
    void handleChooseSaveLocation()
  })

  const onInvokeOpenRecentProject = useEffectEvent((targetProjectId: string, lastFlowId?: string) => {
    void handleOpenRecentProject(targetProjectId, lastFlowId)
  })

  useEffect(() => {
    onFileActionHandleChange?.({
      createBlankProject: onInvokeCreateBlankProject,
      renameProject: onInvokeRenameProject,
      open: onInvokeOpenLocalFile,
      exportBoard: onInvokeExportBoard,
      importBoard: onInvokeImportBoard,
      importVideo: onInvokeImportVideo,
      save: onInvokeSaveLocalFile,
      saveIfLinked: handleSaveProjectIfLinked,
      markDirty: markDocumentDirty,
      markProjectStructureDirty,
      flushActiveBoardRuntime,
      prepareCollaborationNavigation,
      getCollaborationBundle: () => buildCollaborationBundle(),
      restoreCollaborationBundle,
      canAutoBackup: () => !collaborationBusy && !mediaPerformanceFlagsRef.current.dragging && !mediaPerformanceFlagsRef.current.viewportMoving,
      saveAs: onInvokeSaveAsLocalFile,
      chooseDirectory: onInvokeChooseWorkspaceDirectory,
      reauthorizeDirectory: onInvokeReauthorizeDirectory,
      relinkDirectory: onInvokeRelinkDirectory,
      chooseSaveLocation: onInvokeChooseSaveLocation,
      openRecentProject: onInvokeOpenRecentProject,
    })

    return () => {
      onFileActionHandleChange?.(null)
    }
  }, [buildCollaborationBundle, collaborationBusy, prepareCollaborationNavigation, restoreCollaborationBundle, flushActiveBoardRuntime, handleSaveProjectIfLinked, markDocumentDirty, markProjectStructureDirty, onFileActionHandleChange, onInvokeChooseWorkspaceDirectory, onInvokeSaveAsLocalFile])

  async function handleExportPng() {
    await exportPngFile()
  }

  function handleTitleFocus() {
    if (!isReadonly) beginTitleEdit()
  }

  const handleTitleBlur = endTitleEdit

  function handleTitleChange(nextValue: string) {
    if (isReadonly || !recordTitle(nextValue)) return
    markDocumentChanged('board-title')
    setBoardTitle(nextValue)
  }

  function handleFitView() {
    const visiblePreparedNodes = preparedNodes.filter((node) => !node.hidden)

    if (visiblePreparedNodes.length === 0 || canvasViewportSize.width <= 0 || canvasViewportSize.height <= 0) {
      void reactFlow.fitView({ padding: 0.2, duration: 280 })
      return
    }

    const nextViewport = getViewportForBounds(
      getNodesBounds(visiblePreparedNodes),
      canvasViewportSize.width,
      canvasViewportSize.height,
      0.12,
      10,
      0.2,
    )

    void reactFlow.setViewport(nextViewport, { duration: 280 })
  }

  function handleCanvasColorChange(nextColor: CanvasColorValue) {
    if (isReadonly || nextColor === canvasColor) {
      return
    }

    pushHistory()
    markDocumentChanged('canvas-color')
    setCanvasColor(nextColor)

    const customHex = getCustomCanvasHex(nextColor)
    if (customHex) {
      setCustomCanvasColor(buildCustomCanvasColorState(customHex))
    }
  }

  function handleCustomCanvasColorCommit(nextState: CustomCanvasColorState) {
    setCustomCanvasColor(nextState)
    handleCanvasColorChange(`custom:${nextState.hex}`)
  }

  function handleCustomCanvasAreaPointer(event: ReactPointerEvent<HTMLDivElement>) {
    if (isReadonly) {
      return
    }

    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    const rect = target.getBoundingClientRect()
    const saturation = Math.round(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * 100)
    const value = Math.round((1 - Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))) * 100)
    const hex = rgbToHex(hsvToRgb(customCanvasColor.hue, saturation, value))

    handleCustomCanvasColorCommit({
      hex,
      hue: customCanvasColor.hue,
      saturation,
      value,
    })
  }

  function handleCustomCanvasHueChange(nextHue: number) {
    const hue = Math.max(0, Math.min(360, Math.round(nextHue)))
    const hex = rgbToHex(hsvToRgb(hue, customCanvasColor.saturation, customCanvasColor.value))

    handleCustomCanvasColorCommit({
      ...customCanvasColor,
      hex,
      hue,
    })
  }

  function handleCustomCanvasHexChange(nextValue: string) {
    const normalizedHex = normalizeHexColor(nextValue)

    if (!normalizedHex) {
      setCustomCanvasColor((currentColor) => ({
        ...currentColor,
        hex: nextValue.startsWith('#') ? nextValue : `#${nextValue}`,
      }))
      return
    }

    handleCustomCanvasColorCommit(buildCustomCanvasColorState(normalizedHex))
  }

  const handleNodeDragStart = useCallback((_: ReactMouseEvent | MouseEvent, node: Node<FlowNodeData> | undefined) => {
    if (!node) return
    if (nodeMeasurements.pendingCount) flushSync(() => nodeMeasurements.flush())
    aiGeometryFitRef.current = null
    setDiagramGuides([])
    diagramDragPositionsRef.current = {}
    activeSelectionDragRef.current = null
    if (!hasDraggedRef.current && !isReadonly) {
      hasDraggedRef.current = true
      edgeToolbarClickAnchorRef.current = null
    }

    const liveFlowNodes = reactFlow.getNodes() as Array<Node<FlowNodeData>>
    const liveNodeMap = new Map(liveFlowNodes.map((candidate) => [candidate.id, candidate] as const))
    const liveSelectedNodeIds = liveFlowNodes
      .filter((candidate) => !candidate.hidden && candidate.selected)
      .map((candidate) => candidate.id)
    const stateSelectedNodeIds = selectedNodeIds.filter((nodeId) => liveNodeMap.has(nodeId))
    const dragSelectionNodeIds = liveSelectedNodeIds.includes(node.id)
      ? liveSelectedNodeIds
      : stateSelectedNodeIds.includes(node.id)
        ? stateSelectedNodeIds
        : [node.id]
    const dragNodeIds = dragSelectionNodeIds.length > 1
      ? [node.id, ...dragSelectionNodeIds.filter((nodeId) => nodeId !== node.id)]
      : [node.id]
    const dragNodeStartPositions = Object.fromEntries(
      dragNodeIds
        .map((nodeId) => {
          const dragNode = liveNodeMap.get(nodeId) ?? (nodeId === node.id ? node : null)

          if (!dragNode) {
            return null
          }

          return [
            nodeId,
            {
              x: dragNode.position.x,
              y: dragNode.position.y,
            },
          ] as const
        })
        .filter((entry): entry is readonly [string, XYPosition] => !!entry),
    )

    clearDragOverlayFrame()
    freezeRenderedInteractionLayer('node-drag-start')
    interactionStateRef.current = {
      drag: {
        nodeIds: dragNodeIds,
        nodePositions: {},
        nodeStartPositions: dragNodeStartPositions,
        primaryNodeId: node.id,
      },
    }
    if (!isRuntimePathAuditEnabled() || dragDiagnosticNodeIdsRef.current.length < 2) {
      dragDiagnosticNodeIdsRef.current = dragNodeIds
    }
    if (isRuntimePathAuditEnabled()) {
      emitRuntimePathAudit('REAL_DRAG_START_V2', {
        handler: 'FlowEditor.handleNodeDragStart',
        source: 'src/pages/FlowEditor.tsx',
        boardId: activeFlowIdRef.current,
        nodeIds: dragNodeIds.slice(0, 2),
        timestamp: new Date().toISOString(),
      })
    }
    logNodePositionDiagnostic('DRAG_START', {
      boardId: activeFlowIdRef.current,
      revision: projectSaveSession.revision,
      nodeIds: dragNodeIds,
      nodes: liveFlowNodes,
    })
    beginDragRenderVerification(dragNodeIds)
    setMediaDraggingActive(true)
    setInteractionState(interactionStateRef.current)
    logRuntimeStateCheck('drag-start')

    if (isImageNode(node)) {
      setHoverInteractionState((currentState) =>
        currentState.activeMediaNodeId === node.id
          ? currentState
          : {
              ...currentState,
              activeMediaNodeId: node.id,
            },
      )
    }
  }, [clearDragOverlayFrame, freezeRenderedInteractionLayer, isReadonly, logRuntimeStateCheck, nodeMeasurements, reactFlow, selectedNodeIds, setMediaDraggingActive])

  const handleNodeDragStop = useCallback((_: ReactMouseEvent | MouseEvent, node: Node<FlowNodeData> | undefined) => {
    hasDraggedRef.current = false
    if (!node) return
    const activeDragInteraction = interactionStateRef.current.drag

    if (isRuntimePathAuditEnabled()) {
      emitRuntimePathAudit('REAL_DRAG_STOP_V2', {
        handler: 'FlowEditor.handleNodeDragStop',
        source: 'src/pages/FlowEditor.tsx',
        boardId: activeFlowIdRef.current,
        nodeId: node.id,
        position: { ...node.position },
        timestamp: new Date().toISOString(),
      })
    }

    if (!activeDragInteraction) {
      clearDragOverlayFrame()
      releaseRenderedInteractionLayerFreeze('node-drag-stop-without-active-drag')
      setMediaDraggingActive(false)
      return
    }

    const finalPosition = diagramDragPositionsRef.current[node.id] ?? node.position
    const dragInteraction = finalizeDragInteraction(activeDragInteraction, {
      id: node.id,
      position: { x: finalPosition.x, y: finalPosition.y },
    })
    setDiagramGuides([])
    diagramDragPositionsRef.current = {}
    const diagnosticNodeIds = activeDragInteraction?.nodeIds ?? [node.id]

    logRuntimeStateCheck('drag-stop-before-commit', dragInteraction)

    logNodePositionDiagnostic('DRAG_STOP', {
      boardId: activeFlowIdRef.current,
      revision: projectSaveSession.revision,
      nodeIds: diagnosticNodeIds,
      nodes: applyDragOverlay(
        (latestBoardRuntimeSnapshotRef.current?.nodes ?? []) as Array<Node<StoredNodeData>>,
        dragInteraction,
      ),
    })
    clearDragOverlayFrame()
    applyDragOverlayToReactFlowStore(dragInteraction)
    commitDragOverlayToRenderedRefs(dragInteraction)
    releaseRenderedInteractionLayerFreeze('node-drag-stop')
    setMediaDraggingActive(false)
    setHoverInteractionState((currentState) =>
      currentState.activeMediaNodeId === null
        ? currentState
        : {
            ...currentState,
            activeMediaNodeId: null,
        },
    )

    interactionStateRef.current = { drag: null }
    clearDragRenderVerification()
    setInteractionState({ drag: null })

    if (isReadonly) {
      return
    }

    const snapshotNodes = latestBoardRuntimeSnapshotRef.current?.nodes
      ?? toStoredNodes(nodes)
    const storedNodes = applyDragOverlay(snapshotNodes, dragInteraction)
    const currentNode = storedNodes.find((candidate) => candidate.id === node.id)
    let nextNodes = storedNodes

    const affectedGroupIds = new Set(getParentGroupIds(storedNodes, diagnosticNodeIds))
    if (currentNode) {
      const previousParentId = currentNode.parentNode

      if (isEditableNode(currentNode)) {
        const dropTargetGroup = getDropTargetGroupForNode({
          draggedNode: currentNode,
          allNodes: storedNodes,
        })

        const originalNode = snapshotNodes.find(candidate => candidate.id === currentNode.id)
        const originalDropGroup = originalNode && !originalNode.parentNode
          ? getDropTargetGroupForNode({ draggedNode: originalNode, allNodes: snapshotNodes })
          : null
        // An explicitly released node can still overlap its former group. Only dragging
        // in from outside attaches a free node, so moving it away cannot silently rejoin.
        const enteredGroup = dropTargetGroup && dropTargetGroup.id !== originalDropGroup?.id

        if (dropTargetGroup && enteredGroup && currentNode.parentNode !== dropTargetGroup.id) {
          if (previousParentId) {
            affectedGroupIds.add(previousParentId)
          }

          const nodeMap = new Map(storedNodes.map((candidate) => [candidate.id, candidate]))
          const absolutePosition = getAbsoluteNodePosition(currentNode, nodeMap)
          const nextPosition = getChildNodePlacement({
            parentNode: dropTargetGroup,
            absolutePosition,
            nodeSize: getNodeSize(currentNode),
            nodeMap,
          })

          edgeToolbarClickAnchorRef.current = null
          affectedGroupIds.add(dropTargetGroup.id)
          nextNodes = storedNodes.map((candidate) =>
            candidate.id === currentNode.id
              ? {
                  ...candidate,
                  parentNode: dropTargetGroup.id,
                  extent: 'parent' as const,
                  expandParent: true,
                  zIndex: groupedChildZIndex,
                  position: nextPosition,
                }
              : candidate,
          )
        }
      }
    }

    if (affectedGroupIds.size > 0) {
      edgeToolbarClickAnchorRef.current = null
      nextNodes = fitGroupsAroundChildren(nextNodes, affectedGroupIds)
    }

    const dragHistoryPlan = pushNodeDragHistory(snapshotNodes, nextNodes)
    markDocumentChanged('node-drag-end')
    const dragPatch = createNodeDragRuntimePatch(snapshotNodes, nextNodes, dragHistoryPlan)
    const patchedDocument = commitDragPatchToRuntime('node-drag-end', dragPatch)
    const committedDocument = patchedDocument
      ?? commitNextBoardNodesToRuntime('node-drag-end', nextNodes)
    pendingAfterDragRenderStateCheckRef.current = true
    updateEditorNodesAfterDrag(snapshotNodes, nextNodes, dragHistoryPlan)
    logRuntimeStateCheck('drag-stop-after-commit', null)

    if (committedDocument) {
      logNodePositionDiagnostic('DOCUMENT_AFTER_DRAG', {
        boardId: committedDocument.id,
        revision: projectSaveSession.revision,
        nodeIds: diagnosticNodeIds,
        nodes: committedDocument.nodes,
      })
    }
    const runtimeSnapshot = latestBoardRuntimeSnapshotRef.current
    if (runtimeSnapshot) {
      logNodePositionDiagnostic('RUNTIME_SNAPSHOT_AFTER_DRAG', {
        boardId: runtimeSnapshot.activeBoardId,
        revision: projectSaveSession.revision,
        nodeIds: diagnosticNodeIds,
        nodes: runtimeSnapshot.nodes,
      })
    }
  }, [logRuntimeStateCheck, clearDragOverlayFrame, applyDragOverlayToReactFlowStore, commitDragOverlayToRenderedRefs, releaseRenderedInteractionLayerFreeze, setMediaDraggingActive, isReadonly, toStoredNodes, nodes, pushNodeDragHistory, markDocumentChanged, commitDragPatchToRuntime, commitNextBoardNodesToRuntime, updateEditorNodesAfterDrag])

  const onShortcutSave = useEffectEvent(() => {
    void handleSave()
  })

  const onShortcutDuplicate = useEffectEvent(() => {
    handleDuplicateSelection()
  })

  const onShortcutCopy = useEffectEvent(() => {
    void writeSelectionClipboardPayloadFromShortcut()
  })

  const onShortcutUndo = useEffectEvent(() => {
    handleUndo()
  })

  const onShortcutRedo = useEffectEvent(() => {
    handleRedo()
  })

  const onShortcutDelete = useEffectEvent(() => {
    handleDeleteSelection()
  })

  const onShortcutGroup = useEffectEvent(() => {
    handleGroupSelection()
  })

  const onShortcutUngroup = useEffectEvent(() => {
    handleUngroupSelection()
  })

  const onClipboardCopy = useEffectEvent((event: ClipboardEvent) => {
    if (isReadonly || imageViewer || isTypingTarget(event.target)) return
    event.preventDefault()
    void writeSelectionClipboardPayloadFromShortcut()
  })

  const onClipboardPaste = useEffectEvent((event: ClipboardEvent) => {
    if (isReadonly || imageViewer || isTypingTarget(event.target) || !event.clipboardData) {
      return
    }

    const payload = readSelectionClipboardPayload(event)

    if (payload && pasteSelectionClipboardPayload(payload)) {
      event.preventDefault()
      return
    }

    const imageItems = Array.from(event.clipboardData.items).filter((item) => item.type.startsWith('image/'))

    if (imageItems.length === 0) {
      const imageUrls = getDraggedImageUrls(event.clipboardData)

      if (imageUrls.length > 0) {
        event.preventDefault()
        void importImageUrls(imageUrls)
      }

      return
    }

    event.preventDefault()

    const operation = captureEditorOperation()
    void Promise.allSettled(imageItems.map((item, index) => createClipboardImageAsset(item, index)))
      .then((results) =>
        results.flatMap((result) =>
          result.status === 'fulfilled' && result.value ? [result.value] : [],
        ),
      )
      .then((images) => {
        if (!operation.isCurrent()) return
        if (images.length > 0) {
          insertImageNodes(images)
          setLocalFileMessage(`已粘贴 ${images.length} 个图片节点`)
          return
        }

        setLocalFileMessage('剪贴板图片读取失败')
      })
  })

  useEffect(() => {
    if (isReadonly) {
      return
    }

    function onKeyDown(event: KeyboardEvent) {
      const key = event.key.toLowerCase()
      const hasModifier = event.metaKey || event.ctrlKey
      const selectedImageNode = selectedSingleNode && isImageNode(selectedSingleNode) ? selectedSingleNode : null

      if (event.defaultPrevented || isTypingTarget(event.target)) {
        return
      }

      if (imageViewer) {
        if (hasModifier && key === 's') event.preventDefault()
        return
      }

      if (hasModifier && key === 's') {
        event.preventDefault()
        onShortcutSave()
        return
      }

      if (hasModifier && key === 'c') {
        event.preventDefault()
        onShortcutCopy()
        return
      }

      if (hasModifier && key === 'd') {
        event.preventDefault()
        onShortcutDuplicate()
        return
      }

      const groupingShortcut = resolveGroupingShortcut(event)
      if (groupingShortcut === 'ungroup') {
        event.preventDefault()
        onShortcutUngroup()
        return
      }

      if (groupingShortcut === 'group') {
        event.preventDefault()
        onShortcutGroup()
        return
      }

      if (hasModifier && key === 'z') {
        event.preventDefault()
        if (event.shiftKey) {
          onShortcutRedo()
        } else {
          onShortcutUndo()
        }
        return
      }

      if (hasModifier && key === 'y') {
        event.preventDefault()
        onShortcutRedo()
        return
      }

      if (!hasModifier && selectedImageNode) {
        if (key === 'd') {
          event.preventDefault()
          setActiveImageTool({ nodeId: selectedImageNode.id, mode: 'draw' })
          return
        }

        if (key === 'e') {
          event.preventDefault()
          setActiveImageTool({ nodeId: selectedImageNode.id, mode: 'erase' })
          return
        }
      }

      if (event.key === 'Escape') {
        setActiveImageTool(null)
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        onShortcutDelete()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [imageViewer, isReadonly, selectedSingleNode])

  useEffect(() => {
    if (isReadonly) {
      return
    }

    function onCopy(event: ClipboardEvent) {
      onClipboardCopy(event)
    }

    function onPaste(event: ClipboardEvent) {
      onClipboardPaste(event)
    }

    window.addEventListener('copy', onCopy)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('copy', onCopy)
      window.removeEventListener('paste', onPaste)
    }
  }, [isReadonly])

  const runAutosave = useEffectEvent(async (trigger: 'timer' | 'interaction-idle' | 'resume') => {
    clearAutosaveTimer()

    if (isReadonlyRef.current) {
      return
    }

    if (autosaveConflictRef.current) {
      return
    }

    const autosavedDocument = latestBuildDocumentRef.current()
    if (!autosavedDocument) {
      if (!projectStructureDirtyRef.current) return
      const sessionId = currentSaveSessionId()
      const savingProjectId = projectIdRef.current
      autosaveRunningRef.current = true
      setAutosaveStatus({ kind: 'saving' })
      try {
        if (workspaceDirectoryHandleRef.current) {
          const result = await saveWebProjectSession('autosave', { allowDirectoryPicker: false })
          if (!isCurrentSaveSession(savingProjectId, sessionId)) return
          if (!result.ok || result.stale) {
            keepDocumentDirty()
            setAutosaveStatus({ kind: 'failed', message: result.errors[0]?.message ?? '项目结构仍有未保存修改' })
            return
          }
        } else if (!persistBrowserRecoverySnapshot(null)) {
          keepDocumentDirty()
          setAutosaveStatus({ kind: 'failed', message: '浏览器恢复副本写入失败' })
          return
        }
        autosaveStartedAtRef.current = null
        autosavePendingInteractionRef.current = false
        setAutosaveStatus({ kind: 'idle' })
      } catch (error) {
        if (isCurrentSaveSession(savingProjectId, sessionId)) {
          keepDocumentDirty()
          setAutosaveStatus({ kind: 'failed', message: getErrorMessage(error) })
        }
      } finally { autosaveRunningRef.current = false }
      return
    }

    if (
      mediaPerformanceFlagsRef.current.dragging ||
      mediaPerformanceFlagsRef.current.viewportMoving ||
      interactionRenderPhaseRef.current !== 'idle'
    ) {
      autosavePendingInteractionRef.current = true
      setAutosaveStatus({ kind: 'deferred', reason: 'interaction' })
      return
    }

    autosaveRunningRef.current = true
    autosavePendingInteractionRef.current = false
    clearProjectSaveSuccessFeedback()
    setAutosaveStatus({ kind: 'saving' })

    const savePerf = createSavePerfLogger('autosave', {
      projectId,
      activeBoardId: autosavedDocument.id,
      trigger,
      boardCount: boardSummaries.length,
    })
    let saveCompleted = false
    const persistRecoveryFallback = (reason: string, bindingUnavailable = false) => {
      const fallbackMessage = `本地恢复副本已更新；尚未保存到项目目录。${reason}`

      const recoveryPersisted = savePerf.measureSync('persist-browser-recovery-fallback', () => {
        return persistBrowserRecoverySnapshot(autosavedDocument)
      }, {
        nodeCount: autosavedDocument.nodes.length,
        edgeCount: autosavedDocument.edges.length,
      })
      if (!recoveryPersisted) {
        keepDocumentDirty()
        setAutosaveStatus({ kind: 'failed', message: '浏览器恢复副本写入失败' })
        setLocalFileMessage('保存失败：浏览器恢复副本写入失败')
        saveCompleted = false
        return
      }
      autosaveStartedAtRef.current = null
      autosavePendingInteractionRef.current = false
      keepDocumentDirty()
      setLastRecoveryAt(autosavedDocument.updatedAt)
      setLocalFileMessage(fallbackMessage)
      setAutosaveStatus(bindingUnavailable
        ? { kind: 'idle' }
        : { kind: 'failed', message: fallbackMessage })
      saveCompleted = false
    }

    try {
      const saveRevision = documentRevisionRef.current
      if (import.meta.env.DEV) {
        const persistencePlan = createPersistenceRevisionPlan(projectSaveSession.persistedRevision)
        emitRuntimePathAudit('SAVE_PATH', {
          stage: 'autosave-entry',
          adapter: workspaceDirectoryHandleRef.current ? 'web' : 'legacy',
          projectMode: describeRuntimeProjectMode(projectRuntimeMode, transientProjectLaunch),
          runtimeProjectMode: projectRuntimeMode,
          saveCoordinatorVersion: 'save-coordinator-v2-persisted-revision',
          persistedRevision: projectSaveSession.persistedRevision,
          expectedPreviousRevision: persistencePlan.expectedPreviousRevision,
          targetRevision: persistencePlan.targetRevision,
          runtimeMutationRevision: projectSaveSession.revision,
          requestRevision: saveRevision,
          route: window.location.href,
          timestamp: new Date().toISOString(),
        })
      }
      if (workspaceDirectoryHandleRef.current) {
        const saveSessionId = currentSaveSessionId()
        const saveProjectId = projectSaveSession.projectId
        const linkedSaveResult = await saveWebProjectSession('autosave', {
          allowDirectoryPicker: false,
          perfLogger: savePerf,
        })

        if (linkedSaveResult.stale || !isCurrentSaveSession(saveProjectId, saveSessionId)) return

        if (linkedSaveResult.status !== 'success') {
          const firstError = linkedSaveResult.errors[0]
          if (firstError?.stage === 'revision-conflict' || firstError?.code === 'revision-conflict') {
            return
          }
          persistRecoveryFallback(
            firstError
              ? formatSaveFailureMessage(firstError, webSaveCapability)
              : 'Project directory is not writable for autosave',
            firstError?.stage === 'directory-binding-required',
          )
          return
        }
        if (!linkedSaveResult.stale && documentRevisionRef.current === saveRevision) {
          showProjectSaveSuccessFeedback('auto')
        }
      } else {
        const recoveryPersisted = savePerf.measureSync('persist-browser-recovery-document', () => {
          return persistBrowserRecoverySnapshot(autosavedDocument, saveRevision)
        }, {
          nodeCount: autosavedDocument.nodes.length,
          edgeCount: autosavedDocument.edges.length,
        })
        if (!recoveryPersisted) {
          keepDocumentDirty()
          setAutosaveStatus({ kind: 'failed', message: '浏览器恢复副本写入失败' })
          setLocalFileMessage('保存失败：浏览器恢复副本写入失败')
          return
        }
        autosaveStartedAtRef.current = null
        autosavePendingInteractionRef.current = false
        keepDocumentDirty()
        setLastRecoveryAt(autosavedDocument.updatedAt)
        setLocalFileMessage('本地恢复副本已更新；尚未保存到项目目录')
      }

      saveCompleted = true
      if (documentRevisionRef.current === saveRevision) {
        setAutosaveStatus({ kind: 'idle' })
      }
    } catch (error) {
      persistRecoveryFallback(`Project directory autosave failed: ${getErrorMessage(error)}`)
    } finally {
      autosaveRunningRef.current = false
      savePerf.end({ ok: saveCompleted })
      logRuntimeStateCheck('after-autosave')
    }
  })

  useEffect(() => {
    if (isReadonly || !hasInitializedRef.current || (!hasActiveBoard && !projectStructureDirtyRef.current)) {
      clearAutosaveTimer()
      autosaveStartedAtRef.current = null
      autosavePendingInteractionRef.current = false
      documentContentDirtyRef.current = false
      projectStructureDirtyRef.current = false
      setAutosaveStatus({ kind: 'idle' })
      return
    }

    if (autosaveConflictRef.current) {
      clearAutosaveTimer()
      autosaveStartedAtRef.current = null
      autosavePendingInteractionRef.current = false
      return
    }

    if (!hasUnsavedChangesRef.current) {
      hasUnsavedChangesRef.current = false
      documentContentDirtyRef.current = false
      projectStructureDirtyRef.current = false
      autosaveStartedAtRef.current = null
      autosavePendingInteractionRef.current = false
      clearAutosaveTimer()
      setAutosaveStatus({ kind: 'idle' })
      return
    }

    if (autosaveTimerRef.current || autosaveRunningRef.current) {
      return
    }

    const now = Date.now()
    if (autosaveStartedAtRef.current === null) {
      autosaveStartedAtRef.current = now
    }

    const dueAt = autosaveStartedAtRef.current + autosaveDelayMs
    const waitMs = Math.max(0, dueAt - now)

    setAutosaveStatus({ kind: 'pending', dueAt })
    autosaveTimerRef.current = window.setTimeout(() => {
      void runAutosave('timer')
    }, waitMs)
  }, [autosaveConflictRef, autosavePendingInteractionRef, autosaveRunningRef, autosaveStartedAtRef, autosaveTimerRef, clearAutosaveTimer, documentContentDirtyRef, documentDirtyVersion, hasActiveBoard, hasUnsavedChangesRef, isReadonly, projectStructureDirtyRef])

  useEffect(() => {
    if (autosaveConflictRef.current || interactionRenderPhase !== 'idle' || !autosavePendingInteractionRef.current) {
      return
    }

    const idleAutosaveTimer = window.setTimeout(() => {
      if (!autosavePendingInteractionRef.current) {
        return
      }

      autosavePendingInteractionRef.current = false
      void runAutosave('interaction-idle')
    }, 0)

    return () => window.clearTimeout(idleAutosaveTimer)
  }, [autosaveConflictRef, autosavePendingInteractionRef, interactionRenderPhase])

  useEffect(() => {
    if (!canvasPaletteOpen && !tonePaletteOpen) {
      return
    }

    function handlePointerDown(event: MouseEvent) {
      const target = event.target

      if (!(target instanceof Node)) {
        return
      }

      if (
        canvasPaletteRef.current?.contains(target) ||
        quickCanvasPaletteRef.current?.contains(target) ||
        tonePaletteRef.current?.contains(target)
      ) {
        return
      }

      setCanvasPaletteOpen(false)
      setTonePaletteOpen(false)
    }

    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [canvasPaletteOpen, tonePaletteOpen])

  useEffect(() => {
    if (isReadonly) {
      return
    }

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      if (!hasUnsavedChangesRef.current && !autosaveTimerRef.current) {
        return
      }

      event.preventDefault()
      event.returnValue = ''
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [autosaveTimerRef, hasUnsavedChangesRef, isReadonly])

  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current)
        autosaveTimerRef.current = null
      }
    }
  }, [autosaveTimerRef])

  useEffect(() => {
    if (isReadonly || selectedEdgeIds.length !== 1) {
      setEdgeToolbar(null)
      return
    }

    const selectedEdgeId = selectedEdgeIds[0]
    const clickAnchor = edgeToolbarClickAnchorRef.current
    const viewport = reactFlow.getViewport()
    const canvasRect = canvasRef.current?.getBoundingClientRect()

    if (clickAnchor?.edgeId === selectedEdgeId && canvasRect) {
      setEdgeToolbar({
        edgeId: selectedEdgeId,
        left: canvasRect.left + viewport.x + clickAnchor.flowPosition.x * viewport.zoom,
        top: canvasRect.top + viewport.y + clickAnchor.flowPosition.y * viewport.zoom - 14,
      })
      return
    }

    const edgeElement = document.querySelector(`[data-testid="rf__edge-${selectedEdgeId}"]`)

    if (!(edgeElement instanceof SVGGElement)) {
      setEdgeToolbar(null)
      return
    }

    const edgeRect = edgeElement.getBoundingClientRect()

    setEdgeToolbar({
      edgeId: selectedEdgeId,
      left: edgeRect.left + edgeRect.width / 2,
      top: edgeRect.top - 14,
    })
  }, [edges, isReadonly, nodes, reactFlow, selectedEdgeIds, viewportSnapshot])

  const activeTone = (selectedSingleNode && isTextNode(selectedSingleNode)
    ? ((selectedSingleNode.data as EditableTextNodeData | undefined)?.tone ?? 'mist')
    : 'mist')
  const activeCanvasColor = getCanvasColorOption(canvasColor)
  const activeCanvasIsDark = isDarkCanvasColor(canvasColor)
  const activeCanvasStyle = {
    background: activeCanvasColor.background,
    '--flow-edge-color': activeCanvasIsDark || theme === 'dark' ? '#b9c3cf' : '#434a54',
    '--flow-edge-selected-color': activeCanvasIsDark || theme === 'dark' ? '#eef2f6' : '#353b44',
    '--node-resize-color': theme === 'dark' ? '#dce5ef' : '#727e8d',
  } as CSSProperties
  const activeToneOption =
  toneOptions.find((option) => option.tone === activeTone) ?? toneOptions[0]
  const selectedImageNode = selectedSingleNode && isImageNode(selectedSingleNode) ? selectedSingleNode : null

  const clearTransientUi = useCallback(() => {
    edgeToolbarClickAnchorRef.current = null
    setEdgeToolbar(null)
    setActiveImageTool(null)
    setCanvasPaletteOpen(false)
    setTonePaletteOpen(false)
    window.getSelection()?.removeAllRanges()

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
  }, [])

  const refreshViewportRenderShell = useCallback((viewport: Viewport) => {
    if (!shouldRefreshViewportShell(frozenViewportRectRef.current, viewport, canvasViewportSize)) return
    const next = computeViewportCulling({ nodes: preparedNodes, viewport, viewportSize: canvasViewportSize,
      forcedVisibleNodeIds: protectedRenderNodeIds, buffer: interactionRenderShellBuffer })
    frozenViewportRectRef.current = next.rect
    frozenRenderedNodesRef.current = next.visibleNodes
    frozenRenderedEdgesRef.current = preparedEdges.filter(edge => next.visibleNodeIds.has(edge.source) || next.visibleNodeIds.has(edge.target))
    setInteractionRenderViewport(viewport)
  }, [canvasViewportSize, interactionRenderShellBuffer, preparedEdges, preparedNodes, protectedRenderNodeIds])

  const handleViewportMoveStart = useCallback((_: MouseEvent | TouchEvent | null, viewport: Viewport) => {
    logRuntimeStateCheck('before-pan')
    pendingViewportRef.current = { ...viewport }
    canvasDetailStore.setZoom(viewport.zoom)
    const wasViewportMoving =
      mediaPerformanceFlagsRef.current.viewportMoving ||
      mediaViewportMoveEndTimerRef.current !== null
    const isZoomInteraction = Math.abs(viewport.zoom - viewportSnapshot.zoom) > viewportZoomInteractionEpsilon

    clearMediaViewportMoveEndTimer()
    freezeRenderedInteractionLayer('viewport-move-start')
    // The mounted nodes already cover a buffer beyond the screen. Only extend
    // it once the camera approaches its edge, even on the first move.
    if (!frozenViewportRectRef.current && frozenRenderedNodesRef.current === renderedNodes) {
      frozenViewportRectRef.current = viewportCulling.rect
    }
    refreshViewportRenderShell(viewport)
    if (isZoomInteraction) {
      setViewportZoomInteraction(true)
    }
    setMediaViewportMovingActive(true, viewport.zoom)
    if (runtimeVisibleNodeIdsRef.current.size === 0) {
      applyCoarseRuntimeVisibleNodeIds(viewport, 'viewport-move-start-empty-visibility')
    }
    recordCanvasPerformanceDiagnostic(
      {
        kind: 'viewport-move-start',
        component: 'FlowBoardPage',
        viewport,
      },
      {
        counter: 'viewportMoveStarts',
      },
    )

    if (wasViewportMoving) {
      updatePanRenderVerification(viewport)
      return
    }

    beginPanRenderVerification(viewport)
  }, [canvasDetailStore, applyCoarseRuntimeVisibleNodeIds, clearMediaViewportMoveEndTimer, freezeRenderedInteractionLayer, refreshViewportRenderShell, logRuntimeStateCheck, renderedNodes, setMediaViewportMovingActive, setViewportZoomInteraction, viewportCulling.rect, viewportSnapshot.zoom])

  const handleViewportMove = useCallback((event: MouseEvent | TouchEvent | null, viewport: Viewport) => {
    // React Flow omits onMoveEnd for setViewport/setCenter and control-button zooms.
    // Keep their render shell and final viewport on the same path as native gestures.
    if (!event && !mediaPerformanceFlagsRef.current.viewportMoving) handleViewportMoveStart(null, viewport)
    pendingViewportRef.current = { ...viewport }
    canvasDetailStore.setZoom(viewport.zoom)
    refreshViewportRenderShell(viewport)
    if (
      !viewportZoomInteractionRef.current &&
      Math.abs(viewport.zoom - viewportSnapshot.zoom) > viewportZoomInteractionEpsilon
    ) {
      setViewportZoomInteraction(true)
    }
    updatePanRenderVerification(viewport)
    if (!event) finishViewportMoveRef.current(viewport)
  }, [canvasDetailStore, handleViewportMoveStart, refreshViewportRenderShell, setViewportZoomInteraction, viewportSnapshot.zoom])

  const handleViewportMoveEnd = useCallback((_: MouseEvent | TouchEvent | null, viewport: Viewport) => {
    pendingViewportRef.current = { ...viewport }
    canvasDetailStore.setZoom(viewport.zoom)
    clearMediaViewportMoveEndTimer()
    mediaViewportMoveEndTimerRef.current = window.setTimeout(() => {
      mediaViewportMoveEndTimerRef.current = null
      releaseRenderedInteractionLayerFreeze('viewport-move-end')
      frozenViewportRectRef.current = null
      setInteractionRenderViewport(null)
      setMediaViewportMovingActive(false, viewport.zoom)
      applyExactRuntimeVisibleNodeIds(viewport, 'viewport-move-end')
      recordCanvasPerformanceDiagnostic(
        {
          kind: 'viewport-move-end',
          component: 'FlowBoardPage',
          viewport,
        },
        {
          counter: 'viewportMoveEnds',
        },
      )
      updatePanRenderVerification(viewport)
      const runtimeViewport = latestBoardRuntimeSnapshotRef.current?.viewport ?? viewportSnapshot
      if (
        !isReadonlyRef.current &&
        (runtimeViewport.x !== viewport.x ||
          runtimeViewport.y !== viewport.y ||
          runtimeViewport.zoom !== viewport.zoom)
      ) {
        markViewportChanged()
        commitBoardViewportToRuntime('viewport-final', viewport)
      }
      setViewportSnapshot((currentViewport) =>
        currentViewport.x === viewport.x &&
        currentViewport.y === viewport.y &&
        currentViewport.zoom === viewport.zoom
          ? currentViewport
          : viewport,
      )
      logRuntimeStateCheck('after-pan')
    }, 90)
  }, [canvasDetailStore, applyExactRuntimeVisibleNodeIds, clearMediaViewportMoveEndTimer, commitBoardViewportToRuntime, logRuntimeStateCheck, markViewportChanged, releaseRenderedInteractionLayerFreeze, setMediaViewportMovingActive, viewportSnapshot])

  finishViewportMoveRef.current = viewport => handleViewportMoveEnd(null, viewport)

  useEffect(() => {
    // React Flow skips onMoveEnd when a mouse drag finishes at its origin,
    // including a middle click. Release the frozen layers for those gestures too.
    let origin: Viewport | null = null
    return reactFlowStore.subscribe((current, previous) => {
      if (current.paneDragging === previous.paneDragging) return
      const [x, y, zoom] = current.transform
      if (current.paneDragging) {
        origin = { x, y, zoom }
      } else {
        if (origin && mediaPerformanceFlagsRef.current.viewportMoving &&
          origin.x === x && origin.y === y && origin.zoom === zoom) {
          finishViewportMoveRef.current({ x, y, zoom })
        }
        origin = null
      }
    })
  }, [reactFlowStore, activeFlowId, documentSourceEpoch])

  const handleNodeClick = useCallback(() => {
    edgeToolbarClickAnchorRef.current = null
    setEdgeToolbar(null)
  }, [])

  const handleCanvasPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (isReadonly || imageViewer || !shouldFocusWhiteboardCanvas(event.target)) {
      return
    }

    event.currentTarget.focus({ preventScroll: true })
  }, [imageViewer, isReadonly])

  const handleAIScopeChange = (groupId: string | null) => {
    if (isReadonly) return
    if (groupId && nodeByIdRef.current.get(groupId)?.type !== 'groupFrame') throw new Error('分组已不存在，请重新选择')
    const next = {key: aiScopeKey, groupId, revision: aiScopeRef.current.revision + 1}
    aiScopeRef.current = next
    flushSync(() => setAIScope(next))
  }
  const handleAIProtectionChange = (groupId: string, protectedValue: boolean) => {
    if (isReadonly) return
    const group = nodeByIdRef.current.get(groupId)
    if (group?.type !== 'groupFrame') throw new Error('分组已不存在，请重新选择')
    if ((group.data as GroupFrameNodeData).aiProtected === protectedValue) return
    flushSync(() => {
      pushHistory(); markDocumentDirty()
      setNodes(current => current.map(node => node.id === groupId ? { ...node, data: { ...node.data, aiProtected: protectedValue } } : node))
    })
    commitCurrentBoardToRuntimeRef.current('ai-group-protection')
  }
  const searchProject = useMemo(() => {
    if (!canvasSearchOpen) return null
    const document = buildDocument()
    const snapshot = getCurrentProjectSnapshot?.() ?? buildProjectSnapshot(document)
    if (!document) return snapshot
    return { ...snapshot, boards: snapshot.boards.some(board => board.document.id === document.id)
      ? snapshot.boards.map(board => board.document.id === document.id ? { ...board, document } : board)
      : [...snapshot.boards, { document, summary: buildBoardSummaryFromDocument(document) }] }
  }, [buildDocument, buildProjectSnapshot, canvasSearchOpen, getCurrentProjectSnapshot])
  const handleSearchLocate = async (result: CanvasSearchResult) => {
    const origin = captureMediaReadOperation()
    if (result.boardId === activeFlowId) { await locateCollaborationNode(result.nodeId); return }
    if (!onHistoryBoardLocate) throw new Error('当前入口不支持跨白板定位')
    await flushCollaborationHistory()
    origin.assertCurrent()
    await onHistoryBoardLocate(result.boardId, result.nodeId)
    setCanvasSearchOpen(false)
  }
  const openCanvasSearch = useCallback(() => {
    flushActiveBoardRuntime('canvas-search')
    setCollaborationOpen(false); setGroupCollaborationOpen(false); setCanvasSearchOpen(true)
  }, [flushActiveBoardRuntime])
  useEffect(() => {
    if (isEmbedMode || imageViewer) return
    const onSearchKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'f' || isTypingTarget(event.target)) return
      event.preventDefault(); openCanvasSearch()
    }
    window.addEventListener('keydown', onSearchKey)
    return () => window.removeEventListener('keydown', onSearchKey)
  }, [imageViewer, isEmbedMode, openCanvasSearch])

  const latestCanvasAgentStateRef = useRef<CanvasAgentState>(null!)
  latestCanvasAgentStateRef.current = {
    projectId, boardId: activeFlowId, title: boardTitle,
    version: `${currentSaveSessionId()}:${documentSourceEpoch ?? 0}`,
    readOnly: isReadonly, persistence: directoryBindingState.status,
    nodes: storedCanvasNodes, edges: storedCanvasEdges, selectedNodeIds,
    collaboration: { groupId: effectiveAIScope.groupId,
      protectedGroupIds: storedCanvasNodes.filter(node => node.type === 'groupFrame' && (node.data as StoredGroupNodeData).aiProtected).map(node => node.id) },
  }
  const canvasAgent = useCanvasAgent({
    projectId, boardId: activeFlowId, title: boardTitle,
    sessionId: `${documentSourceEpoch ?? 0}:${currentSaveSessionId()}`,
    readOnly: isReadonly,
    getState: () => {
      const current = latestCanvasAgentStateRef.current
      return { ...current, version: `${current.version}:${documentRevisionRef.current}:${aiScopeRef.current.revision}`,
        readOnly: current.readOnly || !!interactionStateRef.current.drag }
    },
    readImage: async (state, nodeId, assetId) => {
      const node = state.nodes.find(node => node.id === nodeId)
      const imageIds = node?.type === 'diagramNode' && 'document' in node.data ? collectDiagramImageAssetIds([node])
        : node?.type === 'imageNode' && 'assetId' in node.data && node.data.assetId ? [node.data.assetId] : []
      const imageId = assetId ?? imageIds[0]
      const loadedImages = imageId && imageIds.includes(imageId) ? await ensureImageAssets([imageId]) : []
      const loadedVideos = node?.type === 'videoNode' && 'assetId' in node.data && node.data.assetId ? await ensureVideoAssets([node.data.assetId]) : []
      return readCanvasImage(state, nodeId, assetId, { images: { ...imageAssetMapRef.current, ...Object.fromEntries(loadedImages.map(asset => [asset.id, asset])) },
        videos: { ...videoAssetMapRef.current, ...Object.fromEntries(loadedVideos.map(asset => [asset.id, asset])) } })
    },
    beforeApply: async () => {
      const document = latestBuildDocumentRef.current()
      if (!document) throw new Error('当前白板不可用')
      await createCollaborationCheckpoint(document, 'AI 修改前恢复点', 'ai')
    },
    apply: (plan) => {
      const handlers = editorHandlersRef.current
      if (!handlers) throw new Error('编辑器尚未准备好')
      const finishHistory = beginCollaborationAIChange()
      try {
      flushSync(() => {
        pushHistory()
        stageUnpersistedProjectAssets({
          imageAssetIds: plan.media.flatMap(media => media.imageAsset ? [media.imageAsset.id] : []),
          videoAssetIds: plan.media.flatMap(media => media.videoAsset ? [media.videoAsset.id] : []),
        })
        for (const media of plan.media) {
          if (media.imageAsset) {
            imageAssetMapRef.current = { ...imageAssetMapRef.current, [media.imageAsset.id]: media.imageAsset }
            updateImageAssetMap(imageAssetMapRef.current)
          }
          if (media.videoAsset) {
            videoAssetMapRef.current = { ...videoAssetMapRef.current, [media.videoAsset.id]: media.videoAsset }
            updateVideoAssetMap(videoAssetMapRef.current)
          }
          if (media.audioAsset) persistedBinaryAssetsRef.current = [...persistedBinaryAssetsRef.current, media.audioAsset]
        }
        markDocumentDirty()
        // AI writes must not discard an in-progress human label draft by clearing selection.
        const editingEdgeId = edgeLabelEdit?.projectId === projectId && edgeLabelEdit.boardId === activeFlowId
          && plan.edges.some(edge => edge.id === edgeLabelEdit.edgeId) ? edgeLabelEdit.edgeId : null
        const nextNodes = editingEdgeId ? plan.nodes.map(node => ({ ...node, selected: false })) : plan.nodes
        const fittableGroupIds = new Set(plan.fittableGroupIds)
        aiGeometryFitRef.current = {nodeIds: new Set([...plan.createdIds, ...plan.updatedIds, ...plan.movedIds]), groupIds: fittableGroupIds}
        setNodes(attachNodeHandlers(fitGroupsAroundChildren(nextNodes, plan.affectedGroupIds, fittableGroupIds), handlers))
        setEdges(editingEdgeId ? plan.edges.map(edge => ({ ...edge, selected: edge.id === editingEdgeId })) : plan.edges)
        setSelectedNodeIds(editingEdgeId ? [] : plan.createdIds)
        setSelectedEdgeIds(editingEdgeId ? [editingEdgeId] : [])
      })
      commitCurrentBoardToRuntimeRef.current('ai-canvas-edit')
      } finally { finishHistory() }
    },
    save: async () => {
      if (directoryBindingState.status !== 'linked' || !workspaceDirectoryHandleRef.current) {
        throw new Error('项目尚未关联正式目录，请先在画布中保存项目；浏览器恢复副本不等于正式落盘')
      }
      const result = await saveWebProjectSession('manual', { allowDirectoryPicker: false })
      if (!result.ok || result.status !== 'success' || result.stale) {
        throw new Error(result.errors.map(error => error.message).join('；') || '正式保存失败或会话已变化')
      }
      return { status: 'saved', revision: result.saveRevision, projectId, boardId: activeFlowId }
    },
    onActivity: setLocalFileMessage,
  })

  const webSaveStatus = deriveWebSaveStatus({
    autosaveStatus,
    bindingStatus: directoryBindingState.status,
    hasUnsavedChanges: hasUnsavedChangesRef.current,
    isSaving,
    lastSavedAt,
    lastRecoveryAt,
    localFileMessage,
  })
  const directoryBindingPresentation = getProjectDirectoryBindingPresentation(directoryBindingState.status)
  const selectedEdgeType = edgeToolbar
    ? edges.find((edge) => edge.id === edgeToolbar.edgeId)?.type ?? 'default'
    : null
  return (
    <div
      className={`flow-shell${isEmbedMode ? ' flow-shell--embed' : ''}`}
      onCompositionStartCapture={history.beginComposition}
      onCompositionEnd={history.endComposition}
    >
      {!isEmbedMode ? (
        <div className="flow-toolbar-wrapper">
          <header className="flow-toolbar">
            <div className="flow-toolbar__title-group">
              <p className="flow-toolbar__eyebrow">角色设计白板</p>
              {hasActiveBoard ? (
                <input
                  className="flow-title-input"
                  onBlur={handleTitleBlur}
                  onChange={(event) => handleTitleChange(event.target.value)}
                  onFocus={handleTitleFocus}
                  placeholder="输入白板标题"
                  readOnly={isReadonly}
                  value={boardTitle}
                />
              ) : (
                <div className="flow-title-empty">{toolbarTitle}</div>
              )}
            </div>
            <div className="flow-toolbar__meta-row">
            {!isEmbedMode ? <button type="button" className="flow-chip" aria-label="打开协作历史" aria-expanded={collaborationOpen}
              onClick={() => { setCanvasSearchOpen(false); setGroupCollaborationOpen(false); setCollaborationOpen(value => !value); void synchronizeCollaborationPromotion().then(flushCollaborationHistory).then(collaboration.refresh).catch(() => undefined) }}>协作历史</button> : null}
            <button type="button" className="flow-chip" aria-label="打开 AI 协作" aria-expanded={groupCollaborationOpen} disabled={!hasActiveBoard}
              onClick={() => { setCollaborationOpen(false); setCanvasSearchOpen(false); setGroupCollaborationOpen(value => !value) }}>
              {effectiveAIScope.groupId ? 'AI协作 · 仅此组' : 'AI协作'}</button>
            <button type="button" className="flow-chip" aria-label="搜索画布" aria-expanded={canvasSearchOpen} title="搜索画布（Cmd/Ctrl+F）" onClick={() => openCanvasSearch()}>搜索</button>
            <button type="button" className="flow-chip" onClick={canvasAgent.toggle}
              title="允许本机 AI 读取与编辑当前画布；点击暂停或恢复连接">
              {!canvasAgent.enabled ? 'AI已暂停' : canvasAgent.status === 'connected' ? 'AI已连接' : canvasAgent.status === 'connecting' ? 'AI连接中' : 'AI未连接'}
            </button>

              <span className="flow-chip flow-chip--id" title={hasActiveBoard ? activeFlowId ?? undefined : projectId}>{hasActiveBoard ? `ID · ${activeFlowId}` : `项目 · ${projectId}`}</span>
              {localFilePathLabel ? <span className="flow-chip flow-chip--path" title={`项目路径 · ${localFilePathLabel}`}>项目路径 · {localFilePathLabel}</span> : null}
              <span
                className={`flow-chip flow-chip--save flow-chip--save-${webSaveStatus.kind}`}
                title={webSaveStatus.detail}
              >
                {webSaveStatus.label}
              </span>
              {mediaLoadError ? <span className="flow-chip flow-chip--save-failed" role="alert" title={mediaLoadError}>
                素材读取失败
                <button type="button" onClick={retryMediaLoad}>重试素材</button>
              </span> : null}
              <button
                aria-label={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
                className="flow-theme-toggle"
                onClick={toggleTheme}
                title={theme === 'dark' ? '浅色模式' : '深色模式'}
                type="button"
              >
                <ThemeToggleIcon theme={theme} />
              </button>
            </div>
          </header>
        </div>
      ) : (
        <div className="flow-embed-bar">
          <span>{boardTitle}</span>
          <span>{isReadonly ? '只读嵌入' : '交互嵌入'}</span>
        </div>
      )}

      {!isEmbedMode ? <SaveFeedback feedback={saveSuccessFeedback} /> : null}

      <div className={`flow-stage${isDockOpen ? ' flow-stage--dock-open' : ''}${shouldSimplifyInteractionVisuals ? ' flow-stage--interaction-simplified' : ''}`}>
        <div
          className={`flow-canvas${hasActiveBoard ? '' : ' flow-canvas--empty'}${mediaTitlesHidden ? ' flow-canvas--hide-media-titles' : ''}${shouldSimplifyInteractionVisuals ? ' flow-canvas--interaction-simplified' : ''}${canvasOverview ? ' flow-canvas--overview' : ''}`}
          onDragOver={handleCanvasDragOver}
          onDrop={handleCanvasDrop}
          onDoubleClickCapture={handleCanvasDoubleClickCapture}
          onPointerDown={handleCanvasPointerDown}
          ref={canvasRef}
          style={activeCanvasStyle}
          tabIndex={-1}
        >
          {hasActiveBoard ? (
            <CanvasDetailStoreProvider store={canvasDetailStore}>
            <MediaRuntimeStoreProvider store={mediaRuntimeStoreRef.current}>
              <NodeVisualInteractionStoreProvider store={nodeVisualInteractionStoreRef.current}>
                <ReactFlow
                  defaultEdgeOptions={defaultEdgeOptionsRef.current}
                  defaultViewport={initialDocument.viewport}
                  deleteKeyCode={null}
                  edgeTypes={edgeTypesRef.current}
                  edges={renderedEdges}
                  edgesUpdatable={!isReadonly}
                  elementsSelectable={!isReadonly}
                  maxZoom={10}
                  minZoom={0.12}
                  nodeTypes={nodeTypesRef.current}
                  nodes={renderedNodes}
                  nodesConnectable={!isReadonly}
                  nodesDraggable={!isReadonly}
                  nodeDragThreshold={1}
                  panOnDrag={panMouseButtons}
                  onConnect={handleConnect}
                  onConnectEnd={handleConnectEnd}
                  onConnectStart={handleConnectStart}
                  onEdgeClick={handleEdgeClick}
                  onEdgeDoubleClick={handleEdgeDoubleClick}
                  onEdgesChange={handleEdgesChange}
                  onMove={handleViewportMove}
                  onMoveStart={handleViewportMoveStart}
                  onMoveEnd={handleViewportMoveEnd}
                  onPaneClick={clearTransientUi}
                  onNodeClick={handleNodeClick}
                  onReconnect={handleReconnect}
                  onNodeDragStart={handleNodeDragStart}
                  onNodeDragStop={handleNodeDragStop}
                  onNodesChange={handleNodesChange}
                  onSelectionChange={handleSelectionChange}
                  proOptions={proOptionsRef.current}
                  selectionKeyCode={null}
                  selectionMode={SelectionMode.Partial}
                  selectionOnDrag
                >
                  {diagramGuides.length > 0 ? <DiagramGuides guides={diagramGuides} /> : null}
                  {gridVisible ? (
                    <Background color={activeCanvasColor.dotColor} gap={24} size={1} variant={BackgroundVariant.Dots} />
                  ) : null}
                  {!isEmbedMode ? (
                    <Controls className="flow-controls" position="bottom-left" showFitView={false} showInteractive={false} />
                  ) : null}
                </ReactFlow>
              </NodeVisualInteractionStoreProvider>
            </MediaRuntimeStoreProvider>
            </CanvasDetailStoreProvider>
          ) : (
            <div className="flow-empty-state">
              <div className="flow-empty-state__panel">
                <h3 className="flow-empty-state__title">当前项目还没有白板</h3>
                <p className="flow-empty-state__description">新建一张白板，或者导入现有白板开始编辑。</p>
                <div className="flow-empty-state__actions">
                  <button className="primary-button" onClick={() => onCreateBoardRequest?.()} type="button">
                    新建白板
                  </button>
                  <button className="secondary-button" onClick={() => void handleImportBoardFile()} type="button">
                    导入白板
                  </button>
                </div>
              </div>
            </div>
          )}

          {hasActiveBoard && !isReadonly && edgeToolbar ? (
            <div
              aria-label="线条工具"
              className="edge-toolbar"
              role="toolbar"
              style={{
                left: edgeLabelEdit ? Math.max(Math.min(156, window.innerWidth / 2), Math.min(window.innerWidth - 156, edgeToolbar.left)) : edgeToolbar.left,
                top: edgeLabelEdit ? Math.max(56, Math.min(window.innerHeight - 190, edgeToolbar.top)) : edgeToolbar.top,
              }}
            >
              <button
                className={`edge-toolbar__button${
                  selectedEdgeType === 'default'
                    ? ' edge-toolbar__button--active'
                    : ''
                }`}
                aria-label="曲线"
                aria-pressed={selectedEdgeType === 'default'}
                onClick={() => handleEdgeTypeChange(edgeToolbar.edgeId, 'default')}
                title="曲线"
                type="button"
              >
                <EdgeToolbarIcon kind="curve" />
              </button>
              <button
                className={`edge-toolbar__button${
                  selectedEdgeType === 'smoothstep'
                    ? ' edge-toolbar__button--active'
                    : ''
                }`}
                aria-label="正交线"
                aria-pressed={selectedEdgeType === 'smoothstep'}
                onClick={() => handleEdgeTypeChange(edgeToolbar.edgeId, 'smoothstep')}
                title="正交线"
                type="button"
              >
                <EdgeToolbarIcon kind="orthogonal" />
              </button>
              <button
                className={`edge-toolbar__button${
                  selectedEdgeType === 'straight'
                    ? ' edge-toolbar__button--active'
                    : ''
                }`}
                aria-label="直线"
                aria-pressed={selectedEdgeType === 'straight'}
                onClick={() => handleEdgeTypeChange(edgeToolbar.edgeId, 'straight')}
                title="直线"
                type="button"
              >
                <EdgeToolbarIcon kind="straight" />
              </button>
              <button className="edge-toolbar__button edge-toolbar__label-trigger" aria-label="编辑连线说明"
                aria-expanded={edgeLabelEdit?.edgeId === edgeToolbar.edgeId}
                title="连线说明（双击连线编辑）" type="button"
                onClick={() => startEdgeLabelEdit(edgeToolbar.edgeId)}>文字</button>
              <button
                className="edge-toolbar__button edge-toolbar__button--danger"
                aria-label="删除线条"
                onClick={() => handleDeleteEdge(edgeToolbar.edgeId)}
                title="删除线条"
                type="button"
              >
                <EdgeToolbarIcon kind="delete" />
              </button>
              {edgeLabelEdit && edgeLabelEdit.edgeId === edgeToolbar.edgeId
                && edgeLabelEdit.projectId === projectId && edgeLabelEdit.boardId === activeFlowId ? (
                <EdgeLabelEditor key={`${edgeLabelEdit.boardId}:${edgeLabelEdit.edgeId}`}
                  edgeId={edgeLabelEdit.edgeId} initialValue={edgeLabelEdit.initialValue} error={edgeLabelError}
                  onConfirm={confirmEdgeLabelEdit} onCancel={cancelEdgeLabelEdit} />
              ) : null}
            </div>
          ) : null}

          {audioProductionSource ? <AudioProductionPanel
            key={`${projectId}:${activeFlowId}:${audioProductionSource.id}`}
            data={normalizeAudioProduction(audioProductionSource.data as AudioProductionData)}
            readOnly={isReadonly} busy={audioProduction.busy.includes(audioProductionSource.id)} error={audioProduction.errors[audioProductionSource.id]}
            onClose={() => setAudioProductionNodeId(null)} onEditStart={pushHistory}
            onChange={patch => handleAudioProductionChange(audioProductionSource.id, patch)}
            onImport={file => { void audioProduction.importFile(audioProductionSource.id, file) }}
            onGenerate={() => { void audioProduction.generate(audioProductionSource.id) }}
            onResume={() => { void audioProduction.resume(audioProductionSource.id) }} onPublish={handlePublishAudioCandidate}
          /> : null}
          {hasActiveBoard && selectedSingleNode?.type === 'videoGeneration' ? <VideoGenerationPanel
            key={`${generationSession}:${selectedSingleNode.id}`}
            sessionKey={generationSession}
            node={selectedSingleNode as Node<VideoGenerationData>} nodes={nodes} edges={edges} assets={imageAssetMap} readOnly={isReadonly}
            onChange={handleGenerationChange} onResult={handleGenerationResult}
            onLocate={(id) => { const target = nodes.find((n) => n.id === id); if (target) { const position = getAbsoluteNodePosition(target, new Map(nodes.map((n) => [n.id, n]))); void reactFlow.setCenter(position.x + 160, position.y + 90, { zoom: Math.max(reactFlow.getZoom(), 0.7), duration: 250 }) } }}
          /> : null}

          {hasActiveBoard && imageViewer ? <ImageViewerOverlay key={`${imageViewer.nodeId}:${imageViewer.src}`}
            onClose={() => setImageViewer(null)} viewer={imageViewer}
            annotations={(nodeById.get(imageViewer.nodeId)?.data as ImageNodeData | undefined)?.imageAnnotations}
            onSaveAnnotations={isReadonly ? undefined : (next, expected) => handleImageAnnotationSave(imageViewer, next, expected)} /> : null}
          {hasActiveBoard && videoViewer ? <VideoViewerOverlay key={`${videoViewer.nodeId}:${videoViewer.src}`} onClose={() => setVideoViewer(null)} viewer={videoViewer} /> : null}
          {hasActiveBoard && boardViewer ? <BoardViewerOverlay key={`${boardViewer.boardId}:${boardViewer.src}`} onClose={() => setBoardViewer(null)} onOpenBoard={handleOpenBoardReference} viewer={boardViewer} /> : null}
          <input
            accept={`${WHITEBOARD_PROJECT_ENTRY_EXTENSION},.json,.roleflow-project.json,.roleflow.json,application/json`}
            className="flow-hidden-file-input"
            onChange={(event) => {
              const file = event.target.files?.[0]

              if (file) {
                void importProjectFile(file)
              }
            }}
            ref={projectFileInputRef}
            type="file"
          />
          {hasActiveBoard && !isEmbedMode ? (
            <div className="flow-quickbar-wrapper">
            <div className="flow-quickbar" onMouseDown={(event) => event.stopPropagation()}>
              <input
                accept={imageFileAccept}
                className="flow-hidden-file-input"
                multiple
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? [])

                  if (files.length > 0) {
                    void importImageFiles(files)
                  }

                  if (imageFileInputRef.current) {
                    imageFileInputRef.current.value = ''
                  }
                }}
                ref={imageFileInputRef}
                type="file"
              />
              <div className="flow-quickbar__actions">
                <button aria-label="添加文字节点" className="flow-quickbar__button" disabled={isReadonly} onClick={handleAddNode} title="添加文字节点" type="button">
                  <QuickbarIcon kind="text" />
                </button>
                <button
                  aria-label="添加图片节点"
                  className="flow-quickbar__button"
                  disabled={isReadonly}
                  onClick={() => imageFileInputRef.current?.click()}
                  title="添加图片节点"
                  type="button"
                >
                  <QuickbarIcon kind="image" />
                </button>
                <button
                  aria-label="添加视频生成节点"
                  className="flow-quickbar__button"
                  disabled={isReadonly}
                  onClick={handleAddVideoGeneration}
                  title="添加视频生成节点"
                  type="button"
                >
                  <QuickbarIcon kind="video" />
                </button>
                <button type="button" className="flow-quickbar__button" disabled={isReadonly} onClick={handleAddAudioProduction} title="音频制作" aria-label="音频制作"><span style={{ fontSize: 20 }}>♫</span></button>
                <button aria-label="添加 CodexNode" className="flow-quickbar__button" disabled={isReadonly} onClick={handleAddCodexNode} title="添加 CodexNode" type="button">
                  <QuickbarIcon kind="codex" />
                </button>
                <button aria-label="添加流程架构图框" className="flow-quickbar__button" disabled={isReadonly} onClick={handleAddDiagramFrame} title="添加流程架构图框" type="button">
                  <QuickbarIcon kind="diagram" />
                </button>
                <button className={`flow-quickbar__button${diagramSnapEnabled ? ' flow-quickbar__button--active' : ''}`}
                  type="button" aria-label="吸附对齐" aria-pressed={diagramSnapEnabled} title={diagramSnapEnabled ? '吸附对齐：开启' : '吸附对齐：关闭'}
                  onClick={() => { setDiagramSnapEnabled((value) => !value); setDiagramGuides([]); diagramDragPositionsRef.current = {} }}>
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M12 2v20M4 5h5v5H4zM15 14h5v5h-5zM3 12h18" /></svg>
                </button>
                <div className="flow-quickbar__palette" ref={quickCanvasPaletteRef}>
                  <button
                    aria-label="画布背景颜色"
                    aria-expanded={canvasPaletteOpen}
                    className={`flow-quickbar__button flow-quickbar__button--palette${canvasPaletteOpen ? ' flow-quickbar__button--active' : ''}`}
                    disabled={isReadonly}
                    onClick={() => {
                      setCanvasPaletteOpen((current) => !current)
                      setTonePaletteOpen(false)
                    }}
                    title="画布背景颜色"
                    type="button"
                  >
                    <span className="flow-quickbar__preview" style={{ background: activeCanvasColor.background }} />
                    <QuickbarIcon kind="palette" />
                  </button>
                  {canvasPaletteOpen ? (
                    <div className="flow-quickbar__palette-menu">
                      <div className="flow-quickbar__palette-header">
                        <span>画布背景色</span>
                        <button aria-label="关闭画布背景色板" onClick={() => setCanvasPaletteOpen(false)} type="button">×</button>
                      </div>
                      <div
                        className="flow-quickbar__color-area"
                        onPointerDown={handleCustomCanvasAreaPointer}
                        onPointerMove={(event) => {
                          if (event.buttons === 1) {
                            handleCustomCanvasAreaPointer(event)
                          }
                        }}
                        style={{ '--quickbar-hue': customCanvasColor.hue } as CSSProperties}
                      >
                        <span
                          className="flow-quickbar__color-area-thumb"
                          style={{
                            left: `${customCanvasColor.saturation}%`,
                            top: `${100 - customCanvasColor.value}%`,
                          }}
                        />
                      </div>
                      <input
                        aria-label="画布背景色相"
                        className="flow-quickbar__hue"
                        max={360}
                        min={0}
                        onChange={(event) => handleCustomCanvasHueChange(Number(event.target.value))}
                        type="range"
                        value={customCanvasColor.hue}
                      />
                      <div className="flow-quickbar__swatch-row">
                        {canvasColorOptions.map((option) => (
                          <button
                            aria-label={option.label}
                            className={`flow-quickbar__swatch${canvasColor === option.id ? ' flow-quickbar__swatch--active' : ''}`}
                            key={option.id}
                            onClick={() => {
                              handleCanvasColorChange(option.id)
                              setCanvasPaletteOpen(false)
                            }}
                            title={option.label}
                            type="button"
                          >
                            <span className="flow-quickbar__swatch-fill" style={{ background: option.background }} />
                          </button>
                        ))}
                      </div>
                      <div className="flow-quickbar__hex-row">
                        <span>#</span>
                        <input
                          aria-label="自定义画布背景色"
                          onChange={(event) => handleCustomCanvasHexChange(event.target.value)}
                          value={customCanvasColor.hex.replace(/^#/, '')}
                        />
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
            </div>
          ) : null}
        </div>

        {groupCollaborationOpen && !isEmbedMode ? <GroupCollaborationPanel nodes={storedCanvasNodes}
          groupId={effectiveAIScope.groupId} selectedGroupId={selectedSingleNode?.type === 'groupFrame' ? selectedSingleNode.id : undefined}
          readOnly={isReadonly} onScopeChange={handleAIScopeChange} onProtectChange={handleAIProtectionChange}
          onLocateGroup={locateCollaborationNode} onClose={() => setGroupCollaborationOpen(false)} /> : null}
        {canvasSearchOpen && !isEmbedMode && searchProject ? <CanvasSearchPanel project={searchProject} currentBoardId={activeFlowId}
          assets={persistedBinaryAssetsRef.current} onLocate={handleSearchLocate} onClose={() => setCanvasSearchOpen(false)} /> : null}

        {collaborationOpen && !isEmbedMode ? <CollaborationHistoryPanel
          key={projectId} currentBoardId={activeFlowId || undefined} entries={collaboration.entries}
          selectedEntryId={collaborationSelectedId} onSelect={setCollaborationSelectedId}
          loading={collaboration.loading} error={[collaboration.loadError, collaborationMigrationError].filter(Boolean).join('；') || undefined} busy={collaborationBusy || isReadonly}
          onClose={() => setCollaborationOpen(false)} onCreateCheckpoint={handleCollaborationCheckpoint}
          onRefresh={async () => { await synchronizeCollaborationPromotion(); await flushCollaborationHistory(); await collaboration.refresh() }}
          onRestore={handleCollaborationRestore} onLocate={handleCollaborationLocate}
          backupStatus={collaborationBackup?.status} backupBusy={collaborationBackup?.busy || isReadonly}
          backupEntries={collaborationBackup?.entries} onChooseBackupDirectory={async () => { if (collaborationBackup && await collaborationBackup.chooseDirectory()) await collaborationBackup.backupNow('首次独立备份') }}
          onBackupNow={collaborationBackup ? () => collaborationBackup.backupNow() : undefined} onRefreshBackups={collaborationBackup?.refreshBackups}
          onRestoreBackup={collaborationBackup?.restoreBackup}
        /> : null}

        {diagramDocumentNodeId && nodes.find((node) => node.id === diagramDocumentNodeId)?.type === 'diagramNode' ? (() => {
          const node = nodes.find((candidate) => candidate.id === diagramDocumentNodeId)!
          const data = node.data as DiagramNodeData
          return <DiagramDocumentPanel key={`${activeFlowId}:${node.id}`} nodeId={node.id} title={data.title}
            document={data.document ?? { blocks: [] }} imageAssets={imageAssetMap} readOnly={isReadonly}
            saveLabel={webSaveStatus.label} saveDetail={webSaveStatus.detail ?? ''} saving={isSaving}
            onSave={() => void handleSave()}
            onTitleChange={(title) => handleNodeTitleChange(node.id, title)}
            onChange={(document, structural, expectedDocument) => handleDiagramDocumentChange(node.id, document, structural, expectedDocument)}
            onImportImages={(files) => handleDiagramImageImport(node.id, files)}
            onEditStart={() => handleNodeEditStart(node.id)} onEditEnd={handleNodeEditEnd}
            onClose={() => { handleNodeEditEnd(); setDiagramDocumentNodeId(null) }} />
        })() : null}

        {!isEmbedMode ? (
          <>
            <button
              aria-label={isDockOpen ? '收起工具栏' : '展开工具栏'}
              className={`flow-dock-toggle${isDockOpen ? ' flow-dock-toggle--active' : ''}`}
              onClick={() => {
                setDiagramDocumentNodeId(null)
                setIsDockOpen((current) => {
                  const nextValue = !current

                  if (!nextValue) {
                    setCanvasPaletteOpen(false)
                    setTonePaletteOpen(false)
                  }

                  return nextValue
                })
              }}
              type="button"
            >
              {isDockOpen ? '收起' : '工具'}
            </button>
            {isDockOpen ? (
          <FlowEditorToolsPanel
            appearance={{
              shellFontScale, shellSizeScale, onShellFontScaleChange, onShellSizeScaleChange, mediaTitlesHidden,
              setMediaTitlesHidden, gridVisible, setGridVisible, canvasPaletteRef, tonePaletteRef, canvasPaletteOpen,
              tonePaletteOpen, setCanvasPaletteOpen, setTonePaletteOpen, activeCanvasColor, canvasColor,
              handleCanvasColorChange, activeToneOption, activeTone, handleApplyTone
            }}
            editing={{
              isReadonly, selectedNodeIds, selectedEdgeIds, selectedImageNode, activeImageTool, setActiveImageTool,
              canUndo: pastSnapshots.length > 0, canRedo: futureSnapshots.length > 0, handleAddNode,
              handleAddCodexNode, handleDuplicateSelection, handleDeleteSelection, handleUndo, handleRedo,
              canUngroupSelection, ungroupActionLabel, handleUngroupSelection, handleFitView
            }}
            anytype={{
              anytypeBinding, anytypeStatus, anytypeSpaces, anytypeBusy, anytypeStatusHint, anytypeMessage,
              updateAnytypeBinding, handleAnytypeConnect, refreshAnytypeStatus, handleManualAnytypeSync
            }}
            files={{
              directUrl, readonlyEmbedUrl, localFileMessage, localFileName, workspaceDirectoryName, isSaving,
              isTauriDesktop, directoryBindingPresentation, boardFileInputRef, videoFileInputRef, importBoardFile,
              importVideoFiles, handleExportJson, handleExportBoardFile, handleExportPng, handleSave, copyToClipboard
            }}
          />
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  )
}
