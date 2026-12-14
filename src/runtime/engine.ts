import { type AssetStore } from './assetStore'
import { buildNodeCacheKey, createExecutionCache, type ExecutionCache } from './cache'
import { type DocumentStore } from './documentStore'
import { type ExecutionQueueStore } from './executionQueueStore'
import { buildExecutionPlan, buildRuntimeGraph } from './graph'
import { type NodeHandlerRegistry } from './handlers'
import { resolveNodeInputs } from './inputResolver'
import { type ProviderStore } from './providerStore'
import { type RuntimeStore } from './runtimeStore'
import type {
  ExecutionPlan,
  RuntimeErrorState,
  RuntimeGraph,
  RuntimeRunState,
  RuntimeServices,
  ValidationIssue,
  WorkflowNode,
} from './types'
import { createRuntimeId, now, yieldToEventLoop } from './utils'

export type ExecutionEngine = {
  buildGraph: () => RuntimeGraph
  buildPlan: (startNodeId: string) => ExecutionPlan
  runNode: (nodeId: string, options?: { force?: boolean; runId?: string }) => Promise<unknown>
  runGraph: (startNodeId: string, options?: { force?: boolean; maxConcurrency?: number }) => Promise<RuntimeRunState>
  retryNode: (nodeId: string) => Promise<unknown>
  cancelNode: (nodeId: string) => boolean
  getCache: () => ExecutionCache
}

export type ExecutionEngineOptions = {
  documentStore: DocumentStore
  runtimeStore: RuntimeStore
  queueStore: ExecutionQueueStore
  providerStore: ProviderStore
  assetStore: AssetStore
  handlerRegistry: NodeHandlerRegistry
  cache?: ExecutionCache
}

function toRuntimeErrorState(error: unknown): RuntimeErrorState {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return {
      message: error.message,
      code: 'cancelled',
    }
  }

  if (error instanceof Error) {
    return {
      message: error.message,
      details: {
        name: error.name,
        stack: error.stack,
      },
    }
  }

  return {
    message: 'Unknown runtime error',
    details: error,
  }
}

async function runTasksWithConcurrency<T>(tasks: Array<() => Promise<T>>, concurrency: number) {
  const results: T[] = []
  let nextTaskIndex = 0

  async function runWorker() {
    while (nextTaskIndex < tasks.length) {
      const taskIndex = nextTaskIndex
      nextTaskIndex += 1
      results[taskIndex] = await tasks[taskIndex]()
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, tasks.length)) }, () => runWorker()))
  return results
}

export function createExecutionEngine(options: ExecutionEngineOptions): ExecutionEngine {
  const cache = options.cache ?? createExecutionCache()
  const abortControllersByNodeId = new Map<string, AbortController>()

  function buildGraph() {
    return buildRuntimeGraph(options.documentStore.getDocument())
  }

  function buildPlan(startNodeId: string) {
    return buildExecutionPlan(buildGraph(), startNodeId)
  }

  function createRuntimeServices(runId: string, nodeId: string): RuntimeServices {
    return {
      runId,
      log(entry) {
        options.runtimeStore.appendLog({
          ...entry,
          runId,
          nodeId: entry.nodeId ?? nodeId,
        })
      },
      getProvider(providerId) {
        return options.providerStore.getProvider(providerId)
      },
      getAsset(assetId) {
        return options.assetStore.getAsset(assetId)
      },
    }
  }

  async function executeNode(node: WorkflowNode, graph: RuntimeGraph, runId: string, force = false) {
    const handler = options.handlerRegistry.getHandler(node.kind)
    const startedAt = now()
    const previousState = options.runtimeStore.getSnapshot().nodeStates[node.id]
    const attempts = (previousState?.attempts ?? 0) + 1

    if (!handler) {
      const issues: ValidationIssue[] = [
        {
          code: 'missing-handler',
          severity: 'error',
          nodeId: node.id,
          message: `No node handler is registered for kind "${node.kind}".`,
        },
      ]
      options.runtimeStore.appendDiagnostics(issues)
      options.runtimeStore.patchNodeState(node.id, {
        status: 'error',
        runId,
        attempts,
        startedAt,
        finishedAt: now(),
        error: {
          message: issues[0].message,
          code: issues[0].code,
        },
      })
      throw new Error(issues[0].message)
    }

    const handlerIssues = handler.validate?.(node) ?? []
    const inputResolution = resolveNodeInputs(node.id, graph, options.runtimeStore.getSnapshot())
    const blockingIssues = [...handlerIssues, ...inputResolution.issues].filter((issue) => issue.severity === 'error')

    if (blockingIssues.length > 0) {
      const waitingStatus = blockingIssues.some((issue) => issue.code === 'missing-upstream-output')
        ? 'waiting-upstream'
        : blockingIssues.some((issue) => issue.code === 'missing-required-input')
          ? 'waiting-input'
          : 'error'
      options.runtimeStore.appendDiagnostics(blockingIssues)
      options.runtimeStore.patchNodeState(node.id, {
        status: waitingStatus,
        runId,
        attempts,
        startedAt,
        finishedAt: now(),
        inputSnapshot: inputResolution.inputs,
        error: {
          message: blockingIssues.map((issue) => issue.message).join(' | '),
          code: blockingIssues[0].code,
          details: blockingIssues,
        },
      })
      throw new Error(blockingIssues.map((issue) => issue.message).join(' | '))
    }

    const configuredProviderId = typeof node.config.providerId === 'string' ? node.config.providerId : undefined
    const configuredModel = typeof node.config.model === 'string' ? node.config.model : undefined
    const cacheKey = buildNodeCacheKey({
      node,
      resolvedInputs: inputResolution.inputs,
      providerId: configuredProviderId,
      model: configuredModel,
    })

    options.queueStore.queueNode(node.id)
    options.runtimeStore.patchNodeState(node.id, {
      status: 'queued',
      runId,
      attempts,
      startedAt,
      inputSnapshot: inputResolution.inputs,
      cacheKey,
      cacheHit: false,
      error: undefined,
    })
    options.runtimeStore.appendLog({
      level: 'info',
      runId,
      nodeId: node.id,
      event: 'node-queued',
      message: `Queued node "${node.id}" (${node.kind}).`,
      data: {
        attempts,
      },
    })

    if (!force) {
      const cachedEntry = cache.get(cacheKey)

      if (cachedEntry) {
        options.queueStore.finishNode(node.id)
        options.runtimeStore.setNodeOutput(node.id, cachedEntry.output)
        options.runtimeStore.patchNodeState(node.id, {
          status: 'cached',
          runId,
          attempts,
          startedAt,
          finishedAt: now(),
          cacheKey,
          cacheHit: true,
          inputSnapshot: inputResolution.inputs,
        })
        options.runtimeStore.appendLog({
          level: 'info',
          runId,
          nodeId: node.id,
          event: 'node-cached',
          message: `Cache hit for node "${node.id}".`,
          data: {
            cacheKey,
          },
        })
        return cachedEntry.output
      }
    }

    options.queueStore.startNode(node.id)
    const abortController = new AbortController()
    abortControllersByNodeId.set(node.id, abortController)
    options.runtimeStore.patchNodeState(node.id, {
      status: 'running',
      runId,
      attempts,
      startedAt,
      inputSnapshot: inputResolution.inputs,
      cacheKey,
      cacheHit: false,
    })
    options.runtimeStore.appendLog({
      level: 'info',
      runId,
      nodeId: node.id,
      event: 'node-start',
      message: `Running node "${node.id}" (${node.kind}).`,
    })

    try {
      const result = await handler.execute({
        node,
        inputs: inputResolution.inputs,
        runtime: createRuntimeServices(runId, node.id),
        signal: abortController.signal,
      })

      const finishedAt = now()
      options.runtimeStore.setNodeOutput(node.id, result.output)
      options.runtimeStore.patchNodeState(node.id, {
        status: 'success',
        runId,
        attempts,
        startedAt,
        finishedAt,
        inputSnapshot: inputResolution.inputs,
        cacheKey,
        cacheHit: false,
        meta: result.meta,
      })
      cache.set({
        key: cacheKey,
        nodeId: node.id,
        createdAt: finishedAt,
        output: result.output,
        meta: result.meta,
      })
      options.runtimeStore.appendLog({
        level: 'info',
        runId,
        nodeId: node.id,
        event: 'node-success',
        message: `Node "${node.id}" completed successfully.`,
        data: {
          durationMs: finishedAt - startedAt,
          cacheKey,
        },
      })
      return result.output
    } catch (error) {
      const runtimeError = toRuntimeErrorState(error)
      const finishedAt = now()
      const cancelled = runtimeError.code === 'cancelled'
      options.runtimeStore.patchNodeState(node.id, {
        status: cancelled ? 'cancelled' : 'error',
        runId,
        attempts,
        startedAt,
        finishedAt,
        inputSnapshot: inputResolution.inputs,
        cacheKey,
        error: runtimeError,
      })
      options.runtimeStore.appendLog({
        level: cancelled ? 'warn' : 'error',
        runId,
        nodeId: node.id,
        event: cancelled ? 'node-cancelled' : 'node-error',
        message: runtimeError.message,
        data: runtimeError.details,
      })
      throw error
    } finally {
      abortControllersByNodeId.delete(node.id)
      options.queueStore.finishNode(node.id)
    }
  }

  return {
    buildGraph,
    buildPlan,
    async runNode(nodeId, executionOptions) {
      const graph = buildGraph()
      const node = graph.nodesById[nodeId]

      if (!node) {
        throw new Error(`Node "${nodeId}" does not exist.`)
      }

      const runId = executionOptions?.runId ?? createRuntimeId('run')
      return executeNode(node, graph, runId, executionOptions?.force ?? false)
    },
    async runGraph(startNodeId, executionOptions) {
      const graph = buildGraph()
      const plan = buildExecutionPlan(graph, startNodeId)
      const runId = createRuntimeId('run')
      const startedAt = now()
      const blockingPlanIssues = plan.issues.filter((issue) => issue.severity === 'error')

      options.runtimeStore.setDiagnostics(plan.issues)
      options.runtimeStore.setRunState({
        runId,
        rootNodeId: startNodeId,
        status: 'running',
        startedAt,
        nodeIds: plan.nodeIds,
      })
      options.runtimeStore.appendLog({
        level: 'info',
        runId,
        event: 'run-start',
        message: `Starting graph run from "${startNodeId}".`,
        data: {
          orderedNodeIds: plan.orderedNodeIds,
          parallelGroups: plan.parallelGroups,
        },
      })

      if (blockingPlanIssues.length > 0) {
        const finishedAt = now()
        options.runtimeStore.setRunState({
          runId,
          rootNodeId: startNodeId,
          status: 'error',
          startedAt,
          finishedAt,
          nodeIds: plan.nodeIds,
        })
        options.runtimeStore.appendLog({
          level: 'error',
          runId,
          event: 'run-error',
          message: 'Execution plan contains blocking validation errors.',
          data: blockingPlanIssues,
        })
        return options.runtimeStore.getSnapshot().runState
      }

      let runStatus: RuntimeRunState['status'] = 'success'
      const concurrency = executionOptions?.maxConcurrency ?? options.queueStore.getSnapshot().maxConcurrency

      try {
        for (const group of plan.parallelGroups) {
          await runTasksWithConcurrency(
            group.map((nodeId) => async () => {
              const node = graph.nodesById[nodeId]

              if (!node) {
                throw new Error(`Node "${nodeId}" disappeared before execution.`)
              }

              return executeNode(node, graph, runId, executionOptions?.force ?? false)
            }),
            concurrency,
          )
          await yieldToEventLoop()
        }
      } catch (error) {
        const runtimeError = toRuntimeErrorState(error)
        runStatus = runtimeError.code === 'cancelled' ? 'cancelled' : 'error'
        options.runtimeStore.appendLog({
          level: runStatus === 'cancelled' ? 'warn' : 'error',
          runId,
          event: 'run-error',
          message: runtimeError.message,
          data: runtimeError.details,
        })
      }

      const finishedAt = now()
      options.runtimeStore.setRunState({
        runId,
        rootNodeId: startNodeId,
        status: runStatus,
        startedAt,
        finishedAt,
        nodeIds: plan.nodeIds,
      })
      options.runtimeStore.appendLog({
        level: runStatus === 'success' ? 'info' : runStatus === 'cancelled' ? 'warn' : 'error',
        runId,
        event: 'run-finish',
        message: `Graph run finished with status "${runStatus}".`,
        data: {
          durationMs: finishedAt - startedAt,
        },
      })
      return options.runtimeStore.getSnapshot().runState
    },
    async retryNode(nodeId) {
      options.runtimeStore.resetNode(nodeId)
      return this.runNode(nodeId, { force: true })
    },
    cancelNode(nodeId) {
      const controller = abortControllersByNodeId.get(nodeId)

      if (!controller) {
        return false
      }

      controller.abort()
      return true
    },
    getCache() {
      return cache
    },
  }
}
