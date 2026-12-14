import { useCallback, useEffect, useRef } from 'react'
import { currentSaveSessionId, isCurrentSaveSession } from '../lib/projectSaveSession'

type EditorScope = { projectId: string; boardId: string; sourceEpoch: number; isReadonly: boolean }

/** Async work may finish after the editor has loaded another source with the same IDs. */
export function useEditorOperationScope(scope: EditorScope) {
  const current = useRef(scope)
  current.current = scope
  const lifetime = useRef({ alive: false })
  useEffect(() => {
    const active = { alive: true }
    lifetime.current = active
    return () => { active.alive = false }
  }, [])

  return useCallback(() => {
    const origin = current.current
    const active = lifetime.current
    const sessionId = currentSaveSessionId()
    const isCurrent = () => active.alive && !current.current.isReadonly
      && current.current.projectId === origin.projectId && current.current.boardId === origin.boardId
      && current.current.sourceEpoch === origin.sourceEpoch && isCurrentSaveSession(origin.projectId, sessionId)
    return {
      isCurrent,
      assertCurrent() {
        if (!isCurrent()) throw new Error('项目或白板已切换，本次操作未写入画布。请在目标白板重试。')
      },
    }
  }, [])
}
