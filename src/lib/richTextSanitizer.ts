import { sanitizeWebAnchors } from './inlineLinks'
import DOMPurify from 'dompurify'

const allowedTags = ['a', 'div', 'p', 'br', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'font']
const allowedStyleProperties = [
  'color',
  'background-color',
  'font-weight',
  'font-style',
  'text-decoration',
  'text-decoration-line',
] as const

const safeColorPattern = /^(?:transparent|#[0-9a-f]{3,8}|rgba?\(\s*[\d.%]+\s*,\s*[\d.%]+\s*,\s*[\d.%]+(?:\s*[,/]\s*[\d.%]+)?\s*\)|hsla?\(\s*[\d.]+(?:deg|grad|rad|turn)?\s*[, ]\s*[\d.]+%\s*[, ]\s*[\d.]+%(?:\s*[,/]\s*[\d.%]+)?\s*\)|[a-z]+)$/i
const safeFontWeightPattern = /^(?:normal|bold|[1-9]00)$/i
const safeFontStylePattern = /^(?:normal|italic|oblique)$/i
const safeTextDecorationPattern = /^(?:none|underline|line-through|overline)(?:\s+(?:underline|line-through|overline))*$/i
const richTextSanitizerCacheMaxEntries = 128
const richTextSanitizerCacheMaxCharacters = 512 * 1024
const richTextSanitizerCacheMaxSourceLength = 32 * 1024

type RichTextSanitizerCacheEntry = {
  sanitized: string
  characterCount: number
}

const richTextSanitizerCache = new Map<string, RichTextSanitizerCacheEntry>()
let richTextSanitizerCacheCharacterCount = 0

function readCachedRichText(source: string) {
  const entry = richTextSanitizerCache.get(source)

  if (!entry) {
    return undefined
  }

  richTextSanitizerCache.delete(source)
  richTextSanitizerCache.set(source, entry)
  return entry.sanitized
}

function cacheSanitizedRichText(source: string, sanitized: string) {
  if (source.length > richTextSanitizerCacheMaxSourceLength) {
    return
  }

  const characterCount = source.length + sanitized.length
  if (characterCount > richTextSanitizerCacheMaxCharacters) {
    return
  }

  richTextSanitizerCache.set(source, { sanitized, characterCount })
  richTextSanitizerCacheCharacterCount += characterCount

  while (
    richTextSanitizerCache.size > richTextSanitizerCacheMaxEntries ||
    richTextSanitizerCacheCharacterCount > richTextSanitizerCacheMaxCharacters
  ) {
    const oldestSource = richTextSanitizerCache.keys().next().value
    if (typeof oldestSource !== 'string') {
      break
    }

    const oldestEntry = richTextSanitizerCache.get(oldestSource)
    richTextSanitizerCache.delete(oldestSource)
    richTextSanitizerCacheCharacterCount -= oldestEntry?.characterCount ?? 0
  }
}

export function clearRichTextSanitizerCache() {
  richTextSanitizerCache.clear()
  richTextSanitizerCacheCharacterCount = 0
}

function isSafeColor(value: string) {
  if (!safeColorPattern.test(value)) {
    return false
  }

  const probe = document.createElement('span')
  probe.style.color = value
  return probe.style.color.length > 0
}

function isSafeStyleValue(property: typeof allowedStyleProperties[number], value: string) {
  switch (property) {
    case 'color':
    case 'background-color':
      return isSafeColor(value)
    case 'font-weight':
      return safeFontWeightPattern.test(value)
    case 'font-style':
      return safeFontStylePattern.test(value)
    case 'text-decoration':
    case 'text-decoration-line':
      return safeTextDecorationPattern.test(value)
  }
}

function sanitizeStyleAttribute(element: HTMLElement) {
  const sourceStyle = element.getAttribute('style')

  if (!sourceStyle) {
    return
  }

  const parsedStyle = document.createElement('span')
  parsedStyle.setAttribute('style', sourceStyle)
  const safeDeclarations: string[] = []

  for (const property of allowedStyleProperties) {
    const value = parsedStyle.style.getPropertyValue(property).trim()

    if (value && isSafeStyleValue(property, value)) {
      safeDeclarations.push(`${property}: ${value}`)
    }
  }

  if (safeDeclarations.length > 0) {
    element.setAttribute('style', safeDeclarations.join('; '))
  } else {
    element.removeAttribute('style')
  }
}

function sanitizeLegacyFontColor(element: Element) {
  if (element.tagName !== 'FONT') {
    return
  }

  const color = element.getAttribute('color')?.trim() ?? ''

  if (!color || !isSafeColor(color)) {
    element.removeAttribute('color')
  }
}

export function sanitizeRichTextHtml(value: unknown) {
  const source = typeof value === 'string' ? value : ''
  const cached = readCachedRichText(source)
  if (cached !== undefined) {
    return cached
  }

  const sanitized = DOMPurify.sanitize(source, {
    ALLOWED_TAGS: allowedTags,
    ALLOWED_ATTR: ['style', 'color', 'href'],
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
  })
  const template = document.createElement('template')
  template.innerHTML = String(sanitized)

  template.content.querySelectorAll<HTMLElement>('[style]').forEach(sanitizeStyleAttribute)
  template.content.querySelectorAll('font').forEach(sanitizeLegacyFontColor)

  sanitizeWebAnchors(template.content)
  const result = template.innerHTML
  cacheSanitizedRichText(source, result)
  return result
}
