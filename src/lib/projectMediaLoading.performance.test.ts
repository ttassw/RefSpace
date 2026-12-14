import { writeFile } from 'node:fs/promises'
import { cpus, platform, release, totalmem } from 'node:os'
import { expect, it } from 'vitest'
import { loadProjectFromDirectory } from './projectDirectoryStorage'
import { createMediaProjectFixture } from '../test/mediaProjectFixture'

it.skipIf(!process.env.REFSPACE_MEDIA_BENCH_OUTPUT)('records local-disk loading measurements for 100/500/1000 mixed nodes', async () => {
  const rows = []
  for (const nodeCount of [100, 500, 1000]) {
    let readBytes = 0
    let mediaReads = 0
    let peakHeap = 0
    const fixture = await createMediaProjectFixture(nodeCount, 256 * 1024, { onRead: (path, bytes) => {
      readBytes += bytes
      if (/assets\/(images|videos)\//.test(path.replaceAll('\\', '/'))) mediaReads += 1
      peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed)
    } })
    try {
      for (const assetScope of ['all', 'active-board'] as const) {
        for (let run = 0; run < 3; run += 1) {
          readBytes = 0; mediaReads = 0; peakHeap = process.memoryUsage().heapUsed
          const startedAt = performance.now()
          const loaded = await loadProjectFromDirectory(fixture.directoryHandle, { assetScope } as Parameters<typeof loadProjectFromDirectory>[1])
          const elapsedMs = performance.now() - startedAt
          expect(loaded.snapshot.boards.reduce((count, board) => count + board.document.nodes.length, 0)).toBe(nodeCount)
          rows.push({ nodeCount, assetScope, run, elapsedMs, readBytes, mediaReads, imageCount: loaded.imageAssets.length, videoCount: loaded.videoAssets.length, returnedDataUrlChars: loaded.imageAssets.reduce((n, a) => n + Object.values(a.variants).reduce((s, v) => s + v.length, 0), 0) + loaded.videoAssets.reduce((n, a) => n + a.dataUrl.length + a.posterSrc.length, 0), sampledProcessHeapBytes: peakHeap })
        }
      }
    } finally { await fixture.cleanup() }
  }
  await writeFile(process.env.REFSPACE_MEDIA_BENCH_OUTPUT!, JSON.stringify({ recordedAt: new Date().toISOString(), platform: platform(), release: release(), cpu: cpus()[0]?.model, ramBytes: totalmem(), runtime: process.version, evidence: 'Mac local disk through Node File System Access adapter and jsdom; synthetic media bytes; warm-cache runs; process heap is not browser memory; excludes rendering, decode, UI interaction, shared folder and Windows device', rows }, null, 2))
}, 120_000)
