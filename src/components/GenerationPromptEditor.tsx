import { readPromptEditor } from '../lib/generationPromptDom'
import { useEffect, useRef, useState } from 'react'
import type { GenerationImage, PromptPart } from '../lib/jimengGeneration'

type Props = { parts: PromptPart[]; images: GenerationImage[]; disabled: boolean; onChange: (parts: PromptPart[]) => void; onLocate?: (nodeId: string) => void }
const imageDragType = 'application/x-refspace-generation-image'
const mentionDragType = 'application/x-refspace-generation-mention'

export function GenerationPromptEditor({ parts, images, disabled, onChange, onLocate }: Props) {
  const editor = useRef<HTMLDivElement>(null)
  const savedRange = useRef<Range | null>(null)
  const refs = useRef(new Map<string, Extract<PromptPart, { type: 'image' }>>())
  const lastEmitted = useRef('')
  const [picker, setPicker] = useState<{ replaceId?: string } | null>(null)
  const [preview, setPreview] = useState<GenerationImage | null>(null)

  function chip(part: Extract<PromptPart, { type: 'image' }>) {
    const image = images.find((i) => i.nodeId === part.nodeId && i.assetId === part.assetId)
    const span = document.createElement('span')
    span.dataset.generationMention = part.id
    span.contentEditable = 'false'
    span.draggable = true
    span.className = `generation-prompt__chip${image ? '' : ' generation-prompt__chip--missing'}`
    if (image?.preview) { const img = document.createElement('img'); img.src = image.preview; img.alt = ''; img.draggable = false; span.append(img) }
    const label = document.createElement('span'); label.textContent = image?.title || '引用缺失'; span.append(label)
    span.title = '点击替换图片，拖动调整位置，退格删除'
    return span
  }
  useEffect(() => {
    const root = editor.current
    if (!root) return
    const serialized = JSON.stringify(parts)
    refs.current = new Map(parts.filter((p): p is Extract<PromptPart, { type: 'image' }> => p.type === 'image').map((p) => [p.id, p]))
    if (root === document.activeElement && serialized === lastEmitted.current) {
      root.querySelectorAll<HTMLElement>('[data-generation-mention]').forEach((el) => {
        const ref = refs.current.get(el.dataset.generationMention ?? '')
        if (ref) { const next = chip(ref); el.className = next.className; el.replaceChildren(...Array.from(next.childNodes)) }
      })
      return
    }
    root.replaceChildren(...parts.map((p) => p.type === 'text' ? document.createTextNode(p.text) : chip(p)))
    savedRange.current = null
    // The editor is an uncontrolled DOM surface; only external changes replace it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parts, images])

  function rememberCaret() {
    const selection = window.getSelection()
    if (selection?.rangeCount && editor.current?.contains(selection.anchorNode)) savedRange.current = selection.getRangeAt(0).cloneRange()
  }
  function emit() {
    if (!editor.current) return
    const next = readPromptEditor(editor.current, refs.current)
    lastEmitted.current = JSON.stringify(next); onChange(next); rememberCaret()
  }
  function insertImage(image: GenerationImage, replaceId = picker?.replaceId) {
    const root = editor.current
    if (!root || disabled) return
    const part: Extract<PromptPart, { type: 'image' }> = { type: 'image', id: crypto.randomUUID(), nodeId: image.nodeId, assetId: image.assetId }
    const replacement = replaceId ? root.querySelector<HTMLElement>(`[data-generation-mention="${CSS.escape(replaceId)}"]`) : null
    if (replacement) {
      part.id = replaceId!; refs.current.set(part.id, part); replacement.replaceWith(chip(part))
    } else {
      refs.current.set(part.id, part)
      const range = savedRange.current && root.contains(savedRange.current.commonAncestorContainer) ? savedRange.current : document.createRange()
      if (!savedRange.current || !root.contains(range.commonAncestorContainer)) { range.selectNodeContents(root); range.collapse(false) }
      range.deleteContents(); const el = chip(part); range.insertNode(el); range.setStartAfter(el); range.collapse(true)
      const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range); savedRange.current = range.cloneRange()
    }
    setPicker(null); root.focus(); emit()
  }
  function pointRange(x: number, y: number) {
    const doc = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null; caretPositionFromPoint?: (x: number, y: number) => { offsetNode: globalThis.Node; offset: number } | null }
    let range = doc.caretRangeFromPoint?.(x, y) ?? null
    if (!range) { const pos = doc.caretPositionFromPoint?.(x, y); if (pos) { range = document.createRange(); range.setStart(pos.offsetNode, pos.offset); range.collapse(true) } }
    return range && editor.current?.contains(range.commonAncestorContainer) ? range : null
  }
  return <div className="generation-prompt">
    <div className="generation-materials">
      {images.map((image) => <div className="generation-material" key={`${image.nodeId}:${image.assetId}`}>
        <button type="button" draggable={!disabled} disabled={disabled} title={`定位${image.title}；拖入正文可插入引用`} onMouseDown={rememberCaret} onClick={() => onLocate?.(image.nodeId)}
          onDragStart={(e) => { e.dataTransfer.setData(imageDragType, image.nodeId); e.dataTransfer.effectAllowed = 'copy' }}
          onMouseEnter={() => setPreview(image)} onMouseLeave={() => setPreview(null)} onFocus={() => setPreview(image)} onBlur={() => setPreview(null)}>
          {image.preview ? <img src={image.preview} alt={image.title} /> : <span>素材加载中</span>}
        </button><span>{image.title}</span>
      </div>)}
      <button className="generation-materials__mention" type="button" disabled={disabled || !images.length} onMouseDown={(e) => e.preventDefault()} onClick={() => { rememberCaret(); setPicker({}) }}>@ 添加引用</button>
      {!images.length ? <span className="generation-materials__empty">将图片节点连接到视频节点</span> : null}
    </div>
    {preview?.full ? <div className="generation-material-preview"><img src={preview.full} alt={preview.title} /><span>{preview.title}</span></div> : null}
    <div className="generation-prompt__editor" role="textbox" aria-label="视频提示词" aria-multiline="true" data-placeholder="连接文本模板，或输入提示词；输入 @ 引用图片"
      ref={editor} contentEditable={!disabled} suppressContentEditableWarning onInput={emit} onKeyUp={rememberCaret} onMouseUp={rememberCaret} onBlur={rememberCaret}
      onKeyDown={(e) => { if (e.key === '@' && !disabled) { e.preventDefault(); rememberCaret(); setPicker({}) } if (e.key === 'Escape') setPicker(null) }}
      onClick={(e) => { const target = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>('[data-generation-mention]') : null; if (target && !disabled) { rememberCaret(); setPicker({ replaceId: target.dataset.generationMention }) } }}
      onMouseOver={(e) => { const target = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>('[data-generation-mention]') : null; const ref = target && refs.current.get(target.dataset.generationMention ?? ''); if (ref) setPreview(images.find((i) => i.nodeId === ref.nodeId && i.assetId === ref.assetId) ?? null) }} onMouseLeave={() => setPreview(null)}
      onPaste={(e) => { e.preventDefault(); const selection = window.getSelection(); const range = selection?.rangeCount ? selection.getRangeAt(0) : null; if (!range || !editor.current?.contains(range.commonAncestorContainer)) return; range.deleteContents(); const text = document.createTextNode(e.clipboardData.getData('text/plain')); range.insertNode(text); range.setStartAfter(text); range.collapse(true); emit() }}
      onDragStart={(e) => { const target = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>('[data-generation-mention]') : null; if (target) { e.dataTransfer.setData(mentionDragType, target.dataset.generationMention!); e.dataTransfer.effectAllowed = 'move' } }}
      onDragOver={(e) => { if ([imageDragType, mentionDragType].some((t) => e.dataTransfer.types.includes(t))) e.preventDefault() }}
      onDrop={(e) => {
        if (disabled) return
        e.preventDefault(); e.stopPropagation()
        const range = pointRange(e.clientX, e.clientY); savedRange.current = range
        const movingId = e.dataTransfer.getData(mentionDragType)
        if (movingId) {
          const el = editor.current?.querySelector<HTMLElement>(`[data-generation-mention="${CSS.escape(movingId)}"]`)
          if (!el || !range || el.contains(range.commonAncestorContainer)) return
          range.insertNode(el); range.setStartAfter(el); range.collapse(true); savedRange.current = range; emit(); return
        }
        const image = images.find((i) => i.nodeId === e.dataTransfer.getData(imageDragType)); if (image) { setPicker(null); insertImage(image, '') }
      }} />
    {picker ? <div className="generation-prompt__picker" role="dialog" aria-label="选择图片引用">
      <div><strong>{picker.replaceId ? '替换图片引用' : '插入图片引用'}</strong><button type="button" onClick={() => setPicker(null)}>关闭</button></div>
      {images.map((image) => <button type="button" key={image.nodeId} onMouseDown={(e) => e.preventDefault()} onClick={() => insertImage(image)}>{image.preview ? <img src={image.preview} alt="" /> : null}{image.title}</button>)}
      {!images.length ? <p>先将图片节点连接进来。</p> : null}
    </div> : null}
  </div>
}
