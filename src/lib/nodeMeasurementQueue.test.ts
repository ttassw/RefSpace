import { describe, expect, it, vi } from 'vitest'
import type { NodeChange, NodeDimensionChange } from 'reactflow'
import { createNodeMeasurementQueue } from './nodeMeasurementQueue'

const measurement = (id: string, width: number): NodeDimensionChange => ({ id, type: 'dimensions', dimensions: { width, height: 100 } })
function fixture(onApply?: (changes: NodeChange[]) => void) {
  const frames = new Map<number, FrameRequestCallback>()
  let id = 0
  const requestFrame = vi.fn((callback: FrameRequestCallback) => {
    const next = id++; frames.set(next, callback); return next
  })
  const cancelFrame = vi.fn((frame: number) => { frames.delete(frame) })
  const apply = vi.fn((changes: NodeChange[]) => onApply?.(changes))
  const queue = createNodeMeasurementQueue({ apply, requestFrame, cancelFrame })
  const runFrame = () => {
    const callbacks = [...frames.values()]; frames.clear()
    callbacks.forEach(callback => callback(16))
  }
  return { queue, frames, apply, requestFrame, cancelFrame, runFrame }
}

describe('node measurement frame queue', () => {
  it('combines observer batches and keeps only each node latest measurement', () => {
    const f = fixture()
    f.queue.enqueue([measurement('a', 100), measurement('b', 200)])
    f.queue.enqueue([measurement('a', 300)])
    expect(f.apply).not.toHaveBeenCalled()
    expect(f.requestFrame).toHaveBeenCalledTimes(1)
    f.runFrame()
    expect(f.apply).toHaveBeenCalledExactlyOnceWith([measurement('a', 300), measurement('b', 200)])
  })

  it('never queues explicit resize phases, selection, positions or structural changes', () => {
    const f = fixture()
    f.queue.enqueue([{ ...measurement('a', 300), resizing: true }, { ...measurement('a', 400), resizing: false },
      { type: 'select', id: 'a', selected: true }, { type: 'position', id: 'a', position: { x: 1, y: 2 } }, { type: 'remove', id: 'a' }])
    expect(f.requestFrame).not.toHaveBeenCalled()
    f.queue.flush()
    expect(f.apply).not.toHaveBeenCalled()
  })

  it('detaches the queued payload from the observer caller', () => {
    const f = fixture(), change = measurement('a', 100)
    f.queue.enqueue([change]); change.dimensions!.width = 900
    f.runFrame()
    expect(f.apply).toHaveBeenCalledExactlyOnceWith([measurement('a', 100)])
  })

  it('flushes once synchronously, cancels frame zero and ignores its late delivery', () => {
    const f = fixture()
    f.queue.enqueue([measurement('a', 100)])
    const oldFrame = f.frames.get(0)!
    f.queue.flush(); f.queue.flush(); oldFrame(16)
    expect(f.cancelFrame).toHaveBeenCalledExactlyOnceWith(0)
    expect(f.apply).toHaveBeenCalledExactlyOnceWith([measurement('a', 100)])
  })

  it('a callback from a discarded board cannot apply measurements to the same ID after reload', () => {
    const f = fixture()
    f.queue.enqueue([measurement('same-id', 100)])
    const oldFrame = f.frames.get(0)!
    f.queue.clear()
    f.queue.enqueue([measurement('same-id', 500)])
    oldFrame(16)
    expect(f.apply).not.toHaveBeenCalled()
    expect(f.frames.size).toBe(1)
    f.runFrame()
    expect(f.apply).toHaveBeenCalledExactlyOnceWith([measurement('same-id', 500)])
  })

  it('discards measurements superseded by an explicit resize without dropping other nodes', () => {
    const f = fixture()
    f.queue.enqueue([measurement('resized', 100), measurement('other', 200)])
    f.queue.discard(['resized'])
    f.runFrame()
    expect(f.apply).toHaveBeenCalledExactlyOnceWith([measurement('other', 200)])
  })

  it('cancels the frame when its last pending node is deleted or resized', () => {
    const f = fixture()
    f.queue.enqueue([measurement('removed', 100)])
    const oldFrame = f.frames.get(0)!
    f.queue.discard(['removed']); oldFrame(16)
    expect(f.cancelFrame).toHaveBeenCalledExactlyOnceWith(0)
    expect(f.apply).not.toHaveBeenCalled()
  })

  it('defers a new measurement produced while applying a frame into the following frame', () => {
    const f: ReturnType<typeof fixture> = fixture(() => { if (f.apply.mock.calls.length === 1) f.queue.enqueue([measurement('a', 200)]) })
    f.queue.enqueue([measurement('a', 100)])
    f.runFrame()
    expect(f.apply).toHaveBeenCalledTimes(1)
    expect(f.frames.size).toBe(1)
    f.runFrame()
    expect(f.apply.mock.calls.map(call => call[0])).toEqual([[measurement('a', 100)], [measurement('a', 200)]])
  })

  it('keeps a measurement produced by synchronous flush for the following frame', () => {
    const f: ReturnType<typeof fixture> = fixture(() => { if (f.apply.mock.calls.length === 1) f.queue.enqueue([measurement('a', 200)]) })
    f.queue.enqueue([measurement('a', 100)])
    f.queue.flush()
    expect(f.apply).toHaveBeenCalledTimes(1)
    f.runFrame()
    expect(f.apply.mock.calls.map(call => call[0])).toEqual([[measurement('a', 100)], [measurement('a', 200)]])
  })
})
