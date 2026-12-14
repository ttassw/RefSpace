import type { AIProvider } from './types'

type Listener = () => void

export type ProviderStore = {
  getProvider: (providerId?: string) => AIProvider | null
  getProviders: () => AIProvider[]
  registerProvider: (provider: AIProvider) => void
  subscribe: (listener: Listener) => () => void
}

export function createProviderStore(initialProviders: AIProvider[] = []): ProviderStore {
  const providersById = new Map(initialProviders.map((provider) => [provider.id, provider]))
  const listeners = new Set<Listener>()

  function emit() {
    listeners.forEach((listener) => listener())
  }

  return {
    getProvider(providerId) {
      if (providerId) {
        return providersById.get(providerId) ?? null
      }

      return providersById.values().next().value ?? null
    },
    getProviders() {
      return Array.from(providersById.values())
    },
    registerProvider(provider) {
      providersById.set(provider.id, provider)
      emit()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
