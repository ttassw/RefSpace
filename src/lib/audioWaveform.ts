export type AudioWaveform = { duration: number; peaks: number[] }
const pending = new Map<string, Promise<AudioWaveform>>()
let decodeTail: Promise<unknown> = Promise.resolve()

export function formatAudioTime(seconds: number) {
  const value = Math.floor(Math.max(0, Number.isFinite(seconds) ? seconds : 0))
  return `${Math.floor(value / 60).toString().padStart(2, '0')}:${(value % 60).toString().padStart(2, '0')}`
}
export function parseAudioTime(input: string) {
  if (!/^\d+(?::[0-5]\d)?$/.test(input.trim())) return null
  const parts = input.trim().split(':').map(Number)
  return parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0]
}

// PCM WAV peaks need no decoded AudioBuffer, even for a long recording.
export function readWavPeaks(buffer: ArrayBuffer): AudioWaveform | null {
  const view = new DataView(buffer)
  const tag = (offset: number) => String.fromCharCode(...new Uint8Array(buffer, offset, 4))
  if (buffer.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null
  let format = 0, channels = 0, sampleRate = 0, bits = 0, alignment = 0, dataOffset = 0, dataLength = 0
  for (let offset = 12; offset + 8 <= buffer.byteLength;) {
    const length = view.getUint32(offset + 4, true)
    if (offset + 8 + length > buffer.byteLength) return null
    if (tag(offset) === 'fmt ' && length >= 16) {
      format = view.getUint16(offset + 8, true); channels = view.getUint16(offset + 10, true)
      sampleRate = view.getUint32(offset + 12, true); alignment = view.getUint16(offset + 20, true); bits = view.getUint16(offset + 22, true)
    }
    if (tag(offset) === 'data') { dataOffset = offset + 8; dataLength = length }
    offset += 8 + length + length % 2
  }
  if (!channels || !sampleRate || !alignment || !dataOffset || ![1, 3].includes(format) || ![8, 16, 24, 32].includes(bits) || alignment !== channels * bits / 8 || (format === 3 && bits !== 32)) return null
  const frames = Math.floor(dataLength / alignment)
  if (!frames) return null
  const peaks = new Array<number>(Math.min(4096, frames)).fill(0)
  // At most ~2 million sampled frames; the envelope remains bounded for very long files.
  const step = Math.max(1, Math.floor(frames / 2_000_000))
  for (let frame = 0; frame < frames; frame += step) {
    const bin = Math.min(peaks.length - 1, Math.floor(frame * peaks.length / frames))
    for (let channel = 0; channel < channels; channel++) {
      const offset = dataOffset + frame * alignment + channel * bits / 8
      const value = format === 3 ? view.getFloat32(offset, true) : bits === 8 ? (view.getUint8(offset) - 128) / 128 : bits === 16 ? view.getInt16(offset, true) / 32768 : bits === 32 ? view.getInt32(offset, true) / 2147483648 : ((view.getUint8(offset) | view.getUint8(offset + 1) << 8 | view.getInt8(offset + 2) << 16) / 8388608)
      peaks[bin] = Math.max(peaks[bin], Math.min(1, Math.abs(value)))
    }
  }
  return { duration: frames / sampleRate, peaks }
}

async function peakCache(key: string, value?: AudioWaveform): Promise<AudioWaveform | undefined> {
  if (!globalThis.indexedDB) return undefined
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('refspace-audio-waveforms', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('peaks')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('peaks', value ? 'readwrite' : 'readonly')
      const request = value ? transaction.objectStore('peaks').put(value, key) : transaction.objectStore('peaks').get(key)
      let result: AudioWaveform | undefined
      request.onsuccess = () => { result = value ?? request.result }
      transaction.oncomplete = () => resolve(result)
      transaction.onerror = transaction.onabort = () => reject(transaction.error)
    })
  } finally { database.close() }
}

async function decode(src: string, knownDuration: number, signal: AbortSignal) {
  const response = await fetch(src, { signal })
  if (!response.ok) throw new Error('音频文件读取失败。')
  const buffer = await response.arrayBuffer()
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  const wav = readWavPeaks(buffer)
  if (wav) return wav
  // 8 kHz is enough for an envelope. Do not decode an unbounded compressed recording.
  if (!knownDuration || knownDuration > 900 || buffer.byteLength > 32 * 1024 * 1024) throw new Error('超过 15 分钟或 32 MB 的压缩音频可播放和定位；请转为 WAV 显示波形。')
  const context = new OfflineAudioContext(2, 1, 8000)
  const audio = await context.decodeAudioData(buffer)
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  const peaks = new Array<number>(Math.min(4096, audio.length)).fill(0)
  for (let channel = 0; channel < audio.numberOfChannels; channel++) {
    const samples = audio.getChannelData(channel)
    for (let index = 0; index < samples.length; index++) {
      const bin = Math.min(peaks.length - 1, Math.floor(index * peaks.length / samples.length))
      peaks[bin] = Math.max(peaks[bin], Math.abs(samples[index]))
    }
  }
  return { duration: audio.duration, peaks }
}

export async function loadAudioWaveform(key: string, src: string, duration: number, signal: AbortSignal): Promise<AudioWaveform> {
  const cached = await peakCache(key).catch(() => undefined)
  if (cached) return cached
  const previous = pending.get(key)
  if (previous) {
    try { return await previous } catch (error) {
      // Another view may have closed while decoding this shared asset.
      if (signal.aborted || !(error instanceof DOMException) || error.name !== 'AbortError') throw error
      if (pending.get(key) === previous) pending.delete(key)
      return loadAudioWaveform(key, src, duration, signal)
    }
  }
  const operation = decodeTail.catch(() => undefined).then(() => {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
    return decode(src, duration, signal)
  }).then(async result => { await peakCache(key, result).catch(() => undefined); return result })
  pending.set(key, operation)
  decodeTail = operation
  try { return await operation } finally { if (pending.get(key) === operation) pending.delete(key) }
}
