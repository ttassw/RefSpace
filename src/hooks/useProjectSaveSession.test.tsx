import { act } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { mountHook } from '../test/mountHook'
import { currentSaveSessionId, isCurrentSaveSession, projectSaveCoordinator, projectSaveSession } from '../lib/projectSaveSession'
import { useProjectSaveSession } from './useProjectSaveSession'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
  projectSaveCoordinator.clearConflict()
  Object.assign(projectSaveSession, { generation: 0, projectId: '', revision: 0, persistedRevision: 0 })
  vi.useRealTimers()
})

it('keeps one project queue and generation across board remounts while local dirty state is fresh', async () => {
  const projectIdRef = { current: 'P' }
  const a = await mountHook(() => useProjectSaveSession(projectIdRef))
  await act(async () => a.current.resetDocumentRevisionState(7, 'P'))
  const sessionId = currentSaveSessionId()
  await act(async () => a.current.markDocumentDirty())
  expect(projectSaveSession.revision).toBe(8)
  expect(a.current.hasUnsavedChangesRef.current).toBe(true)
  const coordinator = a.current.saveCoordinatorRef.current
  await a.unmount()
  const b = await mountHook(() => useProjectSaveSession(projectIdRef))
  cleanups.push(b.unmount)
  expect(b.current.saveCoordinatorRef.current).toBe(coordinator)
  expect(currentSaveSessionId()).toBe(sessionId)
  expect(b.current.hasUnsavedChangesRef.current).toBe(false)
  expect(projectSaveSession.revision).toBe(8)
  await act(async () => b.current.resetDocumentRevisionState(2, 'Q'))
  expect(isCurrentSaveSession('P', sessionId)).toBe(false)
  expect(isCurrentSaveSession('Q', currentSaveSessionId())).toBe(true)
})

it('tracks viewport and content dirtiness separately and cancels an autosave timer explicitly', async () => {
  vi.useFakeTimers()
  const hook = await mountHook(() => useProjectSaveSession({ current: 'P' }))
  cleanups.push(hook.unmount)
  await act(async () => hook.current.resetDocumentRevisionState(0, 'P'))
  await act(async () => hook.current.markViewportChanged())
  expect(hook.current.hasUnsavedChangesRef.current).toBe(true)
  expect(hook.current.documentContentDirtyRef.current).toBe(false)
  await act(async () => hook.current.markProjectStructureDirty())
  expect(hook.current.documentContentDirtyRef.current).toBe(true)
  expect(hook.current.projectStructureDirtyRef.current).toBe(true)
  expect(hook.current.documentRevisionRef.current).toBe(2)
  expect(projectSaveSession.revision).toBe(2)
  const contentVersion = hook.current.documentContentVersion
  const dirtyVersion = hook.current.documentDirtyVersion
  await act(async () => hook.current.markViewportChanged())
  expect(hook.current.documentContentVersion).toBe(contentVersion)
  expect(hook.current.documentDirtyVersion).toBeGreaterThan(dirtyVersion)
  await act(async () => hook.current.markDocumentChanged('node-drag-end'))
  expect(hook.current.documentContentVersion).toBeGreaterThan(contentVersion)
  const save = vi.fn()
  hook.current.autosaveTimerRef.current = window.setTimeout(save, 500)
  hook.current.clearAutosaveTimer()
  await act(async () => vi.advanceTimersByTime(1000))
  expect(save).not.toHaveBeenCalled()
  expect(hook.current.autosaveTimerRef.current).toBeNull()
})
