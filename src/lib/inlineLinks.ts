// Call on sanitized HTML only; text content and formatting remain unchanged.
export function safeWebHref(value: string | null): string | null {
  if (!value || value.length > 8192) return null
  try {
    const url = new URL(/^www\./i.test(value) ? `https://${value}` : value)
    return ['http:', 'https:'].includes(url.protocol) && url.hostname && !url.username && !url.password ? url.href : null
  } catch { return null }
}

export function sanitizeWebAnchors(root: ParentNode) {
  for (const anchor of root.querySelectorAll<HTMLAnchorElement>('a')) {
    const href = safeWebHref(anchor.getAttribute('href'))
    if (!href) { anchor.replaceWith(...Array.from(anchor.childNodes)); continue }
    anchor.href = href; anchor.target = '_blank'; anchor.rel = 'noopener noreferrer'
    anchor.className = 'inline-web-link nodrag nopan'; anchor.draggable = false
  }
}

function urlMatches(text: string) {
  const matches: Array<{ index: number; text: string; href: string }> = []
  for (const match of text.matchAll(/(?:https?:\/\/|www\.)[^\s<>"'`，。；：！？、（）【】「」]+/gi)) {
    let value = match[0].replace(/[.,;:!?…]+$/, '')
    for (const [open, close] of [['(', ')'], ['[', ']'], ['{', '}']]) {
      while (value.endsWith(close) && value.split(close).length > value.split(open).length) value = value.slice(0, -1)
    }
    const href = safeWebHref(value)
    if (href) matches.push({ index: match.index!, text: value, href })
  }
  return matches
}

export function linkifyWebUrls(html: string): string {
  if (!/(?:https?:\/\/|www\.|<a[\s>])/i.test(html)) return html
  const root = document.createElement('div'); root.innerHTML = html
  sanitizeWebAnchors(root)
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const textNodes: Text[] = []
  while (walker.nextNode()) if (!walker.currentNode.parentElement?.closest('a,script,style')) textNodes.push(walker.currentNode as Text)
  for (const node of textNodes) {
    const text = node.data; const matches = urlMatches(text)
    if (!matches.length) continue
    const fragment = document.createDocumentFragment(); let offset = 0
    for (const match of matches) {
      fragment.append(text.slice(offset, match.index))
      const anchor = document.createElement('a'); anchor.href = match.href; anchor.textContent = match.text
      fragment.append(anchor); offset = match.index + match.text.length
    }
    fragment.append(text.slice(offset)); node.replaceWith(fragment)
  }
  sanitizeWebAnchors(root)
  return root.innerHTML
}

export function collectWebLinks(html: string): string[] {
  const root = document.createElement('div'); root.innerHTML = linkifyWebUrls(html)
  return [...new Set(Array.from(root.querySelectorAll('a'), anchor => anchor.href))]
}

// Compatibility for files saved by the earlier separate-link UI. Never discard them.
export function legacyNodeLinksHtml(value: unknown, existingHtml: string): string {
  if (!Array.isArray(value)) return ''
  const existing = new Set(collectWebLinks(existingHtml)); const root = document.createElement('div')
  for (const link of value) {
    const href = safeWebHref(typeof link?.url === 'string' ? link.url : null)
    if (!href || existing.has(href)) continue
    existing.add(href)
    const p = document.createElement('p')
    p.textContent = typeof link.label === 'string' && link.label.trim() ? `${link.label.trim()} ${href}` : href
    root.append(p)
  }
  return root.innerHTML
}
