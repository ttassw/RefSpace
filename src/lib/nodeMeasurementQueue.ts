import type { NodeChange, NodeDimensionChange } from 'reactflow'

type Options = {
  apply: (changes: NodeChange[]) => void
  requestFrame?: (callback: FrameRequestCallback) => number
  cancelFrame?: (frame: number) => void
}

/** Batch passive layout measurements without delaying user gestures or structural edits. */
export function createNodeMeasurementQueue(options: Options) {
  const requestFrame = options.requestFrame ?? (callback => window.requestAnimationFrame(callback))
  const cancelFrame = options.cancelFrame ?? (frame => window.cancelAnimationFrame(frame))
  const pending = new Map<string, NodeDimensionChange>()
  let frame: number | null = null
  let generation = 0

  function cancelScheduledFrame() {
    generation += 1
    if (frame !== null) cancelFrame(frame)
    frame = null
  }
  function applyPending() {
    if (!pending.size) return
    const changes = [...pending.values()]
    // A notification caused by this batch belongs to a later frame.
    pending.clear()
    options.apply(changes)
  }
  function schedule() {
    if (!pending.size || frame !== null) return
    const scheduledGeneration = generation
    frame = requestFrame(() => {
      if (scheduledGeneration !== generation) return
      generation += 1
      frame = null
      applyPending()
    })
  }

  return {
    get pendingCount() { return pending.size },
    enqueue(changes: readonly NodeChange[]) {
      for (const change of changes) {
        if (change.type !== 'dimensions' || change.resizing !== undefined) continue
        pending.set(change.id, { ...change, ...(change.dimensions ? { dimensions: { ...change.dimensions } } : {}) })
      }
      schedule()
    },
    flush() {
      cancelScheduledFrame()
      applyPending()
    },
    clear() {
      cancelScheduledFrame()
      pending.clear()
    },
    discard(ids: Iterable<string>) {
      for (const id of ids) pending.delete(id)
      if (!pending.size) cancelScheduledFrame()
    },
  }
}
