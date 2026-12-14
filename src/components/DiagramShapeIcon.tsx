import type { DiagramNodeKind } from '../lib/flowStorage'

export function DiagramShapeIcon({ kind }: { kind: DiagramNodeKind }) {
  return <svg viewBox="0 0 32 24" width="28" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
    {kind === 'terminal' ? <rect x="3" y="5" width="26" height="14" rx="7" /> : null}
    {kind === 'process' ? <rect x="3" y="4" width="26" height="16" rx="3" /> : null}
    {kind === 'decision' ? <path d="M16 2 30 12 16 22 2 12Z" /> : null}
    {kind === 'data' ? <><ellipse cx="16" cy="5" rx="11" ry="3.5" /><path d="M5 5v14c0 4.5 22 4.5 22 0V5M5 17c0 4.5 22 4.5 22 0" /></> : null}
  </svg>
}
