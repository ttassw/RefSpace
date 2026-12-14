import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EdgeLabelEditor } from './EdgeLabelEditor'

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
})
afterEach(async () => { await act(() => root.unmount()); host.remove() })
const key = (input: HTMLInputElement, value: string, composing = false) => {
  input.dispatchEvent(new KeyboardEvent('keydown', { key: value, isComposing: composing, bubbles: true, cancelable: true }))
}

describe('edge description editor', () => {
  it('focuses and selects existing text; switching edges resets the draft', async () => {
    await act(() => root.render(<EdgeLabelEditor edgeId="first" initialValue="旧说明" onConfirm={vi.fn()} onCancel={vi.fn()} />))
    let input = host.querySelector('input')!
    expect(document.activeElement).toBe(input)
    expect(input.selectionStart).toBe(0); expect(input.selectionEnd).toBe(3)
    input.value = '未提交草稿'
    await act(() => root.render(<EdgeLabelEditor edgeId="second" initialValue="另一条线" onConfirm={vi.fn()} onCancel={vi.fn()} />))
    input = host.querySelector('input')!
    expect(input.value).toBe('另一条线'); expect(document.activeElement).toBe(input)
  })
  it('commits an explicit empty value and keeps draft text when a conflict is reported', async () => {
    const onConfirm = vi.fn()
    const props = { edgeId: 'edge', initialValue: '现有说明', onConfirm, onCancel: vi.fn() }
    await act(() => root.render(<EdgeLabelEditor {...props} />))
    const input = host.querySelector('input')!
    input.value = ''
    await act(() => key(input, 'Enter'))
    expect(onConfirm).toHaveBeenCalledWith('')
    input.value = '人工草稿'
    await act(() => root.render(<EdgeLabelEditor {...props} error="连线已被更新，请重新打开" />))
    expect(input.value).toBe('人工草稿')
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('连线已被更新，请重新打开')
  })
  it('does not submit or cancel while an IME composition is active', async () => {
    const onConfirm = vi.fn(); const onCancel = vi.fn()
    await act(() => root.render(<EdgeLabelEditor edgeId="edge" initialValue="" onConfirm={onConfirm} onCancel={onCancel} />))
    const input = host.querySelector('input')!
    await act(() => input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })))
    await act(() => key(input, 'Enter'))
    await act(() => key(input, 'Escape'))
    expect(onConfirm).not.toHaveBeenCalled(); expect(onCancel).not.toHaveBeenCalled()
    await act(() => input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })))
    await act(() => key(input, 'Enter', true))
    expect(onConfirm).not.toHaveBeenCalled()
    input.value = '条件满足后'
    await act(() => key(input, 'Enter'))
    expect(onConfirm).toHaveBeenCalledWith('条件满足后')
  })
  it('keeps native Enter activation on the cancel button without submitting the input', async () => {
    const onConfirm = vi.fn(); const onCancel = vi.fn()
    await act(() => root.render(<EdgeLabelEditor edgeId="edge" initialValue="未提交草稿" onConfirm={onConfirm} onCancel={onCancel} />))
    const cancel = host.querySelectorAll('button')[0]
    cancel.focus()
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    await act(() => cancel.dispatchEvent(enter))
    expect(enter.defaultPrevented).toBe(false)
    expect(onConfirm).not.toHaveBeenCalled()
    // jsdom does not synthesize keyboard activation clicks; verify the native click target separately.
    await act(() => cancel.click())
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })
  it('handles keyboard and button cancellation without bubbling canvas shortcuts', async () => {
    const onConfirm = vi.fn(); const onCancel = vi.fn(); const outer = vi.fn()
    document.addEventListener('keydown', outer)
    await act(() => root.render(<EdgeLabelEditor edgeId="edge" initialValue="" onConfirm={onConfirm} onCancel={onCancel} />))
    await act(() => key(host.querySelector('input')!, 'Escape'))
    expect(onCancel).toHaveBeenCalledTimes(1); expect(outer).not.toHaveBeenCalled()
    await act(() => host.querySelectorAll('button')[0].click())
    expect(onCancel).toHaveBeenCalledTimes(2); expect(onConfirm).not.toHaveBeenCalled()
    host.querySelector('input')!.value = '按钮确认'
    await act(() => host.querySelectorAll('button')[1].click())
    expect(onConfirm).toHaveBeenCalledWith('按钮确认')
    document.removeEventListener('keydown', outer)
  })
})
