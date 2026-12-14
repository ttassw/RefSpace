import { useEffect, useMemo, useRef, useState } from 'react'
import type { Node } from 'reactflow'
import type { StoredNodeData } from '../lib/flowStorage'
import { describeCollaborationGroups } from '../lib/groupCollaborationPresentation'
import './group-collaboration.css'

type Action = () => void | Promise<void>
export type GroupCollaborationPanelProps = {
  nodes: Array<Node<StoredNodeData>>
  groupId: string | null
  selectedGroupId?: string | null
  readOnly?: boolean
  busy?: boolean
  error?: string
  onScopeChange: (groupId: string | null) => void | Promise<void>
  onProtectChange: (groupId: string, protectedValue: boolean) => void | Promise<void>
  onLocateGroup?: (groupId: string) => void | Promise<void>
  onClose: () => void
}


export function GroupCollaborationPanel(props: GroupCollaborationPanelProps) {
  const groups = useMemo(() => describeCollaborationGroups(props.nodes), [props.nodes])
  const currentGroup = groups.find(group => group.id === props.groupId)
  const selectedGroup = groups.find(group => group.id === props.selectedGroupId)
  const [pending, setPending] = useState(false)
  const [actionError, setActionError] = useState('')
  const mounted = useRef(true)
  const actionRunning = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const disabled = Boolean(props.readOnly || props.busy || pending)

  async function run(action: Action) {
    if (disabled || actionRunning.current) return
    actionRunning.current = true
    setPending(true)
    setActionError('')
    try { await action() }
    catch (error) {
      if (mounted.current) setActionError(error instanceof Error ? error.message : '设置失败，请重试。')
    } finally {
      actionRunning.current = false
      if (mounted.current) setPending(false)
    }
  }

  const selectedProtected = Boolean(selectedGroup?.protected || selectedGroup?.protectedByAncestor)
  return <aside className="group-collaboration nodrag nopan" aria-label="AI协作" aria-busy={pending || props.busy}
    onPointerDown={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}
    onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') props.onClose() }}>
    <header className="group-collaboration__header">
      <div><span>限定修改范围</span><h2>AI 协作</h2></div>
      <button type="button" className="group-collaboration__close" aria-label="关闭AI协作" onClick={props.onClose}>×</button>
    </header>
    <section className="group-collaboration__scope" aria-label="AI修改范围">
      <h3>本次允许修改</h3>
      <div className="group-collaboration__scope-actions">
        <button type="button" aria-pressed={!props.groupId} disabled={disabled} onClick={() => void run(() => props.onScopeChange(null))}>整张白板</button>
        <button type="button" disabled={disabled || !selectedGroup || selectedProtected}
          title={selectedProtected ? '此组受保护，请先由人工解除保护。' : undefined}
          onClick={() => selectedGroup && void run(() => props.onScopeChange(selectedGroup.id))}>使用选中组</button>
      </div>
      <p className="group-collaboration__current" role="status">{props.groupId
        ? currentGroup ? `仅“${currentGroup.title}”及其成员` : '授权组已不存在，请重新选择范围。'
        : '整张白板，受保护内容除外'}</p>
      {currentGroup && (currentGroup.protected || currentGroup.protectedByAncestor)
        ? <p className="group-collaboration__notice">当前组已受保护，AI 无法修改。</p> : null}
      <p className="group-collaboration__hint">限定组后，AI 只能整理组内内容。跨组移入、移出需由你切换到整张白板。</p>
    </section>
    {props.error || actionError ? <p className="group-collaboration__error" role="alert">{[props.error, actionError].filter(Boolean).join('；')}</p> : null}
    <section className="group-collaboration__groups" aria-label="分组与参考保护">
      <h3>分组与参考保护</h3>
      {groups.length ? <ul>{groups.map(group => {
        const protectedGroup = group.protected || group.protectedByAncestor
        return <li key={group.id} className={`group-collaboration__group${props.groupId === group.id ? ' group-collaboration__group--active' : ''}`}>
          <div className="group-collaboration__group-heading">
            {props.onLocateGroup ? <button type="button" className="group-collaboration__locate" aria-label={`定位分组：${group.title}`}
              disabled={disabled} onClick={() => void run(() => props.onLocateGroup!(group.id))}>{group.title}</button>
              : <h4>{group.title}</h4>}
            <span>{group.memberCount} 个成员</span>
          </div>
          {group.parentTitles.length ? <p className="group-collaboration__parents">{group.parentTitles.join(' / ')}</p> : null}
          <div className="group-collaboration__group-actions">
            <button type="button" disabled={disabled || protectedGroup} aria-label={`仅允许AI修改：${group.title}`}
              aria-pressed={props.groupId === group.id} onClick={() => void run(() => props.onScopeChange(group.id))}>仅此组</button>
            <label><input type="checkbox" checked={group.protected} disabled={disabled || (group.protectedByAncestor && !group.protected)}
              aria-label={`保护参考组：${group.title}`} onChange={event => { const value = event.currentTarget.checked; void run(() => props.onProtectChange(group.id, value)) }} />保护参考组</label>
          </div>
          {group.protectedByAncestor ? <p className="group-collaboration__notice">随父组保护</p> : null}
        </li>
      })}</ul> : <p className="group-collaboration__empty">还没有分组。可先将参考图或工作流整理成组。</p>}
    </section>
    <footer>保护会随项目保存，限制 AI 画布工具修改；你仍可手动编辑。修改范围在切换白板后重置。</footer>
  </aside>
}
