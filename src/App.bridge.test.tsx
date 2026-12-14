import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { clearBridgeRuntimeConfigCache } from './lib/bridgeRuntimeConfig'

afterEach(() => {
  vi.restoreAllMocks()
  clearBridgeRuntimeConfigCache()
  window.history.replaceState({}, '', '/')
})

describe('App bridge isolation', () => {
  it('renders the whiteboard when local bridges are unavailable', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    window.history.replaceState({}, '', '/flow/new')

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <BrowserRouter>
          <App />
        </BrowserRouter>,
      )
    })

    expect(container.innerHTML.length).toBeGreaterThan(0)

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })
})
