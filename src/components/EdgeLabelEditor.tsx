import { useId, useLayoutEffect, useRef } from 'react'
import './edge-label-editor.css'

type EdgeLabelEditorProps = {
  edgeId: string
  initialValue: string
  error?: string
  onConfirm: (value: string) => void
  onCancel: () => void
}

export function EdgeLabelEditor({ edgeId, initialValue, error, onConfirm, onCancel }: EdgeLabelEditorProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const composingRef = useRef(false)
  const inputId = useId()
  const errorId = useId()

  useLayoutEffect(() => {
    composingRef.current = false
    inputRef.current?.focus({ preventScroll: true })
    inputRef.current?.select()
  }, [edgeId])

  const confirm = () => onConfirm(inputRef.current?.value ?? '')

  return <div className="edge-label-editor nodrag nopan nowheel" role="group" aria-label="编辑连线说明"
    onPointerDown={event => event.stopPropagation()}
    onMouseDown={event => event.stopPropagation()}
    onClick={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()}
    onKeyDown={event => {
      event.stopPropagation()
      if (composingRef.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
      if (event.key === 'Enter' && event.target === inputRef.current) { event.preventDefault(); confirm() }
      else if (event.key === 'Escape') { event.preventDefault(); onCancel() }
    }}
    onKeyUp={event => event.stopPropagation()}>
    <label className="edge-label-editor__label" htmlFor={inputId}>连线说明</label>
    <input key={edgeId} id={inputId} ref={inputRef} className="edge-label-editor__input" type="text"
      aria-label="连线说明" aria-invalid={!!error} aria-describedby={error ? errorId : undefined}
      defaultValue={initialValue} maxLength={500} placeholder="例如：审核通过后"
      onCompositionStart={() => { composingRef.current = true }}
      onCompositionEnd={() => { composingRef.current = false }} />
    {error ? <p id={errorId} className="edge-label-editor__error" role="alert">{error}</p> : null}
    <div className="edge-label-editor__footer">
      <span className="edge-label-editor__hint">Enter 确认 · Esc 取消</span>
      <button className="edge-label-editor__button" type="button" onClick={onCancel}>取消</button>
      <button className="edge-label-editor__button edge-label-editor__button--confirm" type="button" onClick={confirm}>确认</button>
    </div>
  </div>
}
