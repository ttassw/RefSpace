const fallbackProjectSaveLocks = new Map<string, Promise<void>>()

/** Serialize formal saves and explicit recovery for the same project. */
export async function withProjectSaveLock<T>(lockName: string, operation: () => Promise<T>): Promise<T> {
  const browserLocks = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { locks?: { request<R>(name: string, callback: () => Promise<R>): Promise<R> } }).locks
    : undefined

  if (browserLocks) return browserLocks.request(`flow-whiteboard-save:${lockName}`, operation)

  const previous = fallbackProjectSaveLocks.get(lockName) ?? Promise.resolve()
  let release: () => void = () => {}
  const current = new Promise<void>(resolve => { release = resolve })
  const queued = previous.then(() => current)
  fallbackProjectSaveLocks.set(lockName, queued)
  await previous
  try {
    return await operation()
  } finally {
    release()
    if (fallbackProjectSaveLocks.get(lockName) === queued) fallbackProjectSaveLocks.delete(lockName)
  }
}
