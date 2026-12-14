import { createAssetStore } from './assetStore'
import { createDocumentStore } from './documentStore'
import { createExecutionEngine } from './engine'
import { createExecutionQueueStore } from './executionQueueStore'
import { createBuiltinNodeHandlerRegistry } from './handlers'
import { createProviderStore } from './providerStore'
import { createRuntimeStore } from './runtimeStore'
import type { AIProvider, WorkflowDocument } from './types'

export function createMvpWorkflowDocument(): WorkflowDocument {
  return {
    id: 'mvp-workflow',
    version: 1,
    nodesById: {
      brief: {
        id: 'brief',
        kind: 'text',
        title: 'Creative Brief',
        config: {
          text: 'Design a cinematic poster for a cyberpunk courier at dusk.',
        },
      },
      sourceVideo: {
        id: 'sourceVideo',
        kind: 'video',
        title: 'Reference Video',
        config: {
          assetId: 'video-ref-1',
          duration: 12,
          posterSrc: 'mock://poster/sourceVideo',
          naturalWidth: 1920,
          naturalHeight: 1080,
        },
      },
      analysis: {
        id: 'analysis',
        kind: 'analysis',
        title: 'Scene Analysis',
        config: {
          providerId: 'mock-ai',
        },
      },
      prompt: {
        id: 'prompt',
        kind: 'prompt',
        title: 'Prompt Builder',
        config: {
          providerId: 'mock-ai',
          negativePrompt: 'low quality, blurry',
        },
      },
      imageGen: {
        id: 'imageGen',
        kind: 'image-gen',
        title: 'Poster Generator',
        config: {
          providerId: 'mock-ai',
          model: 'image-01',
          size: '1536x1024',
        },
      },
      export: {
        id: 'export',
        kind: 'export',
        title: 'Export Bundle',
        config: {
          format: 'json',
        },
      },
    },
    edgesById: {
      'brief-to-analysis': {
        id: 'brief-to-analysis',
        sourceNodeId: 'brief',
        sourcePortId: 'text',
        targetNodeId: 'analysis',
        targetPortId: 'instructions',
      },
      'video-to-analysis': {
        id: 'video-to-analysis',
        sourceNodeId: 'sourceVideo',
        sourcePortId: 'video',
        targetNodeId: 'analysis',
        targetPortId: 'source',
      },
      'analysis-to-prompt': {
        id: 'analysis-to-prompt',
        sourceNodeId: 'analysis',
        sourcePortId: 'analysis',
        targetNodeId: 'prompt',
        targetPortId: 'analysis',
      },
      'brief-to-prompt': {
        id: 'brief-to-prompt',
        sourceNodeId: 'brief',
        sourcePortId: 'text',
        targetNodeId: 'prompt',
        targetPortId: 'instructions',
      },
      'prompt-to-image': {
        id: 'prompt-to-image',
        sourceNodeId: 'prompt',
        sourcePortId: 'prompt',
        targetNodeId: 'imageGen',
        targetPortId: 'prompt',
      },
      'image-to-export': {
        id: 'image-to-export',
        sourceNodeId: 'imageGen',
        sourcePortId: 'asset',
        targetNodeId: 'export',
        targetPortId: 'content',
      },
      'prompt-to-export': {
        id: 'prompt-to-export',
        sourceNodeId: 'prompt',
        sourcePortId: 'prompt',
        targetNodeId: 'export',
        targetPortId: 'content',
      },
    },
  }
}

export function createMockAiProvider(): AIProvider {
  return {
    id: 'mock-ai',
    label: 'Mock AI Provider',
    async generateText(input) {
      return {
        text: `Prompt: ${input.prompt}`,
      }
    },
    async analyzeVideo() {
      return {
        summary: 'A neon-lit courier rides through wet streets at dusk.',
        keywords: ['cyberpunk', 'courier', 'dusk', 'neon', 'rain'],
      }
    },
    async generateImage(input) {
      return {
        asset: {
          id: 'mock-generated-image',
          kind: 'image',
          url: `mock://image/${encodeURIComponent(input.prompt)}`,
          metadata: {
            prompt: input.prompt,
          },
        },
      }
    },
  }
}

export function createMvpExecutionEnvironment() {
  const documentStore = createDocumentStore(createMvpWorkflowDocument())
  const runtimeStore = createRuntimeStore()
  const queueStore = createExecutionQueueStore(2)
  const providerStore = createProviderStore([createMockAiProvider()])
  const assetStore = createAssetStore([
    {
      id: 'video-ref-1',
      kind: 'video',
      url: 'mock://video/video-ref-1',
      duration: 12,
      width: 1920,
      height: 1080,
    },
  ])
  const handlerRegistry = createBuiltinNodeHandlerRegistry()
  const engine = createExecutionEngine({
    documentStore,
    runtimeStore,
    queueStore,
    providerStore,
    assetStore,
    handlerRegistry,
  })

  return {
    documentStore,
    runtimeStore,
    queueStore,
    providerStore,
    assetStore,
    handlerRegistry,
    engine,
  }
}
