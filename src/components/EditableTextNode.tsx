import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Handle, NodeResizeControl, Position, ResizeControlVariant, type NodeProps } from 'reactflow'
import { useVerifyNodeRenderDuringDrag } from './dragRenderVerification'
import { useNodeVisualState } from './nodeVisualInteractionStore'
import { linkifyWebUrls } from '../lib/inlineLinks'
import './inline-links.css'
import { sanitizeRichTextHtml } from '../lib/richTextSanitizer'

export type NodeTone = 'mist' | 'stone' | 'slate' | 'smoke' | 'sage' | 'frost' | 'blush' | 'dusk'

type ColorOption = {
  name: string
  value: string
}

const textColorOptions: ColorOption[] = [
  { name: '??', value: '#2b2f36' },
  { name: '???', value: '#aeb3bb' },
  { name: '???', value: '#e0bf12' },
  { name: '???', value: '#f4ab31' },
  { name: '???', value: '#f25d2a' },
  { name: '???', value: '#d92d9c' },
  { name: '??', value: '#9c50d3' },
  { name: '???', value: '#4863e7' },
  { name: '???', value: '#2f9adf' },
  { name: '???', value: '#23b9b0' },
  { name: '??', value: '#63c400' },
]

const highlightColorOptions: ColorOption[] = [
  { name: '??', value: 'transparent' },
  { name: '???', value: '#f1f1f1' },
  { name: '???', value: '#fbf2c3' },
  { name: '???', value: '#fde8bf' },
  { name: '???', value: '#fbded6' },
  { name: '???', value: '#f6d5ea' },
  { name: '??', value: '#eadcf6' },
  { name: '???', value: '#dde3fb' },
  { name: '???', value: '#d8edfb' },
  { name: '???', value: '#d1efed' },
  { name: '??', value: '#dff2c9' },
]

type SelectionToolbarState = {
  visible: boolean
  left: number
  top: number
}

type ColorMenu = 'text' | 'highlight' | null
type EditorMode = 'title' | 'content' | null
type CaretPoint = { x: number; y: number } | null
type BlockContextMenuState = {
  visible: boolean
  left: number
  top: number
}
type BlockMenuPosition = {
  left: number
  top: number
}
type BlockDropPosition = 'before' | 'after'
type BlockDropTarget = {
  blockId: string
  position: BlockDropPosition
}
type BlockPointerDragState = {
  pointerId: number
  blockId: string
  handleElement: HTMLButtonElement
  startX: number
  startY: number
  active: boolean
}

const blockHandleDragThreshold = 4

export type PromptTextBlock = {
  id: string
  contentHtml: string
}

export type EditableTextNodeData = {
  title: string
  contentHtml: string
  promptBlocks?: PromptTextBlock[]
  tone?: NodeTone
  onTitleChange: (nextValue: string) => void
  onContentChange: (nextValue: string) => void
  onPromptBlocksChange?: (nextValue: PromptTextBlock[]) => void
  onEditStart?: () => void
  onEditEnd?: () => void
  readOnly?: boolean
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function plainTextToHtml(value: string) {
  return value
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => `<div>${escapeHtml(line)}</div>`)
    .join('')
}

function getPreviewHtml(contentHtml: string) {
  return linkifyWebUrls(sanitizeRichTextHtml(contentHtml)) || '<div>双击编辑内容</div>'
}

function normalizePromptBlocks(blocks: PromptTextBlock[] | undefined, fallbackHtml: string): PromptTextBlock[] {
  const validBlocks = Array.isArray(blocks)
    ? blocks
        .map((block, index) => ({
          id: block.id || `block-${index + 1}`,
          contentHtml: sanitizeRichTextHtml(block.contentHtml) || '<div><br></div>',
        }))
        .filter((block) => block.id.trim().length > 0)
    : []

  if (validBlocks.length > 0) {
    return validBlocks
  }

  return [
    {
      id: 'block-1',
      contentHtml: sanitizeRichTextHtml(fallbackHtml) || '<div><br></div>',
    },
  ]
}

function createPromptBlock(): PromptTextBlock {
  return {
    id: `block-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    contentHtml: '<div><br></div>',
  }
}

function joinPromptBlockHtml(blocks: PromptTextBlock[]) {
  return blocks.map((block) => block.contentHtml || '<div><br></div>').join('')
}

function htmlToPlainText(html: string) {
  const element = document.createElement('div')
  element.innerHTML = sanitizeRichTextHtml(html)

  let text = ''
  const blockElementNames = new Set([
    'ADDRESS',
    'ARTICLE',
    'ASIDE',
    'BLOCKQUOTE',
    'DIV',
    'FIGCAPTION',
    'FIGURE',
    'FOOTER',
    'FORM',
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'HEADER',
    'LI',
    'MAIN',
    'NAV',
    'P',
    'PRE',
    'SECTION',
  ])

  function appendLineBreak() {
    if (text.length > 0 && !text.endsWith('\n')) {
      text += '\n'
    }
  }

  function appendNodeText(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent ?? ''
      return
    }

    if (!(node instanceof HTMLElement)) {
      return
    }

    if (node.tagName === 'BR') {
      text += '\n'
      return
    }

    const isBlockElement = blockElementNames.has(node.tagName)
    const startLength = text.length

    node.childNodes.forEach(appendNodeText)

    if (isBlockElement && text.length > startLength) {
      appendLineBreak()
    }
  }

  element.childNodes.forEach(appendNodeText)

  return text
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function blocksToPlainText(blocks: PromptTextBlock[]) {
  return blocks
    .map((block) => htmlToPlainText(block.contentHtml))
    .filter((text) => text.length > 0)
    .join('\n\n')
}

function getBlockDropTargetFromPoint(clientX: number, clientY: number): BlockDropTarget | null {
  const target = document.elementFromPoint(clientX, clientY)
  const blockElement = target instanceof Element
    ? target.closest<HTMLElement>('[data-block-id]')
    : null
  const blockId = blockElement?.dataset.blockId

  if (!blockElement || !blockId) {
    return null
  }

  const rect = blockElement.getBoundingClientRect()

  return {
    blockId,
    position: clientY > rect.top + rect.height / 2 ? 'after' : 'before',
  }
}

async function copyTextToClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }

  const textArea = document.createElement('textarea')
  textArea.value = text
  textArea.setAttribute('readonly', 'true')
  textArea.style.position = 'fixed'
  textArea.style.left = '-9999px'
  document.body.append(textArea)
  textArea.select()
  document.execCommand('copy')
  textArea.remove()
}

function placeCaretAtPoint(contentElement: HTMLElement, point: CaretPoint) {
  if (!point) {
    return false
  }

  const selection = window.getSelection()

  if (!selection) {
    return false
  }

  if (document.caretPositionFromPoint) {
    const caret = document.caretPositionFromPoint(point.x, point.y)

    if (caret && contentElement.contains(caret.offsetNode)) {
      const range = document.createRange()
      range.setStart(caret.offsetNode, caret.offset)
      range.collapse(true)
      selection.removeAllRanges()
      selection.addRange(range)
      return true
    }
  }

  if (document.caretRangeFromPoint) {
    const range = document.caretRangeFromPoint(point.x, point.y)

    if (range && contentElement.contains(range.startContainer)) {
      range.collapse(true)
      selection.removeAllRanges()
      selection.addRange(range)
      return true
    }
  }

  return false
}

function moveCaretToEnd(contentElement: HTMLElement) {
  const selection = window.getSelection()

  if (!selection) {
    return
  }

  const range = document.createRange()
  range.selectNodeContents(contentElement)
  range.collapse(false)
  selection.removeAllRanges()
  selection.addRange(range)
}

function EditableTextNodeComponent({
  id,
  data,
  selected,
}: NodeProps<EditableTextNodeData>) {
  const nodeRef = useRef<HTMLDivElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const blockMenuRef = useRef<HTMLDivElement>(null)
  const titleInputRef = useRef<HTMLInputElement>(null)
  const contentRefs = useRef(new Map<string, HTMLDivElement>())
  const pendingCaretPointRef = useRef<CaretPoint>(null)
  const lastSelectionRangeRef = useRef<Range | null>(null)
  const selectionToolbarFrameRef = useRef<number | null>(null)
  const selectionSyncEnabledRef = useRef(false)
  const isTitleComposingRef = useRef(false)
  const blockPointerDragRef = useRef<BlockPointerDragState | null>(null)
  const [activeEditor, setActiveEditor] = useState<EditorMode>(null)
  const [activeBlockId, setActiveBlockId] = useState<string | null>(null)
  const [draftTitle, setDraftTitle] = useState(data.title)
  const [toolbarState, setToolbarState] = useState<SelectionToolbarState>({
    visible: false,
    left: 0,
    top: 0,
  })
  const [openColorMenu, setOpenColorMenu] = useState<ColorMenu>(null)
  const [draggingBlockId, setDraggingBlockId] = useState<string | null>(null)
  const [dragOverBlockId, setDragOverBlockId] = useState<string | null>(null)
  const [openBlockMenuId, setOpenBlockMenuId] = useState<string | null>(null)
  const [blockMenuPosition, setBlockMenuPosition] = useState<BlockMenuPosition | null>(null)
  const [contextMenuState, setContextMenuState] = useState<BlockContextMenuState>({
    visible: false,
    left: 0,
    top: 0,
  })
  useVerifyNodeRenderDuringDrag(id, 'EditableTextNode')
  const { connectionHint } = useNodeVisualState(id)
  const promptBlocks = useMemo(
    () => normalizePromptBlocks(data.promptBlocks, data.contentHtml),
    [data.contentHtml, data.promptBlocks],
  )

  const getActiveContentElement = useCallback(() => {
    return activeBlockId ? contentRefs.current.get(activeBlockId) ?? null : null
  }, [activeBlockId])

  useEffect(() => {
    const contentElement = getActiveContentElement()
    const activeBlock = promptBlocks.find((block) => block.id === activeBlockId)

    if (!contentElement || activeEditor !== 'content') {
      return
    }

    const nextHtml = sanitizeRichTextHtml(activeBlock?.contentHtml) || '<div><br></div>'

    if (contentElement.innerHTML !== nextHtml) {
      contentElement.innerHTML = nextHtml
    }
  }, [activeBlockId, activeEditor, getActiveContentElement, promptBlocks])

  function hideToolbar() {
    setOpenColorMenu(null)
    lastSelectionRangeRef.current = null
    setToolbarState((currentState) =>
      currentState.visible ? { ...currentState, visible: false } : currentState,
    )
  }

  function syncSelectionToolbar() {
    if (activeEditor !== 'content') {
      hideToolbar()
      return
    }

    const selection = window.getSelection()
    const nodeElement = nodeRef.current

    if (!selection || selection.rangeCount === 0 || selection.isCollapsed || !nodeElement) {
      hideToolbar()
      return
    }

    const range = selection.getRangeAt(0)

    if (!nodeElement.contains(range.commonAncestorContainer)) {
      hideToolbar()
      return
    }

    lastSelectionRangeRef.current = range.cloneRange()

    const rangeRect = range.getBoundingClientRect()
    const toolbarTop = Math.max(12, rangeRect.top - 12)

    setToolbarState({
      visible: true,
      left: rangeRect.left + rangeRect.width / 2,
      top: toolbarTop,
    })
  }

  const syncSelectionToolbarRef = useRef(syncSelectionToolbar)
  syncSelectionToolbarRef.current = syncSelectionToolbar
  selectionSyncEnabledRef.current = activeEditor === 'content' && !data.readOnly

  const cancelSelectionToolbarSync = useCallback(() => {
    if (selectionToolbarFrameRef.current !== null) {
      window.cancelAnimationFrame(selectionToolbarFrameRef.current)
      selectionToolbarFrameRef.current = null
    }
  }, [])

  const scheduleSelectionToolbarSync = useCallback(() => {
    if (!selectionSyncEnabledRef.current || selectionToolbarFrameRef.current !== null) {
      return
    }

    selectionToolbarFrameRef.current = window.requestAnimationFrame(() => {
      selectionToolbarFrameRef.current = null
      if (selectionSyncEnabledRef.current) {
        syncSelectionToolbarRef.current()
      }
    })
  }, [])

  useEffect(() => {
    if (activeEditor === 'title') {
      const frame = window.requestAnimationFrame(() => {
        titleInputRef.current?.focus()
        titleInputRef.current?.select()
      })
      return () => window.cancelAnimationFrame(frame)
    }

    if (activeEditor === 'content') {
      const frame = window.requestAnimationFrame(() => {
        const contentElement = getActiveContentElement()

        if (!contentElement) {
          return
        }

        contentElement.focus()

        const placed = placeCaretAtPoint(contentElement, pendingCaretPointRef.current)

        if (!placed) {
          moveCaretToEnd(contentElement)
        }

        pendingCaretPointRef.current = null
        scheduleSelectionToolbarSync()
      })
      return () => window.cancelAnimationFrame(frame)
    }
  }, [activeBlockId, activeEditor, getActiveContentElement, scheduleSelectionToolbarSync])

  useEffect(() => {
    if (activeEditor !== 'content' || data.readOnly) {
      return
    }

    document.addEventListener('selectionchange', scheduleSelectionToolbarSync)
    return () => {
      document.removeEventListener('selectionchange', scheduleSelectionToolbarSync)
      cancelSelectionToolbarSync()
    }
  }, [activeEditor, cancelSelectionToolbarSync, data.readOnly, scheduleSelectionToolbarSync])

  function beginEditing(mode: Exclude<EditorMode, null>, point?: CaretPoint, blockId?: string) {
    if (data.readOnly) {
      return
    }

    if (mode === 'title') {
      setDraftTitle(data.title)
    }

    if (mode === 'content') {
      pendingCaretPointRef.current = point ?? null
      setActiveBlockId(blockId ?? promptBlocks[0]?.id ?? null)
    }

    if (activeEditor !== mode) {
      data.onEditStart?.()
      setActiveEditor(mode)
    }
  }

  const commitTitle = useCallback((nextTitle = draftTitle) => {
    if (nextTitle !== data.title) {
      data.onTitleChange(nextTitle)
    }
  }, [data, draftTitle])

  const endEditing = useCallback(() => {
    if (activeEditor === 'title') {
      commitTitle()
    }

    pendingCaretPointRef.current = null
    setActiveEditor(null)
    setActiveBlockId(null)
    hideToolbar()
    data.onEditEnd?.()
  }, [activeEditor, commitTitle, data])

  const needsOutsideClick = activeEditor !== null || openBlockMenuId !== null ||
    contextMenuState.visible || toolbarState.visible || openColorMenu !== null

  useEffect(() => {
    if (!needsOutsideClick) {
      return
    }

    function handleDocumentMouseDown(event: MouseEvent) {
      const target = event.target

      if (!(target instanceof Node)) {
        return
      }

      if (
        nodeRef.current?.contains(target) ||
        toolbarRef.current?.contains(target) ||
        blockMenuRef.current?.contains(target)
      ) {
        return
      }

      window.getSelection()?.removeAllRanges()
      hideToolbar()
      setOpenBlockMenuId(null)
      setContextMenuState((currentState) =>
        currentState.visible ? { ...currentState, visible: false } : currentState,
      )

      if (activeEditor) {
        endEditing()
      }
    }

    document.addEventListener('mousedown', handleDocumentMouseDown)
    return () => document.removeEventListener('mousedown', handleDocumentMouseDown)
  }, [activeEditor, endEditing, needsOutsideClick])

  function commitPromptBlocks(nextBlocks: PromptTextBlock[]) {
    if (data.onPromptBlocksChange) {
      data.onPromptBlocksChange(nextBlocks)
      return
    }

    data.onContentChange(joinPromptBlockHtml(nextBlocks))
  }

  function handleContentInput(blockId: string) {
    const contentElement = contentRefs.current.get(blockId)
    const nextBlocks = promptBlocks.map((block) =>
      block.id === blockId
        ? {
            ...block,
            contentHtml: contentElement?.innerHTML || '<div><br></div>',
          }
        : block,
    )

    commitPromptBlocks(nextBlocks)
    scheduleSelectionToolbarSync()
  }

  function handleSelectionChange() {
    scheduleSelectionToolbarSync()
  }

  function restoreSavedSelection() {
    const selection = window.getSelection()
    const savedRange = lastSelectionRangeRef.current

    if (!selection || !savedRange) {
      return false
    }

    const contentElement = getActiveContentElement()

    if (!contentElement || !contentElement.contains(savedRange.commonAncestorContainer)) {
      return false
    }

    selection.removeAllRanges()
    selection.addRange(savedRange.cloneRange())
    return true
  }

  function applyCommand(command: 'bold' | 'foreColor' | 'hiliteColor', value?: string) {
    if (data.readOnly) {
      return
    }

    getActiveContentElement()?.focus()
    restoreSavedSelection()
    document.execCommand(command, false, value)
    if (activeBlockId) {
      handleContentInput(activeBlockId)
    }
    scheduleSelectionToolbarSync()
  }

  function handlePaste(event: React.ClipboardEvent<HTMLDivElement>, blockId: string) {
    event.preventDefault()
    const text = event.clipboardData.getData('text/plain')
    const html = plainTextToHtml(text)
    document.execCommand('insertHTML', false, html || '<div><br></div>')
    handleContentInput(blockId)
  }

  function handleColorMenuToggle(menu: ColorMenu) {
    getActiveContentElement()?.focus()
    restoreSavedSelection()
    setOpenColorMenu((currentMenu) => (currentMenu === menu ? null : menu))
  }

  function handleToolbarPress(event: ReactMouseEvent, callback: () => void) {
    event.preventDefault()
    event.stopPropagation()
    callback()
  }

  function handleTitleDoubleClick(event: ReactMouseEvent) {
    event.stopPropagation()
    beginEditing('title')
  }

  function handleContentDoubleClick(event: ReactMouseEvent, blockId: string) {
    event.stopPropagation()
    if ((event.target as Element).closest('a')) return
    beginEditing('content', { x: event.clientX, y: event.clientY }, blockId)
  }

  function handlePreviewMouseDownCapture(event: ReactMouseEvent) {
    if ((event.target as Element).closest('a') || event.detail > 1) {
      event.stopPropagation()
    }
  }

  function handleAddBlock(event: ReactMouseEvent<HTMLButtonElement>) {
    event.preventDefault()
    event.stopPropagation()

    if (data.readOnly) {
      return
    }

    const nextBlock = createPromptBlock()
    data.onEditStart?.()
    commitPromptBlocks([...promptBlocks, nextBlock])
    window.requestAnimationFrame(() => beginEditing('content', null, nextBlock.id))
  }

  async function handleCopyBlock(event: ReactMouseEvent<HTMLButtonElement>, blockId: string) {
    event.preventDefault()
    event.stopPropagation()

    const block = promptBlocks.find((currentBlock) => currentBlock.id === blockId)

    if (!block) {
      return
    }

    await copyTextToClipboard(htmlToPlainText(block.contentHtml))
    setOpenBlockMenuId(null)
  }

  function handleDeleteBlock(event: ReactMouseEvent<HTMLButtonElement>, blockId: string) {
    event.preventDefault()
    event.stopPropagation()

    if (data.readOnly) {
      return
    }

    const nextBlocks = promptBlocks.filter((block) => block.id !== blockId)
    data.onEditStart?.()
    commitPromptBlocks(nextBlocks.length > 0 ? nextBlocks : [createPromptBlock()])
    data.onEditEnd?.()
    setOpenBlockMenuId(null)
  }

  function handleMergeBlock(event: ReactMouseEvent<HTMLButtonElement>, blockId: string) {
    event.preventDefault()
    event.stopPropagation()

    if (data.readOnly || promptBlocks.length < 2) {
      return
    }

    const blockIndex = promptBlocks.findIndex((block) => block.id === blockId)

    if (blockIndex < 0) {
      return
    }

    const mergeTargetIndex = blockIndex > 0 ? blockIndex - 1 : 1
    const sourceBlock = promptBlocks[blockIndex]
    const targetBlock = promptBlocks[mergeTargetIndex]
    const mergedContentHtml = blockIndex > 0
      ? `${targetBlock.contentHtml || '<div><br></div>'}${sourceBlock.contentHtml || '<div><br></div>'}`
      : `${sourceBlock.contentHtml || '<div><br></div>'}${targetBlock.contentHtml || '<div><br></div>'}`
    const mergedBlock: PromptTextBlock = {
      ...targetBlock,
      contentHtml: mergedContentHtml,
    }
    const nextBlocks = promptBlocks
      .filter((_, index) => index !== blockIndex)
      .map((block) => (block.id === targetBlock.id ? mergedBlock : block))

    data.onEditStart?.()
    commitPromptBlocks(nextBlocks)
    data.onEditEnd?.()
    setOpenBlockMenuId(null)
  }

  function handleBlockDragStart(event: ReactDragEvent<HTMLElement>, blockId: string) {
    event.stopPropagation()
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', blockId)
    setDraggingBlockId(blockId)
  }

  function clearBlockDragState() {
    setDraggingBlockId(null)
    setDragOverBlockId(null)
  }

  function reorderPromptBlock(sourceBlockId: string, targetBlockId: string, position: BlockDropPosition = 'before') {
    if (!sourceBlockId || sourceBlockId === targetBlockId) {
      clearBlockDragState()
      return false
    }

    const sourceIndex = promptBlocks.findIndex((block) => block.id === sourceBlockId)
    const targetIndex = promptBlocks.findIndex((block) => block.id === targetBlockId)

    if (sourceIndex < 0 || targetIndex < 0) {
      clearBlockDragState()
      return false
    }

    const currentOrder = promptBlocks.map((block) => block.id).join('\n')
    const nextBlocks = [...promptBlocks]
    const [movedBlock] = nextBlocks.splice(sourceIndex, 1)
    let insertionIndex = sourceIndex < targetIndex ? targetIndex - 1 : targetIndex

    if (position === 'after') {
      insertionIndex += 1
    }

    nextBlocks.splice(Math.max(0, Math.min(insertionIndex, nextBlocks.length)), 0, movedBlock)

    if (nextBlocks.map((block) => block.id).join('\n') === currentOrder) {
      clearBlockDragState()
      return false
    }

    data.onEditStart?.()
    commitPromptBlocks(nextBlocks)
    data.onEditEnd?.()
    clearBlockDragState()
    return true
  }

  function handleBlockDragOver(event: ReactDragEvent<HTMLElement>, blockId: string) {
    if (!draggingBlockId || draggingBlockId === blockId) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    setDragOverBlockId(blockId)
  }

  function handleBlockDrop(event: ReactDragEvent<HTMLElement>, targetBlockId: string) {
    event.preventDefault()
    event.stopPropagation()

    const sourceBlockId = draggingBlockId ?? event.dataTransfer.getData('text/plain')
    const dropTarget = getBlockDropTargetFromPoint(event.clientX, event.clientY)
    const targetPosition = dropTarget?.blockId === targetBlockId ? dropTarget.position : 'before'

    reorderPromptBlock(sourceBlockId, targetBlockId, targetPosition)
  }

  function handleBlockHandlePointerDown(event: ReactPointerEvent<HTMLButtonElement>, blockId: string) {
    if (data.readOnly) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    cancelBlockHandleDrag()
    event.currentTarget.setPointerCapture(event.pointerId)
    blockPointerDragRef.current = {
      pointerId: event.pointerId,
      blockId,
      handleElement: event.currentTarget,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
    }
    window.addEventListener('pointermove', handleWindowBlockHandlePointerMove, true)
    window.addEventListener('pointerup', handleWindowBlockHandlePointerUp, true)
    window.addEventListener('pointercancel', handleWindowBlockHandlePointerCancel, true)
  }

  function handleBlockHandlePointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const dragState = blockPointerDragRef.current

    if (!dragState || dragState.pointerId !== event.pointerId) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    updateBlockHandleDrag(event.clientX, event.clientY)
  }

  function handleBlockHandlePointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    const dragState = blockPointerDragRef.current

    if (!dragState || dragState.pointerId !== event.pointerId) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    finishBlockHandleDrag(event.clientX, event.clientY, true)
  }

  function handleBlockHandlePointerCancel(event: ReactPointerEvent<HTMLButtonElement>) {
    const dragState = blockPointerDragRef.current

    if (!dragState || dragState.pointerId !== event.pointerId) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    cancelBlockHandleDrag()
  }

  function handleBlockHandleLostPointerCapture(event: ReactPointerEvent<HTMLButtonElement>) {
    const dragState = blockPointerDragRef.current

    if (!dragState || dragState.pointerId !== event.pointerId) {
      return
    }

    cancelBlockHandleDrag()
  }

  function handleWindowBlockHandlePointerMove(event: PointerEvent) {
    const dragState = blockPointerDragRef.current

    if (!dragState || dragState.pointerId !== event.pointerId) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    updateBlockHandleDrag(event.clientX, event.clientY)
  }

  function handleWindowBlockHandlePointerUp(event: PointerEvent) {
    const dragState = blockPointerDragRef.current

    if (!dragState || dragState.pointerId !== event.pointerId) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    finishBlockHandleDrag(event.clientX, event.clientY, true)
  }

  function handleWindowBlockHandlePointerCancel(event: PointerEvent) {
    const dragState = blockPointerDragRef.current

    if (!dragState || dragState.pointerId !== event.pointerId) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    cancelBlockHandleDrag()
  }

  function updateBlockHandleDrag(clientX: number, clientY: number) {
    const dragState = blockPointerDragRef.current

    if (!dragState) {
      return
    }

    if (!dragState.active) {
      const distance = Math.hypot(clientX - dragState.startX, clientY - dragState.startY)

      if (distance < blockHandleDragThreshold || activeEditor === 'content') {
        return
      }

      dragState.active = true
      setOpenBlockMenuId(null)
      setDraggingBlockId(dragState.blockId)
    }

    const dropTarget = getBlockDropTargetFromPoint(clientX, clientY)
    setDragOverBlockId(
      dropTarget && dropTarget.blockId !== dragState.blockId ? dropTarget.blockId : null,
    )
  }

  function finishBlockHandleDrag(clientX: number, clientY: number, shouldToggleMenu: boolean) {
    const dragState = blockPointerDragRef.current

    if (!dragState) {
      return
    }

    const wasActive = dragState.active
    blockPointerDragRef.current = null
    removeBlockHandleWindowListeners()
    releaseBlockHandlePointerCapture(dragState)

    if (!wasActive) {
      clearBlockDragState()

      if (shouldToggleMenu) {
        const anchorRect = dragState.handleElement.getBoundingClientRect()
        const menuWidth = 132
        const menuHeight = 158
        const viewportMargin = 8
        const menuGap = 6
        const hasRoomBelow = window.innerHeight - anchorRect.bottom >= menuHeight + menuGap

        setBlockMenuPosition({
          left: Math.min(
            window.innerWidth - menuWidth - viewportMargin,
            Math.max(viewportMargin, anchorRect.right - menuWidth),
          ),
          top: hasRoomBelow
            ? anchorRect.bottom + menuGap
            : Math.max(viewportMargin, anchorRect.top - menuHeight - menuGap),
        })
        setOpenBlockMenuId((currentId) => (currentId === dragState.blockId ? null : dragState.blockId))
      }

      return
    }

    const dropTarget = getBlockDropTargetFromPoint(clientX, clientY)

    if (!dropTarget) {
      clearBlockDragState()
      return
    }

    reorderPromptBlock(dragState.blockId, dropTarget.blockId, dropTarget.position)
  }

  function cancelBlockHandleDrag() {
    const dragState = blockPointerDragRef.current

    blockPointerDragRef.current = null
    removeBlockHandleWindowListeners()

    if (dragState) {
      releaseBlockHandlePointerCapture(dragState)
    }

    clearBlockDragState()
  }

  function releaseBlockHandlePointerCapture(dragState: BlockPointerDragState) {
    if (dragState.handleElement.hasPointerCapture(dragState.pointerId)) {
      dragState.handleElement.releasePointerCapture(dragState.pointerId)
    }
  }

  function removeBlockHandleWindowListeners() {
    window.removeEventListener('pointermove', handleWindowBlockHandlePointerMove, true)
    window.removeEventListener('pointerup', handleWindowBlockHandlePointerUp, true)
    window.removeEventListener('pointercancel', handleWindowBlockHandlePointerCancel, true)
  }

  function handleBlockDragEnd() {
    cancelBlockHandleDrag()
  }

  function handleNodeContextMenu(event: ReactMouseEvent<HTMLDivElement>) {
    if (data.readOnly) {
      return
    }

    event.preventDefault()
    event.stopPropagation()

    const nodeElement = nodeRef.current

    if (!nodeElement) {
      return
    }

    const rect = nodeElement.getBoundingClientRect()
    const scaleX = nodeElement.offsetWidth / Math.max(rect.width, 1)
    const scaleY = nodeElement.offsetHeight / Math.max(rect.height, 1)

    setContextMenuState({
      visible: true,
      left: (event.clientX - rect.left) * scaleX,
      top: (event.clientY - rect.top) * scaleY,
    })
  }

  async function handleCopyAllBlocks(event: ReactMouseEvent<HTMLButtonElement>) {
    event.preventDefault()
    event.stopPropagation()
    await copyTextToClipboard(blocksToPlainText(promptBlocks))
    setOpenBlockMenuId(null)
    setContextMenuState((currentState) => ({ ...currentState, visible: false }))
  }

  const isTitleEditing = activeEditor === 'title' && !data.readOnly
  const isContentEditing = activeEditor === 'content' && !data.readOnly
  const titleValue = data.title.trim() || '未命名阶段'

  const toolbarElement = toolbarState.visible ? (
    <div
      className="node-toolbar node-toolbar--floating nodrag nopan"
      onMouseDown={(event) => event.preventDefault()}
      ref={toolbarRef}
      style={{
        left: toolbarState.left,
        top: toolbarState.top,
      }}
    >
      <button
        className="node-toolbar__button"
        onMouseDown={(event) => handleToolbarPress(event, () => applyCommand('bold'))}
        type="button"
      >
        B
      </button>
      <button
        className={`node-toolbar__button${openColorMenu === 'text' ? ' node-toolbar__button--active' : ''}`}
        onMouseDown={(event) => handleToolbarPress(event, () => handleColorMenuToggle('text'))}
        type="button"
      >
        A
      </button>
      <button
        className={`node-toolbar__button${openColorMenu === 'highlight' ? ' node-toolbar__button--active' : ''}`}
        onMouseDown={(event) => handleToolbarPress(event, () => handleColorMenuToggle('highlight'))}
        type="button"
      >
        H
      </button>

      {openColorMenu ? (
        <div className="node-toolbar__menu">
          {(openColorMenu === 'text' ? textColorOptions : highlightColorOptions).map((option) => (
            <button
              className="node-toolbar__swatch-button"
              key={`${openColorMenu}-${option.value}`}
              onMouseDown={(event) =>
                handleToolbarPress(event, () => {
                  applyCommand(openColorMenu === 'text' ? 'foreColor' : 'hiliteColor', option.value)
                  setOpenColorMenu(null)
                })
              }
              type="button"
            >
              <span
                className={`node-toolbar__swatch${option.value === 'transparent' ? ' node-toolbar__swatch--empty' : ''}`}
                style={option.value === 'transparent' ? undefined : { backgroundColor: option.value }}
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  ) : null

  return (
    <div
      className={`editable-node editable-node--${data.tone ?? 'mist'}${
        connectionHint ? ' editable-node--connection-target' : ''
      }`}
      onContextMenu={handleNodeContextMenu}
      ref={nodeRef}
    >
      {!data.readOnly ? (
        <>
          <NodeResizeControl
            className="editable-node__resize-handle"
            minHeight={120}
            minWidth={220}
            position="top-left"
            style={{ display: selected ? undefined : 'none' }}
            variant={ResizeControlVariant.Handle}
          />
          <NodeResizeControl
            className="editable-node__resize-handle"
            minHeight={120}
            minWidth={220}
            position="top-right"
            style={{ display: selected ? undefined : 'none' }}
            variant={ResizeControlVariant.Handle}
          />
          <NodeResizeControl
            className="editable-node__resize-handle"
            minHeight={120}
            minWidth={220}
            position="bottom-left"
            style={{ display: selected ? undefined : 'none' }}
            variant={ResizeControlVariant.Handle}
          />
          <NodeResizeControl
            className="editable-node__resize-handle"
            minHeight={120}
            minWidth={220}
            position="bottom-right"
            style={{ display: selected ? undefined : 'none' }}
            variant={ResizeControlVariant.Handle}
          />
        </>
      ) : null}

      <Handle className="editable-node__target editable-node__target--left" id="left-target" position={Position.Left} type="target" />
      <Handle className="editable-node__target editable-node__target--right" id="right-target" position={Position.Right} type="target" />
      <Handle className="editable-node__target editable-node__target--top" id="top-target" position={Position.Top} type="target" />
      <Handle className="editable-node__target editable-node__target--bottom" id="bottom-target" position={Position.Bottom} type="target" />

      <Handle className="editable-node__action editable-node__action--left" id="left-source" position={Position.Left} type="source" />
      <Handle className="editable-node__action editable-node__action--right" id="right-source" position={Position.Right} type="source" />
      <Handle className="editable-node__action editable-node__action--top" id="top-source" position={Position.Top} type="source" />
      <Handle className="editable-node__action editable-node__action--bottom" id="bottom-source" position={Position.Bottom} type="source" />

      {toolbarElement && typeof document !== 'undefined' ? createPortal(toolbarElement, document.body) : null}

      {!data.readOnly && openBlockMenuId && blockMenuPosition && typeof document !== 'undefined'
        ? createPortal(
            <div
              className="editable-node__block-menu editable-node__block-menu--floating nodrag nopan"
              onMouseDown={(event) => event.stopPropagation()}
              ref={blockMenuRef}
              style={blockMenuPosition}
            >
              <button onMouseDown={(event) => handleCopyBlock(event, openBlockMenuId)} type="button">
                复制单段
              </button>
              <button onMouseDown={handleCopyAllBlocks} type="button">
                复制全文
              </button>
              <button
                disabled={promptBlocks.length < 2}
                onMouseDown={(event) => handleMergeBlock(event, openBlockMenuId)}
                type="button"
              >
                合并段落
              </button>
              <button onMouseDown={(event) => handleDeleteBlock(event, openBlockMenuId)} type="button">
                删除段落
              </button>
            </div>,
            document.body,
          )
        : null}

      {isTitleEditing ? (
        <input
          className="editable-node__title editable-node__title--editing nodrag nopan"
          onBlur={endEditing}
          onChange={(event) => {
            const nextTitle = event.target.value
            setDraftTitle(nextTitle)

            if (!isTitleComposingRef.current) {
              commitTitle(nextTitle)
            }
          }}
          onCompositionEnd={(event) => {
            isTitleComposingRef.current = false
            const nextTitle = event.currentTarget.value
            setDraftTitle(nextTitle)
            commitTitle(nextTitle)
          }}
          onCompositionStart={() => {
            isTitleComposingRef.current = true
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commitTitle()
              titleInputRef.current?.blur()
            }
          }}
          placeholder="输入节点标题"
          ref={titleInputRef}
          value={draftTitle}
        />
      ) : (
        <div
          className="editable-node__title-text"
          onDoubleClickCapture={handleTitleDoubleClick}
          onMouseDownCapture={handlePreviewMouseDownCapture}
          onDoubleClick={handleTitleDoubleClick}
          title="双击编辑标题"
        >
          {titleValue}
        </div>
      )}

      <div className="editable-node__blocks">
        {promptBlocks.map((block) => {
          const isBlockEditing = isContentEditing && activeBlockId === block.id

          return (
            <section
              className={`editable-node__block${
                draggingBlockId === block.id ? ' editable-node__block--dragging' : ''
              }${dragOverBlockId === block.id ? ' editable-node__block--drop-target' : ''}${
                !data.readOnly && !isBlockEditing ? ' editable-node__block--draggable' : ''
              }`}
              data-block-id={block.id}
              draggable={!data.readOnly && !isBlockEditing}
              key={block.id}
              onDragEnd={handleBlockDragEnd}
              onDragOver={(event) => handleBlockDragOver(event, block.id)}
              onDragStart={(event) => handleBlockDragStart(event, block.id)}
              onDrop={(event) => handleBlockDrop(event, block.id)}
            >
              {isBlockEditing ? (
                <div
                  className="editable-node__content editable-node__content--editing nodrag nopan"
                  contentEditable
                  onBlur={endEditing}
                  onInput={() => handleContentInput(block.id)}
                  onKeyUp={handleSelectionChange}
                  onMouseUp={handleSelectionChange}
                  onPaste={(event) => handlePaste(event, block.id)}
                  ref={(element) => {
                    if (element) {
                      contentRefs.current.set(block.id, element)
                      return
                    }

                    contentRefs.current.delete(block.id)
                  }}
                  suppressContentEditableWarning
                />
              ) : (
                <div
                  className="editable-node__content editable-node__content--preview"
                  dangerouslySetInnerHTML={{ __html: getPreviewHtml(block.contentHtml) }}
                  onDoubleClickCapture={(event) => handleContentDoubleClick(event, block.id)}
                  onMouseDownCapture={handlePreviewMouseDownCapture}
                  onDoubleClick={(event) => handleContentDoubleClick(event, block.id)}
                  title="双击编辑段落"
                />
              )}
              {!data.readOnly ? (
                <div className="editable-node__block-actions nodrag nopan">
                  <button
                    aria-label="段落操作"
                    className="editable-node__block-icon-button"
                    onLostPointerCapture={handleBlockHandleLostPointerCapture}
                    onPointerCancel={handleBlockHandlePointerCancel}
                    onPointerDown={(event) => handleBlockHandlePointerDown(event, block.id)}
                    onPointerMove={handleBlockHandlePointerMove}
                    onPointerUp={handleBlockHandlePointerUp}
                    title="段落操作"
                    type="button"
                  >
                    ...
                  </button>
                </div>
              ) : null}
            </section>
          )
        })}
      </div>

      {!data.readOnly ? (
        <button className="editable-node__add-block nodrag nopan" onMouseDown={handleAddBlock} type="button">
          + 段落
        </button>
      ) : null}

      {contextMenuState.visible ? (
        <div
          className="editable-node__context-menu nodrag nopan"
          onMouseDown={(event) => event.stopPropagation()}
          style={{
            left: contextMenuState.left,
            top: contextMenuState.top,
          }}
        >
          <button onClick={handleCopyAllBlocks} type="button">
            复制全部段落
          </button>
        </div>
      ) : null}
    </div>
  )
}

function areEditableTextNodePropsEqual(
  prev: NodeProps<EditableTextNodeData>,
  next: NodeProps<EditableTextNodeData>,
) {
  return (
    prev.id === next.id &&
    prev.selected === next.selected &&
    prev.data.title === next.data.title &&
    prev.data.contentHtml === next.data.contentHtml &&
    prev.data.promptBlocks === next.data.promptBlocks &&
    prev.data.tone === next.data.tone &&
    prev.data.readOnly === next.data.readOnly
  )
}

export const EditableTextNode = memo(EditableTextNodeComponent, areEditableTextNodePropsEqual)
