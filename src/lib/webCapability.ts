export type SupportedWebSaveBrowser = 'chrome' | 'edge' | 'unknown-chromium' | 'unknown'

export type WebSaveCapability =
  | {
      status: 'supported'
      browser: SupportedWebSaveBrowser
    }
  | {
      status: 'unsupported'
      reason:
        | 'missing-show-directory-picker'
        | 'tauri-runtime'
        | 'non-secure-context'
        | 'unknown'
      browser: string
    }

export type WebSaveFailureKind =
  | 'unsupported'
  | 'cancelled'
  | 'permission-denied'
  | 'directory-lost'
  | 'write-failed'
  | 'tauri-baseline'
  | 'unknown'

type UserAgentBrand = {
  brand: string
  version?: string
}

type CapabilityNavigator = {
  userAgent?: string
  userAgentData?: {
    brands?: UserAgentBrand[]
  }
}

export type WebCapabilityEnvironment = {
  showDirectoryPicker?: unknown
  isSecureContext?: boolean
  navigator?: CapabilityNavigator
  __TAURI__?: unknown
  __TAURI_INTERNALS__?: unknown
}

export function isTauriWebRuntime(environment: WebCapabilityEnvironment | undefined = getDefaultEnvironment()) {
  return !!(environment?.__TAURI__ || environment?.__TAURI_INTERNALS__)
}

export function detectWebBrowser(navigatorLike: CapabilityNavigator | undefined = getDefaultEnvironment()?.navigator) {
  const brands = navigatorLike?.userAgentData?.brands ?? []
  const brandNames = brands.map((brand) => brand.brand.toLowerCase())
  const userAgent = navigatorLike?.userAgent?.toLowerCase() ?? ''

  if (
    brandNames.some((brand) => brand.includes('microsoft edge')) ||
    /\bedg\//.test(userAgent)
  ) {
    return 'edge'
  }

  if (
    brandNames.some((brand) => brand.includes('google chrome')) ||
    /\bchrome\//.test(userAgent) && !/\bedg\//.test(userAgent)
  ) {
    return 'chrome'
  }

  if (
    brandNames.some((brand) => brand === 'chromium' || brand.includes('chromium')) ||
    /\bchromium\//.test(userAgent)
  ) {
    return 'unknown-chromium'
  }

  if (/\bfirefox\//.test(userAgent)) {
    return 'firefox'
  }

  if (/\bsafari\//.test(userAgent) && !/\b(chrome|chromium|crios|fxios|edg)\//.test(userAgent)) {
    return 'safari'
  }

  return 'unknown'
}

export function detectWebSaveCapability(
  environment: WebCapabilityEnvironment | undefined = getDefaultEnvironment(),
): WebSaveCapability {
  const browser = detectWebBrowser(environment?.navigator)

  if (!environment) {
    return {
      status: 'unsupported',
      reason: 'unknown',
      browser,
    }
  }

  if (isTauriWebRuntime(environment)) {
    return {
      status: 'unsupported',
      reason: 'tauri-runtime',
      browser,
    }
  }

  if (environment.isSecureContext === false) {
    return {
      status: 'unsupported',
      reason: 'non-secure-context',
      browser,
    }
  }

  if (typeof environment.showDirectoryPicker !== 'function') {
    return {
      status: 'unsupported',
      reason: 'missing-show-directory-picker',
      browser,
    }
  }

  return {
    status: 'supported',
    browser: normalizeSupportedBrowser(browser),
  }
}

export function getWebSaveCapabilityMessage(capability: WebSaveCapability) {
  if (capability.status === 'supported') {
    return ''
  }

  switch (capability.reason) {
    case 'tauri-runtime':
      return '当前是 Web baseline，Tauri 文件保存已冻结。请使用 Chrome/Edge 浏览器打开 Web 版本，或切回桌面分支。'
    case 'non-secure-context':
      return '当前页面不是安全上下文，无法使用目录保存。请使用 http://127.0.0.1 或 https 环境。'
    case 'missing-show-directory-picker':
      return '当前浏览器不支持项目目录保存。请使用 Chrome 或 Edge 打开本地地址。'
    default:
      return '当前环境暂不支持项目目录保存。请使用 Chrome 或 Edge 打开本地地址。'
  }
}

export function formatWebSaveFailureMessage(options: {
  kind: WebSaveFailureKind
  capability?: WebSaveCapability
  detail?: string
}) {
  if (options.capability?.status === 'unsupported') {
    switch (options.capability.reason) {
      case 'tauri-runtime':
        return '保存失败：当前 Web baseline 不支持 Tauri 文件写入。'
      case 'non-secure-context':
        return '保存失败：当前页面不是安全上下文，无法使用目录保存。请使用 http://127.0.0.1 或 https 环境。'
      case 'missing-show-directory-picker':
        return '保存失败：当前浏览器不支持目录保存，请用 Chrome 或 Edge 打开。'
      default:
        return '保存失败：当前环境暂不支持目录保存，请用 Chrome 或 Edge 打开。'
    }
  }

  switch (options.kind) {
    case 'cancelled':
      return '保存取消：你取消了目录选择。'
    case 'permission-denied':
      return '保存失败：未获得目录权限，请重新选择项目目录。'
    case 'directory-lost':
      return '保存失败：项目目录句柄已失效，请重新选择项目目录。'
    case 'write-failed':
      return options.detail
        ? `保存失败：写入项目目录失败。${options.detail}`
        : '保存失败：写入项目目录失败，请检查目录权限或稍后重试。'
    case 'tauri-baseline':
      return '保存失败：当前 Web baseline 不支持 Tauri 文件写入。'
    case 'unsupported':
      return '保存失败：当前环境暂不支持目录保存，请用 Chrome 或 Edge 打开。'
    default:
      return options.detail
        ? `保存失败：${options.detail}`
        : '保存失败：发生未知错误，请重新选择项目目录后重试。'
  }
}

function normalizeSupportedBrowser(browser: string): SupportedWebSaveBrowser {
  if (browser === 'chrome' || browser === 'edge' || browser === 'unknown-chromium') {
    return browser
  }

  return 'unknown'
}

function getDefaultEnvironment(): WebCapabilityEnvironment | undefined {
  if (typeof window === 'undefined') {
    return undefined
  }

  return window as Window & WebCapabilityEnvironment
}
