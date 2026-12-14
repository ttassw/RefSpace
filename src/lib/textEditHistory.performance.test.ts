import { writeFile } from 'node:fs/promises'
import { cpus, platform } from 'node:os'
import { expect, it } from 'vitest'
import { appendContentHistoryEntry, createNodeDataHistoryEntry, type ContentHistoryEntry } from './textEditHistory'

it.skipIf(!process.env.REFSPACE_HISTORY_BENCH_OUTPUT)('measures retained history payload for 100/500/1000 mixed nodes', async () => {
  const rows = []
  for (const nodeCount of [100, 500, 1000]) {
    const nodes = Array.from({ length: nodeCount }, (_, n) => ({
      id: `node-${n}`, type: ['editableText', 'imageNode', 'videoNode', 'diagramNode'][n % 4],
      position: { x: n * 300, y: 0 },
      data: n % 4 === 0 ? { title: 'Text', contentHtml: `<p>${'原文'.repeat(256)}</p>`, promptBlocks: [{ id: `block-${n}`, contentHtml: `<p>${'原文'.repeat(256)}</p>` }] }
        : { title: 'Media/diagram', assetId: `asset-${n}` },
    }))
    let data: Record<string, unknown> = nodes[0].data
    const snapshots = []
    const snapshotStarted = performance.now()
    for (let edit = 0; edit < 50; edit++) {
      // Conservative baseline: already-normalized stored data, no DOM sanitizing or edges.
      snapshots.push({ title: 'Board', canvasColor: 'mist', nodes: nodes.map((node, index) => ({ ...node, data: { ...(index === 0 ? data : node.data) } })), edges: [] })
      const html = `<p>Edit ${edit}</p>`
      data = { ...data, contentHtml: html, promptBlocks: [{ id: 'block-0', contentHtml: html }] }
    }
    const snapshotCreationMs = performance.now() - snapshotStarted
    data = nodes[0].data
    let separate: ContentHistoryEntry[] = []
    let continuous: ContentHistoryEntry[] = []
    const deltaStarted = performance.now()
    for (let edit = 0; edit < 50; edit++) {
      const html = `<p>Edit ${edit}</p>`
      const patch = { contentHtml: html, promptBlocks: [{ id: 'block-0', contentHtml: html }] }
      const entry = createNodeDataHistoryEntry(nodes[0].id, data, patch, { group: edit, recordedAt: edit * 100, mergeKey: 'text-content' })!
      separate = appendContentHistoryEntry(separate, entry, 50)
      continuous = appendContentHistoryEntry(continuous, { ...entry, group: 0 }, 50)
      data = { ...data, ...patch }
    }
    const deltaCreationMs = performance.now() - deltaStarted
    const serializedSnapshotBytes = Buffer.byteLength(JSON.stringify(snapshots))
    const serializedDeltaBytes = Buffer.byteLength(JSON.stringify(separate))
    expect(separate).toHaveLength(50); expect(continuous).toHaveLength(1)
    expect(serializedDeltaBytes).toBeLessThan(serializedSnapshotBytes * 0.05)
    rows.push({ nodeCount, separateEdits: 50, snapshotNodeRecords: nodeCount * 50,
      deltaNodeRecords: 50, continuousEditEntries: continuous.length,
      serializedSnapshotBytes, serializedDeltaBytes,
      payloadReductionPercent: 100 * (1 - serializedDeltaBytes / serializedSnapshotBytes),
      snapshotCreationMs, deltaCreationMs,
    })
  }
  await writeFile(process.env.REFSPACE_HISTORY_BENCH_OUTPUT!, JSON.stringify({ recordedAt: new Date().toISOString(), platform: platform(), cpu: cpus()[0]?.model, runtime: process.version,
    evidence: 'Synthetic stored-data history payload and creation time only. Baseline omits DOM normalization, callbacks and edges. Serialized bytes and node-record counts are not physical heap, frame-rate, end-to-end editor latency, native macOS/Windows or SMB evidence. Strings can be shared by the JS engine. Timing is a single warm process run and not a performance acceptance gate.', rows }, null, 2))
})
