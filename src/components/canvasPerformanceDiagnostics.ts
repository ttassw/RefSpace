export type CanvasPerformanceDiagnosticEvent = Record<string, unknown> & {
  kind: string
}

type DiagnosticNodeLike = {
  type?: string
  data?: unknown
}

type DiagnosticSnapshotLike = {
  nodes?: DiagnosticNodeLike[]
}

type ImageAssetLike = {
  variants?: Partial<Record<'thumb' | 'medium' | 'full', string>>
}

type VideoAssetLike = {
  blob?: unknown
  posterSrc?: string
}

export type CanvasMemoryDiagnosticInput = {
  nodes: DiagnosticNodeLike[]
  edgeCount: number
  renderedNodeCount: number
  visibleNodeCount: number
  retainedRenderedNodeCount: number
  imageAssetMap: Record<string, ImageAssetLike>
  videoAssetMap: Record<string, VideoAssetLike>
  videoObjectUrlCount: number
  contentHistoryEntryCount?: number
  pastSnapshots: DiagnosticSnapshotLike[]
  futureSnapshots: DiagnosticSnapshotLike[]
}

export type CanvasMemoryDiagnosticSnapshot = {
  capturedAt: string
  document: {
    nodeCount: number
    edgeCount: number
    renderedNodeCount: number
    visibleNodeCount: number
    retainedRenderedNodeCount: number
    nodeTypeCounts: Record<string, number>
  }
  images: {
    referencedAssetCount: number
    loadedAssetCount: number
    orphanLoadedAssetCount: number
    legacyImageSrcNodeCount: number
    legacyImageSrcJsMB: number
    loadedVariantJsMB: {
      thumb: number
      medium: number
      full: number
      total: number
    }
    largestLoadedAssets: Array<{
      assetId: string
      totalJsMB: number
      thumbJsMB: number
      mediumJsMB: number
      fullJsMB: number
    }>
  }
  videos: {
    referencedAssetCount: number
    loadedAssetCount: number
    orphanLoadedAssetCount: number
    objectUrlCount: number
    loadedBlobMB: number
    posterJsMB: number
    largestLoadedAssets: Array<{
      assetId: string
      blobMB: number
      posterJsMB: number
    }>
  }
  history: {
    contentEntryCount: number
    pastSnapshotCount: number
    futureSnapshotCount: number
    snapshotNodeCount: number
    legacyImageSrcCount: number
    legacyImageSrcJsMB: number
  }
  browserHeap?: {
    usedJSHeapMB: number
    totalJSHeapMB: number
    jsHeapLimitMB: number
  }
}

type CanvasPerformanceDiagnosticStore = {
  events: Array<Record<string, unknown>>
  counters?: Record<string, number>
  state?: Record<string, unknown>
}

declare global {
  interface Window {
    __roleFlowMediaDebug?: CanvasPerformanceDiagnosticStore
  }
}

const canvasDiagnosticsFlag = 'role-flow:canvas-diagnostics'
const interactionVerificationFlags = [
  'role-flow:verify-drag-renders',
  'role-flow:verify-pan-renders',
  'role-flow:verify-interaction-renders',
]
const maxStoredDiagnosticEvents = 400
let cachedCanvasPerformanceDiagnosticsEnabled: boolean | undefined

function readCanvasPerformanceDiagnosticsEnabled() {
  if (typeof window === 'undefined') {
    return false
  }

  if (new URLSearchParams(window.location.search).get('canvas-diagnostics') === '1' ||
      window.localStorage.getItem(canvasDiagnosticsFlag) === '1') {
    return true
  }

  return interactionVerificationFlags.some((flag) => window.localStorage.getItem(flag) === '1')
}

export function refreshCanvasPerformanceDiagnosticsEnabled() {
  cachedCanvasPerformanceDiagnosticsEnabled = readCanvasPerformanceDiagnosticsEnabled()
  return cachedCanvasPerformanceDiagnosticsEnabled
}

export function areCanvasPerformanceDiagnosticsEnabled() {
  return cachedCanvasPerformanceDiagnosticsEnabled ?? refreshCanvasPerformanceDiagnosticsEnabled()
}

function getCanvasPerformanceDiagnosticStore() {
  const store = window.__roleFlowMediaDebug ?? { events: [] }
  store.counters ??= {}
  store.state ??= {}
  window.__roleFlowMediaDebug = store
  return store
}

export function recordCanvasPerformanceDiagnostic(
  event: CanvasPerformanceDiagnosticEvent,
  options?: {
    counter?: string
    state?: Record<string, unknown>
  },
) {
  if (typeof window === 'undefined' || !areCanvasPerformanceDiagnosticsEnabled()) {
    return
  }

  const store = getCanvasPerformanceDiagnosticStore()
  if (event.kind === 'rendered-nodes-change') {
    console.info('[canvas-render-count]', JSON.stringify({total: event.total, added: (event.added as string[]).length, removed: (event.removed as string[]).length, phase: store.state?.interactionVisualPhase}))
  }

  if (options?.counter) {
    store.counters![options.counter] = (store.counters![options.counter] ?? 0) + 1
  }

  if (options?.state) {
    Object.assign(store.state!, options.state)
  }

  store.events.push({
    ts: Number(performance.now().toFixed(2)),
    ...event,
  })

  if (store.events.length > maxStoredDiagnosticEvents) {
    store.events.splice(0, store.events.length - maxStoredDiagnosticEvents)
  }
}

export function recordCanvasInteractionPhaseDiagnostic(
  phase: string,
  details?: Record<string, unknown>,
) {
  recordCanvasPerformanceDiagnostic(
    {
      kind: 'interaction-phase',
      phase,
      ...details,
    },
    {
      counter: 'interactionPhaseChanges',
      state: {
        interactionPhase: phase,
      },
    },
  )
}

export function recordCanvasVisibilityDiagnostic({
  mode,
  reason,
  total,
  entered,
  exited,
  viewport,
  phase,
}: {
  mode: 'coarse' | 'exact'
  reason: string
  total: number
  entered: string[]
  exited: string[]
  viewport?: { x: number; y: number; zoom: number }
  phase: string
}) {
  recordCanvasPerformanceDiagnostic(
    {
      kind: 'visibility-apply',
      mode,
      reason,
      total,
      entered,
      exited,
      viewport,
      phase,
    },
    {
      counter: mode === 'coarse' ? 'coarseVisibilityApplies' : 'exactVisibilityApplies',
      state: {
        lastVisibilityMode: mode,
        lastVisibilityReason: reason,
        lastVisibleNodeCount: total,
      },
    },
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function estimateJsStringBytes(value: unknown) {
  return typeof value === 'string' ? value.length * 2 : 0
}

function bytesToMB(bytes: number) {
  return Number((bytes / 1024 / 1024).toFixed(2))
}

function getNodeData(node: DiagnosticNodeLike) {
  return isRecord(node.data) ? node.data : {}
}

function getStringField(value: Record<string, unknown>, key: string) {
  const fieldValue = value[key]
  return typeof fieldValue === 'string' && fieldValue.trim().length > 0 ? fieldValue : ''
}

function collectReferencedAssetIds(nodes: DiagnosticNodeLike[], nodeType: string) {
  const assetIds = new Set<string>()

  nodes.forEach((node) => {
    if (node.type !== nodeType) {
      return
    }

    const assetId = getStringField(getNodeData(node), 'assetId').trim()

    if (assetId) {
      assetIds.add(assetId)
    }
  })

  return assetIds
}

function collectNodeTypeCounts(nodes: DiagnosticNodeLike[]) {
  return nodes.reduce<Record<string, number>>((counts, node) => {
    const type = node.type || 'unknown'
    counts[type] = (counts[type] ?? 0) + 1
    return counts
  }, {})
}

function getBlobSizeBytes(value: unknown) {
  if (value instanceof Blob) {
    return value.size
  }

  if (isRecord(value) && typeof value.size === 'number' && Number.isFinite(value.size)) {
    return value.size
  }

  return 0
}

function countOrphanLoadedAssets(loadedAssetIds: string[], referencedAssetIds: Set<string>) {
  return loadedAssetIds.filter((assetId) => !referencedAssetIds.has(assetId)).length
}

function collectLegacyImageSrcStats(nodes: DiagnosticNodeLike[]) {
  return nodes.reduce(
    (stats, node) => {
      if (node.type !== 'imageNode') {
        return stats
      }

      const imageSrc = getStringField(getNodeData(node), 'imageSrc')

      if (!imageSrc) {
        return stats
      }

      stats.count += 1
      stats.bytes += estimateJsStringBytes(imageSrc)
      return stats
    },
    { count: 0, bytes: 0 },
  )
}

function collectHistoryImageSrcStats(snapshots: DiagnosticSnapshotLike[]) {
  return snapshots.reduce(
    (stats, snapshot) => {
      const nodes = Array.isArray(snapshot.nodes) ? snapshot.nodes : []
      const legacyStats = collectLegacyImageSrcStats(nodes)

      stats.snapshotNodeCount += nodes.length
      stats.legacyImageSrcCount += legacyStats.count
      stats.legacyImageSrcBytes += legacyStats.bytes
      return stats
    },
    { snapshotNodeCount: 0, legacyImageSrcCount: 0, legacyImageSrcBytes: 0 },
  )
}

function collectBrowserHeapSnapshot(): CanvasMemoryDiagnosticSnapshot['browserHeap'] {
  if (typeof performance === 'undefined') {
    return undefined
  }

  const performanceWithMemory = performance as Performance & {
    memory?: {
      usedJSHeapSize: number
      totalJSHeapSize: number
      jsHeapSizeLimit: number
    }
  }
  const memory = performanceWithMemory.memory

  if (!memory) {
    return undefined
  }

  return {
    usedJSHeapMB: bytesToMB(memory.usedJSHeapSize),
    totalJSHeapMB: bytesToMB(memory.totalJSHeapSize),
    jsHeapLimitMB: bytesToMB(memory.jsHeapSizeLimit),
  }
}

function buildCanvasMemoryDiagnosticSnapshot(input: CanvasMemoryDiagnosticInput): CanvasMemoryDiagnosticSnapshot {
  const referencedImageAssetIds = collectReferencedAssetIds(input.nodes, 'imageNode')
  const referencedVideoAssetIds = collectReferencedAssetIds(input.nodes, 'videoNode')
  const loadedImageAssetIds = Object.keys(input.imageAssetMap)
  const loadedVideoAssetIds = Object.keys(input.videoAssetMap)
  const legacyImageSrcStats = collectLegacyImageSrcStats(input.nodes)
  const imageVariantBytes = { thumb: 0, medium: 0, full: 0 }
  const largestImageAssets = loadedImageAssetIds
    .map((assetId) => {
      const variants = input.imageAssetMap[assetId]?.variants ?? {}
      const thumbBytes = estimateJsStringBytes(variants.thumb)
      const mediumBytes = estimateJsStringBytes(variants.medium)
      const fullBytes = estimateJsStringBytes(variants.full)
      const totalBytes = thumbBytes + mediumBytes + fullBytes

      imageVariantBytes.thumb += thumbBytes
      imageVariantBytes.medium += mediumBytes
      imageVariantBytes.full += fullBytes

      return {
        assetId,
        totalJsMB: bytesToMB(totalBytes),
        thumbJsMB: bytesToMB(thumbBytes),
        mediumJsMB: bytesToMB(mediumBytes),
        fullJsMB: bytesToMB(fullBytes),
      }
    })
    .sort((firstAsset, secondAsset) => secondAsset.totalJsMB - firstAsset.totalJsMB)
    .slice(0, 10)
  let videoBlobBytes = 0
  let posterBytes = 0
  const largestVideoAssets = loadedVideoAssetIds
    .map((assetId) => {
      const asset = input.videoAssetMap[assetId]
      const blobBytes = getBlobSizeBytes(asset?.blob)
      const assetPosterBytes = estimateJsStringBytes(asset?.posterSrc)

      videoBlobBytes += blobBytes
      posterBytes += assetPosterBytes

      return {
        assetId,
        blobMB: bytesToMB(blobBytes),
        posterJsMB: bytesToMB(assetPosterBytes),
      }
    })
    .sort((firstAsset, secondAsset) => secondAsset.blobMB - firstAsset.blobMB)
    .slice(0, 10)
  const historyStats = collectHistoryImageSrcStats([...input.pastSnapshots, ...input.futureSnapshots])

  return {
    capturedAt: new Date().toISOString(),
    document: {
      nodeCount: input.nodes.length,
      edgeCount: input.edgeCount,
      renderedNodeCount: input.renderedNodeCount,
      visibleNodeCount: input.visibleNodeCount,
      retainedRenderedNodeCount: input.retainedRenderedNodeCount,
      nodeTypeCounts: collectNodeTypeCounts(input.nodes),
    },
    images: {
      referencedAssetCount: referencedImageAssetIds.size,
      loadedAssetCount: loadedImageAssetIds.length,
      orphanLoadedAssetCount: countOrphanLoadedAssets(loadedImageAssetIds, referencedImageAssetIds),
      legacyImageSrcNodeCount: legacyImageSrcStats.count,
      legacyImageSrcJsMB: bytesToMB(legacyImageSrcStats.bytes),
      loadedVariantJsMB: {
        thumb: bytesToMB(imageVariantBytes.thumb),
        medium: bytesToMB(imageVariantBytes.medium),
        full: bytesToMB(imageVariantBytes.full),
        total: bytesToMB(imageVariantBytes.thumb + imageVariantBytes.medium + imageVariantBytes.full),
      },
      largestLoadedAssets: largestImageAssets,
    },
    videos: {
      referencedAssetCount: referencedVideoAssetIds.size,
      loadedAssetCount: loadedVideoAssetIds.length,
      orphanLoadedAssetCount: countOrphanLoadedAssets(loadedVideoAssetIds, referencedVideoAssetIds),
      objectUrlCount: input.videoObjectUrlCount,
      loadedBlobMB: bytesToMB(videoBlobBytes),
      posterJsMB: bytesToMB(posterBytes),
      largestLoadedAssets: largestVideoAssets,
    },
    history: {
      contentEntryCount: input.contentHistoryEntryCount ?? 0,
      pastSnapshotCount: input.pastSnapshots.length,
      futureSnapshotCount: input.futureSnapshots.length,
      snapshotNodeCount: historyStats.snapshotNodeCount,
      legacyImageSrcCount: historyStats.legacyImageSrcCount,
      legacyImageSrcJsMB: bytesToMB(historyStats.legacyImageSrcBytes),
    },
    browserHeap: collectBrowserHeapSnapshot(),
  }
}

export function recordCanvasMemoryDiagnostic(input: CanvasMemoryDiagnosticInput) {
  if (typeof window === 'undefined' || !areCanvasPerformanceDiagnosticsEnabled()) {
    return
  }

  const memorySnapshot = buildCanvasMemoryDiagnosticSnapshot(input)

  recordCanvasPerformanceDiagnostic(
    {
      kind: 'canvas-memory-snapshot',
      component: 'FlowBoardPage',
      imageVariantJsMB: memorySnapshot.images.loadedVariantJsMB.total,
      videoBlobMB: memorySnapshot.videos.loadedBlobMB,
      legacyImageSrcJsMB: memorySnapshot.images.legacyImageSrcJsMB + memorySnapshot.history.legacyImageSrcJsMB,
      browserHeapUsedMB: memorySnapshot.browserHeap?.usedJSHeapMB,
    },
    {
      counter: 'memorySnapshots',
      state: {
        memory: memorySnapshot,
      },
    },
  )
}
