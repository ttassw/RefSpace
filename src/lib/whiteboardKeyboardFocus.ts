const interactiveFocusSelector = [
  'input',
  'textarea',
  'select',
  'button',
  'a[href]',
  '[contenteditable="true"]',
  '.monaco-editor',
  '[data-editor-root]',
  '[role="textbox"]',
].join(', ')

export function shouldFocusWhiteboardCanvas(target: EventTarget | null) {
  const element = target instanceof Element ? target : null
  return !element?.closest(interactiveFocusSelector)
}
