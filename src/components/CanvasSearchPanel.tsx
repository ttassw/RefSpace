import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { StoredFlowProjectSnapshot } from '../lib/flowStorage'
import { buildCanvasSearchIndex, searchCanvasIndex, type CanvasSearchAsset, type CanvasSearchResult } from '../lib/canvasSearch'
import './canvas-search.css'

export type CanvasSearchPanelProps = {
  project: StoredFlowProjectSnapshot
  currentBoardId?: string
  assets?: CanvasSearchAsset[]
  onLocate: (result: CanvasSearchResult) => void | Promise<void>
  onClose: () => void
}
const fieldLabels = { title: '标题', body: '正文', link: '链接', resource: '资源名' }
const emptyAssets: CanvasSearchAsset[] = []
const resultKey = (result: CanvasSearchResult) => `${result.boardId}:${result.nodeId}`

export function CanvasSearchPanel({ project, currentBoardId, assets = emptyAssets, onLocate, onClose }: CanvasSearchPanelProps) {
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<'board' | 'project'>(currentBoardId ? 'board' : 'project')
  const [selection, setSelection] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mountedRef = useRef(false)
  const operationRef = useRef(false)
  const generationRef = useRef(0)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = useId()
  const deferredQuery = useDeferredValue(query)
  const index = useMemo(() => buildCanvasSearchIndex(project, assets), [project, assets])
  const matches = useMemo(() => searchCanvasIndex(index, deferredQuery, {
    boardId: scope === 'board' ? currentBoardId : undefined, limit: 101,
  }), [index, deferredQuery, scope, currentBoardId])
  const results = matches.slice(0, 100)
  const activeIndex = Math.max(0, results.findIndex(result => resultKey(result) === selection))
  const updating = deferredQuery !== query
  const active = results[activeIndex]

  useEffect(() => {
    mountedRef.current = true
    generationRef.current += 1
    setError(''); setBusy(false); operationRef.current = false
    return () => { mountedRef.current = false; generationRef.current += 1 }
  }, [project.id])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex, deferredQuery, scope])

  async function locate(result: CanvasSearchResult) {
    if (operationRef.current || updating) return
    const generation = generationRef.current
    operationRef.current = true
    setBusy(true); setError(''); setSelection(resultKey(result))
    try { await onLocate(result) }
    catch (value) {
      if (mountedRef.current && generation === generationRef.current) setError(value instanceof Error ? value.message : '无法定位这个节点，请重试。')
    } finally {
      if (mountedRef.current && generation === generationRef.current) { operationRef.current = false; setBusy(false) }
    }
  }

  return <aside className="canvas-search nodrag nopan" aria-label="画布搜索" aria-busy={busy || updating}
    onPointerDown={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}
    onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); onClose() } }}>
    <header className="canvas-search__header"><div><span>查找标题、正文、链接与资源</span><h2>画布搜索</h2></div>
      <button type="button" className="canvas-search__close" aria-label="关闭画布搜索" onClick={onClose}>×</button>
    </header>
    <div className="canvas-search__controls">
      <input type="search" role="combobox" autoFocus maxLength={500} value={query} aria-label="搜索画布内容"
        placeholder="输入关键词…" aria-autocomplete="list" aria-controls={listId} aria-expanded={results.length > 0}
        aria-activedescendant={active ? `${listId}-${activeIndex}` : undefined}
        onChange={event => { setQuery(event.target.value); setSelection(''); setError('') }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || !results.length || busy || updating) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            const next = (activeIndex + (event.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length
            setSelection(resultKey(results[next]))
          } else if (event.key === 'Enter' && active) { event.preventDefault(); void locate(active) }
        }} />
      <div className="canvas-search__scope" role="group" aria-label="搜索范围">
        <button type="button" disabled={!currentBoardId || busy} aria-pressed={scope === 'board'} onClick={() => { setScope('board'); setSelection(''); setError('') }}>当前白板</button>
        <button type="button" disabled={busy} aria-pressed={scope === 'project'} onClick={() => { setScope('project'); setSelection(''); setError('') }}>整个项目</button>
      </div>
    </div>
    {error ? <p className="canvas-search__error" role="alert">{error}</p> : null}
    <div className="canvas-search__content">
      {!query.trim() ? <p className="canvas-search__empty">输入关键词查找节点。<span>折叠组、画面之外的节点也能找到。</span></p>
        : results.length === 0 ? <p className="canvas-search__empty" role="status">{updating ? '正在查找…' : '没有找到匹配的节点。'}<span>{scope === 'board' ? '可切换到整个项目，或试试更短的关键词。' : '试试更短的关键词。'}</span></p>
          : <><p className="canvas-search__count" role="status">{updating ? '正在查找…' : `找到 ${results.length}${matches.length > 100 ? '+' : ''} 项${matches.length > 100 ? '，显示前 100 项' : ''}`}</p>
            <ul ref={listRef} id={listId} className="canvas-search__list" role="listbox" aria-label="搜索结果">{results.map((result, position) => <li key={resultKey(result)} role="presentation">
              <button type="button" role="option" id={`${listId}-${position}`} aria-selected={position === activeIndex} disabled={busy || updating}
                aria-label={`定位节点：${result.title}（${result.boardTitle}）`} onClick={() => void locate(result)}>
                <span className="canvas-search__result-heading"><strong>{result.title}</strong><small>{result.typeLabel}</small></span>
                <span className="canvas-search__location">{result.boardTitle}{result.groupPath ? ` / ${result.groupPath}` : ''}</span>
                <span className="canvas-search__snippet">{result.snippet}</span>
                <span className="canvas-search__fields">{result.matchedFields.map(field => fieldLabels[field]).join(' · ')}</span>
              </button>
            </li>)}</ul></>}
    </div>
    <footer className="canvas-search__footer">{busy ? '正在定位…' : '↑ ↓ 选择 · Enter 定位 · Esc 关闭'}</footer>
  </aside>
}
