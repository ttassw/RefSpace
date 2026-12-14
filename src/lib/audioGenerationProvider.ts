import type { AudioProductionDraft, AudioProductionKind } from './audioProductionTypes'

export type AudioGenerationRequest = { kind: AudioProductionKind; draft: AudioProductionDraft; idempotencyKey: string }
export type AudioGenerationResult = { file: File; duration?: number; voiceId?: string }
export interface AudioGenerationProvider {
  id: string
  label: string
  capabilities: { kinds: AudioProductionKind[]; loop?: boolean; lyrics?: boolean; cancel?: boolean }
  // Adapters must keep credentials in their bridge/server and never auto-replay a generation POST.
  submit(request: AudioGenerationRequest, signal: AbortSignal): Promise<{ id: string }>
  getStatus(id: string, signal: AbortSignal): Promise<'queued' | 'running' | 'succeeded' | 'failed'>
  getResult(id: string, signal: AbortSignal): Promise<AudioGenerationResult>
  cancel?(id: string): Promise<void>
}

let provider: AudioGenerationProvider | null = null
// The workbench is intentionally unconfigured until an actual vendor adapter is supplied.
export function configureAudioGenerationProvider(next: AudioGenerationProvider | null) { provider = next }
export function getAudioGenerationProvider() { return provider }
