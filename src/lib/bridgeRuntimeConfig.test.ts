import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  bridgeRequest,
  clearBridgeRuntimeConfigCache,
} from './bridgeRuntimeConfig'

function runtimeResponse(token = 'runtime-token') {
  return new Response(JSON.stringify({
    bridges: {
      codex: {
        baseUrl: 'http://127.0.0.1:3212',
        token,
        tokenHeader: 'X-Flow-Bridge-Token',
        startedAt: '2026-06-18T00:00:00.000Z',
      },
    },
  }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
    },
  })
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  clearBridgeRuntimeConfigCache()
})

describe('bridgeRequest', () => {
  it('refreshes a rotated token on a read-only status retry after a bridge restart', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce(runtimeResponse('old-token'))
      .mockResolvedValueOnce(new Response('{}', { status: 403 }))
      .mockResolvedValueOnce(runtimeResponse('new-token'))
      .mockResolvedValueOnce(new Response('{"connected":true}'))
    const request = bridgeRequest('/status', { bridgeName: 'codex', defaultBaseUrl: 'http://127.0.0.1:3212', retryDelaysMs: [100], refreshRuntimeOnRetry: true })
    await vi.advanceTimersByTimeAsync(100)
    expect(await request).toEqual({ connected: true })
    expect((fetchMock.mock.calls[1][1]?.headers as Headers).get('X-Flow-Bridge-Token')).toBe('old-token')
    expect((fetchMock.mock.calls[3][1]?.headers as Headers).get('X-Flow-Bridge-Token')).toBe('new-token')
  })

  it('never retries a rejected generation POST while refreshing read-only status credentials', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce(runtimeResponse()).mockResolvedValueOnce(new Response('{}', { status: 401 }))
    await expect(bridgeRequest('/generate', { bridgeName: 'codex', defaultBaseUrl: 'http://127.0.0.1:3212', method: 'POST', body: '{}', retryDelaysMs: [1], refreshRuntimeOnRetry: true })).rejects.toMatchObject({ status: 401 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  it('sends runtime token headers and preserves 401/403 statuses', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock
      .mockResolvedValueOnce(runtimeResponse())
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'missing token' }), { status: 401 }))
      .mockResolvedValueOnce(runtimeResponse())
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'wrong token' }), { status: 403 }))

    await expect(bridgeRequest('/run', {
      bridgeName: 'codex',
      defaultBaseUrl: 'http://127.0.0.1:3212',
      method: 'POST',
      body: JSON.stringify({}),
    })).rejects.toMatchObject({
      status: 401,
      message: 'Bridge authentication failed.',
    })

    clearBridgeRuntimeConfigCache()

    await expect(bridgeRequest('/run', {
      bridgeName: 'codex',
      defaultBaseUrl: 'http://127.0.0.1:3212',
      method: 'POST',
      body: JSON.stringify({}),
    })).rejects.toMatchObject({
      status: 403,
      message: 'Bridge authentication failed.',
    })

    const firstBridgeHeaders = fetchMock.mock.calls[1][1]?.headers
    expect(firstBridgeHeaders).toBeInstanceOf(Headers)
    expect((firstBridgeHeaders as Headers).get('X-Flow-Bridge-Token')).toBe('runtime-token')
  })

  it('converts aborts into timeout errors', async () => {
    vi.useFakeTimers()

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(runtimeResponse())
      .mockImplementationOnce((_input, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'))
        })
      }))

    const requestPromise = bridgeRequest('/status', {
      bridgeName: 'codex',
      defaultBaseUrl: 'http://127.0.0.1:3212',
      timeoutMs: 100,
    })
    const expectation = expect(requestPromise).rejects.toMatchObject({
      code: 'timeout',
    })

    await vi.advanceTimersByTimeAsync(100)

    await expectation
  })

  it('uses exponential-style retry delays for transient failures', async () => {
    vi.useFakeTimers()

    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock
      .mockResolvedValueOnce(runtimeResponse())
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ connected: true }), { status: 200 }))

    const requestPromise = bridgeRequest<{ connected: boolean }>('/status', {
      bridgeName: 'codex',
      defaultBaseUrl: 'http://127.0.0.1:3212',
      retryDelaysMs: [250, 500],
      timeoutMs: 1000,
    })

    await vi.advanceTimersByTimeAsync(250)
    await vi.advanceTimersByTimeAsync(500)

    await expect(requestPromise).resolves.toEqual({ connected: true })
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })
})
