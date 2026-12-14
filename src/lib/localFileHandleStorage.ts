const DB_NAME = 'role-flow-local-files'
const STORE_NAME = 'handles'
const WORKSPACE_DIRECTORY_KEY = '__workspace_directory__'
const PROJECT_FILE_KEY = '__project_file__'

function getRecentProjectHandleKey(projectId: string) {
  return `project:${projectId}`
}

function getRecentProjectDirectoryHandleKey(projectId: string) {
  return `project-dir:${projectId}`
}

type DirectoryHandleWithPermissions = FileSystemDirectoryHandle & {
  queryPermission: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>
  requestPermission: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>
}

export type RecentProjectDirectoryHandleReadResult =
  | { status: 'found'; handle: DirectoryHandleWithPermissions }
  | { status: 'missing' }
  | { status: 'invalid-handle' }
  | { status: 'storage-error'; error: Error }

export type RecentProjectDirectoryHandleWriteResult =
  | { status: 'stored' }
  | { status: 'storage-error'; error: Error }

type OpenDatabaseResult =
  | { status: 'opened'; database: IDBDatabase }
  | { status: 'storage-error'; error: Error }

function normalizeStorageError(error: unknown, fallbackMessage: string) {
  if (error instanceof Error) {
    return error
  }

  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    const normalizedError = new Error(error.message || fallbackMessage)

    if ('name' in error && typeof error.name === 'string') {
      normalizedError.name = error.name
    }

    return normalizedError
  }

  return new Error(typeof error === 'string' && error.trim().length > 0 ? error : fallbackMessage)
}

function isDirectoryHandleWithPermissions(value: unknown): value is DirectoryHandleWithPermissions {
  if (!value || typeof value !== 'object') {
    return false
  }

  const handle = value as Partial<DirectoryHandleWithPermissions>
  return handle.kind === 'directory'
    && typeof handle.name === 'string'
    && typeof handle.getDirectoryHandle === 'function'
    && typeof handle.getFileHandle === 'function'
    && typeof handle.queryPermission === 'function'
    && typeof handle.requestPermission === 'function'
}

function openDatabaseWithResult(): Promise<OpenDatabaseResult> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve({
        status: 'storage-error',
        error: new Error('IndexedDB is unavailable'),
      })
      return
    }

    let request: IDBOpenDBRequest

    try {
      request = indexedDB.open(DB_NAME, 1)
    } catch (error) {
      resolve({
        status: 'storage-error',
        error: normalizeStorageError(error, 'Failed to open IndexedDB'),
      })
      return
    }

    let settled = false
    const finish = (result: OpenDatabaseResult) => {
      if (settled) {
        if (result.status === 'opened') {
          result.database.close()
        }
        return
      }

      settled = true
      resolve(result)
    }

    request.onupgradeneeded = () => {
      try {
        const database = request.result

        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME)
        }
      } catch (error) {
        request.transaction?.abort()
        finish({
          status: 'storage-error',
          error: normalizeStorageError(error, 'Failed to initialize IndexedDB'),
        })
      }
    }

    request.onsuccess = () => finish({ status: 'opened', database: request.result })
    request.onerror = () => finish({
      status: 'storage-error',
      error: normalizeStorageError(request.error, 'Failed to open IndexedDB'),
    })
    request.onblocked = () => finish({
      status: 'storage-error',
      error: new Error('IndexedDB open request was blocked'),
    })
  })
}

function openDatabase(): Promise<IDBDatabase | null> {
  return openDatabaseWithResult().then((result) => result.status === 'opened' ? result.database : null)
}

export async function getLocalFlowFileHandle(flowId: string): Promise<FileSystemFileHandle | null> {
  const database = await openDatabase()

  if (!database) {
    return null
  }

  return new Promise((resolve) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const store = transaction.objectStore(STORE_NAME)
    const request = store.get(flowId)

    request.onsuccess = () => {
      resolve((request.result as FileSystemFileHandle | undefined) ?? null)
    }
    request.onerror = () => resolve(null)
    transaction.oncomplete = () => database.close()
  })
}

export async function setLocalFlowFileHandle(flowId: string, handle: FileSystemFileHandle) {
  const database = await openDatabase()

  if (!database) {
    return
  }

  await new Promise<void>((resolve) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).put(handle, flowId)
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      resolve()
    }
  })
}

export async function deleteLocalFlowFileHandle(flowId: string) {
  const database = await openDatabase()

  if (!database) {
    return
  }

  await new Promise<void>((resolve) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).delete(flowId)
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      resolve()
    }
  })
}

export async function getWorkspaceDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  const database = await openDatabase()

  if (!database) {
    return null
  }

  return new Promise((resolve) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const store = transaction.objectStore(STORE_NAME)
    const request = store.get(WORKSPACE_DIRECTORY_KEY)

    request.onsuccess = () => {
      resolve((request.result as FileSystemDirectoryHandle | undefined) ?? null)
    }
    request.onerror = () => resolve(null)
    transaction.oncomplete = () => database.close()
  })
}

export async function setWorkspaceDirectoryHandle(handle: FileSystemDirectoryHandle) {
  const database = await openDatabase()

  if (!database) {
    return
  }

  await new Promise<void>((resolve) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).put(handle, WORKSPACE_DIRECTORY_KEY)
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      resolve()
    }
  })
}

export async function deleteWorkspaceDirectoryHandle() {
  const database = await openDatabase()

  if (!database) {
    return
  }

  await new Promise<void>((resolve) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).delete(WORKSPACE_DIRECTORY_KEY)
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      resolve()
    }
  })
}

export async function getProjectFileHandle(): Promise<FileSystemFileHandle | null> {
  const database = await openDatabase()

  if (!database) {
    return null
  }

  return new Promise((resolve) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const store = transaction.objectStore(STORE_NAME)
    const request = store.get(PROJECT_FILE_KEY)

    request.onsuccess = () => {
      resolve((request.result as FileSystemFileHandle | undefined) ?? null)
    }
    request.onerror = () => resolve(null)
    transaction.oncomplete = () => database.close()
  })
}

export async function setProjectFileHandle(handle: FileSystemFileHandle) {
  const database = await openDatabase()

  if (!database) {
    return
  }

  await new Promise<void>((resolve) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).put(handle, PROJECT_FILE_KEY)
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      resolve()
    }
  })
}

export async function deleteProjectFileHandle() {
  const database = await openDatabase()

  if (!database) {
    return
  }

  await new Promise<void>((resolve) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).delete(PROJECT_FILE_KEY)
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      resolve()
    }
  })
}

export async function getRecentProjectFileHandle(projectId: string): Promise<FileSystemFileHandle | null> {
  const database = await openDatabase()

  if (!database) {
    return null
  }

  return new Promise((resolve) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const store = transaction.objectStore(STORE_NAME)
    const request = store.get(getRecentProjectHandleKey(projectId))

    request.onsuccess = () => {
      resolve((request.result as FileSystemFileHandle | undefined) ?? null)
    }
    request.onerror = () => resolve(null)
    transaction.oncomplete = () => database.close()
  })
}

export async function setRecentProjectFileHandle(projectId: string, handle: FileSystemFileHandle) {
  const database = await openDatabase()

  if (!database) {
    return
  }

  await new Promise<void>((resolve) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).put(handle, getRecentProjectHandleKey(projectId))
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      resolve()
    }
  })
}

export async function getRecentProjectDirectoryHandle(projectId: string): Promise<RecentProjectDirectoryHandleReadResult> {
  const openResult = await openDatabaseWithResult()

  if (openResult.status === 'storage-error') {
    return openResult
  }

  const database = openResult.database

  try {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const store = transaction.objectStore(STORE_NAME)
    const request = store.get(getRecentProjectDirectoryHandleKey(projectId))

    return await new Promise<RecentProjectDirectoryHandleReadResult>((resolve) => {
      let settled = false
      let requestCompleted = false
      let storedValue: unknown

      const finish = (result: RecentProjectDirectoryHandleReadResult) => {
        if (settled) {
          return
        }

        settled = true
        database.close()
        resolve(result)
      }

      request.onsuccess = () => {
        requestCompleted = true
        storedValue = request.result
      }
      request.onerror = () => finish({
        status: 'storage-error',
        error: normalizeStorageError(request.error, 'Failed to read the project directory handle'),
      })
      transaction.oncomplete = () => {
        if (!requestCompleted) {
          finish({
            status: 'storage-error',
            error: new Error('Project directory handle read did not complete'),
          })
          return
        }

        if (storedValue === undefined) {
          finish({ status: 'missing' })
          return
        }

        if (!isDirectoryHandleWithPermissions(storedValue)) {
          finish({ status: 'invalid-handle' })
          return
        }

        finish({ status: 'found', handle: storedValue })
      }
      transaction.onerror = () => finish({
        status: 'storage-error',
        error: normalizeStorageError(transaction.error ?? request.error, 'Failed to read the project directory handle'),
      })
      transaction.onabort = () => finish({
        status: 'storage-error',
        error: normalizeStorageError(transaction.error ?? request.error, 'Project directory handle read was aborted'),
      })
    })
  } catch (error) {
    database.close()
    return {
      status: 'storage-error',
      error: normalizeStorageError(error, 'Failed to read the project directory handle'),
    }
  }
}

export async function setRecentProjectDirectoryHandle(
  projectId: string,
  handle: FileSystemDirectoryHandle,
): Promise<RecentProjectDirectoryHandleWriteResult> {
  const openResult = await openDatabaseWithResult()

  if (openResult.status === 'storage-error') {
    return openResult
  }

  const database = openResult.database

  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const request = transaction.objectStore(STORE_NAME).put(handle, getRecentProjectDirectoryHandleKey(projectId))

    return await new Promise<RecentProjectDirectoryHandleWriteResult>((resolve) => {
      let settled = false
      const finish = (result: RecentProjectDirectoryHandleWriteResult) => {
        if (settled) {
          return
        }

        settled = true
        database.close()
        resolve(result)
      }

      request.onerror = () => finish({
        status: 'storage-error',
        error: normalizeStorageError(request.error, 'Failed to store the project directory handle'),
      })
      transaction.oncomplete = () => finish({ status: 'stored' })
      transaction.onerror = () => finish({
        status: 'storage-error',
        error: normalizeStorageError(transaction.error ?? request.error, 'Failed to store the project directory handle'),
      })
      transaction.onabort = () => finish({
        status: 'storage-error',
        error: normalizeStorageError(transaction.error ?? request.error, 'Project directory handle storage was aborted'),
      })
    })
  } catch (error) {
    database.close()
    return {
      status: 'storage-error',
      error: normalizeStorageError(error, 'Failed to store the project directory handle'),
    }
  }
}
