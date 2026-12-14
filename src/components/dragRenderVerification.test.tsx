import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  beginPanRenderVerification, clearPanRenderVerification, refreshInteractionRenderVerificationConfig,
  updatePanRenderVerification, useVerifyNodeRenderDuringDrag,
} from './dragRenderVerification'

let callbacks: Map<number, FrameRequestCallback>
let nextFrame: number
let observers: Array<{observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>}>
let now: ReturnType<typeof vi.spyOn>
let info: ReturnType<typeof vi.spyOn>
let styles: ReturnType<typeof vi.spyOn>
let root: Root | undefined
const viewport = {x: 0, y: 0, zoom: 1}

beforeEach(() => {
  document.body.innerHTML = '<div class="flow-stage"><div class="flow-canvas"><div class="react-flow__nodes"><div class="react-flow__node"></div><div class="react-flow__node"></div></div><div class="react-flow__edges"></div><div class="react-flow__controls"></div></div></div>'
  window.history.replaceState({}, '', '/?verify-interaction-renders=1')
  window.localStorage.clear()
  callbacks = new Map(); nextFrame = 0; observers = []
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { callbacks.set(++nextFrame, callback); return nextFrame })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { callbacks.delete(id) })
  vi.stubGlobal('MutationObserver', class {
    observe = vi.fn()
    disconnect = vi.fn()
    constructor() { observers.push(this) }
  })
  now = vi.spyOn(performance, 'now').mockReturnValue(0)
  info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
  for (const key of ['groupCollapsed', 'groupEnd', 'table', 'log', 'warn'] as const) vi.spyOn(console, key).mockImplementation(() => undefined)
  styles = vi.spyOn(window, 'getComputedStyle')
  refreshInteractionRenderVerificationConfig()
})
afterEach(async () => {
  clearPanRenderVerification()
  if (root) { await act(async () => root?.unmount()); root = undefined }
  vi.unstubAllGlobals(); vi.restoreAllMocks()
  document.body.innerHTML = ''
  window.history.replaceState({}, '', '/')
  window.localStorage.clear()
  refreshInteractionRenderVerificationConfig()
})
function frame(timestamp: number) {
  const current = [...callbacks.values()]; callbacks.clear()
  current.forEach(callback => callback(timestamp))
}

it('measures a stalled frame and mounted count without style scans or DOM observers by default', () => {
  beginPanRenderVerification(viewport)
  for (const timestamp of [100, 116, 132, 148]) frame(timestamp)
  now.mockReturnValue(164)
  clearPanRenderVerification({...viewport, x: 200})
  const summary = window.__roleFlowInteractionVerify?.lastPanSummary
  expect(summary).toMatchObject({diagnosticsMode: 'timing', frameCount: 4, likelyBottleneck: 'unmeasured',
    frameTiming: {sampleCount: 5, p50Ms: 16, maxMs: 100, over50Ms: 1}, visualAudit: null})
  expect(styles).not.toHaveBeenCalled()
  expect(observers).toHaveLength(0)
  expect(callbacks.size).toBe(0)
  const sample = info.mock.calls.find((call: unknown[]) => call[0] === '[canvas-perf-sample]')!
  expect(JSON.parse(sample[1] as string)).toMatchObject({diagnosticsMode: 'timing', mountedNodes: 2, totalNodeRenders: 0})
  expect(info).toHaveBeenCalledTimes(1)
})

it('runs DOM and style auditing only with the explicit detail flag, and disconnects it at stop', () => {
  window.history.replaceState({}, '', '/?verify-interaction-dom=1')
  beginPanRenderVerification(viewport)
  frame(16); frame(32); frame(48)
  now.mockReturnValue(64)
  clearPanRenderVerification()
  expect(window.__roleFlowInteractionVerify?.lastPanSummary).toMatchObject({diagnosticsMode: 'detailed'})
  expect(styles).toHaveBeenCalled()
  expect(observers.length).toBeGreaterThan(0)
  for (const observer of observers) { expect(observer.observe).toHaveBeenCalledTimes(1); expect(observer.disconnect).toHaveBeenCalledTimes(1) }
  expect(callbacks.size).toBe(0)
})

it('retains component render counting in timing mode without per-node console warnings', async () => {
  const host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  function Probe({value}: {value: number}) {
    useVerifyNodeRenderDuringDrag('step', 'DiagramNode')
    return <span>{value}</span>
  }
  beginPanRenderVerification(viewport)
  await act(async () => root!.render(<Probe value={1} />))
  await act(async () => root!.render(<Probe value={2} />))
  now.mockReturnValue(100)
  clearPanRenderVerification()
  expect(window.__roleFlowInteractionVerify?.lastPanSummary).toMatchObject({
    diagnosticsMode: 'timing', totalNodeRenders: 2, componentRenderCounts: {DiagramNode: 2},
  })
  expect(console.warn).not.toHaveBeenCalled()
  expect(styles).not.toHaveBeenCalled()
})

it('does not repeatedly read legacy localStorage flags on the interaction hot path', () => {
  const reads = vi.spyOn(Storage.prototype, 'getItem')
  refreshInteractionRenderVerificationConfig()
  const initialReads = reads.mock.calls.length
  beginPanRenderVerification(viewport)
  for (let index = 0; index < 100; index++) updatePanRenderVerification({...viewport, x: index})
  clearPanRenderVerification()
  expect(initialReads).toBeGreaterThan(0)
  expect(reads).toHaveBeenCalledTimes(initialReads)
})

it('leaves instrumentation inactive when no debug flag is set', () => {
  window.history.replaceState({}, '', '/')
  beginPanRenderVerification(viewport)
  updatePanRenderVerification({...viewport, x: 10})
  clearPanRenderVerification()
  expect(callbacks.size).toBe(0)
  expect(observers).toHaveLength(0)
  expect(info).not.toHaveBeenCalled()
})

it('passively counts ResizeObserver errors without cancelling them or stopping other handlers', () => {
  window.history.replaceState({}, '', '/')
  refreshInteractionRenderVerificationConfig()
  // Isolate real event dispatch from Vitest's global unhandled-error collector.
  const target = Object.assign(document.createElement('div'), {
    location: {search: '?verify-interaction-renders=1'}, localStorage: window.localStorage,
  })
  const previousOnError = vi.fn()
  target.onerror = previousOnError
  vi.stubGlobal('window', target)
  const add = vi.spyOn(target, 'addEventListener')
  refreshInteractionRenderVerificationConfig()
  expect(add).toHaveBeenCalledExactlyOnceWith('error', expect.any(Function), {passive: true})
  const nextHandler = vi.fn()
  target.addEventListener('error', nextHandler)
  const first = new ErrorEvent('error', {message: 'ResizeObserver loop completed with undelivered notifications.', cancelable: true})
  const cancel = vi.spyOn(first, 'preventDefault'), stop = vi.spyOn(first, 'stopPropagation')
  const stopImmediate = vi.spyOn(first, 'stopImmediatePropagation')
  expect(target.dispatchEvent(first)).toBe(true)
  expect(first.defaultPrevented).toBe(false)
  expect(cancel).not.toHaveBeenCalled(); expect(stop).not.toHaveBeenCalled(); expect(stopImmediate).not.toHaveBeenCalled()
  expect(target.onerror).toBe(previousOnError)
  expect(nextHandler).toHaveBeenCalledOnce()
  target.dispatchEvent(new ErrorEvent('error', {message: 'ResizeObserver loop limit exceeded', cancelable: true}))
  target.dispatchEvent(new ErrorEvent('error', {message: 'unrelated rendering failure', cancelable: true}))
  const errors = info.mock.calls.filter((call: unknown[]) => call[0] === '[canvas-resize-observer]')
  expect(errors.map((call: unknown[]) => JSON.parse(call[1] as string))).toEqual([
    {message: first.message, count: 1}, {message: 'ResizeObserver loop limit exceeded', count: 2},
  ])
  target.location.search = ''
  refreshInteractionRenderVerificationConfig()
})

it('installs the passive error observer once per enabled session and removes it when disabled', () => {
  window.history.replaceState({}, '', '/')
  refreshInteractionRenderVerificationConfig()
  const add = vi.spyOn(window, 'addEventListener'), remove = vi.spyOn(window, 'removeEventListener')
  window.history.replaceState({}, '', '/?verify-interaction-renders=1')
  for (let index = 0; index < 10; index++) refreshInteractionRenderVerificationConfig()
  beginPanRenderVerification(viewport)
  for (let index = 0; index < 10; index++) updatePanRenderVerification({...viewport, x: index})
  clearPanRenderVerification()
  expect(add.mock.calls.filter(call => call[0] === 'error')).toHaveLength(1)
  window.history.replaceState({}, '', '/')
  refreshInteractionRenderVerificationConfig()
  expect(remove.mock.calls.filter(call => call[0] === 'error')).toHaveLength(1)
})

it('does not install an error observer while diagnostics are disabled', () => {
  window.history.replaceState({}, '', '/')
  refreshInteractionRenderVerificationConfig()
  const add = vi.spyOn(window, 'addEventListener')
  refreshInteractionRenderVerificationConfig()
  beginPanRenderVerification(viewport); clearPanRenderVerification()
  expect(add.mock.calls.filter(call => call[0] === 'error')).toHaveLength(0)
})
