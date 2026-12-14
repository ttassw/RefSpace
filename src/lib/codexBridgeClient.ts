import type { CodexNodeData } from './codexNodeTypes'
import { bridgeRequest } from './bridgeRuntimeConfig'

export type CodexBridgeStatus = {
  connected: boolean
  bridgeUrl?: string
  cliPath?: string | null
  cliVersion?: string | null
  authStatus?: string | null
  model?: string | null
  error?: string
}

export type CodexBridgeRunPayload = {
  nodeData: CodexNodeData
  upstreamMarkdown: string
  upstreamImages?: CodexBridgeInputImage[]
}

export type CodexBridgeInputImage = {
  nodeId: string
  title?: string
  dataUrl: string
  mimeType?: string
}

export type CodexBridgeGeneratedImage = {
  path: string
  url: string
  mimeType?: string
  title?: string
  prompt?: string
}

export type CodexBridgeRunResult = {
  text: string
  stderr?: string
  images?: CodexBridgeGeneratedImage[]
}

const bridgeBaseUrl = 'http://127.0.0.1:3212'

function codexRequest<T>(pathname: string, init?: RequestInit & { timeoutMs?: number; retryDelaysMs?: number[] }) {
  return bridgeRequest<T>(pathname, {
    bridgeName: 'codex',
    defaultBaseUrl: bridgeBaseUrl,
    ...init,
  })
}

export function getCodexBridgeBaseUrl() {
  return bridgeBaseUrl
}

export async function getCodexStatus() {
  return codexRequest<CodexBridgeStatus>('/status', {
    retryDelaysMs: [250, 500],
    timeoutMs: 5000,
  })
}

export async function generateCodexNodeOutput(payload: CodexBridgeRunPayload) {
  return codexRequest<CodexBridgeRunResult>('/run', {
    method: 'POST',
    body: JSON.stringify(payload),
    timeoutMs: 20 * 60 * 1000,
  })
}
