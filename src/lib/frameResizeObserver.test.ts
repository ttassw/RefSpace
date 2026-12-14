import { afterEach, describe, expect, it, vi } from 'vitest'
import { observeResizeInFrame } from './frameResizeObserver'

function fixture() {
  const observers: Array<{ emit: () => void; observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = []
  class Observer {
    observe = vi.fn()
    disconnect = vi.fn()
    unobserve = vi.fn()
    emit: () => void
    constructor(callback: ResizeObserverCallback) {
      this.emit = () => callback([], this as unknown as ResizeObserver)
      observers.push(this)
    }
  }
  const frames = new Map<number, FrameRequestCallback>()
  let id = 0
  vi.stubGlobal('ResizeObserver', Observer)
  const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
    const next = id++
    frames.set(next, callback)
    return next
  })
  const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(frame => { frames.delete(frame) })
  const runFrame = () => {
    const scheduled = [...frames.values()]
    frames.clear()
    for (const callback of scheduled) callback(16)
  }
  return { observers, request, cancel, runFrame, frames }
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('frame scheduled ResizeObserver', () => {
  it('coalesces a delivery burst without running layout work during observation', () => {
    const f = fixture(), target = document.createElement('div'), measure = vi.fn()
    const stop = observeResizeInFrame(target, measure)
    expect(f.observers[0].observe).toHaveBeenCalledExactlyOnceWith(target)
    for (let index = 0; index < 20; index += 1) f.observers[0].emit()
    expect(measure).not.toHaveBeenCalled()
    expect(f.request).toHaveBeenCalledTimes(1)
    f.runFrame()
    expect(measure).toHaveBeenCalledTimes(1)
    stop()
  })

  it('measures the latest layout once and accepts the next frame of changes', () => {
    const f = fixture(), target = document.createElement('div')
    let width = 100
    const measured: number[] = []
    const stop = observeResizeInFrame(target, () => measured.push(width))
    f.observers[0].emit(); width = 200; f.observers[0].emit()
    f.runFrame()
    expect(measured).toEqual([200])
    width = 300; f.observers[0].emit(); f.runFrame()
    expect(measured).toEqual([200, 300])
    stop()
  })

  it('moves notifications caused by a layout write into another frame instead of recursing', () => {
    const f = fixture()
    let writes = 0
    const stop = observeResizeInFrame(document.createElement('div'), () => {
      writes += 1
      if (writes === 1) f.observers[0].emit()
    })
    f.observers[0].emit(); f.runFrame()
    expect(writes).toBe(1)
    expect(f.frames.size).toBe(1)
    f.runFrame()
    expect(writes).toBe(2)
    stop()
  })

  it('disconnects and cancels even frame zero when an owner unmounts', () => {
    const f = fixture(), measure = vi.fn()
    const stop = observeResizeInFrame(document.createElement('div'), measure)
    f.observers[0].emit(); stop()
    expect(f.observers[0].disconnect).toHaveBeenCalledTimes(1)
    expect(f.cancel).toHaveBeenCalledExactlyOnceWith(0)
    f.runFrame()
    f.observers[0].emit()
    expect(measure).not.toHaveBeenCalled()
    expect(f.request).toHaveBeenCalledTimes(1)
  })

  it('ignores a callback that was already dequeued before cleanup', () => {
    const f = fixture(), measure = vi.fn()
    const stop = observeResizeInFrame(document.createElement('div'), measure)
    f.observers[0].emit()
    const deliveredFrame = [...f.frames.values()][0]
    stop(); deliveredFrame(16)
    expect(measure).not.toHaveBeenCalled()
  })
})
