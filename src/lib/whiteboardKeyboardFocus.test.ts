import { describe, expect, it } from 'vitest'
import { shouldFocusWhiteboardCanvas } from './whiteboardKeyboardFocus'

describe('shouldFocusWhiteboardCanvas', () => {
  it('returns keyboard focus to the canvas when a node body is selected', () => {
    const nodeBody = document.createElement('div')
    nodeBody.className = 'react-flow__node'
    const nodeContent = document.createElement('div')
    nodeBody.append(nodeContent)

    expect(shouldFocusWhiteboardCanvas(nodeContent)).toBe(true)
  })

  it.each([
    ['input', '<input />'],
    ['textarea', '<textarea></textarea>'],
    ['button', '<button type="button">Action</button>'],
    ['contenteditable', '<div contenteditable="true"><span>Text</span></div>'],
    ['editor root', '<div data-editor-root><span>Editor</span></div>'],
    ['textbox role', '<div role="textbox"><span>Text</span></div>'],
  ])('does not steal focus from %s controls', (_name, markup) => {
    const host = document.createElement('div')
    host.innerHTML = markup
    const target = host.querySelector('span') ?? host.firstElementChild

    expect(shouldFocusWhiteboardCanvas(target)).toBe(false)
  })
})
