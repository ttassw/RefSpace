import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import App from './App'
import { webRuntimeKernel } from './runtime/webRuntimeKernel'
import { shellFontScaleStorageKey, shellSizeScaleStorageKey } from './lib/editorPreferences'

it('keeps appearance preferences and history intact when the extracted tools panel closes and reopens', async () => {
  window.localStorage.clear()
  webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
  window.history.replaceState({}, '', '/flow/new?fresh=1')
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Bridges unavailable'))
  const container = document.createElement('div'); document.body.append(container)
  const root = createRoot(container)
  const button = (name: string) => [...container.querySelectorAll('button')].find(item => item.textContent?.trim() === name || item.getAttribute('aria-label') === name)!
  const click = async (name: string) => {
    expect(button(name), name).toBeTruthy()
    await act(async () => button(name).click())
  }
  try {
    await act(async () => root.render(<BrowserRouter><App /></BrowserRouter>))
    await click('添加文字节点')
    await click('展开工具栏')
    await click('撤销')
    expect(container.querySelectorAll('.react-flow__node')).toHaveLength(0)
    for (const [id, value] of [['shell-font-scale', '95'], ['shell-size-scale', '75']]) {
      const input = container.querySelector<HTMLInputElement>(`#${id}`)!
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    const hideTitles = container.querySelector<HTMLInputElement>('.flow-dock__media-title-setting input')!
    await act(async () => hideTitles.click())
    const gridButton = button('隐藏网格') || button('显示网格')
    const gridAfter = gridButton.textContent?.trim() === '隐藏网格' ? '显示网格' : '隐藏网格'
    await act(async () => gridButton.click())
    expect((button('撤销') as HTMLButtonElement).disabled).toBe(true)
    expect((button('重做') as HTMLButtonElement).disabled).toBe(false)
    await click('收起工具栏')
    expect(container.querySelector('.flow-dock')).toBeNull()
    await click('展开工具栏')
    expect(container.querySelector<HTMLInputElement>('#shell-font-scale')?.value).toBe('95')
    expect(container.querySelector<HTMLInputElement>('#shell-size-scale')?.value).toBe('75')
    expect(container.querySelector<HTMLInputElement>('.flow-dock__media-title-setting input')?.checked).toBe(true)
    expect(button(gridAfter)).toBeTruthy()
    expect(window.localStorage.getItem(shellFontScaleStorageKey)).toBe('95')
    expect(window.localStorage.getItem(shellSizeScaleStorageKey)).toBe('75')
    await click('重做')
    expect(container.querySelectorAll('.react-flow__node')).toHaveLength(1)
  } finally {
    await act(async () => root.unmount()); container.remove()
    vi.restoreAllMocks()
    webRuntimeKernel.dispatchRuntimeAction({ type: 'CLEAR_RUNTIME' })
    window.localStorage.clear(); window.history.replaceState({}, '', '/')
  }
})
