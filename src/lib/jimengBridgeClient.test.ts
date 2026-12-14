import { afterEach, expect, it, vi } from 'vitest'
import { clearBridgeRuntimeConfigCache } from './bridgeRuntimeConfig'
import { startJimengBridge } from './jimengBridgeClient'

vi.mock('./bridgeRuntimeConfig', async (importOriginal) => ({ ...await importOriginal<typeof import('./bridgeRuntimeConfig')>(), clearBridgeRuntimeConfigCache: vi.fn() }))
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); vi.useRealTimers() })

it('posts only to the editor startup endpoint and invalidates stale bridge credentials after health verification', async () => {
  const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ready: true })))
  vi.stubGlobal('fetch', request)
  await startJimengBridge()
  expect(request).toHaveBeenCalledTimes(1)
  expect(request).toHaveBeenCalledWith('/__flow-whiteboard/jimeng/start', expect.objectContaining({ method: 'POST', credentials: 'same-origin', cache: 'no-store' }))
  expect(clearBridgeRuntimeConfigCache).toHaveBeenCalledTimes(1)
})
it.each([
  [503, { error: '即梦服务未能启动' }, '即梦服务未能启动'],
  [403, { error: '来源未授权' }, '来源未授权'],
  [200, { ready: false }, '启动接口不可用'],
])('rejects failed or unverified startup (%s)', async (status, body, message) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })))
  await expect(startJimengBridge()).rejects.toThrow(message)
  expect(clearBridgeRuntimeConfigCache).not.toHaveBeenCalled()
})
it('reports timeout without automatically replaying the startup request', async () => {
  vi.useFakeTimers()
  const request = vi.fn().mockImplementation((_url, init) => new Promise((_resolve, reject) => { init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))) }))
  vi.stubGlobal('fetch', request)
  const result = expect(startJimengBridge()).rejects.toThrow('启动检查超时')
  await vi.advanceTimersByTimeAsync(40000)
  await result
  expect(request).toHaveBeenCalledTimes(1)
})
