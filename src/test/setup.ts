import { vi } from 'vitest'

if (typeof window === 'undefined') {
  // Node-environment bridge tests share this setup file but do not need DOM shims.
} else {
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

class TestResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

Object.defineProperty(window, 'ResizeObserver', {
  configurable: true,
  value: TestResizeObserver,
})

Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
})

if (!('DOMMatrixReadOnly' in window)) {
  Object.defineProperty(window, 'DOMMatrixReadOnly', {
    configurable: true,
    value: class DOMMatrixReadOnly {
      m22 = 1
    },
  })
}

if (!('DOMPoint' in window)) {
  Object.defineProperty(window, 'DOMPoint', {
    configurable: true,
    value: class DOMPoint {
      x: number
      y: number

      constructor(x = 0, y = 0) {
        this.x = x
        this.y = y
      }

      matrixTransform() {
        return this
      }
    },
  })
}

if (!window.URL.createObjectURL) {
  Object.defineProperty(window.URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:test-object-url'),
  })
}

if (!window.URL.revokeObjectURL) {
  Object.defineProperty(window.URL, 'revokeObjectURL', {
    configurable: true,
    value: vi.fn(),
  })
}

if (!window.crypto.randomUUID) {
  Object.defineProperty(window.crypto, 'randomUUID', {
    configurable: true,
    value: vi.fn(() => '00000000-0000-4000-8000-000000000000'),
  })
}
}
