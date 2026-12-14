import { describe, expect, it, vi } from 'vitest'
import type { Node } from 'reactflow'
import { normalizeAudioProduction, type AudioProductionData } from './audioProductionTypes'
import { buildAudioCandidateOutput } from './audioProductionNodes'
import { buildAttachedAudioNode, fitAudioNodeSize, toStoredAudioNode } from './mediaNodeBuilders'
import { normalizePersistentNode } from './boardRuntimeSnapshot'
import { getDefaultFlowDocument, parseFlowDocumentInput, type StoredAudioNodeData } from './flowStorage'
import { audioMimeType, collectProjectAudioAssetIds } from './audioAssetStorage'
import { formatAudioTime, parseAudioTime, readWavPeaks } from './audioWaveform'

describe('audio production portable document and playback', () => {
  it('round-trips all three drafts, candidates and a pending request without storing callbacks', () => {
    const data = normalizeAudioProduction(null)
    data.kind = 'voice-design'; data.drafts.music.style = '钢琴'; data.drafts['sound-effects'].prompt = '雨声'; data.drafts['voice-design'].previewText = '你好'
    data.candidates = [{ id: 'candidate', assetId: 'audio-a', fileName: '雨.wav', relativePath: 'assets/files/audio-a.wav', kind: 'sound-effects' }]
    data.job = { id: 'request-a', providerId: 'future-api', kind: 'voice-design', status: 'running' }
    const document = { ...getDefaultFlowDocument('audio-board'), nodes: [{ id: 'production', type: 'audioProduction', position: { x: 0, y: 0 }, data }] }
    const parsed = parseFlowDocumentInput(document.id, JSON.parse(JSON.stringify(document)))
    expect(parsed?.nodes[0].type).toBe('audioProduction')
    expect(parsed?.nodes[0].data).toEqual(data)
    expect(normalizeAudioProduction({ ...data, onOpen: vi.fn() } as Partial<AudioProductionData>)).toEqual(data)
  })

  it('retains asset paths and missing-asset information through handler attachment, serialization and reload', () => {
    const node: Node<StoredAudioNodeData> = { id: 'audio', type: 'audioNode', position: { x: 0, y: 0 }, data: {
      title: '旧音频', assetId: 'audio-old', relativePath: 'assets/files/audio-old.mp3', audioSrc: 'blob:temporary',
      voiceId: 'old-voice', voiceOrigin: 'clone', productionKind: 'voice-design', migrationMissingAsset: { originalReference: 'old.mp3', reason: 'missing' }, duration: 20,
    } }
    const attached = buildAttachedAudioNode(node, { readOnly: false, groupedChildZIndex: 1, onTitleChange: vi.fn(), onEditStart: vi.fn(), onEditEnd: vi.fn() })
    const stored = toStoredAudioNode(attached)
    expect(stored.data).toMatchObject(node.data)
    const persistent = normalizePersistentNode(stored)
    expect(persistent.data).not.toHaveProperty('audioSrc')
    expect(persistent.data).toMatchObject({ assetId: 'audio-old', relativePath: 'assets/files/audio-old.mp3', voiceId: 'old-voice', migrationMissingAsset: node.data.migrationMissingAsset })
  })

  it('creates a deterministic node and edge once per audition without replacing previous audio', () => {
    const data = normalizeAudioProduction(null)
    data.candidates = [{ id: 'first', assetId: 'audio-first', fileName: '雨声.wav', kind: 'sound-effects', relativePath: 'assets/files/audio-first.wav' }]
    const source = { id: 'production', type: 'audioProduction', position: { x: 0, y: 0 }, data }
    const first = buildAudioCandidateOutput(source, 'first', { x: 120, y: 30 })!
    expect(first.node).toMatchObject({ type: 'audioNode', position: { x: 520, y: 30 }, data: { title: '雨声', assetId: 'audio-first', relativePath: 'assets/files/audio-first.wav' } })
    expect(first.edge).toMatchObject({ source: source.id, target: first.node.id, sourceHandle: 'right-source', targetHandle: 'left-target' })
    expect(buildAudioCandidateOutput({ ...source, data: first.sourceData }, 'first', source.position)).toBeNull()
    // Undo can restore the recipe before publication and recreate the same output identity.
    expect(buildAudioCandidateOutput(source, 'first', source.position)?.node.id).toBe(first.node.id)
    expect(fitAudioNodeSize().width).toBe(380)
  })

  it('includes unpublished auditions when collecting project audio resources', () => {
    const data = normalizeAudioProduction(null)
    data.candidates = [{ id: 'unpublished', assetId: 'audio-candidate', fileName: 'draft.wav', kind: 'music' }]
    const document = { ...getDefaultFlowDocument('board'), nodes: [{ id: 'recipe', type: 'audioProduction', position: { x: 0, y: 0 }, data }, { id: 'audio', type: 'audioNode', position: { x: 0, y: 0 }, data: { title: 'audio', assetId: 'audio-output' } }] }
    const project = { id: 'P', title: 'P', updatedAt: document.updatedAt, folders: [], boards: [{ document, summary: { id: 'board', title: 'board', updatedAt: document.updatedAt, pinned: false, order: 0, nodeCount: 2, edgeCount: 0, previewNodes: [] } }] }
    expect(collectProjectAudioAssetIds(project)).toEqual(['audio-candidate', 'audio-output'])
  })

  it.each([['02:03', 123], ['75:00', 4500], ['23', 23], ['00:60', null], ['-2', null], ['abc', null]])('parses playback location %s', (input, expected) => {
    expect(parseAudioTime(String(input))).toBe(expected)
  })
  it('formats durations without wrapping at an hour and recognizes extension-only Windows audio files', () => {
    expect(formatAudioTime(3665)).toBe('61:05')
    expect(formatAudioTime(NaN)).toBe('00:00')
    expect(audioMimeType({ name: 'sound.WAV', type: '' })).toBe('audio/wav')
    expect(audioMimeType({ name: 'secret.txt', type: 'text/plain' })).toBeUndefined()
  })
  it('reads bounded peaks from real PCM frames without requiring Web Audio', () => {
    const buffer = new ArrayBuffer(44 + 16000 * 2)
    const view = new DataView(buffer)
    const tag = (offset: number, value: string) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)))
    tag(0, 'RIFF'); view.setUint32(4, buffer.byteLength - 8, true); tag(8, 'WAVE'); tag(12, 'fmt '); view.setUint32(16, 16, true)
    view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 8000, true); view.setUint32(28, 16000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
    tag(36, 'data'); view.setUint32(40, 32000, true)
    for (let index = 0; index < 16000; index++) view.setInt16(44 + index * 2, index < 8000 ? 0 : 16384, true)
    const result = readWavPeaks(buffer)!
    expect(result.duration).toBe(2); expect(result.peaks.length).toBeLessThanOrEqual(4096)
    expect(result.peaks[0]).toBe(0); expect(result.peaks.at(-1)).toBe(.5)
    view.setUint32(40, 999999999, true)
    expect(readWavPeaks(buffer)).toBeNull()
  })
})
