import { useEffect, useRef, useState } from 'react'
import { nanoid } from 'nanoid'
import { ImageAnnotationLayer, type ImageAnnotationTool } from './ImageAnnotationLayer'
import { ImageAnnotationNotesLayer } from './ImageAnnotationNotesLayer'
import { ImageAnnotationNotesPanel } from './ImageAnnotationNotesPanel'
import { useImageViewerViewport } from './useImageViewerViewport'
import {
  defaultImageAnnotationBorderColor,
  defaultImageAnnotationMarkColor,
  formatImageAnnotationNotes,
  maxImageAnnotationNotes,
  type ImageAnnotationMark,
  type ImageAnnotationNote,
  type ImageAnnotations,
} from '../lib/imageAnnotations'
import { copyAnnotatedImage } from '../lib/imageAnnotationClipboard'
import './image-viewer-annotations.css'

export type ImageViewerState = {
  nodeId: string
  assetId?: string
  title: string
  src: string
}

export type VideoViewerState = {
  nodeId: string
  assetId?: string
  title: string
  src: string
  posterSrc?: string
  duration: number
}

export type BoardViewerState = {
  boardId: string
  title: string
  src: string
}

function formatDuration(duration: number) {
  if (!Number.isFinite(duration) || duration <= 0) {
    return '00:00'
  }

  const minutes = Math.floor(duration / 60)
  const seconds = Math.floor(duration % 60)
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
}

type ViewerAnnotationTool = ImageAnnotationTool | 'note'

const annotationTools: Array<{ value: ViewerAnnotationTool; label: string }> = [
  { value: 'note', label: '编号批注' },
  { value: 'select', label: '选择' },
  { value: 'rectangle', label: '矩形' },
  { value: 'arrow', label: '箭头' },
  { value: 'text', label: '文字' },
]
const noImageAnnotations: ImageAnnotationMark[] = []
const noImageNotes: readonly ImageAnnotationNote[] = []

export function ImageViewerOverlay({
  viewer,
  onClose,
  annotations,
  onSaveAnnotations,
}: {
  viewer: ImageViewerState
  onClose: () => void
  annotations?: ImageAnnotations
  onSaveAnnotations?: (value: ImageAnnotations, expected?: ImageAnnotations) => boolean
}) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const viewport = useImageViewerViewport()
  const imageRef = useRef<HTMLImageElement>(null)
  const pointerStartedOnImageRef = useRef(false)
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 })
  const [draft, setDraft] = useState<{ value: ImageAnnotations; baseline?: ImageAnnotations } | null>(null)
  const [tool, setTool] = useState<ViewerAnnotationTool>('note')
  const [color, setColor] = useState(defaultImageAnnotationMarkColor)
  const [copying, setCopying] = useState<'image' | 'notes' | null>(null)
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null)
  const [annotationControlsHost, setAnnotationControlsHost] = useState<HTMLDivElement | null>(null)
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null)
  const [noteFocusRequest, setNoteFocusRequest] = useState<{ id: string } | null>(null)
  const editing = !!draft && !!onSaveAnnotations
  const currentAnnotations = editing ? draft.value : annotations
  const marks = currentAnnotations?.marks ?? noImageAnnotations
  const notes = currentAnnotations?.notes ?? noImageNotes
  const hasAnnotations = marks.length > 0 || notes.length > 0
  const showNotes = editing || notes.length > 0
  const creatingNotes = editing && tool === 'note'

  useEffect(() => {
    const overlay = overlayRef.current
    const previousFocus = document.activeElement
    overlay?.focus({ preventScroll: true })
    return () => {
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true })
      }
    }
  }, [])

  useEffect(() => {
    if (!overlayRef.current?.contains(document.activeElement)) overlayRef.current?.focus({ preventScroll: true })
  }, [editing])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || editing) return
      onClose()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [editing, onClose])

  function startAnnotation() {
    viewport.stopDrag()
    setFeedback(null)
    setTool('note')
    setDraft({
      value: annotations ?? { marks: [], borderColor: defaultImageAnnotationBorderColor },
      baseline: annotations,
    })
  }

  function finishAnnotation() {
    if (!draft || !onSaveAnnotations || !validateNotes()) return
    if (!onSaveAnnotations(draft.value, draft.baseline)) {
      setFeedback({ text: '图片或标注已更新。可先复制当前标注图，再取消编辑并重开。', error: true })
      return
    }
    setFeedback(null)
    setNoteFocusRequest(null)
    setDraft(null)
  }

  function cancelAnnotation() {
    setFeedback(null)
    setSelectedNoteId(null)
    setNoteFocusRequest(null)
    setDraft(null)
  }

  function focusNote(id: string) {
    setSelectedNoteId(id)
    setNoteFocusRequest({ id })
  }

  function validateNotes() {
    const blank = notes.findIndex(note => !note.text.trim())
    if (blank < 0) return true
    focusNote(notes[blank].id)
    setFeedback({ text: `请填写第 ${blank + 1} 条说明，或删除这条批注。`, error: true })
    return false
  }

  function addNote(region: Pick<ImageAnnotationNote, 'x' | 'y' | 'width' | 'height'>) {
    if (!draft || !validateNotes()) return
    if (notes.length >= maxImageAnnotationNotes) {
      setFeedback({ text: `一张图最多添加 ${maxImageAnnotationNotes} 条批注。`, error: true })
      return
    }
    const note = { ...region, id: nanoid(), text: '' }
    setDraft({ ...draft, value: { ...draft.value, notes: [...notes, note] } })
    setFeedback(null)
    focusNote(note.id)
  }

  function updateNote(id: string, value: string) {
    setDraft(current => current && ({
      ...current, value: { ...current.value, notes: current.value.notes?.map(note => note.id === id
        ? { ...note, text: value } : note) },
    }))
    if (feedback?.error) setFeedback(null)
  }

  function removeNote(id: string) {
    setDraft(current => current && ({
      ...current, value: { ...current.value, notes: current.value.notes?.filter(note => note.id !== id) },
    }))
    if (id === selectedNoteId) setSelectedNoteId(null)
    if (id === noteFocusRequest?.id) setNoteFocusRequest(null)
    setFeedback(null)
  }

  function selectNoteFromList(id: string) {
    setSelectedNoteId(id)
    const stage = viewport.stageRef.current
    if (viewport.zoom <= 1 || !stage) return
    const marker = Array.from(stage.querySelectorAll('[data-image-annotation-note-id]'))
      .find(element => element.getAttribute('data-image-annotation-note-id') === id)
    if (!marker) return
    viewport.flushBeforeMeasure()
    const { left, top, right, bottom } = stage.getBoundingClientRect()
    const target = marker.getBoundingClientRect()
    const x = (target.left + target.right) / 2
    const y = (target.top + target.bottom) / 2
    const dx = x < left + 16 || x > right - 16 ? (left + right) / 2 - x : 0
    const dy = y < top + 16 || y > bottom - 16 ? (top + bottom) / 2 - y : 0
    viewport.panBy(dx, dy)
  }

  async function copyAnnotations() {
    const image = imageRef.current
    if (!image || copying || !hasAnnotations || !validateNotes()) return
    setFeedback(null)
    setCopying('image')
    try {
      await copyAnnotatedImage(image, marks, notes)
      setFeedback({ text: '已复制标注图' })
    } catch (error) {
      setFeedback({ text: error instanceof Error ? error.message : '复制标注图失败', error: true })
    } finally {
      setCopying(null)
    }
  }

  async function copyNotes() {
    if (copying || !notes.length || !validateNotes()) return
    setFeedback(null)
    setCopying('notes')
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard text is unavailable')
      await navigator.clipboard.writeText(formatImageAnnotationNotes(notes))
      setFeedback({ text: '已复制修改说明' })
    } catch {
      setFeedback({ text: '复制说明失败，请检查剪贴板权限后重试。', error: true })
    } finally {
      setCopying(null)
    }
  }

  return (
    <div
      className={`image-viewer-overlay image-viewer-overlay--image${editing ? ' image-viewer-overlay--annotating' : ''}${showNotes ? ' image-viewer-overlay--with-notes' : ''}`}
      onPointerDownCapture={(event) => {
        pointerStartedOnImageRef.current = event.target instanceof Element
          && !!event.target.closest('.image-viewer-overlay__picture')
      }}
      onPointerUp={viewport.onPointerUp}
      onPointerCancel={viewport.onPointerCancel}
      onClick={(event) => {
        const startedOnImage = pointerStartedOnImageRef.current
        pointerStartedOnImageRef.current = false
        if (editing || event.button !== 0 || startedOnImage || !(event.target instanceof Element)
          || event.target.closest('.image-viewer-overlay__picture, .image-viewer-overlay__meta, .image-viewer-overlay__note-panel')) return
        onClose()
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Tab' || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return
        const controls = event.currentTarget.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]',
        )
        const first = controls[0], last = controls[controls.length - 1]
        if (!first || !last) return
        const target = event.target
        if (target === event.currentTarget || (event.shiftKey ? target === first : target === last)) {
          event.preventDefault()
          if (event.shiftKey) last.focus()
          else first.focus()
        }
      }}
      ref={overlayRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={viewer.title ? `图片预览：${viewer.title}` : '图片预览'}
    >
      <div
        className="image-viewer-overlay__meta image-viewer-overlay__meta--image"
        onMouseDown={(event) => {
          event.stopPropagation()
        }}
      >
        {viewer.title ? <h3 className="image-viewer-overlay__title" title={viewer.title}>
          {viewer.title}
        </h3> : null}
        <div className="image-viewer-overlay__image-actions">
          {hasAnnotations ? <button className="secondary-button image-viewer-overlay__annotation-button" type="button"
            onClick={() => void copyAnnotations()} disabled={!!copying || !imageSize.width}>
            {copying === 'image' ? '复制中…' : '复制标注图'}
          </button> : null}
          {notes.length > 0 ? <button className="secondary-button image-viewer-overlay__annotation-button" type="button"
            onClick={() => void copyNotes()} disabled={!!copying}>
            {copying === 'notes' ? '复制中…' : '复制说明'}
          </button> : null}
          {!editing && onSaveAnnotations ? <button className="secondary-button image-viewer-overlay__annotation-button"
            disabled={!imageSize.width} onClick={startAnnotation} type="button">标注</button> : null}
          {editing ? <>
            <button className="secondary-button image-viewer-overlay__annotation-button" onClick={cancelAnnotation} type="button">取消</button>
            <button className="secondary-button image-viewer-overlay__close" onClick={finishAnnotation} type="button">完成</button>
          </> : <button className="secondary-button image-viewer-overlay__close" onClick={onClose} type="button">关闭</button>}
        </div>
        {feedback ? <p className="image-viewer-overlay__annotation-feedback" role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p> : null}
      </div>
      <div
        className="image-viewer-overlay__frame"
        onDoubleClick={(event) => {
          event.stopPropagation()
          if (event.defaultPrevented) return
          viewport.reset()
        }}
        onPointerMove={viewport.onPointerMove}
        onWheel={viewport.onWheel}
        ref={viewport.frameRef}
      >
        <div className="image-viewer-overlay__stage" ref={viewport.stageRef}>
          <div ref={viewport.pictureRef}
            className={`image-viewer-overlay__picture${viewport.zoom > 1 ? ' image-viewer-overlay__picture--zoomed' : ''}`}
            style={{
              outline: editing && hasAnnotations ? `2px solid ${draft.value.borderColor}` : undefined,
            }}>
            <img
              alt={viewer.title}
              className="image-viewer-overlay__image"
              onPointerDown={viewport.onPointerDown}
              onLostPointerCapture={viewport.onPointerCancel}
              onLoad={({ currentTarget }) => setImageSize({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight })}
              onError={() => setImageSize({ width: 0, height: 0 })}
              draggable={false}
              ref={imageRef}
              src={viewer.src}
            />
            {imageSize.width && ((editing && tool !== 'note') || marks.length > 0) ? <ImageAnnotationLayer
              marks={marks} imageWidth={imageSize.width} imageHeight={imageSize.height} zoom={viewport.zoom}
              tool={tool === 'note' ? 'select' : tool} color={color}
              controlsHost={annotationControlsHost}
              onChange={editing && tool !== 'note' ? nextMarks => setDraft(current => current && ({
                ...current, value: { ...current.value, marks: nextMarks },
              })) : undefined}
            /> : null}
            {imageSize.width && (creatingNotes || notes.length > 0) ? <ImageAnnotationNotesLayer
              notes={notes} imageWidth={imageSize.width} imageHeight={imageSize.height} selectedId={selectedNoteId}
              onSelect={id => editing ? focusNote(id) : setSelectedNoteId(id)} canCreate={creatingNotes} onCreate={addNote}
            /> : null}
          </div>
        </div>
      </div>
      {showNotes ? <ImageAnnotationNotesPanel notes={notes} selectedId={selectedNoteId} focusRequest={noteFocusRequest}
        editing={editing} onSelect={selectNoteFromList} onChange={updateNote} onRemove={removeNote} /> : null}
      {editing ? <div className="image-viewer-overlay__annotation-tools" role="toolbar" aria-label="图片标注工具">
        {annotationTools.map(item => <button key={item.value} className="secondary-button image-viewer-overlay__annotation-button" type="button"
          aria-pressed={tool === item.value} onClick={() => setTool(item.value)}>{item.label}</button>)}
        <label className="image-viewer-overlay__annotation-color">
          标注颜色
          <input type="color" value={color} onInput={event => setColor(event.currentTarget.value)} />
        </label>
        <label className="image-viewer-overlay__annotation-color">
          边框颜色
          <input type="color" value={draft.value.borderColor} onInput={event => {
            const borderColor = event.currentTarget.value
            setDraft(current => current && ({ ...current, value: { ...current.value, borderColor } }))
          }} />
        </label>
        <div className="image-viewer-overlay__selection-controls" ref={setAnnotationControlsHost} />
      </div> : null}
    </div>
  )
}

export function VideoViewerOverlay({
  viewer,
  onClose,
}: {
  viewer: VideoViewerState
  onClose: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [isPlaying, setIsPlaying] = useState(true)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(viewer.duration)

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  useEffect(() => {
    const videoElement = videoRef.current

    if (!videoElement) {
      return
    }

    const handleLoadedMetadata = () => {
      setDuration(Number.isFinite(videoElement.duration) ? Math.max(0, videoElement.duration) : viewer.duration)
    }
    const handleTimeUpdate = () => {
      setCurrentTime(videoElement.currentTime)
    }
    const handlePlay = () => setIsPlaying(true)
    const handlePause = () => setIsPlaying(false)

    handleLoadedMetadata()

    videoElement.addEventListener('loadedmetadata', handleLoadedMetadata)
    videoElement.addEventListener('timeupdate', handleTimeUpdate)
    videoElement.addEventListener('play', handlePlay)
    videoElement.addEventListener('pause', handlePause)

    return () => {
      videoElement.removeEventListener('loadedmetadata', handleLoadedMetadata)
      videoElement.removeEventListener('timeupdate', handleTimeUpdate)
      videoElement.removeEventListener('play', handlePlay)
      videoElement.removeEventListener('pause', handlePause)
    }
  }, [viewer.duration, viewer.src])

  function togglePlayback() {
    const videoElement = videoRef.current

    if (!videoElement) {
      return
    }

    if (videoElement.paused) {
      void videoElement.play().catch(() => undefined)
      return
    }

    videoElement.pause()
  }

  return (
    <div
      className="image-viewer-overlay video-viewer-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
      role="presentation"
    >
      <div
        className="image-viewer-overlay__meta"
        onMouseDown={(event) => {
          event.stopPropagation()
        }}
      >
        {viewer.posterSrc ? (
          <img
            alt=""
            aria-hidden="true"
            className="video-viewer-overlay__poster"
            src={viewer.posterSrc}
          />
        ) : null}
        <h3 className="image-viewer-overlay__title" title={viewer.title}>
          {viewer.title}
        </h3>
        <button className="secondary-button image-viewer-overlay__close" onClick={onClose} type="button">
          关闭
        </button>
      </div>
      <div
        className="image-viewer-overlay__frame video-viewer-overlay__frame"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            onClose()
          }
        }}
      >
        <video
          autoPlay
          className="video-viewer-overlay__video"
          controls={false}
          poster={viewer.posterSrc}
          playsInline
          ref={videoRef}
          src={viewer.src}
        />
        <div
          className="video-viewer-overlay__controls"
          onMouseDown={(event) => {
            event.stopPropagation()
          }}
        >
          <button className="secondary-button video-viewer-overlay__toggle" onClick={togglePlayback} type="button">
            {isPlaying ? '暂停' : '播放'}
          </button>
          <span className="video-viewer-overlay__time">{formatDuration(currentTime)}</span>
          <input
            className="video-viewer-overlay__timeline"
            max={Math.max(duration, 0)}
            min={0}
            onChange={(event) => {
              const nextTime = Number(event.target.value)
              setCurrentTime(nextTime)

              if (videoRef.current) {
                videoRef.current.currentTime = nextTime
              }
            }}
            step={0.1}
            type="range"
            value={Math.min(currentTime, Math.max(duration, 0))}
          />
          <span className="video-viewer-overlay__time">{formatDuration(duration)}</span>
        </div>
      </div>
    </div>
  )
}

export function BoardViewerOverlay({
  viewer,
  onClose,
  onOpenBoard,
}: {
  viewer: BoardViewerState
  onClose: () => void
  onOpenBoard: (boardId: string) => void
}) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  return (
    <div
      className="image-viewer-overlay board-viewer-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
      role="presentation"
    >
      <div
        className="image-viewer-overlay__meta"
        onMouseDown={(event) => {
          event.stopPropagation()
        }}
      >
        <h3 className="image-viewer-overlay__title" title={viewer.title}>
          {viewer.title}
        </h3>
        <button className="secondary-button" onClick={() => onOpenBoard(viewer.boardId)} type="button">
          新窗口编辑
        </button>
        <button className="secondary-button image-viewer-overlay__close" onClick={onClose} type="button">
          关闭
        </button>
      </div>
      <div
        className="image-viewer-overlay__frame board-viewer-overlay__frame"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            onClose()
          }
        }}
      >
        <iframe
          className="board-viewer-overlay__frame-inner"
          src={viewer.src}
          title={`预览 ${viewer.title}`}
        />
      </div>
    </div>
  )
}
