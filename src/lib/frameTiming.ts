/** RAF cadence is a scheduling measurement, not input-to-display latency. */
export function summarizeFrameIntervals(timestamps: number[]) {
  const intervals = timestamps.slice(1).map((time, index) => time - timestamps[index])
    .filter(interval => Number.isFinite(interval) && interval >= 0).sort((a, b) => a - b)
  const percentile = (ratio: number) => intervals.length
    ? Number(intervals[Math.max(0, Math.ceil(intervals.length * ratio) - 1)].toFixed(2)) : 0
  return { sampleCount: intervals.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95),
    maxMs: intervals.at(-1) ?? 0, over50Ms: intervals.filter(interval => interval > 50).length }
}
