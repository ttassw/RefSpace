export type AudioProductionKind = 'sound-effects' | 'music' | 'voice-design'
export const audioProductionKinds: AudioProductionKind[] = ['sound-effects', 'music', 'voice-design']
export const audioProductionLabels: Record<AudioProductionKind, string> = { 'sound-effects': 'AI 音效', music: 'AI 音乐', 'voice-design': 'AI 音色设计' }
export type AudioProductionDraft = {
  prompt: string
  duration: number
  loop: boolean
  style: string
  instruments: string
  instrumental: boolean
  accent: string
  emotion: string
  previewText: string
}
export type AudioCandidate = {
  id: string
  assetId: string
  fileName: string
  relativePath?: string
  kind: AudioProductionKind
  duration?: number
  voiceId?: string
  publishedNodeId?: string
}
export type AudioProductionJob = {
  id: string
  providerId: string
  kind: AudioProductionKind
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  error?: string
}
export type AudioProductionData = {
  title: string
  kind: AudioProductionKind
  drafts: Record<AudioProductionKind, AudioProductionDraft>
  candidates: AudioCandidate[]
  job?: AudioProductionJob
}
export type AudioProductionNodeData = AudioProductionData & { onOpen?: () => void; readOnly?: boolean }

function text(input: unknown, max = 8000) { return typeof input === 'string' ? input.slice(0, max) : '' }
export function normalizeAudioKind(input: unknown): AudioProductionKind {
  return input === 'music' || input === 'voice-design' ? input : 'sound-effects'
}
export function normalizeAudioProduction(input?: Partial<AudioProductionData> | null): AudioProductionData {
  const drafts = Object.fromEntries(audioProductionKinds.map(kind => {
    const draft = input?.drafts?.[kind]
    return [kind, {
      prompt: text(draft?.prompt), duration: Math.max(1, Math.min(3600, Number(draft?.duration) || (kind === 'music' ? 60 : 10))),
      loop: draft?.loop === true, style: text(draft?.style, 1000), instruments: text(draft?.instruments, 1000), instrumental: draft?.instrumental !== false,
      accent: text(draft?.accent, 500), emotion: text(draft?.emotion, 500), previewText: text(draft?.previewText, 4000),
    }]
  })) as Record<AudioProductionKind, AudioProductionDraft>
  const candidates: AudioCandidate[] = Array.isArray(input?.candidates) ? input.candidates
    .filter(candidate => candidate && typeof candidate.id === 'string' && typeof candidate.assetId === 'string' && candidate.assetId.trim())
    .map(candidate => ({ id: candidate.id, assetId: candidate.assetId, fileName: text(candidate.fileName, 255), kind: normalizeAudioKind(candidate.kind), relativePath: candidate.relativePath ? text(candidate.relativePath, 1000) : undefined,
      duration: Number.isFinite(candidate.duration) && Number(candidate.duration) > 0 ? candidate.duration : undefined,
      voiceId: candidate.voiceId ? text(candidate.voiceId, 500) : undefined, publishedNodeId: candidate.publishedNodeId ? text(candidate.publishedNodeId, 200) : undefined })) : []
  const job = input?.job
  return {
    title: text(input?.title, 80) || '音频制作', kind: normalizeAudioKind(input?.kind), drafts, candidates,
    ...(job && typeof job.id === 'string' && typeof job.providerId === 'string' ? { job: { id: job.id, providerId: job.providerId, kind: normalizeAudioKind(job.kind),
      status: ['queued', 'running', 'succeeded', 'failed'].includes(job.status) ? job.status : 'failed', error: job.error ? text(job.error, 1000) : undefined } as AudioProductionJob } : {}),
  }
}
