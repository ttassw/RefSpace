import { useEffect } from 'react'
import { summarizeFrameIntervals } from '../lib/frameTiming'

type InteractionKind = 'drag' | 'pan'

type InteractionViewport = {
  x: number
  y: number
  zoom: number
}

type InteractionRenderTrace = {
  componentName: string
  nodeId: string
  totalRenders: number
  draggedRenders: number
  nonDraggedRenders: number
  panRenders: number
}

type InteractionDomMutationSummary = {
  edgeMutationCount: number
  edgeAttributeMutationCount: number
  edgePathAttributeMutationCount: number
  edgeChildListMutationCount: number
  edgeAddedCount: number
  edgeRemovedCount: number
  nodeMutationCount: number
  selectionMutationCount: number
  overlayMutationCount: number
  controlMutationCount: number
  backgroundMutationCount: number
}

type VerificationInteractionPhase = 'interactive' | 'settling' | 'idle'

type InteractionDomMutationSummaryByPhase = Record<VerificationInteractionPhase, InteractionDomMutationSummary>

type InteractionVisualAudit = {
  inspectedElementCount: number
  shadowedElementCount: number
  filteredElementCount: number
  backdropFilteredElementCount: number
  opacityStackingElementCount: number
  mixedBlendElementCount: number
  clippedRoundedElementCount: number
  handleButtonCount: number
  handleButtonVisibleCount: number
  resizeHandleCount: number
  resizeHandleVisibleCount: number
  controlCount: number
  controlVisibleCount: number
  minimapCount: number
  minimapVisibleCount: number
  backgroundCount: number
  backgroundVisibleCount: number
  nodeToolbarCount: number
  nodeToolbarVisibleCount: number
  edgeToolbarCount: number
  edgeToolbarVisibleCount: number
}

type InteractionRenderVerificationState = {
  kind: InteractionKind | null
  activeDraggedNodeIds: Set<string>
  reportedNodeIds: Set<string>
  renderCountsByNode: Map<string, InteractionRenderTrace>
  sessionId: number
  startedAt: number
  panFrameTimes: number[]
  panFrameCount: number
  panMoveCount: number
  panStartViewport: InteractionViewport | null
  panLatestViewport: InteractionViewport | null
  panFrameRequestId: number | null
  panAuditRequestIds: number[]
  currentPanPhase: VerificationInteractionPhase
  domMutationSummary: InteractionDomMutationSummary
  domMutationSummaryByPhase: InteractionDomMutationSummaryByPhase
  disconnectDomObservers: Array<() => void>
  visualAudit: InteractionVisualAudit | null
}

type InteractionVerificationSummary = {
  kind: InteractionKind
  sessionId: number
  durationMs: number
}

type DragVerificationSummary = InteractionVerificationSummary & {
  kind: 'drag'
  traces: InteractionRenderTrace[]
  draggedNodeIds: string[]
}

type PanVerificationSummary = InteractionVerificationSummary & {
  kind: 'pan'
  frameCount: number
  frameTiming: ReturnType<typeof summarizeFrameIntervals>
  approximateFps: number
  moveCount: number
  totalNodeRenders: number
  componentRenderCounts: Record<string, number>
  interpretation: string
  diagnosticsMode: 'timing' | 'detailed'
  likelyBottleneck: 'node-rerenders' | 'edge-rerenders' | 'overlay-updates' | 'paint-composite' | 'mixed' | 'unmeasured'
  traces: InteractionRenderTrace[]
  domMutations: InteractionDomMutationSummary
  domMutationsByPhase: InteractionDomMutationSummaryByPhase
  visualAudit: InteractionVisualAudit | null
  viewport: {
    start: InteractionViewport | null
    end: InteractionViewport | null
    delta: InteractionViewport | null
  }
}

type InteractionVerificationWindowState = {
  lastDragSummary: DragVerificationSummary | null
  lastPanSummary: PanVerificationSummary | null
}

declare global {
  interface Window {
    __roleFlowInteractionVerify?: InteractionVerificationWindowState
  }
}

function createEmptyDomMutationSummary(): InteractionDomMutationSummary {
  return {
    edgeMutationCount: 0,
    edgeAttributeMutationCount: 0,
    edgePathAttributeMutationCount: 0,
    edgeChildListMutationCount: 0,
    edgeAddedCount: 0,
    edgeRemovedCount: 0,
    nodeMutationCount: 0,
    selectionMutationCount: 0,
    overlayMutationCount: 0,
    controlMutationCount: 0,
    backgroundMutationCount: 0,
  }
}

function createEmptyDomMutationSummaryByPhase(): InteractionDomMutationSummaryByPhase {
  return {
    interactive: createEmptyDomMutationSummary(),
    settling: createEmptyDomMutationSummary(),
    idle: createEmptyDomMutationSummary(),
  }
}

const state: InteractionRenderVerificationState = {
  kind: null,
  activeDraggedNodeIds: new Set<string>(),
  reportedNodeIds: new Set<string>(),
  renderCountsByNode: new Map(),
  sessionId: 0,
  startedAt: 0,
  panFrameTimes: [],
  panFrameCount: 0,
  panMoveCount: 0,
  panStartViewport: null,
  panLatestViewport: null,
  panFrameRequestId: null,
  panAuditRequestIds: [],
  currentPanPhase: 'idle',
  domMutationSummary: createEmptyDomMutationSummary(),
  domMutationSummaryByPhase: createEmptyDomMutationSummaryByPhase(),
  disconnectDomObservers: [],
  visualAudit: null,
}

function writeInteractionSummary(summary: DragVerificationSummary | PanVerificationSummary) {
  if (typeof window === 'undefined') {
    return
  }

  window.__roleFlowInteractionVerify = {
    lastDragSummary: summary.kind === 'drag' ? summary : window.__roleFlowInteractionVerify?.lastDragSummary ?? null,
    lastPanSummary: summary.kind === 'pan' ? summary : window.__roleFlowInteractionVerify?.lastPanSummary ?? null,
  }
}

function clearInteractionSummary(kind: InteractionKind) {
  if (typeof window === 'undefined') {
    return
  }

  const currentState = window.__roleFlowInteractionVerify ?? {
    lastDragSummary: null,
    lastPanSummary: null,
  }

  window.__roleFlowInteractionVerify = {
    lastDragSummary: kind === 'drag' ? null : currentState.lastDragSummary,
    lastPanSummary: kind === 'pan' ? null : currentState.lastPanSummary,
  }
}

type InteractionVerificationConfig = { search: string; enabled: boolean; detailed: boolean }
let cachedConfig: InteractionVerificationConfig | undefined
let observingResizeObserverErrors = false
let resizeObserverErrorCount = 0

function observeResizeObserverError(event: ErrorEvent) {
  if (!event.message?.includes('ResizeObserver loop')) return
  resizeObserverErrorCount += 1
  console.info('[canvas-resize-observer]', JSON.stringify({message: event.message, count: resizeObserverErrorCount}))
}

function syncResizeObserverErrorObservation(enabled: boolean) {
  if (enabled === observingResizeObserverErrors) return
  observingResizeObserverErrors = enabled
  if (enabled) {
    resizeObserverErrorCount = 0
    // Passive observation only: the browser and other error handlers keep their normal behavior.
    window.addEventListener('error', observeResizeObserverError, {passive: true})
  } else {
    window.removeEventListener('error', observeResizeObserverError)
  }
}

/** Re-read after changing a legacy localStorage debug flag without reloading. */
export function refreshInteractionRenderVerificationConfig() {
  if (typeof window === 'undefined') return { search: '', enabled: false, detailed: false }
  const search = window.location.search
  const params = new URLSearchParams(search)
  const detailed = params.get('verify-interaction-dom') === '1'
  let legacyEnabled = false
  try {
    legacyEnabled = ['role-flow:verify-drag-renders', 'role-flow:verify-pan-renders', 'role-flow:verify-interaction-renders']
      .some(flag => window.localStorage.getItem(flag) === '1')
  } catch { /* Debug instrumentation stays optional when storage is unavailable. */ }
  cachedConfig = { search, detailed, enabled: detailed || params.get('verify-interaction-renders') === '1' || legacyEnabled }
  syncResizeObserverErrorObservation(cachedConfig.enabled)
  return cachedConfig
}

function verificationConfig() {
  if (typeof window === 'undefined') return { search: '', enabled: false, detailed: false }
  return cachedConfig?.search === window.location.search ? cachedConfig : refreshInteractionRenderVerificationConfig()
}

function isInteractionRenderVerificationEnabled() { return verificationConfig().enabled }
function isDetailedInteractionVerificationEnabled() { return verificationConfig().detailed }

function cloneViewport(viewport: InteractionViewport): InteractionViewport {
  return {
    x: viewport.x,
    y: viewport.y,
    zoom: viewport.zoom,
  }
}

function stopPanFrameCounter() {
  if (typeof window === 'undefined' || state.panFrameRequestId === null) {
    return
  }

  window.cancelAnimationFrame(state.panFrameRequestId)
  state.panFrameRequestId = null
}

function stopPanAuditCallbacks() {
  if (typeof window !== 'undefined') {
    state.panAuditRequestIds.forEach((requestId) => window.cancelAnimationFrame(requestId))
  }

  state.panAuditRequestIds = []
}

function startPanFrameCounter() {
  if (typeof window === 'undefined') {
    return
  }

  stopPanFrameCounter()

  const tick = (timestamp: number) => {
    if (state.kind !== 'pan') {
      state.panFrameRequestId = null
      return
    }

    state.panFrameTimes.push(timestamp)
    state.panFrameCount += 1
    state.panFrameRequestId = window.requestAnimationFrame(tick)
  }

  state.panFrameRequestId = window.requestAnimationFrame(tick)
}

function stopDomMutationObservers() {
  state.disconnectDomObservers.forEach((disconnect) => disconnect())
  state.disconnectDomObservers = []
}

function getActiveDomMutationSummaryBucket() {
  return state.domMutationSummaryByPhase[state.currentPanPhase]
}

function resetInteractionRenderVerificationState() {
  stopPanFrameCounter()
  stopPanAuditCallbacks()
  stopDomMutationObservers()
  state.kind = null
  state.activeDraggedNodeIds.clear()
  state.reportedNodeIds.clear()
  state.renderCountsByNode.clear()
  state.startedAt = 0
  state.panFrameTimes = []
  state.panFrameCount = 0
  state.panMoveCount = 0
  state.panStartViewport = null
  state.panLatestViewport = null
  state.currentPanPhase = 'idle'
  state.domMutationSummary = createEmptyDomMutationSummary()
  state.domMutationSummaryByPhase = createEmptyDomMutationSummaryByPhase()
  state.visualAudit = null
}

function recordInteractionRender(nodeId: string, componentName: string) {
  const traceKey = `${componentName}:${nodeId}`
  const currentTrace = state.renderCountsByNode.get(traceKey) ?? {
    componentName,
    nodeId,
    totalRenders: 0,
    draggedRenders: 0,
    nonDraggedRenders: 0,
    panRenders: 0,
  }

  currentTrace.totalRenders += 1

  if (state.kind === 'drag') {
    if (state.activeDraggedNodeIds.has(nodeId)) {
      currentTrace.draggedRenders += 1
    } else {
      currentTrace.nonDraggedRenders += 1
    }
  } else if (state.kind === 'pan') {
    currentTrace.panRenders += 1
  }

  state.renderCountsByNode.set(traceKey, currentTrace)
}

function disconnectObserver(observer: MutationObserver) {
  return () => observer.disconnect()
}

function trackPanAuditFrame(callback: FrameRequestCallback) {
  if (typeof window === 'undefined') {
    return
  }

  const requestId = window.requestAnimationFrame((timestamp) => {
    state.panAuditRequestIds = state.panAuditRequestIds.filter((value) => value !== requestId)
    callback(timestamp)
  })

  state.panAuditRequestIds.push(requestId)
}

function startMutationObserver(
  root: Node | null,
  onMutation: (mutation: MutationRecord) => void,
) {
  if (!root || typeof MutationObserver === 'undefined') {
    return
  }

  const observer = new MutationObserver((mutations) => {
    mutations.forEach(onMutation)
  })
  observer.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['class', 'd', 'style', 'transform', 'marker-end', 'stroke', 'stroke-width'],
  })
  state.disconnectDomObservers.push(disconnectObserver(observer))
}

function isElementVisuallyPresent(style: CSSStyleDeclaration) {
  return style.display !== 'none' && style.visibility !== 'hidden' && Number.parseFloat(style.opacity || '1') > 0.01
}

function createStyleAudit(scope: ParentNode): InteractionVisualAudit {
  const elements = Array.from(scope.querySelectorAll<HTMLElement>('*'))
  let shadowedElementCount = 0
  let filteredElementCount = 0
  let backdropFilteredElementCount = 0
  let opacityStackingElementCount = 0
  let mixedBlendElementCount = 0
  let clippedRoundedElementCount = 0

  for (const element of elements) {
    const style = window.getComputedStyle(element)

    if (style.boxShadow !== 'none') {
      shadowedElementCount += 1
    }

    if (style.filter !== 'none') {
      filteredElementCount += 1
    }

    if (style.backdropFilter !== 'none') {
      backdropFilteredElementCount += 1
    }

    if (Number.parseFloat(style.opacity) < 1) {
      opacityStackingElementCount += 1
    }

    if (style.mixBlendMode !== 'normal') {
      mixedBlendElementCount += 1
    }

    const overflowClips = style.overflow !== 'visible' || style.overflowX !== 'visible' || style.overflowY !== 'visible'
    const roundedClips =
      Number.parseFloat(style.borderRadius) > 16 ||
      Number.parseFloat(style.borderTopLeftRadius) > 16 ||
      Number.parseFloat(style.borderTopRightRadius) > 16 ||
      Number.parseFloat(style.borderBottomLeftRadius) > 16 ||
      Number.parseFloat(style.borderBottomRightRadius) > 16

    if (overflowClips && roundedClips) {
      clippedRoundedElementCount += 1
    }
  }

  const countElements = (selector: string) => scope.querySelectorAll<HTMLElement>(selector)
  const countVisibleElements = (selector: string) =>
    Array.from(countElements(selector)).reduce((count, element) => {
      const style = window.getComputedStyle(element)
      return count + (isElementVisuallyPresent(style) ? 1 : 0)
    }, 0)

  const handleSelector = '.media-node__handle-button, .editable-node__action'
  const resizeSelector = '.react-flow__resize-control'
  const controlSelector = '.react-flow__controls'
  const minimapSelector = '.react-flow__minimap'
  const backgroundSelector = '.react-flow__background'
  const nodeToolbarSelector = '.node-toolbar'
  const edgeToolbarSelector = '.edge-toolbar'

  return {
    inspectedElementCount: elements.length,
    shadowedElementCount,
    filteredElementCount,
    backdropFilteredElementCount,
    opacityStackingElementCount,
    mixedBlendElementCount,
    clippedRoundedElementCount,
    handleButtonCount: countElements(handleSelector).length,
    handleButtonVisibleCount: countVisibleElements(handleSelector),
    resizeHandleCount: countElements(resizeSelector).length,
    resizeHandleVisibleCount: countVisibleElements(resizeSelector),
    controlCount: countElements(controlSelector).length,
    controlVisibleCount: countVisibleElements(controlSelector),
    minimapCount: countElements(minimapSelector).length,
    minimapVisibleCount: countVisibleElements(minimapSelector),
    backgroundCount: countElements(backgroundSelector).length,
    backgroundVisibleCount: countVisibleElements(backgroundSelector),
    nodeToolbarCount: countElements(nodeToolbarSelector).length,
    nodeToolbarVisibleCount: countVisibleElements(nodeToolbarSelector),
    edgeToolbarCount: countElements(edgeToolbarSelector).length,
    edgeToolbarVisibleCount: countVisibleElements(edgeToolbarSelector),
  }
}

function startPanDomDiagnostics() {
  if (typeof document === 'undefined') {
    return
  }

  const flowStage = document.querySelector('.flow-stage')
  const flowCanvas = document.querySelector('.flow-canvas')
  const edgeRoot = document.querySelector('.react-flow__edges')
  const nodeRoot = document.querySelector('.react-flow__nodes')
  const selectionRoot = document.querySelector('.react-flow__selectionpane')
  const controlsRoot = document.querySelector('.react-flow__controls')
  const backgroundRoot = document.querySelector('.react-flow__background')
  const overlayRoot = flowStage ?? flowCanvas

  if (flowStage instanceof HTMLElement || flowCanvas instanceof HTMLElement) {
    const auditRoot = (flowStage ?? flowCanvas) as ParentNode

    trackPanAuditFrame(() => {
      trackPanAuditFrame(() => {
        if (state.kind !== 'pan') {
          return
        }

        state.visualAudit = createStyleAudit(auditRoot)
      })
    })
  }

  startMutationObserver(edgeRoot, (mutation) => {
    state.domMutationSummary.edgeMutationCount += 1
    const phaseSummary = getActiveDomMutationSummaryBucket()
    phaseSummary.edgeMutationCount += 1

    if (mutation.type === 'attributes') {
      state.domMutationSummary.edgeAttributeMutationCount += 1
      phaseSummary.edgeAttributeMutationCount += 1

      if (
        mutation.target instanceof SVGPathElement &&
        mutation.target.classList.contains('react-flow__edge-path')
      ) {
        state.domMutationSummary.edgePathAttributeMutationCount += 1
        phaseSummary.edgePathAttributeMutationCount += 1
      }
      return
    }

    state.domMutationSummary.edgeChildListMutationCount += 1
    phaseSummary.edgeChildListMutationCount += 1
    state.domMutationSummary.edgeAddedCount += mutation.addedNodes.length
    phaseSummary.edgeAddedCount += mutation.addedNodes.length
    state.domMutationSummary.edgeRemovedCount += mutation.removedNodes.length
    phaseSummary.edgeRemovedCount += mutation.removedNodes.length
  })

  startMutationObserver(nodeRoot, () => {
    state.domMutationSummary.nodeMutationCount += 1
    getActiveDomMutationSummaryBucket().nodeMutationCount += 1
  })

  startMutationObserver(selectionRoot, () => {
    state.domMutationSummary.selectionMutationCount += 1
    getActiveDomMutationSummaryBucket().selectionMutationCount += 1
  })

  startMutationObserver(controlsRoot, () => {
    state.domMutationSummary.controlMutationCount += 1
    getActiveDomMutationSummaryBucket().controlMutationCount += 1
  })

  startMutationObserver(backgroundRoot, () => {
    state.domMutationSummary.backgroundMutationCount += 1
    getActiveDomMutationSummaryBucket().backgroundMutationCount += 1
  })

  startMutationObserver(overlayRoot, (mutation) => {
    const target = mutation.target instanceof Element ? mutation.target : null

    if (!target) {
      return
    }

    if (
      target.closest('.node-toolbar, .edge-toolbar, .react-flow__controls, .react-flow__resize-control') ||
      target.matches('.node-toolbar, .edge-toolbar, .react-flow__controls, .react-flow__resize-control')
    ) {
      state.domMutationSummary.overlayMutationCount += 1
      getActiveDomMutationSummaryBucket().overlayMutationCount += 1
    }
  })
}

function inferPanBottleneck(
  totalNodeRenders: number,
  approximateFps: number,
  domMutations: InteractionDomMutationSummary,
  visualAudit: InteractionVisualAudit | null,
) {
  if (
    totalNodeRenders > 0 &&
    (
      domMutations.edgePathAttributeMutationCount > 0 ||
      domMutations.overlayMutationCount > 0 ||
      domMutations.selectionMutationCount > 0
    )
  ) {
    return 'mixed'
  }

  if (totalNodeRenders > 0) {
    return 'node-rerenders'
  }

  if (
    domMutations.edgePathAttributeMutationCount > 0 ||
    domMutations.edgeChildListMutationCount > 0 ||
    domMutations.edgeAddedCount > 0 ||
    domMutations.edgeRemovedCount > 0
  ) {
    return 'edge-rerenders'
  }

  if (
    domMutations.overlayMutationCount > 0 ||
    domMutations.controlMutationCount > 0 ||
    domMutations.selectionMutationCount > 0
  ) {
    return 'overlay-updates'
  }

  if (
    approximateFps < 55 &&
    visualAudit &&
    (
      visualAudit.shadowedElementCount > 24 ||
      visualAudit.filteredElementCount > 0 ||
      visualAudit.backdropFilteredElementCount > 0 ||
      visualAudit.clippedRoundedElementCount > 14
    )
  ) {
    return 'paint-composite'
  }

  return 'paint-composite'
}

function logDragRenderVerificationSummary() {
  if (!isInteractionRenderVerificationEnabled() || state.renderCountsByNode.size === 0) {
    return
  }

  const durationMs = state.startedAt > 0
    ? Math.round(Math.max(0, performance.now() - state.startedAt))
    : 0
  const traces = Array.from(state.renderCountsByNode.values()).sort((left, right) =>
    right.nonDraggedRenders - left.nonDraggedRenders ||
    right.totalRenders - left.totalRenders ||
    left.componentName.localeCompare(right.componentName) ||
    left.nodeId.localeCompare(right.nodeId),
  )

  if (isDetailedInteractionVerificationEnabled()) {
    console.groupCollapsed(`[drag-render-verify] Session ${state.sessionId} summary (${durationMs}ms, ${traces.length} traced nodes)`)
    console.table(traces)
    console.groupEnd()
  } else {
    console.info('[canvas-drag-perf-sample]', JSON.stringify({ durationMs, tracedNodeCount: traces.length,
      totalNodeRenders: traces.reduce((sum, trace) => sum + trace.totalRenders, 0) }))
  }

  writeInteractionSummary({
    kind: 'drag',
    sessionId: state.sessionId,
    durationMs,
    draggedNodeIds: Array.from(state.activeDraggedNodeIds),
    traces,
  })
}

function logPanRenderVerificationSummary() {
  if (!isInteractionRenderVerificationEnabled()) {
    return
  }

  const durationMs = state.startedAt > 0
    ? Math.round(Math.max(0, performance.now() - state.startedAt))
    : 0
  const approximateFps = durationMs > 0
    ? Number(((state.panFrameCount * 1000) / durationMs).toFixed(1))
    : 0
  const traces = Array.from(state.renderCountsByNode.values())
    .filter((trace) => trace.panRenders > 0)
    .sort((left, right) =>
      right.panRenders - left.panRenders ||
      right.totalRenders - left.totalRenders ||
      left.componentName.localeCompare(right.componentName) ||
      left.nodeId.localeCompare(right.nodeId),
    )
  const totalNodeRenders = traces.reduce((sum, trace) => sum + trace.panRenders, 0)
  const componentRenderCounts = traces.reduce<Record<string, number>>((counts, trace) => {
    counts[trace.componentName] = (counts[trace.componentName] ?? 0) + trace.panRenders
    return counts
  }, {})
  const viewportDelta = state.panStartViewport && state.panLatestViewport
    ? {
        x: Number((state.panLatestViewport.x - state.panStartViewport.x).toFixed(3)),
        y: Number((state.panLatestViewport.y - state.panStartViewport.y).toFixed(3)),
        zoom: Number((state.panLatestViewport.zoom - state.panStartViewport.zoom).toFixed(4)),
      }
    : null
  const interactiveDomMutations = state.domMutationSummaryByPhase.interactive
  const diagnosticsMode = isDetailedInteractionVerificationEnabled() ? 'detailed' : 'timing'
  const likelyBottleneck = diagnosticsMode === 'detailed' ? inferPanBottleneck(
    totalNodeRenders, approximateFps, interactiveDomMutations, state.visualAudit,
  ) : totalNodeRenders > 0 ? 'node-rerenders' : 'unmeasured'
  const interpretationByBottleneck: Record<PanVerificationSummary['likelyBottleneck'], string> = {
    'node-rerenders': '[pan-render-verify] React node rerenders are still part of the pan path.',
    'edge-rerenders': '[pan-render-verify] Edge DOM/path mutations were detected during pan. Edge recalculation is still hot.',
    'overlay-updates': '[pan-render-verify] Overlay, selection, or controls mutated during pan. Those layers are still contributing work.',
    'paint-composite': '[pan-render-verify] React and edge DOM stayed mostly quiet. Remaining lag is likely browser paint/composite cost.',
    mixed: '[pan-render-verify] Multiple sources of work were detected during pan. React, edge, or overlay layers are all contributing.',
    unmeasured: '[pan-render-verify] Timing only: DOM mutations and paint/composite costs were not audited.',
  }
  const interpretation = interpretationByBottleneck[likelyBottleneck]

  const frameTiming = summarizeFrameIntervals([state.startedAt, ...state.panFrameTimes, performance.now()])
  console.info('[canvas-perf-sample]', JSON.stringify({ diagnosticsMode, durationMs, frameTiming, totalNodeRenders, componentRenderCounts, moveCount: state.panMoveCount, viewportDelta, mountedNodes: document.querySelectorAll('.react-flow__node').length }))

  if (diagnosticsMode === 'detailed') {
  console.groupCollapsed(
    `[pan-render-verify] Session ${state.sessionId} summary (${durationMs}ms, ${state.panFrameCount} frames, ~${approximateFps} fps, ${state.panMoveCount} moves, ${totalNodeRenders} node renders)`,
  )

  if (state.panStartViewport && state.panLatestViewport) {
    console.log('[pan-render-verify] Viewport', {
      start: state.panStartViewport,
      end: state.panLatestViewport,
      delta: {
        x: viewportDelta?.x ?? 0,
        y: viewportDelta?.y ?? 0,
        zoom: viewportDelta?.zoom ?? 0,
      },
    })
  }

  console.log('[pan-render-verify] Component render counts', componentRenderCounts)
  console.log('[pan-render-verify] DOM mutations', state.domMutationSummary)
  console.log('[pan-render-verify] DOM mutations by phase', state.domMutationSummaryByPhase)
  console.log('[pan-render-verify] Visual audit', state.visualAudit)
  console.info(interpretation)

  if (traces.length > 0) {
    console.table(traces)
  } else {
    console.info('[pan-render-verify] No node renders recorded during pan.')
  }

  console.groupEnd()
  }

  writeInteractionSummary({
    kind: 'pan',
    diagnosticsMode,
    sessionId: state.sessionId,
    durationMs,
    frameCount: state.panFrameCount,
    frameTiming,
    approximateFps,
    moveCount: state.panMoveCount,
    totalNodeRenders,
    componentRenderCounts,
    interpretation,
    likelyBottleneck,
    traces,
    domMutations: {
      ...state.domMutationSummary,
    },
    domMutationsByPhase: {
      interactive: { ...state.domMutationSummaryByPhase.interactive },
      settling: { ...state.domMutationSummaryByPhase.settling },
      idle: { ...state.domMutationSummaryByPhase.idle },
    },
    visualAudit: state.visualAudit ? { ...state.visualAudit } : null,
    viewport: {
      start: state.panStartViewport ? cloneViewport(state.panStartViewport) : null,
      end: state.panLatestViewport ? cloneViewport(state.panLatestViewport) : null,
      delta: viewportDelta,
    },
  })
}

export function beginDragRenderVerification(nodeIds: Iterable<string>) {
  if (!isInteractionRenderVerificationEnabled()) {
    return
  }

  resetInteractionRenderVerificationState()
  clearInteractionSummary('drag')
  state.sessionId += 1
  state.kind = 'drag'
  state.activeDraggedNodeIds = new Set(nodeIds)
  state.startedAt = performance.now()
}

export function updateDragRenderVerification(nodeIds: Iterable<string>) {
  if (!isInteractionRenderVerificationEnabled() || state.kind !== 'drag') {
    return
  }

  state.activeDraggedNodeIds = new Set(nodeIds)
}

export function clearDragRenderVerification() {
  if (!isInteractionRenderVerificationEnabled() || state.kind !== 'drag') {
    return
  }

  logDragRenderVerificationSummary()
  resetInteractionRenderVerificationState()
}

export function beginPanRenderVerification(viewport: InteractionViewport) {
  if (!isInteractionRenderVerificationEnabled()) {
    return
  }

  resetInteractionRenderVerificationState()
  clearInteractionSummary('pan')
  state.sessionId += 1
  state.kind = 'pan'
  state.startedAt = performance.now()
  state.currentPanPhase = 'interactive'
  state.panStartViewport = cloneViewport(viewport)
  state.panLatestViewport = cloneViewport(viewport)
  if (isDetailedInteractionVerificationEnabled()) startPanDomDiagnostics()
  startPanFrameCounter()
}

export function updatePanRenderVerification(viewport: InteractionViewport) {
  if (!isInteractionRenderVerificationEnabled() || state.kind !== 'pan') {
    return
  }

  state.panMoveCount += 1
  state.panLatestViewport = cloneViewport(viewport)
}

export function clearPanRenderVerification(viewport?: InteractionViewport) {
  if (!isInteractionRenderVerificationEnabled() || state.kind !== 'pan') {
    return
  }

  if (viewport) {
    state.panLatestViewport = cloneViewport(viewport)
  }

  logPanRenderVerificationSummary()
  resetInteractionRenderVerificationState()
}

export function setPanRenderVerificationPhase(phase: VerificationInteractionPhase) {
  if (!isInteractionRenderVerificationEnabled() || state.kind !== 'pan') {
    return
  }

  state.currentPanPhase = phase
}

export function useVerifyNodeRenderDuringDrag(nodeId: string, componentName: string) {
  useEffect(() => {
    if (!isInteractionRenderVerificationEnabled() || state.kind === null) {
      return
    }

    recordInteractionRender(nodeId, componentName)
    if (!isDetailedInteractionVerificationEnabled()) return

    if (state.kind === 'drag') {
      if (state.activeDraggedNodeIds.has(nodeId)) {
        return
      }

      const reportKey = `${state.sessionId}:${nodeId}`

      if (state.reportedNodeIds.has(reportKey)) {
        return
      }

      state.reportedNodeIds.add(reportKey)
      console.warn('[drag-render-verify] Non-dragged node rendered during drag', {
        componentName,
        nodeId,
        draggedNodeIds: Array.from(state.activeDraggedNodeIds),
      })
      return
    }

    if (state.kind === 'pan') {
      const reportKey = `${state.sessionId}:${nodeId}`

      if (state.reportedNodeIds.has(reportKey)) {
        return
      }

      state.reportedNodeIds.add(reportKey)
      console.warn('[pan-render-verify] Node rendered during pan', {
        componentName,
        nodeId,
        frameCount: state.panFrameCount,
        moveCount: state.panMoveCount,
      })
    }
  })
}

// Install early enough to count initial layout errors as well as interaction errors.
if (typeof window !== 'undefined') refreshInteractionRenderVerificationConfig()
