import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getRecentProjectDirectoryHandle,
  setRecentProjectDirectoryHandle,
} from './localFileHandleStorage'

type StubEventHandler = (() => void) | null

type StubRequest = {
  error: DOMException | null
  result: unknown
  onsuccess: StubEventHandler
  onerror: StubEventHandler
}

type StubTransaction = {
  error: DOMException | null
  oncomplete: StubEventHandler
  onerror: StubEventHandler
  onabort: StubEventHandler
  objectStore: () => IDBObjectStore
}

type StubOpenRequest = StubRequest & {
  result: IDBDatabase
  transaction: IDBTransaction | null
  onupgradeneeded: StubEventHandler
  onblocked: StubEventHandler
}

type IndexedDbStubOptions = {
  openError?: DOMException
  getResult?: unknown
  getError?: DOMException
  putError?: DOMException
  transactionError?: Error
}

const originalIndexedDbDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')

afterEach(() => {
  if (originalIndexedDbDescriptor) {
    Object.defineProperty(globalThis, 'indexedDB', originalIndexedDbDescriptor)
  } else {
    Reflect.deleteProperty(globalThis, 'indexedDB')
  }
})

function createDirectoryHandle() {
  return {
    kind: 'directory',
    name: 'project-directory',
    getDirectoryHandle: vi.fn(),
    getFileHandle: vi.fn(),
    queryPermission: vi.fn(async () => 'granted' as PermissionState),
    requestPermission: vi.fn(async () => 'granted' as PermissionState),
  } as unknown as FileSystemDirectoryHandle
}

function installIndexedDbStub(options: IndexedDbStubOptions = {}) {
  const accessedKeys: IDBValidKey[] = []
  const close = vi.fn()
  const database = {
    close,
    objectStoreNames: {
      contains: vi.fn(() => true),
    },
    createObjectStore: vi.fn(),
    transaction: vi.fn(() => {
      if (options.transactionError) {
        throw options.transactionError
      }

      const transaction: StubTransaction = {
        error: null,
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore: () => store as unknown as IDBObjectStore,
      }
      const store = {
        get: vi.fn((key: IDBValidKey) => {
          accessedKeys.push(key)
          const request: StubRequest = {
            error: null,
            result: undefined,
            onsuccess: null,
            onerror: null,
          }

          queueMicrotask(() => {
            if (options.getError) {
              request.error = options.getError
              transaction.error = options.getError
              request.onerror?.()
              transaction.onerror?.()
              transaction.onabort?.()
              return
            }

            request.result = options.getResult
            request.onsuccess?.()
            transaction.oncomplete?.()
          })

          return request as unknown as IDBRequest
        }),
        put: vi.fn((_value: unknown, key: IDBValidKey) => {
          accessedKeys.push(key)
          const request: StubRequest = {
            error: null,
            result: undefined,
            onsuccess: null,
            onerror: null,
          }

          queueMicrotask(() => {
            if (options.putError) {
              request.error = options.putError
              transaction.error = options.putError
              request.onerror?.()
              transaction.onerror?.()
              transaction.onabort?.()
              return
            }

            request.onsuccess?.()
            transaction.oncomplete?.()
          })

          return request as unknown as IDBRequest
        }),
      }

      return transaction as unknown as IDBTransaction
    }),
  } as unknown as IDBDatabase
  const openRequest: StubOpenRequest = {
    error: options.openError ?? null,
    result: database,
    transaction: null,
    onsuccess: null,
    onerror: null,
    onupgradeneeded: null,
    onblocked: null,
  }
  const open = vi.fn(() => {
    queueMicrotask(() => {
      if (options.openError) {
        openRequest.onerror?.()
        return
      }

      openRequest.onsuccess?.()
    })
    return openRequest as unknown as IDBOpenDBRequest
  })

  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: { open } as unknown as IDBFactory,
  })

  return { accessedKeys, close, open }
}

describe('per-project directory handle storage', () => {
  it('returns storage-error when IndexedDB is unavailable', async () => {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: undefined,
    })

    const result = await getRecentProjectDirectoryHandle('project-a')

    expect(result.status).toBe('storage-error')
  })

  it('returns missing only when the per-project key is absent', async () => {
    const stub = installIndexedDbStub({ getResult: undefined })

    await expect(getRecentProjectDirectoryHandle('project-a')).resolves.toEqual({ status: 'missing' })
    expect(stub.accessedKeys).toEqual(['project-dir:project-a'])
  })

  it('returns storage-error when opening IndexedDB fails', async () => {
    installIndexedDbStub({ openError: new DOMException('open failed', 'UnknownError') })

    const result = await getRecentProjectDirectoryHandle('project-a')

    expect(result.status).toBe('storage-error')
    if (result.status === 'storage-error') {
      expect(result.error.message).toBe('open failed')
    }
  })

  it('returns storage-error when the IndexedDB get request fails', async () => {
    installIndexedDbStub({ getError: new DOMException('get failed', 'UnknownError') })

    const result = await getRecentProjectDirectoryHandle('project-a')

    expect(result.status).toBe('storage-error')
    if (result.status === 'storage-error') {
      expect(result.error.message).toBe('get failed')
    }
  })

  it('returns storage-error when creating the read transaction throws', async () => {
    installIndexedDbStub({ transactionError: new Error('transaction failed') })

    const result = await getRecentProjectDirectoryHandle('project-a')

    expect(result.status).toBe('storage-error')
    if (result.status === 'storage-error') {
      expect(result.error.message).toBe('transaction failed')
    }
  })

  it('returns invalid-handle for an unusable stored object', async () => {
    installIndexedDbStub({
      getResult: {
        kind: 'directory',
        name: 'broken-directory',
        getDirectoryHandle: vi.fn(),
        getFileHandle: vi.fn(),
        queryPermission: vi.fn(),
      },
    })

    await expect(getRecentProjectDirectoryHandle('project-a')).resolves.toEqual({ status: 'invalid-handle' })
  })

  it('returns a valid stored directory handle', async () => {
    const handle = createDirectoryHandle()
    installIndexedDbStub({ getResult: handle })

    await expect(getRecentProjectDirectoryHandle('project-a')).resolves.toEqual({
      status: 'found',
      handle,
    })
  })

  it('returns stored after writing the per-project handle', async () => {
    const stub = installIndexedDbStub()

    await expect(setRecentProjectDirectoryHandle('project-a', createDirectoryHandle())).resolves.toEqual({ status: 'stored' })
    expect(stub.accessedKeys).toEqual(['project-dir:project-a'])
    expect(stub.close).toHaveBeenCalledOnce()
  })

  it('returns storage-error when writing the per-project handle fails', async () => {
    installIndexedDbStub({ putError: new DOMException('put failed', 'UnknownError') })

    const result = await setRecentProjectDirectoryHandle('project-a', createDirectoryHandle())

    expect(result.status).toBe('storage-error')
    if (result.status === 'storage-error') {
      expect(result.error.message).toBe('put failed')
    }
  })
})
