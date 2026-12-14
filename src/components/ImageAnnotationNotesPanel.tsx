import { useEffect, useRef } from 'react'
import { maxImageAnnotationNoteLength, type ImageAnnotationNote } from '../lib/imageAnnotations'

export function ImageAnnotationNotesPanel({
  notes, selectedId, focusRequest, editing, onSelect, onChange, onRemove,
}: {
  notes: readonly ImageAnnotationNote[]
  selectedId: string | null
  focusRequest: { id: string } | null
  editing: boolean
  onSelect: (id: string) => void
  onChange: (id: string, text: string) => void
  onRemove: (id: string) => void
}) {
  const rowsRef = useRef(new Map<string, HTMLLIElement>())

  useEffect(() => {
    if (selectedId) rowsRef.current.get(selectedId)?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedId])

  useEffect(() => {
    if (editing && focusRequest) {
      rowsRef.current.get(focusRequest.id)?.querySelector('textarea')?.focus({ preventScroll: true })
    }
  }, [editing, focusRequest])

  return (
    <aside className="image-viewer-overlay__note-panel" aria-label="修改说明">
      <h4>修改说明</h4>
      {notes.length === 0 ? <p className="image-viewer-overlay__note-empty">在图上点击或拖框，添加一条说明。</p> : (
        <ol className="image-viewer-overlay__note-list">
          {notes.map((note, index) => {
            const number = index + 1
            const selected = note.id === selectedId
            return (
              <li key={note.id} className="image-viewer-overlay__note" data-selected={selected}
                ref={row => { if (row) rowsRef.current.set(note.id, row); else rowsRef.current.delete(note.id) }}>
                {editing ? <>
                  <button type="button" className="image-viewer-overlay__note-number" aria-label={`定位第 ${number} 条批注`}
                    aria-pressed={selected} onClick={() => onSelect(note.id)}>{number}</button>
                  <textarea aria-label={`第 ${number} 条说明`} placeholder="描述这里要怎么改"
                    value={note.text} rows={2} maxLength={maxImageAnnotationNoteLength}
                    onFocus={() => onSelect(note.id)} onChange={event => onChange(note.id, event.currentTarget.value)} />
                  <button type="button" className="image-viewer-overlay__note-remove" aria-label={`删除第 ${number} 条批注`}
                    onClick={() => onRemove(note.id)}>删除</button>
                </> : (
                  <button type="button" className="image-viewer-overlay__note-link" aria-pressed={selected}
                    onClick={() => onSelect(note.id)}>
                    <span className="image-viewer-overlay__note-number">{number}</span>
                    <span className="image-viewer-overlay__note-content">{note.text}</span>
                  </button>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </aside>
  )
}
