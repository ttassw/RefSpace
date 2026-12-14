import { isTauriRuntime } from '../platform/runtime'

const localSessionEndpoint = '/__flow-whiteboard/local-session'
const localSessionHeartbeatMs = 5000

function isLocalServerUrl() {
  return (
    typeof window !== 'undefined' &&
    !isTauriRuntime() &&
    (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost')
  )
}

function getLocalSessionClientId() {
  const storageKey = 'flow-whiteboard-local-session-id'
  const existingId = window.sessionStorage.getItem(storageKey)

  if (existingId) {
    return existingId
  }

  const nextId = `tab-${crypto.randomUUID()}`
  window.sessionStorage.setItem(storageKey, nextId)
  return nextId
}

function buildSessionUrl(clientId: string, action: 'open' | 'heartbeat') {
  const url = new URL(localSessionEndpoint, window.location.origin)
  url.searchParams.set('clientId', clientId)
  url.searchParams.set('action', action)
  return url.toString()
}

function postSessionAction(clientId: string, action: 'open' | 'heartbeat') {
  const url = buildSessionUrl(clientId, action)

  void fetch(url, {
    method: 'POST',
    keepalive: true,
  }).catch(() => undefined)
}

export function registerLocalServerLifecycle() {
  if (isTauriRuntime()) {
    return () => undefined
  }

  if (!isLocalServerUrl()) {
    return () => undefined
  }

  const clientId = getLocalSessionClientId()

  postSessionAction(clientId, 'open')

  const heartbeatTimer = window.setInterval(() => {
    postSessionAction(clientId, 'heartbeat')
  }, localSessionHeartbeatMs)

  function handleVisibilityChange() {
    if (document.visibilityState === 'visible') {
      postSessionAction(clientId, 'heartbeat')
    }
  }

  document.addEventListener('visibilitychange', handleVisibilityChange)

  return () => {
    window.clearInterval(heartbeatTimer)
    document.removeEventListener('visibilitychange', handleVisibilityChange)
  }
}
