import { useCallback, useLayoutEffect, useRef } from 'react'
import type { Edge, Node } from 'reactflow'
import { collectUpstreamContext } from '../lib/collectUpstreamContext'
import { collectCodexImageInputAssetIds, collectCodexImageInputs } from '../lib/collectCodexImageInputs'
import { getCodexOutputNodeTitle, normalizeStoredCodexNodeData, type StoredCodexNodeData } from '../lib/codexNodeTypes'
import { buildCodexOutputImageNodes } from '../lib/createImageNodesFromCodexOutput'
import { buildCodexOutputTextNode } from '../lib/createTextNodeFromCodexOutput'
import { createCodexImageOutputs } from '../lib/generateCodexImageOutput'
import { getImageAssets, type StoredImageAssetRecord } from '../lib/imageAssetStorage'
import { currentSaveSessionId, isCurrentSaveSession } from '../lib/projectSaveSession'
import { runCodexNode } from '../lib/runCodexNode'
import type { StoredNodeData } from '../lib/flowStorage'

export type CodexExecutionOutput = {
  nodeId: string
  finishedAt: string
  nodes: Array<Node<StoredNodeData>>
  edges: Edge[]
  imageAssetIds: string[]
}

type ControllerOptions = {
  projectId: string
  boardId: string
  sourceEpoch: number
  isReadonly: boolean
  nodes: Node[]
  edges: Edge[]
  readImageAssets: () => Record<string, StoredImageAssetRecord>
  ensureImageAssets?: (ids: readonly string[]) => Promise<StoredImageAssetRecord[]>
  onImageAssets: (assets: Record<string, StoredImageAssetRecord>) => void
  onStart: (nodeId: string) => void
  onFailure: (nodeId: string, error: string, finishedAt: string) => void
  onOutput: (output: CodexExecutionOutput) => void
}

function inputSignature(data: StoredCodexNodeData) {
  return JSON.stringify([data.instruction, data.mode, data.outputType, data.textOptions, data.jobOptions, data.imageOptions])
}

// A stored running flag is not a live request after a source reload or editor remount.
export function restoreCodexNodeAfterSessionEnd(data: StoredCodexNodeData): StoredCodexNodeData {
  return data.status === 'running'
    ? { ...data, status: 'failed', error: '上次执行结果未接回此白板。请确认外部任务状态后手动重试。' }
    : data
}

// Owns the external execution lifecycle; the editor owns history, nodes and persistence.
export function useCodexNodeController(options: ControllerOptions) {
  const currentRef = useRef(options)
  const lifetimeRef = useRef({ alive: false })
  const pendingRef = useRef(new Map<string, { signature: string; sessionId: string }>())
  const { projectId, boardId, sourceEpoch, isReadonly } = options

  useLayoutEffect(() => {
    const lifetime = { alive: true }
    const pending = pendingRef.current
    lifetimeRef.current = lifetime
    return () => {
      lifetime.alive = false
      pending.clear()
    }
  }, [projectId, boardId, sourceEpoch, isReadonly])

  useLayoutEffect(() => {
    currentRef.current = options
    // Deletion or input changes invalidate the operation even if undo restores it later.
    for (const [nodeId, operation] of pendingRef.current) {
      const node = options.nodes.find(node => node.id === nodeId && node.type === 'codexNode')
      if (!node || inputSignature(normalizeStoredCodexNodeData(node.data)) !== operation.signature) {
        pendingRef.current.delete(nodeId)
      }
    }
  })

  const isPending = useCallback((nodeId: string) => {
    const operation = pendingRef.current.get(nodeId)
    return lifetimeRef.current.alive && !!operation && isCurrentSaveSession(currentRef.current.projectId, operation.sessionId)
  }, [])

  const runNode = useCallback(async (nodeId: string) => {
    const context = currentRef.current
    const source = context.nodes.find(node => node.id === nodeId && node.type === 'codexNode')
    if (context.isReadonly || !source) return

    const lifetime = lifetimeRef.current
    const sessionId = currentSaveSessionId()
    if (!lifetime.alive || !isCurrentSaveSession(context.projectId, sessionId)) return
    if (pendingRef.current.get(nodeId)?.sessionId === sessionId) return
    const sourceData = normalizeStoredCodexNodeData(source.data)
    const signature = inputSignature(sourceData)
    const operation = { signature, sessionId }
    pendingRef.current.set(nodeId, operation)
    const isCurrent = () => {
      const current = currentRef.current
      const node = current.nodes.find(item => item.id === nodeId && item.type === 'codexNode')
      return lifetime.alive && pendingRef.current.get(nodeId) === operation &&
        isCurrentSaveSession(context.projectId, sessionId) &&
        current.projectId === context.projectId && current.boardId === context.boardId &&
        current.sourceEpoch === context.sourceEpoch && !current.isReadonly && !!node &&
        inputSignature(normalizeStoredCodexNodeData(node.data)) === signature
    }
    const fail = (message: string) => {
      if (isCurrent()) currentRef.current.onFailure(nodeId, message, new Date().toISOString())
    }

    try {
      context.onStart(nodeId)
      const upstreamContext = collectUpstreamContext({ nodes: context.nodes, edges: context.edges, codexNodeId: nodeId })
      let inputImageAssets = context.readImageAssets()
      const missing = collectCodexImageInputAssetIds(upstreamContext)
        .filter(assetId => !inputImageAssets[assetId])
      if (missing.length > 0) {
        const loaded = context.ensureImageAssets
          ? Object.fromEntries((await context.ensureImageAssets(missing)).map(asset => [asset.id, asset]))
          : await getImageAssets(missing)
        if (!isCurrent()) return
        if (Object.keys(loaded).length > 0) {
          inputImageAssets = { ...inputImageAssets, ...loaded }
          currentRef.current.onImageAssets(loaded)
        }
      }
      if (!isCurrent()) return
      const upstreamImages = collectCodexImageInputs({ upstreamContext, imageAssetMap: inputImageAssets })
      if (context.ensureImageAssets && missing.length > 0) {
        const availableImageNodeIds = new Set(upstreamImages.map(image => image.nodeId))
        const unavailableImages = upstreamContext.items.filter(item => item.kind === 'image' && !availableImageNodeIds.has(item.nodeId))
        if (unavailableImages.length > 0) {
          throw new Error(`参考图片读取失败：${unavailableImages.map(item => item.title || item.nodeId).join('、')}`)
        }
      }
      const result = await runCodexNode({
        nodeData: { ...sourceData, status: 'running', error: null },
        upstreamMarkdown: upstreamContext.markdown,
        upstreamImages,
      })
      if (!isCurrent()) return
      if (!result.ok) {
        fail(result.error ?? 'CodexNode did not produce output.')
        return
      }

      if (sourceData.outputType === 'image') {
        const images = result.images ?? []
        if (images.length === 0) {
          fail('Codex CLI did not return generated image files.')
          return
        }
        const generated = await createCodexImageOutputs({ images, isCurrent })
        if (!isCurrent()) return
        const output = buildCodexOutputImageNodes({ sourceNodeId: nodeId, sourcePosition: source.position, images: generated })
        currentRef.current.onOutput({
          nodeId, finishedAt: new Date().toISOString(), ...output,
          imageAssetIds: generated.map(image => image.assetId),
        })
        return
      }

      if (typeof result.outputText !== 'string' || result.outputText.trim().length === 0) {
        fail('CodexNode did not produce output.')
        return
      }
      const output = buildCodexOutputTextNode({
        sourceNodeId: nodeId, sourcePosition: source.position,
        title: getCodexOutputNodeTitle(sourceData), content: result.outputText,
      })
      currentRef.current.onOutput({
        nodeId, finishedAt: new Date().toISOString(), nodes: [output.node], edges: [output.edge], imageAssetIds: [],
      })
    } catch (error) {
      fail(error instanceof Error ? error.message : 'CodexNode generation failed.')
    } finally {
      // A stale completion must not unlock a newer operation on the same node.
      if (pendingRef.current.get(nodeId) === operation) pendingRef.current.delete(nodeId)
    }
  }, [])
  return { runNode, isPending }
}
