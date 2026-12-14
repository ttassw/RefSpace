import { describe, expect, it } from 'vitest'
import { summarizeFrameIntervals } from './frameTiming'

describe('RAF frame timing', () => {
  it('includes a stalled first frame and counts long frames', () => {
    const summary = summarizeFrameIntervals([0, 100, 116, 132, 148, 164])
    expect(summary).toEqual({ sampleCount: 5, p50Ms: 16, p95Ms: 100, maxMs: 100, over50Ms: 1 })
  })
  it('handles empty samples', () => {
    expect(summarizeFrameIntervals([]).sampleCount).toBe(0)
  })
})
