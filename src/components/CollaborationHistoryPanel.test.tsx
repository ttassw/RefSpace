import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CollaborationHistoryPanel, type CollaborationHistoryPanelProps } from './CollaborationHistoryPanel'
import type { CollaborationHistoryEntry } from '../lib/collaborationHistory'
import { getDefaultFlowDocument } from '../lib/flowStorage'

let root: Root
let host: HTMLDivElement
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host) })
afterEach(async () => { await act(async () => root.unmount()); host.remove() })

function entry(id: string, overrides: Partial<CollaborationHistoryEntry> = {}): CollaborationHistoryEntry {
  return { id, projectId: 'project', boardId: 'board', boardTitle: '功能开发白板', actor: 'ai', createdAt: '2026-11-04T12:30:00.000Z',
    summary: `更新角色说明 ${id}`, reason: '根据新的角色设定调整说明', before: getDefaultFlowDocument('board'), after: getDefaultFlowDocument('board'),
    changes: [{ target: 'node', nodeId: `node-${id}`, title: '角色说明', kind: 'modified', before: '修改前的说明', after: '修改后的说明' }], ...overrides }
}

function props(overrides: Partial<CollaborationHistoryPanelProps> = {}): CollaborationHistoryPanelProps {
  return { entries: [entry('first')], currentBoardId: 'board', onSelect: vi.fn(), onLocate: vi.fn(), onRestore: vi.fn(), onCreateCheckpoint: vi.fn(), onClose: vi.fn(), ...overrides }
}

async function render(value: CollaborationHistoryPanelProps) { await act(async () => root.render(<CollaborationHistoryPanel {...value} />)) }
function button(label: string) {
  const result = [...host.querySelectorAll<HTMLButtonElement>('button')].find(item => item.getAttribute('aria-label') === label || item.textContent?.trim() === label)
  expect(result, `Missing button: ${label}`).toBeTruthy()
  return result!
}
async function click(label: string) { await act(async () => button(label).click()) }

function ControlledPanel({ value }: { value: CollaborationHistoryPanelProps }) {
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null)
  return <CollaborationHistoryPanel {...value} selectedEntryId={selectedEntryId} onSelect={id => { value.onSelect(id); setSelectedEntryId(id) }} />
}

it('pins the initial default record so incoming rows cannot change the viewed diff or either restore target', async () => {
  const first = entry('first')
  const incoming = entry('incoming', { createdAt: '2026-11-04T15:30:00.000Z', summary: '后来新增的修改' })
  const value = props({ entries: [first] })
  await act(async () => root.render(<ControlledPanel value={value} />))
  expect(value.onSelect).toHaveBeenCalledTimes(1)
  expect(value.onSelect).toHaveBeenCalledWith(first.id)
  await act(async () => root.render(<ControlledPanel value={{ ...value, entries: [incoming, first] }} />))
  expect(host.querySelectorAll('.collaboration-history__record')).toHaveLength(2)
  expect(host.querySelector('.collaboration-history__detail h3')?.textContent).toBe(first.summary)
  expect(value.onSelect).toHaveBeenCalledTimes(1)
  await click('恢复修改前为新白板'); await click('恢复修改后为新白板')
  expect(value.onRestore).toHaveBeenNthCalledWith(1, first, 'before')
  expect(value.onRestore).toHaveBeenNthCalledWith(2, first, 'after')
})

it('pins the visible default after filtering away the selected record and keeps it when newer rows arrive', async () => {
  const first = entry('first')
  const other = entry('other', { boardId: 'other-board', createdAt: '2026-11-04T13:30:00.000Z', summary: '另一白板修改' })
  const value = props({ entries: [other, first] })
  await act(async () => root.render(<ControlledPanel value={value} />))
  await click('整个项目')
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>('.collaboration-history__record')].find(item => item.textContent?.includes(other.summary))!.click())
  expect(host.querySelector('.collaboration-history__detail h3')?.textContent).toBe(other.summary)
  await click('当前白板')
  expect(value.onSelect).toHaveBeenLastCalledWith(first.id)
  const newer = entry('newer', { createdAt: '2026-11-04T16:30:00.000Z', summary: '当前白板新修改' })
  await act(async () => root.render(<ControlledPanel value={{ ...value, entries: [newer, other, first] }} />))
  expect(host.querySelector('.collaboration-history__detail h3')?.textContent).toBe(first.summary)
  await click('恢复修改后为新白板')
  expect(value.onRestore).toHaveBeenCalledWith(first, 'after')
})

it('shows human and AI records, filters the current board, and changes the selected details through the callback', async () => {
  const first = entry('first')
  const other = entry('other', { boardId: 'other-board', boardTitle: '美术参考', actor: 'human', createdAt: '2026-11-04T13:30:00.000Z', summary: '人工调整场景分组' })
  const value = props({ entries: [first, other] })
  await render(value)
  expect(host.querySelectorAll('.collaboration-history__record')).toHaveLength(1)
  expect(host.textContent).toContain('AI')
  expect(host.textContent).not.toContain('人工调整场景分组')
  await click('整个项目')
  const records = host.querySelectorAll<HTMLButtonElement>('.collaboration-history__record')
  expect(records).toHaveLength(2)
  expect(records[0].textContent).toContain('人工调整场景分组')
  expect(records[0].querySelector('time')?.dateTime).toBe(other.createdAt)
  await act(async () => records[0].click())
  expect(value.onSelect).toHaveBeenCalledWith('other')
  await render({ ...value, selectedEntryId: 'other' })
  expect(host.querySelector('.collaboration-history__detail h3')?.textContent).toBe(other.summary)
  expect(host.querySelector('.collaboration-history__detail')?.textContent).toContain('人工编辑')
  await click('当前白板')
  expect(host.querySelectorAll('.collaboration-history__record')).toHaveLength(1)
  expect(host.querySelector('.collaboration-history__detail h3')?.textContent).toBe(first.summary)
})

it.each([
  ['checkpoint', 'human', '恢复点'],
  ['ai-canvas-edit', 'ai', 'AI 编辑'],
  ['document-change', 'human', '人工编辑'],
  ['internal-action-name', 'ai', 'AI 编辑'],
] as const)('describes %s in user language without exposing implementation details', async (reason, actor, expected) => {
  await render(props({ entries: [entry('reason', { reason, actor })] }))
  expect(host.querySelector('.collaboration-history__detail-heading p')?.textContent).toBe(expected)
  expect(host.textContent).not.toContain(reason)
  expect(host.querySelector('footer')?.textContent).toContain('本机记录用于回看；项目文件夹误删后的恢复，请先配置独立备份。')
})

it('renders changes as plain text and passes the exact record/phase for restoration as a new board', async () => {
  const selected = entry('plain', { changes: [{ target: 'node', nodeId: 'target-node', title: '对照', kind: 'modified',
    before: '<img src=x onerror=alert(1)>\n旧内容', after: '<script>malicious()</script>\n新内容' }] })
  const original = JSON.stringify(selected)
  const value = props({ entries: [selected] })
  await render(value)
  const texts = host.querySelectorAll('pre')
  expect(texts[0].textContent).toBe(selected.changes[0].before)
  expect(texts[1].textContent).toBe(selected.changes[0].after)
  expect(host.querySelector('img,script')).toBeNull()
  await click('定位节点：对照')
  expect(value.onLocate).toHaveBeenCalledWith('target-node', selected)
  await click('恢复修改前为新白板')
  await click('恢复修改后为新白板')
  expect(value.onRestore).toHaveBeenNthCalledWith(1, selected, 'before')
  expect(value.onRestore).toHaveBeenNthCalledWith(2, selected, 'after')
  expect(host.textContent).toContain('恢复为新白板，保留当前内容。')
  expect(JSON.stringify(selected)).toBe(original)
})

it('has an honest empty/loading state and can create a checkpoint without a content difference', async () => {
  const value = props({ entries: [], loading: true })
  await render(value)
  expect(host.textContent).toContain('正在读取历史')
  expect(button('创建手动恢复点').disabled).toBe(true)
  await render({ ...value, loading: false })
  expect(host.textContent).toContain('当前白板还没有协作记录')
  expect(host.querySelectorAll('.collaboration-history__record')).toHaveLength(0)
  expect(host.querySelector('.collaboration-history__restore')).toBeNull()
  await click('创建手动恢复点')
  expect(value.onCreateCheckpoint).toHaveBeenCalledTimes(1)
  await render({ ...value, entries: [entry('checkpoint', { changes: [], summary: '手动恢复点' })], loading: false })
  expect(host.textContent).toContain('此记录没有内容差异')
  expect(button('恢复修改前为新白板').disabled).toBe(false)
})

it('prevents duplicate pending actions, reports rejected work, and leaves close available', async () => {
  let reject!: (reason: Error) => void
  const onRestore = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail }))
  const value = props({ onRestore, error: '历史读取失败，可重新打开重试。' })
  await render(value)
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('历史读取失败')
  const restore = button('恢复修改前为新白板')
  await act(async () => { restore.click(); restore.click() })
  expect(onRestore).toHaveBeenCalledTimes(1)
  expect(restore.disabled).toBe(true)
  expect(button('创建手动恢复点').disabled).toBe(true)
  expect(button('关闭协作历史').disabled).toBe(false)
  await act(async () => reject(new Error('恢复失败：白板已切换')))
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('恢复失败：白板已切换')
  expect(restore.disabled).toBe(false)
  await click('关闭协作历史')
  expect(value.onClose).toHaveBeenCalledTimes(1)
})

it('retries record loading directly from the panel and displays a rejected refresh before allowing another attempt', async () => {
  const onRefresh = vi.fn().mockRejectedValueOnce(new Error('记录重试失败：目录暂不可用')).mockResolvedValue(undefined)
  const value = props({ entries: [], error: '历史读取失败', onRefresh })
  await render(value)
  expect(button('刷新协作记录').textContent).toBe('重试')
  await click('刷新协作记录')
  expect(onRefresh).toHaveBeenCalledTimes(1)
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('记录重试失败：目录暂不可用')
  expect(button('刷新协作记录').disabled).toBe(false)
  await render({ ...value, error: '' })
  await click('刷新协作记录')
  expect(onRefresh).toHaveBeenCalledTimes(2)
  expect(host.querySelector('[role="alert"]')).toBeNull()
  expect(button('刷新协作记录').textContent).toBe('刷新记录')
  await render({ ...value, error: '', loading: true })
  expect(button('刷新协作记录').disabled).toBe(true)
})

it('shows independent backup status and forwards backup actions by stable ID', async () => {
  const value = props({ backupStatus: '备份目录：工作备份', backupEntries: [{ id: 'backup-stable', createdAt: '2026-11-04T10:20:00.000Z',
    label: '制作前', projectTitle: '角色项目', boardCount: 4 }], onChooseBackupDirectory: vi.fn(), onBackupNow: vi.fn(), onRefreshBackups: vi.fn(), onRestoreBackup: vi.fn() })
  await render(value)
  expect(host.querySelector('[aria-label="独立备份"]')?.textContent).toContain('工作备份')
  expect(host.textContent).toContain('4 块白板')
  await click('选择备份目录'); await click('立即备份'); await click('刷新备份'); await click('恢复备份副本：制作前')
  expect(value.onChooseBackupDirectory).toHaveBeenCalledTimes(1)
  expect(value.onBackupNow).toHaveBeenCalledTimes(1)
  expect(value.onRefreshBackups).toHaveBeenCalledTimes(1)
  expect(value.onRestoreBackup).toHaveBeenCalledWith('backup-stable')
  await render({ ...value, backupBusy: true })
  expect(button('立即备份').disabled).toBe(true)
  expect(button('恢复备份副本：制作前').disabled).toBe(true)
})

it('keeps an existing editor focused when opened and contains panel keys without trapping the canvas', async () => {
  const editor = document.createElement('textarea'); document.body.append(editor); editor.focus()
  const value = props()
  await render(value)
  expect(document.activeElement).toBe(editor)
  const outsideKey = vi.fn()
  document.addEventListener('keydown', outsideKey)
  try {
    await act(async () => button('创建手动恢复点').dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })))
    expect(outsideKey).not.toHaveBeenCalled()
    await act(async () => button('关闭协作历史').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(value.onClose).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(editor)
  } finally { document.removeEventListener('keydown', outsideKey); editor.remove() }
})
