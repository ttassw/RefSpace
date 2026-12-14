import { describe, expect, it, vi } from 'vitest'
import { nextCanvasOverviewMode } from './canvasDetail'
import { createCanvasDetailStore } from '../components/canvasDetailStore'

describe('canvas overview detail', () => {
  it('uses separate enter and exit zoom boundaries', () => {
    expect(nextCanvasOverviewMode(false, 0.45)).toBe(false)
    expect(nextCanvasOverviewMode(false, 0.449)).toBe(true)
    expect(nextCanvasOverviewMode(true, 0.45)).toBe(true)
    expect(nextCanvasOverviewMode(true, 0.55)).toBe(true)
    expect(nextCanvasOverviewMode(true, 0.551)).toBe(false)
    expect(nextCanvasOverviewMode(false, 0.54)).toBe(false)
  })

  it('notifies nodes only when detail changes, not on every viewport frame', () => {
    const store = createCanvasDetailStore(1)
    const snapshots: boolean[] = []
    const listener = vi.fn(() => snapshots.push(store.getSnapshot()))
    const unsubscribe = store.subscribe(listener)
    for (let i = 0; i < 100; i += 1) store.setZoom(1 - i * 0.006)
    for (let i = 0; i < 100; i += 1) store.setZoom(0.46 + (i % 8) * 0.01)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(snapshots).toEqual([true])
    store.setZoom(0.56)
    expect(snapshots).toEqual([true, false])
    unsubscribe()
    store.setZoom(0.2)
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('does not inherit the old board hysteresis on reset', () => {
    const store = createCanvasDetailStore(0.2)
    expect(store.setZoom(0.5)).toBe(true)
    expect(store.reset(0.5)).toBe(false)
    expect(store.reset(0.2)).toBe(true)
    expect(store.reset(1)).toBe(false)
  })

  it.each([0, -1, NaN, Infinity, -Infinity])('keeps invalid zoom %s in full detail', zoom => {
    expect(nextCanvasOverviewMode(false, zoom)).toBe(false)
    expect(nextCanvasOverviewMode(true, zoom)).toBe(false)
  })
})
