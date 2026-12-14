import type { StoredFlowDocument } from './flowStorage'
import { bridgeRequest } from './bridgeRuntimeConfig'

export type AnytypeBridgeStatus = {
  connected: boolean
  anytypeVersion?: string
  baseUrl?: string
  appName?: string
}

export type AnytypeSpace = {
  id: string
  name: string
}

export type AnytypeSyncPayload = {
  flowId: string
  title: string
  directUrl: string
  embedUrl: string
  previewImageDataUrl?: string
  spaceId: string
  objectId?: string
  document: StoredFlowDocument
}

export type AnytypeSyncResult = {
  objectId: string
  spaceId: string
  title: string
  syncedAt: string
  preview?: { status: 'not-included'; reason: 'durable-upload-unavailable' }
  warnings?: string[]
}

const bridgeBaseUrl = 'http://127.0.0.1:3210'

function anytypeRequest<T>(pathname: string, init?: RequestInit & { timeoutMs?: number; retryDelaysMs?: number[] }) {
  return bridgeRequest<T>(pathname, {
    bridgeName: 'anytype',
    defaultBaseUrl: bridgeBaseUrl,
    ...init,
  })
}

export function getAnytypeBridgeBaseUrl() {
  return bridgeBaseUrl
}

export async function getAnytypeStatus() {
  return anytypeRequest<AnytypeBridgeStatus>('/status', {
    retryDelaysMs: [250, 500],
    timeoutMs: 5000,
  })
}

export async function startAnytypeAuth() {
  return anytypeRequest<{ challengeId: string; anytypeVersion?: string }>('/auth/start', {
    method: 'POST',
    timeoutMs: 30000,
  })
}

export async function completeAnytypeAuth(challengeId: string, code: string) {
  return anytypeRequest<AnytypeBridgeStatus>('/auth/complete', {
    method: 'POST',
    body: JSON.stringify({ challengeId, code }),
    timeoutMs: 30000,
  })
}

export async function listAnytypeSpaces() {
  const response = await anytypeRequest<{ spaces: AnytypeSpace[] }>('/spaces', {
    timeoutMs: 30000,
  })
  return response.spaces
}

export async function syncFlowToAnytype(payload: AnytypeSyncPayload) {
  return anytypeRequest<AnytypeSyncResult>('/sync', {
    method: 'POST',
    body: JSON.stringify(payload),
    timeoutMs: 60000,
  })
}
