import type { PromptPart } from './jimengGeneration'

export function readPromptEditor(root: HTMLElement, references: Map<string, Extract<PromptPart, { type: 'image' }>>): PromptPart[] {
  const parts: PromptPart[] = []
  const addText = (text: string) => {
    const last = parts.at(-1)
    if (last?.type === 'text') last.text += text
    else if (text) parts.push({ type: 'text', text })
  }
  const visit = (node: ChildNode) => {
    if (node.nodeType === 3) { addText(node.textContent ?? ''); return }
    if (!(node instanceof HTMLElement)) return
    const id = node.dataset.generationMention
    if (id) { const ref = references.get(id); if (ref) parts.push({ ...ref }); return }
    if (node.tagName === 'BR') { addText('\n'); return }
    if (['DIV', 'P'].includes(node.tagName) && parts.length) addText('\n')
    node.childNodes.forEach(visit)
  }
  root.childNodes.forEach(visit)
  return parts
}

