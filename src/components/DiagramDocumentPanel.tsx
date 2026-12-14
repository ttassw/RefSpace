import { linkifyWebUrls, safeWebHref } from '../lib/inlineLinks'
import './inline-links.css'
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { diagramDocumentToEditorHtml, diagramEditorHtmlToDocument, normalizeDiagramDocument, sanitizeDiagramText, diagramImageWidthColumns, diagramImageWidthPresets, normalizeDiagramImageWidthPreset, type DiagramDocument, type DiagramImageWidthPreset } from '../lib/diagramDocument'
import { diagramDocumentSignature } from '../lib/diagramDocumentConflict'
import { diagramImagePresetWidth, snapDiagramImageWidth } from '../lib/diagramImageSizing'
import { imageFileAccept, pickImportableImageFiles } from '../lib/mediaImport'
import type { StoredImageAssetRecord } from '../lib/imageAssetStorage'
import './diagram-document.css'

type PanelProps = {
  nodeId: string
  title: string
  document: DiagramDocument
  imageAssets: Record<string, StoredImageAssetRecord>
  readOnly: boolean
  saveLabel: string
  saveDetail: string
  saving: boolean
  onSave: () => void
  onTitleChange: (title: string) => void
  onChange: (document: DiagramDocument, structural?: boolean, expectedDocument?: DiagramDocument) => boolean | void
  onImportImages: (files: File[]) => Promise<void>
  onEditStart: () => void
  onEditEnd: () => void
  onClose: () => void
}

function imageSignature(document: DiagramDocument, sources: Record<string, string>) {
  return JSON.stringify(document.blocks.filter(block => block.type === 'image')
    .map(block => [block.id, block.assetId, block.widthPreset, sources[block.assetId]]))
}

function isImageAppendOnly(previous: DiagramDocument, next: DiagramDocument) {
  const withoutPlaceholder = (value: DiagramDocument) => {
    const blocks = [...value.blocks]
    const tail = blocks.at(-1)
    if (tail?.type === 'text') {
      const element = document.createElement('div')
      element.innerHTML = sanitizeDiagramText(tail.html)
      if (!element.textContent?.trim()
        && Array.from(element.querySelectorAll('*')).every(child => ['DIV', 'P', 'BR', 'SPAN'].includes(child.tagName))) blocks.pop()
    }
    return blocks
  }
  const before = withoutPlaceholder(previous), after = withoutPlaceholder(next)
  return after.length > before.length
    && JSON.stringify(after.slice(0, before.length)) === JSON.stringify(before)
    && after.slice(before.length).every(block => block.type === 'image')
}

const imageWidthLabels: Record<DiagramImageWidthPreset, string> = { full: '整行', half: '½ 行', third: '⅓ 行', quarter: '¼ 行' }
type SelectedImage = { id: string; preset: DiagramImageWidthPreset }
type ImageResize = { id: string; nodeId: string; pointerId: number; figure: HTMLElement; handle: HTMLElement;
  startX: number; startY: number; startWidth: number; aspectRatio: number; containerWidth: number; gap: number;
  originalPreset: DiagramImageWidthPreset; preset: DiagramImageWidthPreset; baseline: DiagramDocument }

function setImageWidth(figure: HTMLElement, preset: DiagramImageWidthPreset) {
  figure.dataset.imageWidth = preset
  figure.style.setProperty('--diagram-image-columns', String(diagramImageWidthColumns(preset)))
  figure.style.removeProperty('--diagram-image-preview-width')
}

function decorateImages(editor: HTMLElement, selectedId: string | null, disabled: boolean) {
  for (const figure of editor.querySelectorAll<HTMLElement>('figure[data-diagram-image]')) {
    figure.classList.toggle('diagram-document__image--selected', !disabled && figure.dataset.diagramImage === selectedId)
    let handle = figure.querySelector<HTMLButtonElement>('[data-diagram-image-resize]')
    if (disabled) { handle?.remove(); continue }
    if (!handle) {
      handle = document.createElement('button')
      handle.type = 'button'
      handle.className = 'diagram-document__image-resize'
      handle.dataset.diagramImageResize = ''
      handle.textContent = '↘'
      figure.append(handle)
    }
    const preset = normalizeDiagramImageWidthPreset(figure.dataset.imageWidth) ?? 'full'
    handle.setAttribute('aria-label', `缩放图片，当前${imageWidthLabels[preset]}`)
    handle.title = '拖动等比缩放，松开吸附；方向键调整宽度'
  }
}

function mergeAdjacentImageRuns(editor: HTMLElement) {
  for (const run of editor.querySelectorAll<HTMLElement>('[data-diagram-image-run]')) {
    if (!run.isConnected) continue
    let next = run.nextSibling
    while (next instanceof HTMLElement && next.hasAttribute('data-diagram-image-run')) {
      run.append(...Array.from(next.childNodes))
      next.remove()
      next = run.nextSibling
    }
  }
}

function refreshEditorImages(editor: HTMLElement, documentValue: DiagramDocument, sources: Record<string, string>) {
  const imageBlocks = new Map(documentValue.blocks.flatMap(block => block.type === 'image' ? [[block.id, block] as const] : []))
  for (const figure of editor.querySelectorAll<HTMLElement>('figure[data-diagram-image]')) {
    const block = imageBlocks.get(figure.dataset.diagramImage ?? '')
    if (!block) continue
    const src = sources[block.assetId]
    if (src) {
      const image = figure.querySelector('img') ?? document.createElement('img')
      if (image.getAttribute('src') !== src) image.src = src
      image.alt = block.alt
      image.draggable = false
      figure.querySelector('.diagram-document__missing-image')?.remove()
      if (!figure.contains(image)) figure.prepend(image)
    } else if (!figure.querySelector('.diagram-document__missing-image')) {
      const missing = document.createElement('span')
      missing.className = 'diagram-document__missing-image'
      missing.textContent = '图片暂不可用'
      figure.querySelector('img')?.remove()
      figure.prepend(missing)
    }
  }
}

export function DiagramDocumentPanel(props: PanelProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDialogElement>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const nodeIdRef = useRef(props.nodeId)
  const baselineRef = useRef(normalizeDiagramDocument(props.document))
  const renderedRef = useRef(false)
  const conflictRef = useRef(false)
  const imageSignatureRef = useRef('')
  const importRequestRef = useRef(0)
  const imageImportAcknowledgementRef = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [selectedImage, setSelectedImage] = useState<SelectedImage | null>(null)
  const [resizePreview, setResizePreview] = useState<{ preset: DiagramImageWidthPreset; snapped: boolean } | null>(null)
  const resizeRef = useRef<ImageResize | null>(null)
  const editEndRef = useRef(props.onEditEnd)
  editEndRef.current = props.onEditEnd
  const imageSources = useMemo(() => Object.fromEntries(Object.entries(props.imageAssets)
    .map(([id, asset]) => [id, asset.variants.full])), [props.imageAssets])

  const cancelResize = useCallback((restore = true, updateState = true) => {
    const active = resizeRef.current
    if (!active) return
    resizeRef.current = null
    if (restore) setImageWidth(active.figure, active.originalPreset)
    if (active.handle.hasPointerCapture?.(active.pointerId)) active.handle.releasePointerCapture(active.pointerId)
    editEndRef.current()
    if (updateState) {
      setResizePreview(null)
      if (restore) setSelectedImage(current => current?.id === active.id ? { id: active.id, preset: active.originalPreset } : current)
    }
  }, [])

  useLayoutEffect(() => {
    const dialog = rootRef.current
    dialog?.showModal()
    editorRef.current?.focus()
    return () => { importRequestRef.current += 1; cancelResize(true, false); dialog?.close() }
  }, [cancelResize])

  const adoptDocument = useCallback((nextDocument: DiagramDocument, focus: boolean) => {
    const editor = editorRef.current
    if (!editor) return
    cancelResize(false)
    baselineRef.current = nextDocument
    renderedRef.current = true
    conflictRef.current = false
    imageSignatureRef.current = imageSignature(nextDocument, imageSources)
    editor.innerHTML = diagramDocumentToEditorHtml(nextDocument, imageSources)
    decorateImages(editor, null, props.readOnly)
    setSelectedImage(null)
    setConflict(false)
    setError('')
    if (focus) {
      editor.focus()
      const range = document.createRange()
      range.selectNodeContents(editor)
      range.collapse(false)
      document.getSelection()?.removeAllRanges()
      document.getSelection()?.addRange(range)
    }
  }, [cancelResize, imageSources, props.readOnly])

  useLayoutEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    const nextDocument = normalizeDiagramDocument(props.document)
    const changedNode = nodeIdRef.current !== props.nodeId
    const focused = document.activeElement === editor || !!resizeRef.current
    const bodyChanged = diagramDocumentSignature(nextDocument) !== diagramDocumentSignature(baselineRef.current)
    const acknowledgesImageImport = imageImportAcknowledgementRef.current && !conflictRef.current
      && isImageAppendOnly(baselineRef.current, nextDocument)
    if (changedNode || !renderedRef.current || (props.readOnly && bodyChanged) || acknowledgesImageImport
      || (!focused && !conflictRef.current && bodyChanged)) {
      if (changedNode) {
        nodeIdRef.current = props.nodeId
        importRequestRef.current += 1
        setPending(false)
      }
      if (changedNode || acknowledgesImageImport) imageImportAcknowledgementRef.current = false
      adoptDocument(nextDocument, focused)
      return
    }
    if (bodyChanged) {
      // Keep the local DOM as a draft. A subsequent key must not replace an AI update.
      conflictRef.current = true
      setConflict(true)
      return
    }
    const nextImageSignature = imageSignature(baselineRef.current, imageSources)
    if (nextImageSignature !== imageSignatureRef.current) {
      refreshEditorImages(editor, baselineRef.current, imageSources)
      imageSignatureRef.current = nextImageSignature
    }
  }, [props.document, props.nodeId, props.readOnly, imageSources, adoptDocument])

  useLayoutEffect(() => {
    if (props.readOnly) cancelResize()
    if (editorRef.current) decorateImages(editorRef.current, selectedImage?.id ?? null, props.readOnly || (conflict && !resizeRef.current))
  }, [cancelResize, conflict, props.readOnly, selectedImage])

  function markConflict() {
    conflictRef.current = true
    setConflict(true)
    setError('正文出现外部更新，人工草稿仍保留在编辑区。请选择要采用的版本。')
  }

  function commitBody() {
    if (props.readOnly || conflictRef.current || resizeRef.current || !editorRef.current) return
    const baseline = baselineRef.current
    const nextDocument = diagramEditorHtmlToDocument(editorRef.current.innerHTML, baseline)
    if (diagramDocumentSignature(nextDocument) === diagramDocumentSignature(baseline)) return
    if (props.onChange(nextDocument, false, baseline) === false) {
      markConflict()
      return
    }
    baselineRef.current = nextDocument
    mergeAdjacentImageRuns(editorRef.current)
    if (selectedImage && !Array.from(editorRef.current.querySelectorAll<HTMLElement>('figure[data-diagram-image]'))
      .some(figure => figure.dataset.diagramImage === selectedImage.id)) setSelectedImage(null)
  }

  function commitImageWidth(figure: HTMLElement, preset: DiagramImageWidthPreset, baseline: DiagramDocument, alreadyEditing = false) {
    const editor = editorRef.current
    if (props.readOnly || !editor) return
    setImageWidth(figure, preset)
    setSelectedImage({ id: figure.dataset.diagramImage!, preset })
    const nextDocument = diagramEditorHtmlToDocument(editor.innerHTML, baseline)
    if (!alreadyEditing) props.onEditStart()
    try {
      if (conflictRef.current) { markConflict(); return }
      if (diagramDocumentSignature(nextDocument) === diagramDocumentSignature(baseline)) return
      if (props.onChange(nextDocument, true, baseline) === false) { markConflict(); return }
      baselineRef.current = nextDocument
      imageSignatureRef.current = imageSignature(nextDocument, imageSources)
    } finally { props.onEditEnd() }
  }

  function applyImagePreset(preset: DiagramImageWidthPreset, focusEditor = true) {
    if (props.readOnly || conflictRef.current || pending || resizeRef.current || !selectedImage || !editorRef.current) return
    const figure = Array.from(editorRef.current.querySelectorAll<HTMLElement>('figure[data-diagram-image]'))
      .find(figure => figure.dataset.diagramImage === selectedImage.id)
    if (!figure) return
    if (focusEditor) editorRef.current.focus()
    commitImageWidth(figure, preset, baselineRef.current)
  }

  function beginImageResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (props.readOnly || conflictRef.current || pending || resizeRef.current || event.button !== 0 || !(event.target instanceof Element)) return
    const handle = event.target.closest<HTMLElement>('[data-diagram-image-resize]')
    const figure = handle?.closest<HTMLElement>('figure[data-diagram-image]')
    const run = figure?.closest<HTMLElement>('[data-diagram-image-run]')
    if (!handle || !figure || !run || !editorRef.current) return
    const rect = figure.getBoundingClientRect(), runRect = run.getBoundingClientRect()
    if (!runRect.width) return
    event.preventDefault(); event.stopPropagation()
    editorRef.current.focus()
    const preset = normalizeDiagramImageWidthPreset(figure.dataset.imageWidth) ?? 'full'
    const gap = Number.parseFloat(getComputedStyle(run).columnGap) || 12
    resizeRef.current = { id: figure.dataset.diagramImage!, nodeId: props.nodeId, pointerId: event.pointerId, figure, handle,
      startX: event.clientX, startY: event.clientY, startWidth: rect.width || diagramImagePresetWidth(preset, runRect.width, gap),
      aspectRatio: rect.height > 0 ? rect.width / rect.height : 1,
      containerWidth: runRect.width, gap, originalPreset: preset, preset, baseline: baselineRef.current }
    setSelectedImage({ id: figure.dataset.diagramImage!, preset })
    setResizePreview({ preset, snapped: true })
    props.onEditStart()
    handle.setPointerCapture?.(event.pointerId)
  }

  function moveImageResize(event: ReactPointerEvent<HTMLDivElement>) {
    const active = resizeRef.current
    if (!active || active.pointerId !== event.pointerId) return
    event.preventDefault(); event.stopPropagation()
    const horizontal = event.clientX - active.startX
    const vertical = (event.clientY - active.startY) * active.aspectRatio
    const delta = Math.abs(vertical) > Math.abs(horizontal) ? vertical : horizontal
    const preview = snapDiagramImageWidth(active.startWidth + delta, active.containerWidth, active.gap)
    active.preset = preview.preset
    setImageWidth(active.figure, preview.preset)
    if (!preview.snapped) active.figure.style.setProperty('--diagram-image-preview-width', `${preview.width}px`)
    setResizePreview(current => current?.preset === preview.preset && current.snapped === preview.snapped
      ? current : { preset: preview.preset, snapped: preview.snapped })
  }

  function finishImageResize(event: ReactPointerEvent<HTMLDivElement>) {
    const active = resizeRef.current
    if (!active || active.pointerId !== event.pointerId) return
    event.preventDefault(); event.stopPropagation()
    // Clear the gesture before releasing capture; lost capture is cancellation
    // only for a gesture that has not already committed.
    resizeRef.current = null
    if (active.handle.hasPointerCapture?.(active.pointerId)) active.handle.releasePointerCapture(active.pointerId)
    setResizePreview(null)
    if (active.nodeId !== props.nodeId || props.readOnly) { setImageWidth(active.figure, active.originalPreset); props.onEditEnd(); return }
    commitImageWidth(active.figure, active.preset, active.baseline, true)
  }

  function applyDraft() {
    if (props.readOnly || !editorRef.current) return
    const nextDocument = diagramEditorHtmlToDocument(editorRef.current.innerHTML, baselineRef.current)
    const expectedDocument = normalizeDiagramDocument(props.document)
    if (props.onChange(nextDocument, true, expectedDocument) === false) {
      markConflict()
      return
    }
    baselineRef.current = nextDocument
    imageSignatureRef.current = imageSignature(nextDocument, imageSources)
    conflictRef.current = false
    setConflict(false)
    setError('')
    editorRef.current.focus()
  }

  function requestClose() {
    if (resizeRef.current) { cancelResize(); return }
    if (conflictRef.current) {
      setError('草稿尚未应用，请先选择使用外部更新或应用我的草稿。')
      return
    }
    props.onClose()
  }

  async function importImages(files: File[]) {
    if (props.readOnly || pending || conflictRef.current) return
    const images = pickImportableImageFiles(files)
    if (!images.length) {
      setError('请选择图片文件')
      return
    }
    setPending(true)
    setError('')
    imageImportAcknowledgementRef.current = true
    const request = ++importRequestRef.current
    try { await props.onImportImages(images) }
    catch (reason) {
      if (request === importRequestRef.current) {
        imageImportAcknowledgementRef.current = false
        setError(reason instanceof Error ? reason.message : '图片导入失败，请重试')
      }
    }
    finally { if (request === importRequestRef.current) setPending(false) }
  }

  function format(command: string, value?: string) {
    editorRef.current?.focus()
    document.execCommand(command, false, value)
    commitBody()
  }

  return <dialog
    ref={rootRef} className="diagram-document" aria-label={`${props.title || '节点'}说明文档`} data-editor-root
    onCancel={(event) => { event.preventDefault(); requestClose() }}
    onClick={(event) => {
      if (event.target !== event.currentTarget) return
      const rect = event.currentTarget.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) requestClose()
    }}
    onKeyDown={(event) => {
      event.stopPropagation()
      if (event.key === 'Escape' && resizeRef.current) {
        event.preventDefault(); cancelResize(); return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && !props.readOnly) {
        event.preventDefault()
        if (!pending && !props.saving && !conflictRef.current && !resizeRef.current) props.onSave()
      }
    }}
    onPaste={(event) => {
      if (props.readOnly) return
      const files = pickImportableImageFiles(Array.from(event.clipboardData.files))
      if (files.length) { event.preventDefault(); event.stopPropagation(); void importImages(files) }
    }}
    onDragOver={(event) => {
      event.stopPropagation()
      if (event.dataTransfer.types.includes('Files')) event.preventDefault()
    }}
    onDrop={(event) => {
      event.stopPropagation()
      const files = Array.from(event.dataTransfer.files)
      if (files.length) { event.preventDefault(); void importImages(files) }
    }}
  >
    <header className="diagram-document__header">
      <span>节点说明</span>
      <button type="button" aria-label="关闭节点文档" title="关闭文档" onClick={requestClose}>×</button>
    </header>
    <input className="diagram-document__title" aria-label="文档标题" maxLength={80} value={props.title}
      readOnly={props.readOnly} onFocus={props.onEditStart} onBlur={props.onEditEnd}
      onChange={(event) => props.onTitleChange(event.target.value)} />
    {!props.readOnly ? <div className="diagram-document__toolbar" role="toolbar" aria-label="文档编辑工具">
      <button type="button" title="加粗" aria-label="加粗" onMouseDown={(event) => event.preventDefault()} onClick={() => format('bold')}><strong>B</strong></button>
      <button type="button" title="斜体" aria-label="斜体" onMouseDown={(event) => event.preventDefault()} onClick={() => format('italic')}><em>I</em></button>
      <span className="diagram-document__toolbar-divider" />
      <button type="button" title="小标题" onMouseDown={(event) => event.preventDefault()} onClick={() => format('formatBlock', 'h2')}>小标题</button>
      <button type="button" title="正文" onMouseDown={(event) => event.preventDefault()} onClick={() => format('formatBlock', 'p')}>正文</button>
      <button type="button" title="列表" onMouseDown={(event) => event.preventDefault()} onClick={() => format('insertUnorderedList')}>列表</button>
      <span className="diagram-document__toolbar-divider" />
      <button type="button" disabled={pending || conflict} onClick={() => inputRef.current?.click()}>插入图片</button>
      <input ref={inputRef} hidden type="file" accept={imageFileAccept} multiple onChange={(event) => {
        const files = Array.from(event.target.files ?? [])
        event.target.value = ''
        if (files.length) void importImages(files)
      }} />
    </div> : null}
    {selectedImage && !props.readOnly ? <div className="diagram-document__image-tools" role="toolbar" aria-label="图片排版">
      <span>图片宽度</span>
      {diagramImageWidthPresets.map(preset => <button key={preset} type="button"
        aria-label={`图片宽度：${imageWidthLabels[preset]}`}
        aria-pressed={(resizePreview?.preset ?? selectedImage.preset) === preset}
        disabled={pending || conflict || !!resizePreview}
        onMouseDown={event => event.preventDefault()} onClick={() => applyImagePreset(preset)}>{imageWidthLabels[preset]}</button>)}
      {resizePreview ? <span className="diagram-document__resize-hint" role="status">
        {`${resizePreview.snapped ? '已吸附至' : '松开吸附至'}${imageWidthLabels[resizePreview.preset]}`}
      </span> : null}
    </div> : null}
    {error ? <p className="diagram-document__error" role="alert">{error}</p> : null}
    {conflict ? <section className="diagram-document__conflict" role={error ? undefined : 'alert'}>
      <p>正文出现外部更新。编辑区保留你的草稿；应用草稿会替换外部正文。</p>
      <details>
        <summary>查看外部版本</summary>
        <div className="diagram-document__incoming" onClick={(event) => {
          const anchor = (event.target as Element).closest('a')
          if (!anchor) return
          event.preventDefault(); event.stopPropagation()
          const href = safeWebHref(anchor.getAttribute('href'))
          if (href) window.open(href, '_blank', 'noopener,noreferrer')
        }} dangerouslySetInnerHTML={{ __html: diagramDocumentToEditorHtml(props.document, imageSources) }} />
      </details>
      <div className="diagram-document__conflict-actions">
        <button type="button" disabled={props.readOnly} onClick={() => adoptDocument(normalizeDiagramDocument(props.document), true)}>使用外部更新</button>
        <button type="button" disabled={props.readOnly} onClick={applyDraft}>应用我的草稿</button>
      </div>
    </section> : null}
    {pending ? <p className="diagram-document__status" role="status">正在导入图片…</p> : null}
    <div className="diagram-document__body">
      <div ref={editorRef} className="diagram-document__text" data-editor-root
        role="textbox" aria-label="文档正文" aria-multiline="true"
        contentEditable={!props.readOnly} suppressContentEditableWarning
        data-placeholder="在这里写下详细说明…"
        onPointerDown={beginImageResize} onPointerMove={moveImageResize} onPointerUp={finishImageResize}
        onPointerCancel={event => { if (resizeRef.current?.pointerId === event.pointerId) cancelResize() }}
        onLostPointerCapture={event => { if (resizeRef.current?.pointerId === event.pointerId) cancelResize() }}
        onKeyDown={event => {
          if (!(event.target instanceof Element) || !event.target.closest('[data-diagram-image-resize]') || !selectedImage) return
          const index = diagramImageWidthPresets.indexOf(selectedImage.preset)
          const next = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? Math.min(3, index + 1)
            : event.key === 'ArrowRight' || event.key === 'ArrowUp' ? Math.max(0, index - 1)
              : event.key === 'Home' ? 0 : event.key === 'End' ? 3 : null
          if (next !== null) { event.preventDefault(); applyImagePreset(diagramImageWidthPresets[next], false) }
        }}
        onFocus={props.onEditStart} onBlur={(event) => {
          if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
          if (resizeRef.current) return
          if (editorRef.current) editorRef.current.innerHTML = linkifyWebUrls(editorRef.current.innerHTML)
          props.onEditEnd()
        }} onInput={commitBody}
        onClick={(event) => {
          if (!(event.target instanceof Element)) return
          const figure = event.target.closest<HTMLElement>('figure[data-diagram-image]')
          if (figure && !props.readOnly) {
            event.preventDefault()
            setSelectedImage({ id: figure.dataset.diagramImage!, preset: normalizeDiagramImageWidthPreset(figure.dataset.imageWidth) ?? 'full' })
          } else if (!resizeRef.current) setSelectedImage(null)
          const anchor = (event.target as Element).closest('a')
          if (!anchor) return
          event.preventDefault(); event.stopPropagation()
          const href = safeWebHref(anchor.getAttribute('href'))
          if (href) window.open(href, '_blank', 'noopener,noreferrer')
        }}
        onPaste={(event) => {
          if (props.readOnly || pickImportableImageFiles(Array.from(event.clipboardData.files)).length) return
          event.preventDefault()
          event.stopPropagation()
          const html = event.clipboardData.getData('text/html')
          if (html) document.execCommand('insertHTML', false, sanitizeDiagramText(html))
          else document.execCommand('insertText', false, event.clipboardData.getData('text/plain'))
          commitBody()
        }} />
    </div>
    <footer className="diagram-document__footer" title={props.saveDetail}>
      <span>{props.saveLabel}</span>
      {!props.readOnly ? <button type="button" disabled={pending || props.saving || conflict || !!resizePreview} onClick={props.onSave}>{props.saving ? '保存中…' : '保存项目'}</button> : null}
    </footer>
  </dialog>
}
