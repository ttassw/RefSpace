import { useEffect, useRef, useState } from 'react'
import type { CollaborationHistoryEntry } from '../lib/collaborationHistory'
import './collaboration-history.css'

type Action = () => void | Promise<void>
export type CollaborationBackupListEntry = { id: string; createdAt: string; label: string; projectTitle: string; boardCount: number }
export type CollaborationHistoryPanelProps = {
  entries: CollaborationHistoryEntry[]
  currentBoardId?: string
  loading?: boolean
  error?: string
  busy?: boolean
  selectedEntryId?: string | null
  onSelect: (entryId: string) => void
  onLocate: (nodeId: string, entry: CollaborationHistoryEntry) => void | Promise<void>
  onRestore: (entry: CollaborationHistoryEntry, phase: 'before' | 'after') => void | Promise<void>
  onCreateCheckpoint: Action
  onRefresh?: Action
  onClose: () => void
  backupStatus?: string
  backupBusy?: boolean
  backupEntries?: CollaborationBackupListEntry[]
  onChooseBackupDirectory?: Action
  onBackupNow?: Action
  onRefreshBackups?: Action
  onRestoreBackup?: (entryId: string) => void | Promise<void>
}

function displayTime(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
    : value || '时间未知'
}

const changeLabels = { added: '新增', removed: '删除', modified: '修改' }
function entryDescription(entry: CollaborationHistoryEntry) {
  if (entry.reason === 'checkpoint') return '恢复点'
  return entry.reason === 'ai-canvas-edit' || entry.actor === 'ai' ? 'AI 编辑' : '人工编辑'
}

export function CollaborationHistoryPanel(props: CollaborationHistoryPanelProps) {
  const [scope, setScope] = useState<'board' | 'project'>(props.currentBoardId ? 'board' : 'project')
  const [pending, setPending] = useState(false)
  const [actionError, setActionError] = useState('')
  const mountedRef = useRef(true)
  const actionPendingRef = useRef(false)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const busy = Boolean(props.busy || pending)
  const backupBusy = Boolean(props.backupBusy || busy)
  const entries = props.entries.filter(entry => scope === 'project' || !props.currentBoardId || entry.boardId === props.currentBoardId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const { selectedEntryId, onSelect } = props
  const selected = entries.find(entry => entry.id === selectedEntryId) ?? entries[0]
  const selectedId = selected?.id
  useEffect(() => {
    // Store the visible default with the owner before later rows can reorder it.
    if (selectedId && selectedEntryId !== selectedId) onSelect(selectedId)
  }, [selectedId, selectedEntryId, onSelect])
  const hasBackup = props.backupStatus !== undefined || props.backupEntries !== undefined || Boolean(props.onChooseBackupDirectory)

  async function runAction(action: Action, blocked = busy) {
    if (blocked || actionPendingRef.current) return
    actionPendingRef.current = true
    setPending(true); setActionError('')
    try { await action() }
    catch (error) {
      if (mountedRef.current) setActionError(error instanceof Error ? error.message : '操作失败，请重试。')
    } finally {
      actionPendingRef.current = false
      if (mountedRef.current) setPending(false)
    }
  }

  return <aside className="collaboration-history nodrag nopan" aria-label="协作历史" aria-busy={busy || props.loading || props.backupBusy}
    onPointerDown={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}
    onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') props.onClose() }}>
    <header className="collaboration-history__header">
      <div><span className="collaboration-history__eyebrow">人与 AI 的修改记录</span><h2>协作历史</h2></div>
      <button type="button" className="collaboration-history__close" aria-label="关闭协作历史" onClick={props.onClose}>×</button>
    </header>
    <div className="collaboration-history__toolbar">
      <div role="group" aria-label="历史范围" className="collaboration-history__scope">
        <button type="button" aria-pressed={scope === 'board'} disabled={!props.currentBoardId} onClick={() => setScope('board')}>当前白板</button>
        <button type="button" aria-pressed={scope === 'project'} onClick={() => setScope('project')}>整个项目</button>
      </div>
      <div className="collaboration-history__actions">
        {props.onRefresh ? <button type="button" disabled={busy || props.loading} aria-label="刷新协作记录"
          onClick={() => void runAction(props.onRefresh!)}>{props.error || actionError ? '重试' : '刷新记录'}</button> : null}
        <button type="button" className="collaboration-history__checkpoint" disabled={busy || props.loading}
          aria-label="创建手动恢复点" onClick={() => void runAction(props.onCreateCheckpoint)}>＋ 手动恢复点</button>
      </div>
    </div>
    {props.error || actionError ? <p className="collaboration-history__error" role="alert">{[props.error, actionError].filter(Boolean).join('；')}</p> : null}
    <div className="collaboration-history__content">
      <section className="collaboration-history__records" aria-label="修改记录">
        {props.loading ? <p className="collaboration-history__empty" role="status">正在读取历史…</p> : null}
        {!props.loading && entries.length === 0 ? <p className="collaboration-history__empty">{scope === 'board' ? '当前白板还没有协作记录。' : '项目还没有协作记录。'}<span>可创建手动恢复点，保存此刻的状态。</span></p> : null}
        {entries.length > 0 ? <ul className="collaboration-history__list">{entries.map(entry => <li key={entry.id}>
          <button type="button" className="collaboration-history__record" aria-pressed={selected?.id === entry.id} onClick={() => props.onSelect(entry.id)}>
            <span className="collaboration-history__record-meta"><span className={`collaboration-history__actor collaboration-history__actor--${entry.actor}`}>{entry.actor === 'ai' ? 'AI' : '人工'}</span><time dateTime={entry.createdAt}>{displayTime(entry.createdAt)}</time><span>{entry.boardTitle || '未命名白板'}</span></span>
            <span className="collaboration-history__summary">{entry.summary}</span>
          </button>
        </li>)}</ul> : null}
      </section>
      {selected ? <section className="collaboration-history__detail" aria-label="记录详情">
        <div className="collaboration-history__detail-heading"><h3>{selected.summary}</h3><p>{entryDescription(selected)}</p></div>
        {selected.changes.length === 0 ? <p className="collaboration-history__empty">此记录没有内容差异，可从下方恢复快照。</p> : <ul className="collaboration-history__changes">{selected.changes.map((change, index) => <li className="collaboration-history__change" key={`${change.target}:${change.nodeId ?? change.edgeId ?? index}`}>
          <div className="collaboration-history__change-heading"><span className="collaboration-history__change-kind">{changeLabels[change.kind]}</span><h4>{change.title}</h4>{change.nodeId ? <button type="button" disabled={busy} aria-label={`定位节点：${change.title}`} onClick={() => void runAction(() => props.onLocate(change.nodeId!, selected))}>定位</button> : null}</div>
          <div className="collaboration-history__comparison"><div><h5>修改前</h5><pre>{change.before || (change.kind === 'added' ? '此前不存在' : '（空内容）')}</pre></div><div><h5>修改后</h5><pre>{change.after || (change.kind === 'removed' ? '已删除' : '（空内容）')}</pre></div></div>
        </li>)}</ul>}
        <div className="collaboration-history__restore"><p>恢复为新白板，保留当前内容。</p><div>
          <button type="button" disabled={busy || props.loading} onClick={() => void runAction(() => props.onRestore(selected, 'before'))}>恢复修改前为新白板</button>
          <button type="button" disabled={busy || props.loading} onClick={() => void runAction(() => props.onRestore(selected, 'after'))}>恢复修改后为新白板</button>
        </div></div>
      </section> : null}
      {hasBackup ? <section className="collaboration-history__backups" aria-label="独立备份">
        <h3>独立备份</h3>
        <p className="collaboration-history__backup-status" role="status">{props.backupStatus || '尚未选择备份目录。'}</p>
        <div className="collaboration-history__backup-actions">
          {props.onChooseBackupDirectory ? <button type="button" disabled={backupBusy} onClick={() => void runAction(props.onChooseBackupDirectory!, backupBusy)}>选择备份目录</button> : null}
          {props.onBackupNow ? <button type="button" disabled={backupBusy} onClick={() => void runAction(props.onBackupNow!, backupBusy)}>立即备份</button> : null}
          {props.onRefreshBackups ? <button type="button" disabled={backupBusy} onClick={() => void runAction(props.onRefreshBackups!, backupBusy)}>刷新备份</button> : null}
        </div>
        {(props.backupEntries?.length ?? 0) === 0 ? <p className="collaboration-history__backup-empty">暂无可用备份。</p> : <ul className="collaboration-history__backup-list">{[...props.backupEntries!].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(entry => <li key={entry.id}>
          <div><strong>{entry.label || entry.projectTitle || '项目备份'}</strong><span><time dateTime={entry.createdAt}>{displayTime(entry.createdAt)}</time> · {entry.projectTitle} · {entry.boardCount} 块白板</span></div>
          {props.onRestoreBackup ? <button type="button" disabled={backupBusy} aria-label={`恢复备份副本：${entry.label || entry.projectTitle}`} onClick={() => void runAction(() => props.onRestoreBackup!(entry.id), backupBusy)}>恢复副本</button> : null}
        </li>)}</ul>}
      </section> : null}
    </div>
    <footer className="collaboration-history__footer" role="status">{busy || props.backupBusy ? '正在处理… ' : ''}本机记录用于回看；项目文件夹误删后的恢复，请先配置独立备份。</footer>
  </aside>
}
