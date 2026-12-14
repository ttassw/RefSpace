import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type SyntheticEvent,
} from 'react'
import { Handle, Position, type NodeProps } from 'reactflow'
import type { ImageAssetVariant, StoredImageAssetRecord } from '../lib/imageAssetStorage'
import type { ImageAnnotations } from '../lib/imageAnnotations'
import type { StoredImageOverlayStroke } from '../lib/flowStorage'
import {
  createImageOverlayPreviewDataUrl,
  drawStoredImageOverlayStroke,
  normalizeImageOverlayPoint,
} from '../lib/imageOverlayPreview'
import { chooseImageVariant, fitImageNodeSize } from '../lib/mediaNodeBuilders'
import { observeResizeInFrame } from '../lib/frameResizeObserver'
import { useVerifyNodeRenderDuringDrag } from './dragRenderVerification'
import {
  areCanvasPerformanceDiagnosticsEnabled,
  recordCanvasPerformanceDiagnostic,
} from './canvasPerformanceDiagnostics'
import {
  useImageAssetRecord,
  useMediaPerformancePhase,
  useMediaViewportZoom,
} from './mediaRuntimeStore'
import { useNodeVisualState } from './nodeVisualInteractionStore'
import './media-node-handles.css'

export type ImageToolMode = 'draw' | 'erase' | null
type EditorMode = 'title' | null
type ImageDisplaySourceKind = ImageAssetVariant | 'direct' | 'missing'

type ResolvedImageSource = {
  kind: ImageDisplaySourceKind
  src: string
}

export type ImageNodeData = {
  title: string
  assetId?: string
  imageSrc?: string
  naturalWidth: number
  naturalHeight: number
  overlayStrokes: StoredImageOverlayStroke[]
  imageAnnotations?: ImageAnnotations
  onTitleChange: (nextValue: string) => void
  onOverlayChange: (nextValue: StoredImageOverlayStroke[]) => void
  onToolChange?: (nextValue: ImageToolMode) => void
  onOpenViewer?: () => void
  onResizeStateChange?: (nextValue: boolean) => void
  onEditStart?: () => void
  onEditEnd?: () => void
  readOnly?: boolean
}

function resolveAssetImageSource(
  imageAsset: StoredImageAssetRecord,
  preferredVariant: ImageAssetVariant,
): ResolvedImageSource | null {
  const fallbackVariants: ImageAssetVariant[] =
    preferredVariant === 'thumb'
      ? ['thumb', 'medium', 'full']
      : preferredVariant === 'medium'
        ? ['medium', 'full', 'thumb']
        : ['full', 'medium', 'thumb']

  for (const variant of fallbackVariants) {
    const src = imageAsset.variants[variant]

    if (src) {
      return {
        kind: variant,
        src,
      }
    }
  }

  return null
}

function getAssetImageSourceKind(
  imageAsset: StoredImageAssetRecord,
  src: string,
): ImageAssetVariant | null {
  if (src === imageAsset.variants.full) {
    return 'full'
  }

  if (src === imageAsset.variants.medium) {
    return 'medium'
  }

  if (src === imageAsset.variants.thumb) {
    return 'thumb'
  }

  return null
}

function isPreferredAssetSourceKind(kind: ImageDisplaySourceKind | null): kind is 'medium' | 'full' {
  return kind === 'medium' || kind === 'full'
}

function getAnnotationBorderColor(data: ImageNodeData) {
  const annotations = data.imageAnnotations
  if (annotations?.marks.length || annotations?.notes?.length) return annotations.borderColor
}

function ImageNodeComponent({ data, id }: NodeProps<ImageNodeData>) {
  useVerifyNodeRenderDuringDrag(id, 'ImageNode')
  const diagnosticsEnabled = areCanvasPerformanceDiagnosticsEnabled()
  const titleInputRef = useRef<HTMLInputElement>(null)
  const mediaRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const isTitleComposingRef = useRef(false)
  const drawingPointerIdRef = useRef<number | null>(null)
  const [activeEditor, setActiveEditor] = useState<EditorMode>(null)
  const [draftTitle, setDraftTitle] = useState(data.title)
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 })
  const [draftStroke, setDraftStroke] = useState<StoredImageOverlayStroke | null>(null)
  const { activeTool, connectionHint, renderMounted, runtimeVisible } = useNodeVisualState(id)
  const shouldResolveImageAsset = renderMounted || runtimeVisible
  const imageAsset = useImageAssetRecord(data.assetId, shouldResolveImageAsset)
  const shouldTrackAssetVariant = runtimeVisible && !!data.assetId && !!imageAsset
  const mediaPerformancePhase = useMediaPerformancePhase(shouldTrackAssetVariant)
  const mediaViewportZoom = useMediaViewportZoom(shouldTrackAssetVariant)
  const devicePixelRatio = window.devicePixelRatio || 1
  const naturalWidth = imageAsset?.naturalWidth ?? data.naturalWidth
  const naturalHeight = imageAsset?.naturalHeight ?? data.naturalHeight
  const fittedSize = useMemo(
    () => fitImageNodeSize(naturalWidth, naturalHeight),
    [naturalHeight, naturalWidth],
  )
  const [stableVariant, setStableVariant] = useState<ImageAssetVariant | null>(() =>
    runtimeVisible && data.assetId && imageAsset
      ? chooseImageVariant(
          fittedSize.width,
          fittedSize.height,
          mediaViewportZoom,
          { devicePixelRatio },
        )
      : null,
  )
  const [displayedImageSrc, setDisplayedImageSrc] = useState(() => {
    if (data.assetId) {
      if (!imageAsset) {
        return ''
      }

      const variant = stableVariant ?? 'thumb'
      const initialSource = resolveAssetImageSource(imageAsset, variant)

      return initialSource?.src ?? ''
    }

    return data.imageSrc ?? ''
  })
  const pendingLoadedImageSrcRef = useRef<string | null>(null)
  const sourceIdentity = data.assetId ? `asset:${data.assetId}` : `direct:${data.imageSrc ?? ''}`
  const previousSourceIdentityRef = useRef(sourceIdentity)
  const stableDisplayedSrcRef = useRef<string | null>(displayedImageSrc || null)
  const stableDisplayedKindRef = useRef<ImageDisplaySourceKind | null>(null)
  const hasLoadedPreferredSrcRef = useRef(false)
  const failedPreferredSrcRef = useRef<string | null>(null)

  useEffect(() => {
    if (!diagnosticsEnabled) {
      return
    }

    recordCanvasPerformanceDiagnostic({
      kind: 'component-mount',
      component: 'ImageNode',
      nodeId: id,
    })

    return () => {
      recordCanvasPerformanceDiagnostic({
        kind: 'component-unmount',
        component: 'ImageNode',
        nodeId: id,
      })
    }
  }, [diagnosticsEnabled, id])

  useEffect(() => {
    if (!diagnosticsEnabled) {
      return
    }

    recordCanvasPerformanceDiagnostic(
      {
        kind: 'displayed-src-change',
        component: 'ImageNode',
        nodeId: id,
        displayedImageSrc,
      },
      {
        counter: 'imageDisplayedSrcChanges',
      },
    )
  }, [diagnosticsEnabled, displayedImageSrc, id])

  useEffect(() => {
    if (!diagnosticsEnabled) {
      return
    }

    const mediaElement = mediaRef.current

    if (!mediaElement) {
      return
    }

    const emitSize = () => {
      const rect = mediaElement.getBoundingClientRect()
      const style = window.getComputedStyle(mediaElement)
      recordCanvasPerformanceDiagnostic({
        kind: 'media-frame-layout',
        component: 'ImageNode',
        nodeId: id,
        width: Number(rect.width.toFixed(2)),
        height: Number(rect.height.toFixed(2)),
        opacity: style.opacity,
        visibility: style.visibility,
      })
    }

    emitSize()
    return observeResizeInFrame(mediaElement, emitSize)
  }, [diagnosticsEnabled, id])

  const handleDisplayedImageElementRef = useCallback((node: HTMLImageElement | null) => {
    if (!diagnosticsEnabled) {
      return
    }

    recordCanvasPerformanceDiagnostic({
      kind: 'dom-element',
      component: 'ImageNode',
      nodeId: id,
      element: 'img',
      mounted: !!node,
      src: node?.currentSrc ?? node?.src ?? null,
    })
  }, [diagnosticsEnabled, id])

  useEffect(() => {
    if (!runtimeVisible) {
      return
    }

    if (!data.assetId || !imageAsset) {
      setStableVariant(null)
      return
    }

    if (mediaPerformancePhase !== 'idle') {
      return
    }

    const nextVariant = chooseImageVariant(
      fittedSize.width,
      fittedSize.height,
      mediaViewportZoom,
      { devicePixelRatio },
    )

    setStableVariant((currentVariant) =>
      currentVariant === nextVariant ? currentVariant : nextVariant,
    )
  }, [
    data.assetId,
    fittedSize.height,
    fittedSize.width,
    imageAsset,
    runtimeVisible,
    mediaPerformancePhase,
    mediaViewportZoom,
    devicePixelRatio,
  ])

  useEffect(() => {
    if (previousSourceIdentityRef.current === sourceIdentity) {
      return
    }

    previousSourceIdentityRef.current = sourceIdentity
    pendingLoadedImageSrcRef.current = null
    stableDisplayedSrcRef.current = null
    stableDisplayedKindRef.current = null
    hasLoadedPreferredSrcRef.current = false
    failedPreferredSrcRef.current = null

    setDisplayedImageSrc(() => {
      if (data.assetId) {
        return imageAsset ? resolveAssetImageSource(imageAsset, 'thumb')?.src ?? '' : ''
      }

      return data.imageSrc ?? ''
    })
  }, [data.assetId, data.imageSrc, imageAsset, sourceIdentity])

  const imageSourceSelection = useMemo(() => {
    if (data.assetId) {
      if (!imageAsset) {
        return {
          candidateImageSrc: renderMounted ? displayedImageSrc : '',
          candidateSrcKind: displayedImageSrc ? stableDisplayedKindRef.current ?? 'missing' : 'missing',
          preferredImageSrc: '',
          preferredSrcKind: 'missing',
        }
      }

      const preferredSource = resolveAssetImageSource(
        imageAsset,
        runtimeVisible ? (stableVariant ?? 'thumb') : 'thumb',
      )
      const thumbSource = resolveAssetImageSource(imageAsset, 'thumb')
      const displayedAssetKind = displayedImageSrc
        ? getAssetImageSourceKind(imageAsset, displayedImageSrc)
        : null
      const hasStablePreferredSource =
        !!displayedImageSrc && isPreferredAssetSourceKind(displayedAssetKind)
      const preferredSourceFailed =
        !!preferredSource?.src && preferredSource.src === failedPreferredSrcRef.current

      const needsFullUpgrade = displayedAssetKind === 'medium' && preferredSource?.kind === 'full'
      if (hasStablePreferredSource && preferredSource?.src !== displayedImageSrc &&
          (!needsFullUpgrade || mediaPerformancePhase !== 'idle')) {
        return {
          candidateImageSrc: displayedImageSrc,
          candidateSrcKind: displayedAssetKind,
          preferredImageSrc: preferredSource?.src ?? '',
          preferredSrcKind: preferredSource?.kind ?? 'missing',
        }
      }

      if (hasStablePreferredSource && mediaPerformancePhase !== 'idle') {
        return {
          candidateImageSrc: displayedImageSrc,
          candidateSrcKind: displayedAssetKind,
          preferredImageSrc: preferredSource?.src ?? '',
          preferredSrcKind: preferredSource?.kind ?? 'missing',
        }
      }

      if (preferredSourceFailed && thumbSource) {
        return {
          candidateImageSrc: thumbSource.src,
          candidateSrcKind: thumbSource.kind,
          preferredImageSrc: preferredSource?.src ?? '',
          preferredSrcKind: preferredSource?.kind ?? 'missing',
        }
      }

      if (mediaPerformancePhase !== 'idle' && !hasStablePreferredSource && thumbSource) {
        return {
          candidateImageSrc: thumbSource.src,
          candidateSrcKind: thumbSource.kind,
          preferredImageSrc: preferredSource?.src ?? '',
          preferredSrcKind: preferredSource?.kind ?? 'missing',
        }
      }

      const candidateSource = preferredSource ?? thumbSource

      return {
        candidateImageSrc: candidateSource?.src ?? '',
        candidateSrcKind: candidateSource?.kind ?? 'missing',
        preferredImageSrc: preferredSource?.src ?? '',
        preferredSrcKind: preferredSource?.kind ?? 'missing',
      }
    }

    return {
      candidateImageSrc: data.imageSrc ?? '',
      candidateSrcKind: data.imageSrc ? 'direct' : 'missing',
      preferredImageSrc: data.imageSrc ?? '',
      preferredSrcKind: data.imageSrc ? 'direct' : 'missing',
    }
  }, [
    data.assetId,
    data.imageSrc,
    displayedImageSrc,
    imageAsset,
    mediaPerformancePhase,
    renderMounted,
    runtimeVisible,
    stableVariant,
  ])
  const {
    candidateImageSrc,
    candidateSrcKind,
    preferredImageSrc,
    preferredSrcKind,
  } = imageSourceSelection

  useEffect(() => {
    if (!diagnosticsEnabled) {
      return
    }

    recordCanvasPerformanceDiagnostic(
      {
        kind: 'candidate-src-change',
        component: 'ImageNode',
        nodeId: id,
        candidateImageSrc,
        candidateSrcKind,
        preferredImageSrc,
        preferredSrcKind,
        runtimeVisible,
      },
      {
        counter: 'imageCandidateSrcChanges',
      },
    )
  }, [
    candidateImageSrc,
    candidateSrcKind,
    diagnosticsEnabled,
    id,
    preferredImageSrc,
    preferredSrcKind,
    runtimeVisible,
  ])

  useEffect(() => {
    if (!shouldResolveImageAsset) {
      return
    }

    if (!candidateImageSrc) {
      pendingLoadedImageSrcRef.current = null

      if (mediaPerformancePhase === 'idle') {
        setDisplayedImageSrc((currentSrc) => (currentSrc ? '' : currentSrc))
      }

      return
    }

    if (candidateImageSrc === displayedImageSrc) {
      pendingLoadedImageSrcRef.current = null
      return
    }

    let cancelled = false
    const preloadImage = new window.Image()

    const handleReady = () => {
      if (cancelled) {
        return
      }

      const loadedKind =
        data.assetId && imageAsset
          ? getAssetImageSourceKind(imageAsset, candidateImageSrc)
          : data.imageSrc
            ? 'direct'
            : null

      if (isPreferredAssetSourceKind(loadedKind) || loadedKind === 'direct') {
        stableDisplayedSrcRef.current = candidateImageSrc
        stableDisplayedKindRef.current = loadedKind
        hasLoadedPreferredSrcRef.current = true
        failedPreferredSrcRef.current = null
      }

      if (mediaPerformancePhase === 'idle' || !hasLoadedPreferredSrcRef.current || !displayedImageSrc) {
        pendingLoadedImageSrcRef.current = null
        setDisplayedImageSrc((currentSrc) => (currentSrc === candidateImageSrc ? currentSrc : candidateImageSrc))
        return
      }

      pendingLoadedImageSrcRef.current = candidateImageSrc
      recordCanvasPerformanceDiagnostic(
        {
          kind: 'displayed-src-deferred',
          component: 'ImageNode',
          nodeId: id,
          candidateImageSrc,
          phase: mediaPerformancePhase,
        },
        {
          counter: 'imageDeferredSrcChanges',
        },
      )
    }

    preloadImage.onload = handleReady
    preloadImage.onerror = () => {
      if (cancelled) {
        return
      }

      if (candidateImageSrc === preferredImageSrc) {
        failedPreferredSrcRef.current = candidateImageSrc
      }

      if (pendingLoadedImageSrcRef.current === candidateImageSrc) {
        pendingLoadedImageSrcRef.current = null
      }

      if (data.assetId && imageAsset) {
        const thumbSource = resolveAssetImageSource(imageAsset, 'thumb')

        if (thumbSource && displayedImageSrc !== thumbSource.src) {
          setDisplayedImageSrc(thumbSource.src)
        }
      }
    }
    preloadImage.src = candidateImageSrc

    if (preloadImage.complete) {
      handleReady()
    }

    return () => {
      cancelled = true
      preloadImage.onload = null
      preloadImage.onerror = null
    }
  }, [
    candidateImageSrc,
    data.assetId,
    data.imageSrc,
    displayedImageSrc,
    id,
    imageAsset,
    mediaPerformancePhase,
    preferredImageSrc,
    shouldResolveImageAsset,
  ])

  const handleDisplayedImageLoad = useCallback((event: SyntheticEvent<HTMLImageElement>) => {
    const loadedSrc = event.currentTarget.currentSrc || event.currentTarget.src

    if (!loadedSrc) {
      return
    }

    const loadedKind =
      data.assetId && imageAsset
        ? getAssetImageSourceKind(imageAsset, loadedSrc)
        : data.imageSrc
          ? 'direct'
          : null

    if (!isPreferredAssetSourceKind(loadedKind) && loadedKind !== 'direct') {
      return
    }

    stableDisplayedSrcRef.current = loadedSrc
    stableDisplayedKindRef.current = loadedKind
    hasLoadedPreferredSrcRef.current = true
    failedPreferredSrcRef.current = null
  }, [data.assetId, data.imageSrc, imageAsset])

  const handleDisplayedImageError = useCallback(() => {
    if (!data.assetId || !imageAsset) {
      return
    }

    const displayedKind = displayedImageSrc
      ? getAssetImageSourceKind(imageAsset, displayedImageSrc)
      : null

    if (displayedImageSrc && isPreferredAssetSourceKind(displayedKind)) {
      failedPreferredSrcRef.current = displayedImageSrc
      pendingLoadedImageSrcRef.current = null
    }

    const thumbSource = resolveAssetImageSource(imageAsset, 'thumb')

    if (thumbSource && displayedImageSrc !== thumbSource.src) {
      setDisplayedImageSrc(thumbSource.src)
    }
  }, [data.assetId, displayedImageSrc, imageAsset])

  useEffect(() => {
    if (!shouldResolveImageAsset || !runtimeVisible || mediaPerformancePhase !== 'idle') {
      return
    }

    const pendingLoadedImageSrc = pendingLoadedImageSrcRef.current

    if (!pendingLoadedImageSrc || pendingLoadedImageSrc === displayedImageSrc) {
      return
    }

    pendingLoadedImageSrcRef.current = null
    setDisplayedImageSrc(pendingLoadedImageSrc)
  }, [displayedImageSrc, mediaPerformancePhase, runtimeVisible, shouldResolveImageAsset])

  const assetStatus = data.assetId ? (imageAsset ? 'ready' : 'loading') : data.imageSrc ? 'ready' : 'missing'
  const titleValue = data.title
  const renderedStrokes = useMemo(
    () => (draftStroke ? [...data.overlayStrokes, draftStroke] : data.overlayStrokes),
    [data.overlayStrokes, draftStroke],
  )
  const shouldRenderLiveOverlay = activeTool !== null || draftStroke !== null
  const overlayPreviewSrc = useMemo(() => {
    if (shouldRenderLiveOverlay || data.overlayStrokes.length === 0) {
      return null
    }

    return createImageOverlayPreviewDataUrl(
      data.overlayStrokes,
      naturalWidth,
      naturalHeight,
    )
  }, [data.overlayStrokes, naturalHeight, naturalWidth, shouldRenderLiveOverlay])

  useEffect(() => {
    if (activeEditor !== 'title') {
      return
    }

    window.requestAnimationFrame(() => {
      titleInputRef.current?.focus()
      titleInputRef.current?.select()
    })
  }, [activeEditor])

  useEffect(() => {
    if (!shouldRenderLiveOverlay) {
      return
    }

    const mediaElement = mediaRef.current

    if (!mediaElement) {
      return
    }

    const updateSize = () => {
      const width = mediaElement.clientWidth, height = mediaElement.clientHeight
      setCanvasSize(current => current.width === width && current.height === height ? current : { width, height })
    }

    updateSize()

    return observeResizeInFrame(mediaElement, updateSize)
  }, [shouldRenderLiveOverlay])

  useEffect(() => {
    if (!shouldRenderLiveOverlay) {
      return
    }

    const canvasElement = canvasRef.current

    if (!canvasElement || canvasSize.width === 0 || canvasSize.height === 0) {
      return
    }

    const devicePixelRatio = window.devicePixelRatio || 1
    canvasElement.width = Math.round(canvasSize.width * devicePixelRatio)
    canvasElement.height = Math.round(canvasSize.height * devicePixelRatio)
    canvasElement.style.width = `${canvasSize.width}px`
    canvasElement.style.height = `${canvasSize.height}px`

    const context = canvasElement.getContext('2d')

    if (!context) {
      return
    }

    context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
    context.clearRect(0, 0, canvasSize.width, canvasSize.height)

    for (const stroke of renderedStrokes) {
      drawStoredImageOverlayStroke(context, stroke, canvasSize.width, canvasSize.height)
    }
  }, [canvasSize.height, canvasSize.width, renderedStrokes, shouldRenderLiveOverlay])

  function beginTitleEditing() {
    if (data.readOnly) {
      return
    }

    data.onEditStart?.()
    setDraftTitle(data.title)
    setActiveEditor('title')
  }

  function commitTitle(nextTitle = draftTitle) {
    data.onTitleChange(nextTitle)
  }

  function endEditing() {
    commitTitle()
    setActiveEditor(null)
    data.onEditEnd?.()
  }

  function toNormalizedPoint(event: ReactPointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()

    return {
      x: normalizeImageOverlayPoint((event.clientX - rect.left) / rect.width),
      y: normalizeImageOverlayPoint((event.clientY - rect.top) / rect.height),
    }
  }

  function handleCanvasPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (data.readOnly || !activeTool) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    drawingPointerIdRef.current = event.pointerId

    const point = toNormalizedPoint(event)
    setDraftStroke({
      id: `stroke-${Date.now()}`,
      mode: activeTool,
      color: activeTool === 'draw' ? '#eb6b2c' : '#000000',
      size: activeTool === 'draw' ? 0.018 : 0.045,
      points: [point],
    })
  }

  function handleCanvasPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!draftStroke || drawingPointerIdRef.current !== event.pointerId) {
      return
    }

    event.preventDefault()
    event.stopPropagation()

    const point = toNormalizedPoint(event)
    setDraftStroke((currentStroke) =>
      currentStroke
        ? {
            ...currentStroke,
            points: [...currentStroke.points, point],
          }
        : currentStroke,
    )
  }

  function finishStroke(event?: ReactPointerEvent<HTMLCanvasElement>) {
    if (event && drawingPointerIdRef.current === event.pointerId) {
      event.preventDefault()
      event.stopPropagation()
      event.currentTarget.releasePointerCapture(event.pointerId)
    }

    drawingPointerIdRef.current = null

    if (!draftStroke) {
      return
    }

    data.onOverlayChange([...data.overlayStrokes, draftStroke])
    setDraftStroke(null)
  }

  const borderColor = getAnnotationBorderColor(data)

  return (
    <div
      className={`editable-node image-node media-node${connectionHint ? ' editable-node--connection-target' : ''}${
        activeTool ? ' image-node--tool-active' : ''
      }`}
      style={borderColor ? { borderColor } : undefined}
    >
      <div className="media-node__handle-layer media-node__handle-layer--hitboxes">
        <Handle className="media-node__handle-hitbox media-node__handle-hitbox--left" id="left-target" position={Position.Left} type="target" />
        <Handle className="media-node__handle-hitbox media-node__handle-hitbox--right" id="right-target" position={Position.Right} type="target" />
        <Handle className="media-node__handle-hitbox media-node__handle-hitbox--top" id="top-target" position={Position.Top} type="target" />
        <Handle className="media-node__handle-hitbox media-node__handle-hitbox--bottom" id="bottom-target" position={Position.Bottom} type="target" />
      </div>

      <div className="media-node__handle-layer media-node__handle-layer--buttons">
        <Handle className="media-node__handle-button media-node__handle-button--left" id="left-source" position={Position.Left} type="source" />
        <Handle className="media-node__handle-button media-node__handle-button--right" id="right-source" position={Position.Right} type="source" />
        <Handle className="media-node__handle-button media-node__handle-button--top" id="top-source" position={Position.Top} type="source" />
        <Handle className="media-node__handle-button media-node__handle-button--bottom" id="bottom-source" position={Position.Bottom} type="source" />
      </div>

      <div className="media-node__content-layer">
      {activeEditor === 'title' && !data.readOnly ? (
        <input
          ref={titleInputRef}
          className="image-node__title image-node__title--editing media-node__title-layer nodrag nopan"
          value={draftTitle}
          placeholder="输入图片标题"
          onBlur={endEditing}
          onChange={(event) => {
            const nextTitle = event.target.value
            setDraftTitle(nextTitle)

            if (!isTitleComposingRef.current) {
              commitTitle(nextTitle)
            }
          }}
          onCompositionStart={() => {
            isTitleComposingRef.current = true
          }}
          onCompositionEnd={(event) => {
            isTitleComposingRef.current = false
            const nextTitle = event.currentTarget.value
            setDraftTitle(nextTitle)
            commitTitle(nextTitle)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              titleInputRef.current?.blur()
            }
          }}
        />
      ) : (
        <button
          type="button"
          aria-label="双击编辑图片标题"
          className="image-node__title media-node__title-layer nodrag nopan"
          title="双击编辑图片标题"
          onDoubleClick={(event) => {
            event.stopPropagation()
            beginTitleEditing()
          }}
        >
          {titleValue}
        </button>
      )}

      <div
        ref={mediaRef}
        className="image-node__media-frame media-node__display-layer nopan"
        onDoubleClick={(event) => {
          if (activeTool) {
            return
          }

          event.stopPropagation()
          data.onOpenViewer?.()
        }}
      >
        {displayedImageSrc ? (
          <img
            alt={titleValue.trim() || '图片'}
            className="image-node__media"
            draggable={false}
            decoding="async"
            loading="lazy"
            onError={handleDisplayedImageError}
            onLoad={handleDisplayedImageLoad}
            ref={handleDisplayedImageElementRef}
            src={displayedImageSrc}
          />
        ) : (
          <div className="image-node__placeholder">
            {assetStatus === 'loading' ? '加载图片中…' : '图片暂不可用'}
          </div>
        )}

        {!shouldRenderLiveOverlay && overlayPreviewSrc ? (
          <img
            alt=""
            aria-hidden="true"
            className="image-node__overlay-preview"
            draggable={false}
            src={overlayPreviewSrc}
          />
        ) : null}

        {shouldRenderLiveOverlay ? (
          <canvas
            ref={canvasRef}
            className={`image-node__overlay${activeTool ? ' image-node__overlay--active' : ''}`}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
          />
        ) : null}
      </div>
      </div>
    </div>
  )
}

function areImageNodePropsEqual(prev: NodeProps<ImageNodeData>, next: NodeProps<ImageNodeData>) {
  return (
    prev.data.title === next.data.title &&
    prev.data.assetId === next.data.assetId &&
    prev.data.imageSrc === next.data.imageSrc &&
    prev.data.naturalWidth === next.data.naturalWidth &&
    prev.data.naturalHeight === next.data.naturalHeight &&
    prev.data.readOnly === next.data.readOnly &&
    prev.data.overlayStrokes === next.data.overlayStrokes &&
    getAnnotationBorderColor(prev.data) === getAnnotationBorderColor(next.data)
  )
}

export const ImageNode = memo(ImageNodeComponent, areImageNodePropsEqual)
