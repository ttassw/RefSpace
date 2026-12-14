import { useEffect, useRef, useState } from 'react'
import { canvasCollaborationSignature, assertCanvasVersion, planCanvasChanges, readCanvasContext, type CanvasAgentState, type CanvasChanges } from '../lib/canvasAgent'
import { prepareCanvasMedia, readCanvasImage } from '../lib/canvasAgentMedia'

export type CanvasAgentOptions = {
  projectId: string; boardId: string; sessionId: string; readOnly: boolean
  title?: string
  getState: () => CanvasAgentState
  beforeApply?: () => Promise<void>
  apply: (plan: Awaited<ReturnType<typeof planCanvasChanges>>) => void
  save: () => Promise<unknown>
  readImage?: (state: CanvasAgentState, nodeId: string, assetId?: string) => ReturnType<typeof readCanvasImage>
  onActivity: (message: string) => void
}
// Long-poll work must not retain the render that received it: permissions, callbacks
// and session identity may change while media decoding or recovery-point writes wait.
export function liveCanvasAgentOptions(getOptions: () => CanvasAgentOptions): CanvasAgentOptions {
  return {
    get projectId() { return getOptions().projectId },
    get boardId() { return getOptions().boardId },
    get sessionId() { return getOptions().sessionId },
    get readOnly() { return getOptions().readOnly },
    get title() { return getOptions().title },
    getState: () => getOptions().getState(),
    beforeApply: async () => { await getOptions().beforeApply?.() },
    apply: plan => getOptions().apply(plan),
    save: () => getOptions().save(),
    get readImage() { return getOptions().readImage },
    onActivity: message => getOptions().onActivity(message),
  }
}

type AgentCommand = { id: string; projectId: string; boardId: string; sessionId: string; deadline: number
  method: 'read' | 'image' | 'apply' | 'save'; params: Record<string, unknown> }

// This handler is also exercised directly with delayed media preparation and context switches.
export async function executeCanvasAgentCommand(command: AgentCommand, options: CanvasAgentOptions,
  isAlive: () => boolean, dependencies = { prepareMedia: prepareCanvasMedia, readImage: readCanvasImage }) {
  const assertCurrent = () => {
    const state = options.getState()
    if (!isAlive() || Date.now() >= command.deadline || state.projectId !== command.projectId || state.boardId !== command.boardId
      || options.sessionId !== command.sessionId) throw new Error('画布已关闭、切换或任务已过期')
    return state
  }
  const state = assertCurrent()
  if (command.method === 'read') return readCanvasContext(state, command.params)
  if (command.method === 'image') {
    const result = await (options.readImage ?? dependencies.readImage)(state, String(command.params.nodeId ?? ''), typeof command.params.assetId === 'string' ? command.params.assetId : undefined)
    if (assertCurrent().version !== state.version) throw new Error('读取图片期间画布已变化，请重读')
    return result
  }
  if (command.method === 'apply') {
    const changes = command.params as CanvasChanges
    const policySignature = canvasCollaborationSignature(state)
    const assertWritableCurrent = () => {
      const current = assertCurrent()
      if (options.readOnly) throw new Error('当前画布只读')
      assertCanvasVersion(current, changes.expectedVersion)
      if (canvasCollaborationSignature(current) !== policySignature) throw new Error('本次协作范围或参考组保护已变化，请重新读取后再修改')
    }
    assertWritableCurrent()
    const plan = await planCanvasChanges(state, changes, { prepareMedia: item => {
      assertWritableCurrent()
      return dependencies.prepareMedia(item)
    }, createId: () => crypto.randomUUID() })
    assertWritableCurrent()
    if (options.beforeApply) await options.beforeApply()
    assertWritableCurrent()
    options.apply(plan)
    options.onActivity(`AI已更新画布：新增${plan.createdIds.length}个节点，修改${plan.updatedIds.length}个节点，调整${plan.movedIds.length}个节点归属，删除${plan.removedEdgeIds.length}条连线`)
    return { createdIds: plan.createdIds, updatedIds: plan.updatedIds, movedIds: plan.movedIds, removedEdgeIds: plan.removedEdgeIds, version: options.getState().version,
      persistence: '已应用到编辑器；正式落盘请调用 save_canvas，并检查其返回结果。' }
  }
  if (command.method === 'save') {
    if (options.readOnly) throw new Error('当前画布只读')
    assertCanvasVersion(state, String(command.params.expectedVersion ?? ''))
    const result = await options.save()
    assertCurrent()
    return result
  }
  throw new Error('未知画布操作')
}

export function useCanvasAgent(options: CanvasAgentOptions) {
  const current = useRef(options); current.current = options
  const [enabled, setEnabled] = useState(true)
  const [status, setStatus] = useState<'connecting' | 'connected' | 'offline'>('connecting')
  const { projectId, boardId, sessionId, readOnly } = options
  useEffect(() => {
    if (!enabled || !boardId) return
    const clientId = `canvas-${crypto.randomUUID()}`
    const controller = new AbortController(); let alive = true; let retry: ReturnType<typeof setTimeout> | undefined
    const endpoint = '/__refspace/canvas-agent'
    const post = async (route: string, input: unknown) => {
      const response = await fetch(endpoint + route, { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal: controller.signal })
      if (!response.ok) throw new Error('画布连接不可用')
      return response.json()
    }
    const poll = async () => {
      while (alive) {
        try {
          const { command } = await post('/poll', { clientId, projectId, boardId, sessionId, readOnly, title: current.current.title ?? current.current.getState().title }) as { command: AgentCommand | null }
          if (!alive) break
          setStatus('connected')
          if (!command) continue
          let result: unknown; let error: string | undefined
          try { result = await executeCanvasAgentCommand(command, liveCanvasAgentOptions(() => current.current), () => alive) }
          catch (reason) { error = reason instanceof Error ? reason.message : '画布操作失败' }
          if (!alive) break
          await post('/result', { clientId, id: command.id, ok: !error, result, error })
        } catch {
          if (!alive) break
          setStatus('offline')
          await new Promise<void>(resolve => {
            const finish = () => { clearTimeout(retry); controller.signal.removeEventListener('abort', finish); resolve() }
            retry = setTimeout(finish, 3000)
            controller.signal.addEventListener('abort', finish, { once: true })
          })
        }
      }
    }
    void poll()
    return () => {
      alive = false; controller.abort(); clearTimeout(retry)
      void fetch(endpoint + '/disconnect', { method: 'POST', credentials: 'same-origin', keepalive: true,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId }) }).catch(() => undefined)
    }
  }, [enabled, projectId, boardId, sessionId, readOnly])
  return { enabled, status, toggle: () => setEnabled(value => !value) }
}
