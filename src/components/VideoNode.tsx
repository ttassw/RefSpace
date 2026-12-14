import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Handle, Position, type NodeProps } from 'reactflow'
import { observeResizeInFrame } from '../lib/frameResizeObserver'
import { useVerifyNodeRenderDuringDrag } from './dragRenderVerification'
import {
  areCanvasPerformanceDiagnosticsEnabled,
  recordCanvasPerformanceDiagnostic,
} from './canvasPerformanceDiagnostics'
import { useMediaPerformancePhase, useVideoAssetRecord, useVideoObjectUrl } from './mediaRuntimeStore'
import { useNodeVisualState } from './nodeVisualInteractionStore'
import './media-node-handles.css'

export type VideoNodeData = {
  title: string
  assetId?: string
  posterSrc?: string
  naturalWidth: number
  naturalHeight: number
  duration: number
  onTitleChange: (nextValue: string) => void
  onOpenViewer?: () => void
  onHoverChange?: (hovered: boolean) => void
  onResizeStateChange?: (nextValue: boolean) => void
  onEditStart?: () => void
  onEditEnd?: () => void
  readOnly?: boolean
}

const videoHoverPreviewDelayMs = 140

function formatDuration(duration: number) {
  if (!Number.isFinite(duration) || duration <= 0) {
    return '00:00'
  }

  const minutes = Math.floor(duration / 60)
  const seconds = Math.floor(duration % 60)
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
}

function VideoNodeComponent({ data, id }: NodeProps<VideoNodeData>) {
  useVerifyNodeRenderDuringDrag(id, 'VideoNode')
  const diagnosticsEnabled = areCanvasPerformanceDiagnosticsEnabled()
  const titleInputRef = useRef<HTMLInputElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const hoverIntentTimerRef = useRef<number | null>(null)
  const hoverPreviewRequestedRef = useRef(false)
  const pointerInsideRef = useRef(false)
  const isTitleComposingRef = useRef(false)
  const [editingTitle, setEditingTitle] = useState(false)
  const [draftTitle, setDraftTitle] = useState(data.title)
  const { autoplayEnabled, connectionHint, renderMounted, runtimeVisible } = useNodeVisualState(id)
  const shouldResolvePoster = renderMounted || runtimeVisible
  const videoAsset = useVideoAssetRecord(data.assetId, shouldResolvePoster)
  const resolvedVideoSrc = useVideoObjectUrl(data.assetId, runtimeVisible) ?? undefined
  const [previewMounted, setPreviewMounted] = useState(false)
  const [displayedVideoSrc, setDisplayedVideoSrc] = useState<string | undefined>(resolvedVideoSrc)
  const shouldTrackPreviewPhase = runtimeVisible && !!resolvedVideoSrc
  const mediaPerformancePhase = useMediaPerformancePhase(shouldTrackPreviewPhase)
  const posterSrc = videoAsset?.posterSrc ?? data.posterSrc
  const onHoverChange = data.onHoverChange

  const titleValue = data.title
  const canPreview = runtimeVisible && mediaPerformancePhase === 'idle' && !!resolvedVideoSrc && autoplayEnabled
  const shouldShowPreview = previewMounted && !!displayedVideoSrc && canPreview
  useEffect(() => {
    if (!diagnosticsEnabled) {
      return
    }

    recordCanvasPerformanceDiagnostic({
      kind: 'component-mount',
      component: 'VideoNode',
      nodeId: id,
    })

    return () => {
      recordCanvasPerformanceDiagnostic({
        kind: 'component-unmount',
        component: 'VideoNode',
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
        kind: 'displayed-media-change',
        component: 'VideoNode',
        nodeId: id,
        shouldShowPreview,
        displayedVideoSrc,
        posterSrc,
        actualDisplayedSrc: shouldShowPreview ? displayedVideoSrc ?? null : posterSrc ?? null,
      },
      {
        counter: 'videoDisplayedMediaChanges',
      },
    )
  }, [diagnosticsEnabled, displayedVideoSrc, id, posterSrc, shouldShowPreview])

  useEffect(() => {
    if (!diagnosticsEnabled) {
      return
    }

    const frameElement = frameRef.current

    if (!frameElement) {
      return
    }

    const emitSize = () => {
      const rect = frameElement.getBoundingClientRect()
      const style = window.getComputedStyle(frameElement)
      recordCanvasPerformanceDiagnostic({
        kind: 'media-frame-layout',
        component: 'VideoNode',
        nodeId: id,
        width: Number(rect.width.toFixed(2)),
        height: Number(rect.height.toFixed(2)),
        opacity: style.opacity,
        visibility: style.visibility,
      })
    }

    emitSize()
    return observeResizeInFrame(frameElement, emitSize)
  }, [diagnosticsEnabled, id])

  const handlePosterElementRef = useCallback((node: HTMLImageElement | null) => {
    if (!diagnosticsEnabled) {
      return
    }

    recordCanvasPerformanceDiagnostic({
      kind: 'dom-element',
      component: 'VideoNode',
      nodeId: id,
      element: 'poster-img',
      mounted: !!node,
      src: node?.currentSrc ?? node?.src ?? null,
    })
  }, [diagnosticsEnabled, id])

  const handlePreviewElementRef = useCallback((node: HTMLVideoElement | null) => {
    if (!diagnosticsEnabled) {
      return
    }

    recordCanvasPerformanceDiagnostic({
      kind: 'dom-element',
      component: 'VideoNode',
      nodeId: id,
      element: 'preview-video',
      mounted: !!node,
      src: node?.currentSrc ?? node?.src ?? null,
    })
  }, [diagnosticsEnabled, id])

  useEffect(() => {
    if (!editingTitle) {
      return
    }

    window.requestAnimationFrame(() => {
      titleInputRef.current?.focus()
      titleInputRef.current?.select()
    })
  }, [editingTitle])

  useEffect(() => {
    const element = videoRef.current

    if (!element) {
      return
    }

    if (!shouldShowPreview) {
      element.pause()
      element.currentTime = 0
      return
    }

    void element.play().catch(() => undefined)
  }, [shouldShowPreview])

  useEffect(() => {
    if (!shouldResolvePoster) {
      return
    }

    if (!runtimeVisible) {
      return
    }

    if (resolvedVideoSrc && mediaPerformancePhase === 'idle') {
      setDisplayedVideoSrc((currentSrc) => (currentSrc === resolvedVideoSrc ? currentSrc : resolvedVideoSrc))
    }

    if (canPreview && resolvedVideoSrc) {
      setPreviewMounted(true)
      return
    }

    if (mediaPerformancePhase !== 'idle') {
      return
    }

    setPreviewMounted(false)

    if (!resolvedVideoSrc) {
      setDisplayedVideoSrc(undefined)
    }
  }, [canPreview, mediaPerformancePhase, resolvedVideoSrc, runtimeVisible, shouldResolvePoster])

  useEffect(() => () => {
    if (hoverIntentTimerRef.current) {
      window.clearTimeout(hoverIntentTimerRef.current)
      hoverIntentTimerRef.current = null
    }

    if (hoverPreviewRequestedRef.current) {
      hoverPreviewRequestedRef.current = false
      onHoverChange?.(false)
    }
  }, [onHoverChange])

  useEffect(() => {
    if (!shouldResolvePoster) {
      if (hoverIntentTimerRef.current) {
        window.clearTimeout(hoverIntentTimerRef.current)
        hoverIntentTimerRef.current = null
      }

      if (hoverPreviewRequestedRef.current) {
        hoverPreviewRequestedRef.current = false
        onHoverChange?.(false)
      }

      setPreviewMounted(false)
      return
    }

    if (!runtimeVisible) {
      if (hoverIntentTimerRef.current) {
        window.clearTimeout(hoverIntentTimerRef.current)
        hoverIntentTimerRef.current = null
      }

      if (hoverPreviewRequestedRef.current) {
        hoverPreviewRequestedRef.current = false
        onHoverChange?.(false)
      }

      setPreviewMounted(false)
      return
    }

    if (mediaPerformancePhase === 'idle') {
      return
    }

    if (hoverIntentTimerRef.current) {
      window.clearTimeout(hoverIntentTimerRef.current)
      hoverIntentTimerRef.current = null
    }

    if (hoverPreviewRequestedRef.current) {
      hoverPreviewRequestedRef.current = false
      onHoverChange?.(false)
    }
  }, [mediaPerformancePhase, onHoverChange, runtimeVisible, shouldResolvePoster])

  function beginTitleEditing() {
    if (data.readOnly) {
      return
    }

    data.onEditStart?.()
    setDraftTitle(data.title)
    setEditingTitle(true)
  }

  function commitTitle(nextTitle = draftTitle) {
    data.onTitleChange(nextTitle)
  }

  function finishTitleEditing() {
    commitTitle()
    setEditingTitle(false)
    data.onEditEnd?.()
  }

  function handleHoverChange(nextHovered: boolean) {
    pointerInsideRef.current = nextHovered

    if (!nextHovered) {
      if (hoverIntentTimerRef.current) {
        window.clearTimeout(hoverIntentTimerRef.current)
        hoverIntentTimerRef.current = null
      }

      if (hoverPreviewRequestedRef.current) {
        hoverPreviewRequestedRef.current = false
        onHoverChange?.(false)
      }
      return
    }

    if (!runtimeVisible || mediaPerformancePhase !== 'idle') {
      return
    }

    if (hoverPreviewRequestedRef.current || hoverIntentTimerRef.current) {
      return
    }

    hoverIntentTimerRef.current = window.setTimeout(() => {
      hoverIntentTimerRef.current = null

      if (!pointerInsideRef.current || hoverPreviewRequestedRef.current) {
        return
      }

      hoverPreviewRequestedRef.current = true
      onHoverChange?.(true)
    }, videoHoverPreviewDelayMs)
  }

  return (
    <div className={`editable-node video-node media-node${connectionHint ? ' editable-node--connection-target' : ''}`}>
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
      {editingTitle && !data.readOnly ? (
        <input
          className="video-node__title video-node__title--editing media-node__title-layer nodrag nopan"
          onBlur={finishTitleEditing}
          onChange={(event) => {
            const nextTitle = event.target.value
            setDraftTitle(nextTitle)

            if (!isTitleComposingRef.current) {
              commitTitle(nextTitle)
            }
          }}
          onCompositionEnd={(event) => {
            isTitleComposingRef.current = false
            const nextTitle = event.currentTarget.value
            setDraftTitle(nextTitle)
            commitTitle(nextTitle)
          }}
          onCompositionStart={() => {
            isTitleComposingRef.current = true
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              titleInputRef.current?.blur()
            }
          }}
          placeholder="输入视频标题"
          ref={titleInputRef}
          value={draftTitle}
        />
      ) : (
        <button
          aria-label="双击编辑视频标题"
          className="video-node__title media-node__title-layer nodrag nopan"
          onDoubleClick={(event) => {
            event.stopPropagation()
            beginTitleEditing()
          }}
          title="双击编辑视频标题"
          type="button"
        >
          {titleValue}
        </button>
      )}

      <div
        ref={frameRef}
        className="video-node__media-frame media-node__display-layer"
        onDoubleClick={(event) => {
          event.stopPropagation()
          data.onOpenViewer?.()
        }}
        onMouseEnter={() => handleHoverChange(true)}
        onMouseLeave={() => handleHoverChange(false)}
      >
        {posterSrc ? (
          <img
            alt={titleValue.trim() || '视频预览'}
            className={`video-node__media video-node__poster${shouldShowPreview ? ' video-node__poster--hidden' : ''}`}
            draggable={false}
            loading="lazy"
            ref={handlePosterElementRef}
            src={posterSrc}
          />
        ) : null}

        {previewMounted && displayedVideoSrc ? (
          <video
            className={`video-node__media video-node__preview${shouldShowPreview ? ' video-node__preview--active' : ''}`}
            loop
            muted
            playsInline
            poster={posterSrc}
            preload="metadata"
            ref={(node) => {
              videoRef.current = node
              handlePreviewElementRef(node)
            }}
            src={displayedVideoSrc}
          />
        ) : null}

        {!posterSrc && !(previewMounted && displayedVideoSrc) ? (
          <div className="video-node__placeholder">瑙嗛鏆備笉鍙瑙�</div>
        ) : null}

        <div className="video-node__footer">
          <span className="video-node__duration">{formatDuration(data.duration)}</span>
        </div>
      </div>
      </div>
    </div>
  )
}

function areVideoNodePropsEqual(prev: NodeProps<VideoNodeData>, next: NodeProps<VideoNodeData>) {
  return (
    prev.data.title === next.data.title &&
    prev.data.assetId === next.data.assetId &&
    prev.data.posterSrc === next.data.posterSrc &&
    prev.data.naturalWidth === next.data.naturalWidth &&
    prev.data.naturalHeight === next.data.naturalHeight &&
    prev.data.duration === next.data.duration &&
    prev.data.readOnly === next.data.readOnly
  )
}

export const VideoNode = memo(VideoNodeComponent, areVideoNodePropsEqual)
