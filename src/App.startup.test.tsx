import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import App from './App'
import { createBlankProjectLaunchState, writePersistedProjectInfo } from './pages/FlowEditor'
import { readCurrentFlowProjectSnapshot, writeCurrentFlowProjectSnapshot } from './lib/flowStorage'

it('starts blank without replacing the previous recovery and restores it only on request', async () => {
  window.localStorage.clear()
  const recovered = createBlankProjectLaunchState()
  recovered.document.title = 'Previous unsaved board'
  recovered.summary.title = recovered.document.title
  const snapshot = {
    id: recovered.projectInfo.id,
    title: 'Previous project',
    updatedAt: recovered.document.updatedAt,
    lastFlowId: recovered.document.id,
    folders: [],
    boards: [{ document: recovered.document, summary: recovered.summary }],
  }
  writeCurrentFlowProjectSnapshot(snapshot)
  writePersistedProjectInfo({ id: snapshot.id, title: snapshot.title })
  const originalRecovery = readCurrentFlowProjectSnapshot()
  window.history.replaceState({}, '', '/flow/new')
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Bridges unavailable'))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  try {
    await act(async () => { root.render(<BrowserRouter><App /></BrowserRouter>) })
    expect([...container.querySelectorAll('input')].some((input) => input.value === '新建流程白板')).toBe(true)
    expect([...container.querySelectorAll('input')].some((input) => input.value === 'Previous unsaved board')).toBe(false)
    expect(readCurrentFlowProjectSnapshot()).toEqual(originalRecovery)
    const restore = [...container.querySelectorAll('button')].find((button) => button.textContent === '恢复上次内容')
    expect(restore).toBeTruthy()
    await act(async () => restore!.click())
    expect([...container.querySelectorAll('input')].some((input) => input.value === 'Previous unsaved board')).toBe(true)
  } finally {
    await act(async () => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    window.localStorage.clear()
    window.history.replaceState({}, '', '/')
  }
})
