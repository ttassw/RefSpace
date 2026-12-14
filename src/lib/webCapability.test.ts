import { describe, expect, it } from 'vitest'
import {
  detectWebBrowser,
  detectWebSaveCapability,
  formatWebSaveFailureMessage,
  getWebSaveCapabilityMessage,
  type WebCapabilityEnvironment,
} from './webCapability'

const showDirectoryPicker = () => Promise.resolve({})

function env(overrides: Partial<WebCapabilityEnvironment> = {}): WebCapabilityEnvironment {
  return {
    isSecureContext: true,
    showDirectoryPicker,
    navigator: {
      userAgent: 'Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36',
      userAgentData: {
        brands: [{ brand: 'Google Chrome', version: '120' }],
      },
    },
    ...overrides,
  }
}

describe('web save capability', () => {
  it('supports browsers with showDirectoryPicker in secure Web runtime', () => {
    expect(detectWebSaveCapability(env())).toEqual({
      status: 'supported',
      browser: 'chrome',
    })
  })

  it('rejects missing showDirectoryPicker', () => {
    expect(detectWebSaveCapability(env({ showDirectoryPicker: undefined }))).toMatchObject({
      status: 'unsupported',
      reason: 'missing-show-directory-picker',
      browser: 'chrome',
    })
  })

  it('rejects Tauri runtime before trying Web directory APIs', () => {
    expect(detectWebSaveCapability(env({ __TAURI_INTERNALS__: {} }))).toMatchObject({
      status: 'unsupported',
      reason: 'tauri-runtime',
    })
  })

  it('rejects non-secure contexts', () => {
    expect(detectWebSaveCapability(env({ isSecureContext: false }))).toMatchObject({
      status: 'unsupported',
      reason: 'non-secure-context',
    })
  })

  it('identifies Chrome, Edge, Safari, and Firefox for user-facing guidance', () => {
    expect(detectWebBrowser({
      userAgentData: { brands: [{ brand: 'Google Chrome' }] },
      userAgent: 'Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36',
    })).toBe('chrome')

    expect(detectWebBrowser({
      userAgentData: { brands: [{ brand: 'Microsoft Edge' }, { brand: 'Chromium' }] },
      userAgent: 'Mozilla/5.0 Edg/120.0.0.0',
    })).toBe('edge')

    expect(detectWebBrowser({
      userAgent: 'Mozilla/5.0 Version/17.0 Safari/605.1.15',
    })).toBe('safari')

    expect(detectWebBrowser({
      userAgent: 'Mozilla/5.0 Firefox/121.0',
    })).toBe('firefox')
  })

  it('uses capability-specific startup messages', () => {
    expect(getWebSaveCapabilityMessage(detectWebSaveCapability(env({ showDirectoryPicker: undefined })))).toContain('当前浏览器不支持项目目录保存')
    expect(getWebSaveCapabilityMessage(detectWebSaveCapability(env({ __TAURI__: {} })))).toContain('Tauri 文件保存已冻结')
    expect(getWebSaveCapabilityMessage(detectWebSaveCapability(env({ isSecureContext: false })))).toContain('不是安全上下文')
  })
})

describe('web save failure messages', () => {
  it('formats unsupported browser failures', () => {
    expect(formatWebSaveFailureMessage({
      kind: 'unsupported',
      capability: detectWebSaveCapability(env({ showDirectoryPicker: undefined })),
    })).toBe('保存失败：当前浏览器不支持目录保存，请用 Chrome 或 Edge 打开。')
  })

  it('formats permission, cancellation, Tauri baseline, and unknown failures', () => {
    expect(formatWebSaveFailureMessage({ kind: 'permission-denied' })).toBe('保存失败：未获得目录权限，请重新选择项目目录。')
    expect(formatWebSaveFailureMessage({ kind: 'cancelled' })).toBe('保存取消：你取消了目录选择。')
    expect(formatWebSaveFailureMessage({
      kind: 'tauri-baseline',
      capability: detectWebSaveCapability(env({ __TAURI_INTERNALS__: {} })),
    })).toBe('保存失败：当前 Web baseline 不支持 Tauri 文件写入。')
    expect(formatWebSaveFailureMessage({ kind: 'unknown', detail: '磁盘空间不足' })).toBe('保存失败：磁盘空间不足')
  })
})
