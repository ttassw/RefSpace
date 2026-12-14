import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Node } from 'reactflow'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { StoredNodeData } from '../lib/flowStorage'
import { describeCollaborationGroups } from '../lib/groupCollaborationPresentation'
import { GroupCollaborationPanel, type GroupCollaborationPanelProps } from './GroupCollaborationPanel'

let root: Root
let host: HTMLDivElement
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host) })
afterEach(async () => { await act(async () => root.unmount()); host.remove() })

function group(id: string, title: string, parentNode?: string, protectedValue = false): Node<StoredNodeData> {
  return { id, type: 'groupFrame', position: { x: 0, y: 0 }, parentNode, data: { title, aiProtected: protectedValue } } as Node<StoredNodeData>
}
function text(id: string, parentNode?: string): Node<StoredNodeData> {
  return { id, type: 'editableText', position: { x: 0, y: 0 }, parentNode, data: { title: id, contentHtml: '正文' } }
}
function props(overrides: Partial<GroupCollaborationPanelProps> = {}): GroupCollaborationPanelProps {
  return { nodes: [group('work', '角色工作流'), group('refs', '角色参考', undefined, true), text('child', 'work')],
    groupId: null, onScopeChange: vi.fn(), onProtectChange: vi.fn(), onClose: vi.fn(), ...overrides }
}
async function render(value: GroupCollaborationPanelProps) { await act(async () => root.render(<GroupCollaborationPanel {...value} />)) }
function button(label: string) {
  const element = [...host.querySelectorAll<HTMLButtonElement>('button')].find(item => item.getAttribute('aria-label') === label || item.textContent?.trim() === label)
  expect(element, `Missing button: ${label}`).toBeTruthy()
  return element!
}
function checkbox(label: string) {
  const element = [...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find(item => item.getAttribute('aria-label') === label)
  expect(element, `Missing checkbox: ${label}`).toBeTruthy()
  return element!
}
async function click(label: string) { await act(async () => button(label).click()) }

it('counts nested members and shows inherited protection without depending on mounted canvas nodes', () => {
  const nodes = [group('refs', '场景参考', undefined, true), group('nested', '建筑', 'refs'), text('image', 'nested'), text('other')]
  expect(describeCollaborationGroups(nodes)).toEqual([
    { id: 'refs', title: '场景参考', memberCount: 2, protected: true, protectedByAncestor: false, parentTitles: [] },
    { id: 'nested', title: '建筑', memberCount: 1, protected: false, protectedByAncestor: true, parentTitles: ['场景参考'] },
  ])
  expect(nodes[1].parentNode).toBe('refs')
})

it('handles malformed group cycles and missing ancestors without hanging or counting a group as its own member', () => {
  const entries = describeCollaborationGroups([group('a', '', 'b'), group('b', '第二组', 'a'), group('c', '孤立组', 'missing')])
  expect(entries).toHaveLength(3)
  expect(entries[0]).toMatchObject({ title: '未命名分组', memberCount: 1, parentTitles: ['第二组'] })
  expect(entries[2]).toMatchObject({ memberCount: 0, parentTitles: [] })
})

it('changes scope only through explicit human actions and keeps selection changes from widening or replacing it', async () => {
  const value = props({ groupId: 'work', selectedGroupId: 'refs' })
  await render(value)
  expect(value.onScopeChange).not.toHaveBeenCalled()
  expect(host.querySelector('[role="status"]')?.textContent).toBe('仅“角色工作流”及其成员')
  expect(button('使用选中组').disabled).toBe(true)
  await render({ ...value, selectedGroupId: 'work' })
  expect(value.onScopeChange).not.toHaveBeenCalled()
  await click('使用选中组')
  expect(value.onScopeChange).toHaveBeenCalledWith('work')
  await click('整张白板')
  expect(value.onScopeChange).toHaveBeenLastCalledWith(null)
})

it('offers only group rows and explicitly scopes a group by its stable id', async () => {
  const value = props()
  await render(value)
  expect(host.querySelectorAll('.group-collaboration__group')).toHaveLength(2)
  expect(button('仅允许AI修改：角色参考').disabled).toBe(true)
  await click('仅允许AI修改：角色工作流')
  expect(value.onScopeChange).toHaveBeenCalledExactlyOnceWith('work')
  expect(host.textContent).toContain('1 个成员')
  expect(host.textContent).toContain('跨组移入、移出需由你切换到整张白板')
})

it('controls reference protection without editing content or changing the allowed scope', async () => {
  const value = props()
  await render(value)
  expect(checkbox('保护参考组：角色参考').checked).toBe(true)
  await act(async () => checkbox('保护参考组：角色参考').click())
  expect(value.onProtectChange).toHaveBeenCalledExactlyOnceWith('refs', false)
  expect(value.onScopeChange).not.toHaveBeenCalled()
  expect(host.textContent).toContain('限制 AI 画布工具修改；你仍可手动编辑')
})

it('keeps nested groups protected until the ancestor protection is removed', async () => {
  const value = props({ nodes: [group('refs', '场景参考', undefined, true), group('nested', '建筑', 'refs')], selectedGroupId: 'nested' })
  await render(value)
  expect(button('仅允许AI修改：建筑').disabled).toBe(true)
  expect(button('使用选中组').disabled).toBe(true)
  expect(checkbox('保护参考组：建筑').disabled).toBe(true)
  expect(host.textContent).toContain('随父组保护')
  await click('仅允许AI修改：建筑')
  expect(value.onScopeChange).not.toHaveBeenCalled()
})

it('does not silently expand access when the authorized group disappears or becomes protected', async () => {
  const value = props({ groupId: 'gone' })
  await render(value)
  expect(host.textContent).toContain('授权组已不存在，请重新选择范围')
  expect(value.onScopeChange).not.toHaveBeenCalled()
  await render({ ...value, groupId: 'refs' })
  expect(host.textContent).toContain('当前组已受保护，AI 无法修改')
  expect(value.onScopeChange).not.toHaveBeenCalled()
  expect(button('整张白板').getAttribute('aria-pressed')).toBe('false')
})

it('blocks changes in read-only mode while still allowing the panel to close', async () => {
  const value = props({ readOnly: true, selectedGroupId: 'work', onLocateGroup: vi.fn() })
  await render(value)
  for (const element of host.querySelectorAll<HTMLButtonElement>('button:not(.group-collaboration__close)')) expect(element.disabled).toBe(true)
  for (const element of host.querySelectorAll<HTMLInputElement>('input')) expect(element.disabled).toBe(true)
  await click('关闭AI协作')
  expect(value.onClose).toHaveBeenCalledOnce()
})

it('locks concurrent actions and exposes asynchronous failures for retry', async () => {
  let reject!: (error: Error) => void
  const onScopeChange = vi.fn(() => new Promise<void>((_, rejectPromise) => { reject = rejectPromise }))
  const value = props({ onScopeChange })
  await render(value)
  await click('仅允许AI修改：角色工作流')
  expect(button('整张白板').disabled).toBe(true)
  await click('整张白板')
  expect(onScopeChange).toHaveBeenCalledTimes(1)
  await act(async () => reject(new Error('白板正在切换，请重试')))
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('白板正在切换，请重试')
  expect(button('整张白板').disabled).toBe(false)
})

it('locates a group without changing scope and keeps keyboard shortcuts inside the panel', async () => {
  const keyListener = vi.fn()
  document.addEventListener('keydown', keyListener)
  const value = props({ onLocateGroup: vi.fn() })
  try {
    await render(value)
    await click('定位分组：角色工作流')
    expect(value.onLocateGroup).toHaveBeenCalledExactlyOnceWith('work')
    expect(value.onScopeChange).not.toHaveBeenCalled()
    await act(async () => button('整张白板').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(value.onClose).toHaveBeenCalledOnce()
    expect(keyListener).not.toHaveBeenCalled()
  } finally { document.removeEventListener('keydown', keyListener) }
})

it('renders a helpful empty state without granting an invalid selected group', async () => {
  const value = props({ nodes: [text('text')], selectedGroupId: 'text', error: '保存保护标记失败' })
  await render(value)
  expect(host.textContent).toContain('还没有分组')
  expect(button('使用选中组').disabled).toBe(true)
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('保存保护标记失败')
  expect(value.onScopeChange).not.toHaveBeenCalled()
})
