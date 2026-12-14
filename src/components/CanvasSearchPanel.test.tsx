import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getDefaultFlowDocument, type StoredFlowProjectSnapshot } from '../lib/flowStorage'
import { CanvasSearchPanel, type CanvasSearchPanelProps } from './CanvasSearchPanel'

let root: Root
let host: HTMLDivElement
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host) })
afterEach(async () => { await act(async () => root.unmount()); host.remove() })

function props(overrides: Partial<CanvasSearchPanelProps> = {}): CanvasSearchPanelProps {
  const project: StoredFlowProjectSnapshot = { id: 'project', title: '制作项目', updatedAt: '', folders: [], boards: ['a', 'b'].map(id => ({
    summary: { id, title: `白板 ${id}`, pinned: false, order: 0, updatedAt: '', nodeCount: 1, edgeCount: 0, previewNodes: [] },
    document: { ...getDefaultFlowDocument(id), title: `白板 ${id}`, nodes: [{ id: 'local-node', type: 'editableText', position: { x: 0, y: 0 }, data: { title: `角色流程 ${id}`, contentHtml: '<p>整理参考图</p>' } }] },
  })) }
  return { project, currentBoardId: 'a', onLocate: vi.fn(), onClose: vi.fn(), ...overrides }
}
async function render(value: CanvasSearchPanelProps) { await act(async () => root.render(<CanvasSearchPanel {...value} />)) }
function button(label: string) {
  const value = [...host.querySelectorAll<HTMLButtonElement>('button')].find(item => item.getAttribute('aria-label') === label || item.textContent?.trim() === label)
  expect(value, `Missing button: ${label}`).toBeTruthy()
  return value!
}
async function click(label: string) { await act(async () => button(label).click()) }
async function type(value: string) {
  await act(async () => {
    const input = host.querySelector('input')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function key(value: string, extras: KeyboardEventInit = {}) {
  await act(async () => host.querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true, ...extras })))
}

it('starts with an instructional empty state and autofocuses the query, then searches current and project scopes', async () => {
  await render(props())
  expect(document.activeElement).toBe(host.querySelector('input'))
  expect(host.textContent).toContain('画面之外的节点也能找到')
  expect(host.querySelectorAll('[role=option]')).toHaveLength(0)
  await type('参考图')
  expect(host.querySelectorAll('[role=option]')).toHaveLength(1)
  expect(host.textContent).toContain('角色流程 a')
  expect(host.textContent).not.toContain('角色流程 b')
  await click('整个项目')
  expect(host.querySelectorAll('[role=option]')).toHaveLength(2)
  expect(host.textContent).toContain('角色流程 b')
})

it('passes board and local node identity through click and keyboard navigation', async () => {
  const value = props()
  await render(value); await type('角色流程'); await click('整个项目')
  await key('ArrowDown'); await key('Enter')
  expect(value.onLocate).toHaveBeenCalledWith(expect.objectContaining({ boardId: 'b', nodeId: 'local-node' }))
  await click('定位节点：角色流程 a（白板 a）')
  expect(value.onLocate).toHaveBeenLastCalledWith(expect.objectContaining({ boardId: 'a', nodeId: 'local-node' }))
  await key('ArrowUp'); await key('Enter')
  expect(value.onLocate).toHaveBeenLastCalledWith(expect.objectContaining({ boardId: 'b', nodeId: 'local-node' }))
})

it('shows missing results and resets selection when a new query changes the result set', async () => {
  const value = props()
  await render(value); await type('角色流程'); await click('整个项目'); await key('ArrowDown')
  await type('角色流程 a'); await key('Enter')
  expect(value.onLocate).toHaveBeenCalledWith(expect.objectContaining({ boardId: 'a' }))
  await type('不存在')
  expect(host.querySelectorAll('[role=option]')).toHaveLength(0)
  expect(host.textContent).toContain('没有找到匹配的节点')
})

it('does not let IME Enter trigger navigation and prevents search keyboard events reaching the canvas', async () => {
  const value = props()
  const canvasKey = vi.fn()
  document.body.addEventListener('keydown', canvasKey)
  try {
    await render(value); await type('角色流程')
    await key('Enter', { isComposing: true })
    expect(value.onLocate).not.toHaveBeenCalled()
    await key('Delete'); await key('z', { metaKey: true }); await key('Escape')
    expect(canvasKey).not.toHaveBeenCalled()
    expect(value.onClose).toHaveBeenCalledOnce()
  } finally { document.body.removeEventListener('keydown', canvasKey) }
})

it('keeps failures visible and blocks duplicate location requests until the first finishes', async () => {
  let fail!: (error: Error) => void
  const onLocate = vi.fn(() => new Promise<void>((_resolve, reject) => { fail = reject }))
  await render(props({ onLocate })); await type('角色流程')
  const label = '定位节点：角色流程 a（白板 a）'
  await click(label); await click(label); await key('Enter')
  expect(onLocate).toHaveBeenCalledOnce()
  expect(button(label).disabled).toBe(true)
  await act(async () => fail(new Error('节点已经删除，请重新搜索。')))
  expect(host.querySelector('[role=alert]')?.textContent).toBe('节点已经删除，请重新搜索。')
  expect(button(label).disabled).toBe(false)
})

it('ignores asynchronous errors from an older project after the panel switches context', async () => {
  let fail!: (error: Error) => void
  const value = props({ onLocate: vi.fn(() => new Promise<void>((_resolve, reject) => { fail = reject })) })
  await render(value); await type('角色流程'); await click('定位节点：角色流程 a（白板 a）')
  await render({ ...value, project: { ...value.project, id: 'another-project' } })
  await act(async () => fail(new Error('来自旧项目的错误')))
  expect(host.querySelector('[role=alert]')).toBeNull()
  expect(host.getAttribute('aria-busy')).not.toBe('true')
})

it('renders stored text as text rather than inserting HTML from titles or snippets', async () => {
  const value = props()
  value.project.boards[0].document.nodes[0].data.title = '<img src=x onerror=alert(1)>角色'
  await render(value); await type('角色')
  expect(host.querySelector('img')).toBeNull()
  expect(host.textContent).toContain('<img src=x onerror=alert(1)>角色')
})
