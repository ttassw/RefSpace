import type { CodexNodeData } from './codexNodeTypes'
import {
  generateCodexNodeOutput,
  getCodexBridgeBaseUrl,
  type CodexBridgeInputImage,
  type CodexBridgeGeneratedImage,
} from './codexBridgeClient'
import { BridgeRequestError } from './bridgeRuntimeConfig'
import { validateJobsJsonl } from './validateJobsJsonl'

export type RunCodexNodeParams = {
  nodeData: CodexNodeData
  upstreamMarkdown: string
  upstreamImages?: CodexBridgeInputImage[]
}

export type RunCodexNodeResult = {
  ok: boolean
  outputText?: string
  images?: CodexBridgeGeneratedImage[]
  error?: string
}

export async function runCodexNode(params: RunCodexNodeParams): Promise<RunCodexNodeResult> {
  const { nodeData, upstreamMarkdown } = params

  try {
    const result = await generateCodexNodeOutput({
      nodeData,
      upstreamMarkdown,
      upstreamImages: params.upstreamImages,
    })
    const outputText = result.text.trim()

    if (nodeData.outputType === 'image') {
      if (!Array.isArray(result.images) || result.images.length === 0) {
        return {
          ok: false,
          error: outputText
            ? `Codex CLI completed but did not return generated image files.\n${outputText}`
            : 'Codex CLI completed but did not return generated image files.',
        }
      }

      return {
        ok: true,
        outputText,
        images: result.images,
      }
    }

    if (!outputText) {
      return {
        ok: false,
        error: 'Codex CLI completed without output.',
      }
    }

    if (nodeData.outputType !== 'jobs_jsonl') {
      return {
        ok: true,
        outputText,
      }
    }

    const validation = validateJobsJsonl(outputText)

    if (!validation.ok) {
      return {
        ok: false,
        error: validation.errors.join('\n'),
      }
    }

    return {
      ok: true,
      outputText,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Codex bridge request failed.'
    const bridgeUnavailable =
      (error instanceof BridgeRequestError && (error.code === 'network' || error.code === 'timeout')) ||
      message === 'Failed to fetch' ||
      message.includes('NetworkError') ||
      message.includes('ECONNREFUSED')
    const bridgeAuthFailed = error instanceof BridgeRequestError && (error.status === 401 || error.status === 403)

    return {
      ok: false,
      error: bridgeAuthFailed
        ? `Codex bridge authentication failed (${getCodexBridgeBaseUrl()}).`
        : bridgeUnavailable
          ? `Codex bridge is not connected (${getCodexBridgeBaseUrl()}). The whiteboard can continue running.`
          : message,
    }
  }
}
