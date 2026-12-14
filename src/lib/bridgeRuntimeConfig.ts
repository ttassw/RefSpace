export type FlowBridgeName = 'anytype' | 'codex' | 'jimeng'

export type FlowBridgeRuntime = {
  baseUrl: string
  token: string
  tokenHeader: string
  startedAt: string | null
}

type FlowBridgeRuntimeResponse = {
  bridges?: Partial<Record<FlowBridgeName, FlowBridgeRuntime | null>>
  updatedAt?: string
}

type BridgeRequestOptions = RequestInit & {
  bridgeName: FlowBridgeName
  defaultBaseUrl: string
  timeoutMs?: number
  retryDelaysMs?: number[]
  refreshRuntimeOnRetry?: boolean
}

const bridgeRuntimeEndpoint = '/__flow-whiteboard/bridge-runtime'
const defaultTokenHeader = 'X-Flow-Bridge-Token'
const runtimeCacheTtlMs = 1000

let cachedRuntime: {
  expiresAt: number
  value: FlowBridgeRuntimeResponse
} | null = null
let pendingRuntimeRequest: Promise<FlowBridgeRuntimeResponse> | null = null

export class BridgeRequestError extends Error {
  status: number | null
  code: 'http' | 'timeout' | 'network'

  constructor(message: string, options: { status?: number | null; code?: BridgeRequestError['code'] } = {}) {
    super(message)
    this.name = 'BridgeRequestError'
    this.status = options.status ?? null
    this.code = options.code ?? 'http'
  }
}

export function isCoreOnlyBuild() {
  return import.meta.env.VITE_REFSPACE_CORE_ONLY === '1'
}

function isBrowserRuntime() {
  return typeof window !== 'undefined' && typeof fetch !== 'undefined'
}

function sleep(delayMs: number) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, delayMs)
  })
}

export function clearBridgeRuntimeConfigCache() {
  cachedRuntime = null
  pendingRuntimeRequest = null
}

export async function readBridgeRuntimeConfig(options?: { force?: boolean }): Promise<FlowBridgeRuntimeResponse> {
  if (isCoreOnlyBuild() || !isBrowserRuntime()) {
    return {}
  }

  const now = Date.now()

  if (!options?.force && cachedRuntime && cachedRuntime.expiresAt > now) {
    return cachedRuntime.value
  }

  if (!options?.force && pendingRuntimeRequest) {
    return pendingRuntimeRequest
  }

  pendingRuntimeRequest = fetch(bridgeRuntimeEndpoint, {
    cache: 'no-store',
    credentials: 'same-origin',
  })
    .then(async (response) => {
      if (!response.ok) {
        return {}
      }

      return (await response.json()) as FlowBridgeRuntimeResponse
    })
    .catch(() => ({}))
    .then((value) => {
      cachedRuntime = {
        expiresAt: Date.now() + runtimeCacheTtlMs,
        value,
      }
      pendingRuntimeRequest = null
      return value
    })

  return pendingRuntimeRequest
}

export async function getBridgeRuntime(bridgeName: FlowBridgeName) {
  const runtimeConfig = await readBridgeRuntimeConfig()
  return runtimeConfig.bridges?.[bridgeName] ?? null
}

export async function getBridgeRequestHeaders(
  bridgeName: FlowBridgeName,
  initHeaders?: HeadersInit,
) {
  const headers = new Headers(initHeaders)
  const runtime = await getBridgeRuntime(bridgeName)

  if (runtime?.token) {
    headers.set(runtime.tokenHeader || defaultTokenHeader, runtime.token)
  }

  return headers
}

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit, timeoutMs: number) {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs)

  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new BridgeRequestError('Bridge request timed out.', { code: 'timeout' })
    }

    throw new BridgeRequestError('Bridge is unavailable.', { code: 'network' })
  } finally {
    window.clearTimeout(timeout)
  }
}

async function parseBridgeJson(response: Response) {
  const text = await response.text()

  if (!text) {
    return {}
  }

  try {
    return JSON.parse(text) as { error?: string }
  } catch {
    return {}
  }
}

export async function bridgeRequest<T>(pathname: string, options: BridgeRequestOptions): Promise<T> {
  if (isCoreOnlyBuild()) throw new BridgeRequestError('此版本不包含本地集成服务。', { status: 503 })
  const retryDelaysMs = options.retryDelaysMs ?? []
  let attempt = 0

  while (true) {
    try {
      const runtime = attempt > 0 && options.refreshRuntimeOnRetry
        ? (await readBridgeRuntimeConfig({ force: true })).bridges?.[options.bridgeName]
        : await getBridgeRuntime(options.bridgeName)
      const baseUrl = runtime?.baseUrl ?? options.defaultBaseUrl
      const headers = new Headers(options.headers)
      if (runtime?.token) headers.set(runtime.tokenHeader || defaultTokenHeader, runtime.token)
      if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
      const response = await fetchWithTimeout(`${baseUrl}${pathname}`, {
        ...options,
        headers,
      }, options.timeoutMs ?? 8000)
      const data = await parseBridgeJson(response)

      if (!response.ok) {
        const message = response.status === 401 || response.status === 403
          ? 'Bridge authentication failed.'
          : data.error || 'Bridge request failed.'
        throw new BridgeRequestError(message, { status: response.status })
      }

      return data as T
    } catch (error) {
      if (
        error instanceof BridgeRequestError &&
        (error.code === 'network' || error.code === 'timeout'
          || (options.refreshRuntimeOnRetry && (!options.method || options.method === 'GET') && [401, 403].includes(error.status ?? 0))) &&
        attempt < retryDelaysMs.length
      ) {
        const delayMs = retryDelaysMs[attempt]
        attempt += 1
        await sleep(delayMs)
        continue
      }

      throw error
    }
  }
}

export async function bridgeFetch(url: string, bridgeName: FlowBridgeName, options?: RequestInit & { timeoutMs?: number }) {
  if (isCoreOnlyBuild()) throw new BridgeRequestError('此版本不包含本地集成服务。', { status: 503 })
  const headers = await getBridgeRequestHeaders(bridgeName, options?.headers)
  return fetchWithTimeout(url, {
    ...options,
    headers,
  }, options?.timeoutMs ?? 30000)
}
