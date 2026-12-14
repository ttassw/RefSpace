type GroupingKeyEvent = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey'>

export function resolveGroupingShortcut(event: GroupingKeyEvent): 'group' | 'ungroup' | null {
  if (event.key.toLowerCase() !== 'g') {
    return null
  }

  if (event.shiftKey) {
    return 'ungroup'
  }

  return event.metaKey || event.ctrlKey ? 'group' : null
}
