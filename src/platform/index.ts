import { BrowserDesktopHost } from './browser/BrowserDesktopHost'
import type { DesktopHost } from './contracts/DesktopHost'
import { isTauriRuntime } from './runtime'

let desktopHost: DesktopHost | null = null

export function getDesktopHost(): DesktopHost {
  if (!desktopHost) {
    if (isTauriRuntime()) {
      console.warn('[flow-whiteboard] Tauri desktop host is frozen in the web baseline; using Web capability guard.')
    }

    desktopHost = new BrowserDesktopHost()
  }

  return desktopHost
}

export { BrowserDesktopHost } from './browser/BrowserDesktopHost'
export type { DesktopHost } from './contracts/DesktopHost'
export type {
  AtomicTextWrite,
  ReadBinaryResult,
  ReadTextResult,
  SelectDirectoryResult,
  WriteResult,
} from './contracts/FileHost'
export type {
  HostError,
  HostResult,
  HostStatus,
  ProjectRootToken,
} from './contracts/HostResult'
