import { getNodeDefinition } from './nodeCatalog'
import type {
  AIProvider,
  AssetRef,
  NodeExecutionContext,
  NodeExecutionResult,
  NodeHandler,
  ValidationIssue,
  WorkflowNode,
  WorkflowNodeKind,
} from './types'
import { ensureArray, isRecord } from './utils'

export type NodeHandlerRegistry = {
  getHandler: (kind: WorkflowNodeKind) => NodeHandler | null
  listHandlers: () => NodeHandler[]
  registerHandler: (handler: NodeHandler) => void
}

function assertNotAborted(signal: AbortSignal) {
  if (signal.aborted) {
    throw new DOMException('Execution aborted', 'AbortError')
  }
}

function pickTextValue(input: unknown): string {
  if (typeof input === 'string') {
    return input
  }

  if (Array.isArray(input)) {
    return input.map((value) => pickTextValue(value)).filter(Boolean).join('\n')
  }

  if (isRecord(input)) {
    if (typeof input.text === 'string') {
      return input.text
    }

    if (typeof input.summary === 'string') {
      return input.summary
    }
  }

  return typeof input === 'undefined' ? '' : JSON.stringify(input, null, 2)
}

function getRequestedProvider(node: WorkflowNode, getProvider: (providerId?: string) => AIProvider | null) {
  const configuredProviderId = typeof node.config.providerId === 'string' ? node.config.providerId : undefined
  return getProvider(configuredProviderId)
}

function isAssetRef(value: unknown): value is AssetRef {
  return isRecord(value) && typeof value.id === 'string' && typeof value.kind === 'string'
}

function buildLocalAnalysis(inputs: Record<string, unknown>, node: WorkflowNode): NodeExecutionResult {
  const sources = ensureArray(inputs.source)
  const instructions = pickTextValue(inputs.instructions)
  const summaryParts = sources.map((source) => pickTextValue(source)).filter((part) => part.length > 0)
  const summary = [instructions, ...summaryParts].filter(Boolean).join(' | ') || `${node.title ?? node.id} analysis`
  const keywords = summary
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fa5]+/i)
    .filter((value) => value.length > 2)
    .slice(0, 8)

  return {
    output: {
      analysis: {
        summary,
        keywords,
        sourceCount: sources.length,
      },
      summary,
      keywords,
    },
    meta: {
      provider: 'local-fallback',
    },
  }
}

async function runAnalysisNode(context: NodeExecutionContext): Promise<NodeExecutionResult> {
  assertNotAborted(context.signal)
  const provider = getRequestedProvider(context.node, context.runtime.getProvider)
  const sources = ensureArray(context.inputs.source)
  const videoSource = sources.find((source) => isRecord(source) && (source.asset || source.assetId || source.url))
  const instructions = pickTextValue(context.inputs.instructions)

  if (provider?.analyzeVideo && videoSource && isRecord(videoSource)) {
    const assetCandidate = videoSource.asset
    const asset = isAssetRef(assetCandidate) ? assetCandidate : undefined
    const providerResult = await provider.analyzeVideo(
      {
        asset,
        prompt: instructions || undefined,
        metadata: {
          nodeId: context.node.id,
        },
      },
      context.signal,
    )

    return {
      output: {
        analysis: providerResult,
        summary: providerResult.summary,
        keywords: providerResult.keywords,
      },
      meta: {
        provider: provider.id,
      },
    }
  }

  return buildLocalAnalysis(context.inputs, context.node)
}

async function runPromptNode(context: NodeExecutionContext): Promise<NodeExecutionResult> {
  assertNotAborted(context.signal)
  const provider = getRequestedProvider(context.node, context.runtime.getProvider)
  const analysis = context.inputs.analysis
  const instructions = pickTextValue(context.inputs.instructions)
  const summary = pickTextValue(analysis)
  const localPrompt = [instructions, summary].filter(Boolean).join('\n\n').trim()

  if (provider?.generateText) {
    const providerResult = await provider.generateText(
      {
        prompt: `Create an image-generation prompt using this analysis:\n${localPrompt}`,
        model: typeof context.node.config.model === 'string' ? context.node.config.model : undefined,
        context: {
          nodeId: context.node.id,
        },
      },
      context.signal,
    )

    return {
      output: {
        prompt: providerResult.text,
        negativePrompt: typeof context.node.config.negativePrompt === 'string' ? context.node.config.negativePrompt : '',
      },
      meta: {
        provider: provider.id,
      },
    }
  }

  return {
    output: {
      prompt: localPrompt,
      negativePrompt: typeof context.node.config.negativePrompt === 'string' ? context.node.config.negativePrompt : '',
    },
    meta: {
      provider: 'local-fallback',
    },
  }
}

async function runImageGenNode(context: NodeExecutionContext): Promise<NodeExecutionResult> {
  assertNotAborted(context.signal)
  const provider = getRequestedProvider(context.node, context.runtime.getProvider)
  const prompt = pickTextValue(context.inputs.prompt)

  if (provider?.generateImage) {
    const providerResult = await provider.generateImage(
      {
        prompt,
        model: typeof context.node.config.model === 'string' ? context.node.config.model : undefined,
        size: typeof context.node.config.size === 'string' ? context.node.config.size : undefined,
        metadata: {
          nodeId: context.node.id,
        },
      },
      context.signal,
    )

    return {
      output: {
        image: providerResult.asset,
        asset: providerResult.asset,
      },
      meta: {
        provider: provider.id,
      },
    }
  }

  const fallbackAsset = {
    id: `generated-${context.node.id}`,
    kind: 'image' as const,
    url: `mock://generated/${context.node.id}`,
    metadata: {
      prompt,
    },
  }

  return {
    output: {
      image: fallbackAsset,
      asset: fallbackAsset,
    },
    meta: {
      provider: 'local-fallback',
    },
  }
}

async function runExportNode(context: NodeExecutionContext): Promise<NodeExecutionResult> {
  assertNotAborted(context.signal)
  const content = ensureArray(context.inputs.content)

  return {
    output: {
      export: {
        exportedAt: Date.now(),
        items: content,
        format: typeof context.node.config.format === 'string' ? context.node.config.format : 'json',
      },
    },
  }
}

function createPassthroughHandler(kind: WorkflowNodeKind): NodeHandler {
  return {
    kind,
    validate(node) {
      return getNodeDefinition(node.kind).validateConfig?.(node) ?? []
    },
    async execute(context) {
      assertNotAborted(context.signal)

      if (kind === 'text') {
        return {
          output: {
            text: typeof context.node.config.text === 'string' ? context.node.config.text : '',
          },
        }
      }

      if (kind === 'video') {
        return {
          output: {
            video: {
              assetId: context.node.config.assetId,
              posterSrc: context.node.config.posterSrc,
              duration: context.node.config.duration,
              naturalWidth: context.node.config.naturalWidth,
              naturalHeight: context.node.config.naturalHeight,
            },
          },
        }
      }

      if (kind === 'image') {
        return {
          output: {
            image: {
              assetId: context.node.config.assetId,
              imageSrc: context.node.config.imageSrc,
              naturalWidth: context.node.config.naturalWidth,
              naturalHeight: context.node.config.naturalHeight,
            },
          },
        }
      }

      return {
        output: {
          [kind]: context.node.config,
        },
      }
    },
  }
}

export function createNodeHandlerRegistry(initialHandlers: NodeHandler[] = []): NodeHandlerRegistry {
  const handlersByKind = new Map(initialHandlers.map((handler) => [handler.kind, handler]))

  return {
    getHandler(kind) {
      return handlersByKind.get(kind) ?? null
    },
    listHandlers() {
      return Array.from(handlersByKind.values())
    },
    registerHandler(handler) {
      handlersByKind.set(handler.kind, handler)
    },
  }
}

function validateWithDefinition(node: WorkflowNode): ValidationIssue[] {
  return getNodeDefinition(node.kind).validateConfig?.(node) ?? []
}

export function createBuiltinNodeHandlerRegistry() {
  return createNodeHandlerRegistry([
    {
      ...createPassthroughHandler('text'),
      validate: validateWithDefinition,
    },
    {
      ...createPassthroughHandler('video'),
      validate: validateWithDefinition,
    },
    {
      ...createPassthroughHandler('image'),
      validate: validateWithDefinition,
    },
    {
      kind: 'analysis',
      validate: validateWithDefinition,
      execute: runAnalysisNode,
    },
    {
      kind: 'prompt',
      validate: validateWithDefinition,
      execute: runPromptNode,
    },
    {
      kind: 'image-gen',
      validate: validateWithDefinition,
      execute: runImageGenNode,
    },
    {
      kind: 'export',
      validate: validateWithDefinition,
      execute: runExportNode,
    },
  ])
}
