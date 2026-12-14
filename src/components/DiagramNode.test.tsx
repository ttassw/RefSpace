import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { NodeProps } from 'reactflow'
import { afterEach, expect, it, vi } from 'vitest'
import { DiagramNode, type DiagramNodeData } from './DiagramNode'
import { CanvasDetailStoreProvider, createCanvasDetailStore } from './canvasDetailStore'

vi.mock('reactflow', () => ({
  Handle: ({ id, position, type }: {id: string; position: string; type: string}) =>
    <div className="react-flow__handle" data-id={id} data-position={position} data-type={type} />,
  Position: { Top: 'top', Bottom: 'bottom', Left: 'left', Right: 'right' },
}))

const mounted: Array<() => Promise<void>> = []
afterEach(async () => { for (const close of mounted.splice(0)) await close() })

async function fixture(options: {zoom?: number; selected?: boolean; readOnly?: boolean; provider?: boolean} = {}) {
  const host = document.createElement('div'); document.body.append(host)
  const root = createRoot(host)
  const store = createCanvasDetailStore(options.zoom ?? 1)
  const data: DiagramNodeData = { title: '角色制作步骤', kind: 'process', onTitleChange: vi.fn(),
    onOpenDocument: vi.fn(), onEditStart: vi.fn(), onEditEnd: vi.fn(), readOnly: options.readOnly }
  let selected = options.selected ?? false
  const render = async () => { await act(async () => {
    const node = <DiagramNode {...{id: 'step', data, selected} as NodeProps<DiagramNodeData>} />
    root.render(options.provider === false ? node : <CanvasDetailStoreProvider store={store}>{node}</CanvasDetailStoreProvider>)
  }) }
  const close = async () => { await act(async () => root.unmount()); host.remove() }
  mounted.push(close)
  await render()
  return { host, data, store, setSelected: async (value: boolean) => { selected = value; await render() } }
}

const handles = (host: HTMLElement) => [...host.querySelectorAll('.react-flow__handle')].map(handle => ({
  id: handle.getAttribute('data-id'), position: handle.getAttribute('data-position'), type: handle.getAttribute('data-type'),
}))

it('reduces overview controls while preserving four port identities and node type', async () => {
  const {host, store, data} = await fixture()
  const before = handles(host)
  const fullElementCount = host.querySelectorAll('*').length
  expect(host.querySelector('input')).toBeTruthy()
  expect(host.querySelector('.diagram-node__expand')).toBeTruthy()
  await act(async () => { store.setZoom(0.3) })
  expect(host.querySelector('input')).toBeNull()
  expect(host.querySelector('.diagram-node__title--preview')?.textContent).toBe(data.title)
  expect(host.querySelector('.diagram-node__expand')).toBeNull()
  expect(handles(host)).toEqual(before)
  expect(before).toHaveLength(4)
  expect(host.querySelector('.diagram-node--process')).toBeTruthy()
  expect(host.querySelectorAll('*').length).toBeLessThan(fullElementCount)
  expect(data.onTitleChange).not.toHaveBeenCalled()
  await act(async () => { store.setZoom(0.6) })
  expect(host.querySelector('input')?.value).toBe(data.title)
  expect(handles(host)).toEqual(before)
})

it('keeps selected nodes editable and their document action available at overview zoom', async () => {
  const {host, data, setSelected} = await fixture({zoom: 0.2})
  await setSelected(true)
  const input = host.querySelector('input')!
  expect(input).toBeTruthy()
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '人工更名')
    input.dispatchEvent(new Event('input', {bubbles: true}))
    host.querySelector<HTMLButtonElement>('.diagram-node__expand')!.click()
  })
  expect(data.onTitleChange).toHaveBeenCalledWith('人工更名')
  expect(data.onOpenDocument).toHaveBeenCalledOnce()
})

it('preserves the focused input when zoom crosses into overview and selection clears', async () => {
  const {host, store, data, setSelected} = await fixture({selected: true})
  const input = host.querySelector('input')!
  await act(async () => input.focus())
  await act(async () => { store.setZoom(0.2) })
  await setSelected(false)
  expect(host.querySelector('input')).toBe(input)
  expect(document.activeElement).toBe(input)
  expect(data.onEditStart).toHaveBeenCalledOnce()
  await act(async () => input.blur())
  expect(host.querySelector('input')).toBeNull()
  expect(data.onEditEnd).toHaveBeenCalledOnce()
})

it('retains an IME input through blur until composition commits its final title', async () => {
  const {host, store, data} = await fixture()
  const input = host.querySelector('input')!
  await act(async () => {
    input.focus()
    input.dispatchEvent(new CompositionEvent('compositionstart', {bubbles: true}))
    store.setZoom(0.2)
  })
  await act(async () => input.blur())
  expect(host.querySelector('input')).toBe(input)
  expect(data.onEditEnd).not.toHaveBeenCalled()
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '角色最终标题')
    input.dispatchEvent(new CompositionEvent('compositionend', {bubbles: true, data: '最终标题'}))
  })
  expect(data.onTitleChange).toHaveBeenLastCalledWith('角色最终标题')
  expect(data.onEditEnd).toHaveBeenCalledOnce()
  expect(host.querySelector('input')).toBeNull()
})

it('keeps documents accessible in readonly overview where selection is disabled', async () => {
  const {host, data} = await fixture({zoom: 0.2, readOnly: true})
  expect(host.querySelector('input')).toBeNull()
  await act(async () => host.querySelector<HTMLButtonElement>('.diagram-node__expand')!.click())
  expect(data.onOpenDocument).toHaveBeenCalledOnce()
})

it('keeps the ordinary editor in full detail without a view-detail provider', async () => {
  const {host} = await fixture({provider: false})
  expect(host.querySelector('input')).toBeTruthy()
  expect(host.querySelector('.diagram-node--overview')).toBeNull()
})
