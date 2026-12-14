import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GenerationPromptEditor } from './GenerationPromptEditor'
import type { GenerationImage, PromptPart } from '../lib/jimengGeneration'

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('CSS', { escape: (value: string) => value })
})
afterEach(async () => { await act(() => root.unmount()); host.remove(); vi.unstubAllGlobals() })
const images: GenerationImage[] = [{ nodeId: 'a', assetId: 'asset-a', title: '角色', preview: '', full: '' }, { nodeId: 'b', assetId: 'asset-b', title: '场景', preview: '', full: '' }]
describe('prompt interaction', () => {
  it('inserts with @ at the saved cursor, replaces the selected chip without deleting surrounding text', async () => {
    const onChange = vi.fn()
    await act(() => root.render(<GenerationPromptEditor parts={[{ type: 'text', text: '让人物向前走' }]} images={images} disabled={false} onChange={onChange} />))
    const editor = host.querySelector<HTMLElement>('[contenteditable="true"]')!
    const range = document.createRange(); range.setStart(editor.firstChild!, 1); range.collapse(true)
    editor.focus()
    window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range)
    await act(() => { editor.dispatchEvent(new KeyboardEvent('keydown', { key: '@', bubbles: true, cancelable: true })) })
    await act(() => host.querySelector<HTMLButtonElement>('.generation-prompt__picker>button')!.click())
    expect(onChange.mock.lastCall?.[0]).toMatchObject([{ type: 'text', text: '让' }, { type: 'image', nodeId: 'a', assetId: 'asset-a' }, { type: 'text', text: '人物向前走' }])
    const first = onChange.mock.lastCall![0] as PromptPart[]
    await act(() => root.render(<GenerationPromptEditor parts={first} images={images} disabled={false} onChange={onChange} />))
    await act(() => host.querySelector<HTMLElement>('[data-generation-mention]')!.click())
    await act(() => host.querySelectorAll<HTMLButtonElement>('.generation-prompt__picker>button')[1].click())
    const replacement = onChange.mock.lastCall![0] as PromptPart[]
    expect(replacement).toMatchObject([{ type: 'text', text: '让' }, { type: 'image', nodeId: 'b', assetId: 'asset-b' }, { type: 'text', text: '人物向前走' }])
    expect((replacement[1] as { id: string }).id).toBe((first[1] as { id: string }).id)
  })
  it('does not cancel native thumbnail drag and inserts a dropped source at the caret', async () => {
    const onChange = vi.fn()
    await act(() => root.render(<GenerationPromptEditor parts={[{ type: 'text', text: '角色进入街道' }]} images={images} disabled={false} onChange={onChange} />))
    const thumbnail = host.querySelector<HTMLButtonElement>('.generation-material button')!
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    await act(() => thumbnail.dispatchEvent(down))
    expect(down.defaultPrevented).toBe(false)
    const editor = host.querySelector<HTMLElement>('[contenteditable="true"]')!
    const range = document.createRange(); range.setStart(editor.firstChild!, 2); range.collapse(true)
    Object.defineProperty(document, 'caretRangeFromPoint', { configurable: true, value: () => range })
    const drop = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperties(drop, { clientX: { value: 0 }, clientY: { value: 0 }, dataTransfer: { value: { getData: (type: string) => type === 'application/x-refspace-generation-image' ? 'b' : '' } } })
    await act(() => editor.dispatchEvent(drop))
    expect(onChange.mock.lastCall?.[0]).toMatchObject([{ type: 'text', text: '角色' }, { type: 'image', nodeId: 'b' }, { type: 'text', text: '进入街道' }])
    Reflect.deleteProperty(document, 'caretRangeFromPoint')
  })
})
