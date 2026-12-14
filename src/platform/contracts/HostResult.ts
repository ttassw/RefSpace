export type HostStatus = 'success' | 'cancelled' | 'partial' | 'failed'

export type HostError = {
  code: string
  message: string
  path?: string
}

export type HostSuccess<T = Record<string, unknown>> = T & {
  status: 'success'
}

export type HostCancelled = {
  status: 'cancelled'
  message?: string
}

export type HostPartial<T = Record<string, unknown>> = Partial<T> & {
  status: 'partial'
  error: HostError
}

export type HostFailed = {
  status: 'failed'
  error: HostError
}

export type HostResult<T = Record<string, unknown>> =
  | HostSuccess<T>
  | HostCancelled
  | HostPartial<T>
  | HostFailed

export type ProjectRootToken = string

export function createHostFailed(code: string, message: string, path?: string): HostFailed {
  return {
    status: 'failed',
    error: {
      code,
      message,
      path,
    },
  }
}
