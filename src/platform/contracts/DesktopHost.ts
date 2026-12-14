import type { AppRuntime } from '../runtime'
import type { FileHost } from './FileHost'

export interface DesktopHost extends FileHost {
  runtime: AppRuntime
}
