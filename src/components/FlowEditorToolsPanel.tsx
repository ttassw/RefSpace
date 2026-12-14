import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { ImageToolMode } from './ImageNode'
import type { NodeTone } from './EditableTextNode'
import { canvasColorOptions, type CanvasColorValue } from '../lib/canvasColor'
import { getAnytypeBridgeBaseUrl, type AnytypeBridgeStatus, type AnytypeSpace } from '../lib/anytypeBridgeClient'
import type { AnytypeFlowBinding } from '../lib/anytypeSyncStorage'
import { videoFileAccept } from '../lib/mediaImport'
import {
  defaultShellFontScale, defaultShellSizeScale, shellFontScaleMin, shellFontScaleMax,
  shellSizeScaleMin, shellSizeScaleMax, shellScaleStep, toneOptions,
} from '../lib/editorPreferences'

type Setter<T> = Dispatch<SetStateAction<T>>

// Presentation receives actions. It never owns board documents, history or save sessions.
export type FlowEditorToolsPanelProps = {
  appearance: {
    shellFontScale: number
    shellSizeScale: number
    onShellFontScaleChange: (scale: number) => void
    onShellSizeScaleChange: (scale: number) => void
    mediaTitlesHidden: boolean
    setMediaTitlesHidden: Setter<boolean>
    gridVisible: boolean
    setGridVisible: Setter<boolean>
    canvasPaletteRef: RefObject<HTMLDivElement | null>
    tonePaletteRef: RefObject<HTMLDivElement | null>
    canvasPaletteOpen: boolean
    tonePaletteOpen: boolean
    setCanvasPaletteOpen: Setter<boolean>
    setTonePaletteOpen: Setter<boolean>
    activeCanvasColor: { background: string }
    canvasColor: CanvasColorValue
    handleCanvasColorChange: (value: CanvasColorValue) => void
    activeToneOption: { preview: string }
    activeTone: NodeTone
    handleApplyTone: (tone: NodeTone) => void
  }
  editing: {
    isReadonly: boolean
    selectedNodeIds: string[]
    selectedEdgeIds: string[]
    selectedImageNode: { id: string } | null
    activeImageTool: { nodeId: string; mode: NonNullable<ImageToolMode> } | null
    setActiveImageTool: Setter<{ nodeId: string; mode: NonNullable<ImageToolMode> } | null>
    canUndo: boolean
    canRedo: boolean
    handleAddNode: () => void
    handleAddCodexNode: () => void
    handleDuplicateSelection: () => void
    canUngroupSelection: boolean
    ungroupActionLabel: '移出组' | '解散组'
    handleUngroupSelection: () => void
    handleDeleteSelection: () => void
    handleUndo: () => void
    handleRedo: () => void
    handleFitView: () => void
  }
  anytype: {
    anytypeBinding: AnytypeFlowBinding
    anytypeStatus: AnytypeBridgeStatus | null
    anytypeSpaces: AnytypeSpace[]
    anytypeBusy: boolean
    anytypeStatusHint: string
    anytypeMessage: string
    updateAnytypeBinding: (binding: AnytypeFlowBinding) => void
    handleAnytypeConnect: () => void
    refreshAnytypeStatus: () => void
    handleManualAnytypeSync: () => void
  }
  files: {
    directUrl: string
    readonlyEmbedUrl: string
    localFileMessage: string
    localFileName: string
    workspaceDirectoryName: string
    isSaving: boolean
    isTauriDesktop: boolean
    directoryBindingPresentation: { actionLabel: string }
    boardFileInputRef: RefObject<HTMLInputElement | null>
    videoFileInputRef: RefObject<HTMLInputElement | null>
    importBoardFile: (file: File) => void
    importVideoFiles: (files: File[]) => void
    handleExportJson: () => void
    handleExportBoardFile: () => void
    handleExportPng: () => void
    handleSave: () => void
    copyToClipboard: (text: string) => void
  }
}

export function FlowEditorToolsPanel({ appearance, editing, anytype, files }: FlowEditorToolsPanelProps) {
  const {
    shellFontScale, shellSizeScale, onShellFontScaleChange, onShellSizeScaleChange, mediaTitlesHidden,
    setMediaTitlesHidden, gridVisible, setGridVisible, canvasPaletteRef, tonePaletteRef, canvasPaletteOpen,
    tonePaletteOpen, setCanvasPaletteOpen, setTonePaletteOpen, activeCanvasColor, canvasColor,
    handleCanvasColorChange, activeToneOption, activeTone, handleApplyTone
  } = appearance
  const {
    isReadonly, selectedNodeIds, selectedEdgeIds, selectedImageNode, activeImageTool, setActiveImageTool,
    canUndo, canRedo, handleAddNode, handleAddCodexNode, handleDuplicateSelection, handleDeleteSelection,
    canUngroupSelection, ungroupActionLabel, handleUngroupSelection, handleUndo, handleRedo, handleFitView
  } = editing
  const {
    anytypeBinding, anytypeStatus, anytypeSpaces, anytypeBusy, anytypeStatusHint, anytypeMessage,
    updateAnytypeBinding, handleAnytypeConnect, refreshAnytypeStatus, handleManualAnytypeSync
  } = anytype
  const {
    directUrl, readonlyEmbedUrl, localFileMessage, localFileName, workspaceDirectoryName, isSaving,
    isTauriDesktop, directoryBindingPresentation, boardFileInputRef, videoFileInputRef, importBoardFile,
    importVideoFiles, handleExportJson, handleExportBoardFile, handleExportPng, handleSave, copyToClipboard
  } = files
  return (
    <aside className="flow-dock">
      <section className="flow-dock__section">
        <p className="flow-dock__label">外框显示</p>
        <div className="flow-dock__shell-preferences">
          <label className="flow-dock__shell-preference" htmlFor="shell-font-scale">
            <span>外框字体大小</span>
            <output>{shellFontScale}%</output>
            <input
              aria-label="外框字体大小"
              id="shell-font-scale"
              max={shellFontScaleMax}
              min={shellFontScaleMin}
              onInput={(event) => onShellFontScaleChange(Number(event.currentTarget.value))}
              onDoubleClick={() => onShellFontScaleChange(defaultShellFontScale)}
              step={shellScaleStep}
              type="range"
              value={shellFontScale}
            />
          </label>
          <button className="flow-dock__scale-reset" onClick={() => onShellFontScaleChange(defaultShellFontScale)} type="button">
            恢复 80%
          </button>
          <label className="flow-dock__shell-preference" htmlFor="shell-size-scale">
            <span>外框占比大小</span>
            <output>{shellSizeScale}%</output>
            <input
              aria-label="外框占比大小"
              id="shell-size-scale"
              max={shellSizeScaleMax}
              min={shellSizeScaleMin}
              onInput={(event) => onShellSizeScaleChange(Number(event.currentTarget.value))}
              onDoubleClick={() => onShellSizeScaleChange(defaultShellSizeScale)}
              step={shellScaleStep}
              type="range"
              value={shellSizeScale}
            />
          </label>
          <button className="flow-dock__scale-reset" onClick={() => onShellSizeScaleChange(defaultShellSizeScale)} type="button">
            恢复 65%
          </button>
        </div>
      </section>
      <section className="flow-dock__section">
        <p className="flow-dock__label">媒体标题</p>
        <label className="flow-dock__media-title-setting">
          <input type="checkbox" checked={mediaTitlesHidden}
            onChange={(event) => setMediaTitlesHidden(event.target.checked)} />
          <span>隐藏图片与视频标题</span>
        </label>
      </section>
      <section className="flow-dock__section">
        <p className="flow-dock__label">编辑</p>
        <div className="flow-dock__grid">
          <button className="secondary-button" onClick={handleAddNode} type="button">
            添加节点
          </button>
          <button className="secondary-button" disabled={isReadonly} onClick={handleAddCodexNode} type="button">
            添加 CodexNode
          </button>
          <button
            className="secondary-button"
            disabled={selectedNodeIds.length === 0}
            onClick={handleDuplicateSelection}
            type="button"
          >
            复制节点
          </button>
          <button
            className="secondary-button"
            disabled={!canUngroupSelection}
            onClick={handleUngroupSelection}
            title={`${ungroupActionLabel}（Cmd/Ctrl+Shift+G，也可 Shift+G）`}
            type="button"
          >
            {ungroupActionLabel}
          </button>
          <button
            className="secondary-button"
            disabled={selectedNodeIds.length === 0 && selectedEdgeIds.length === 0}
            onClick={handleDeleteSelection}
            type="button"
          >
            删除选中
          </button>
        </div>
      </section>

      {selectedImageNode ? (
        <section className="flow-dock__section">
          <p className="flow-dock__label">图片</p>
          <div className="flow-dock__grid">
            <button
              className={`secondary-button${activeImageTool?.nodeId === selectedImageNode.id && activeImageTool.mode === 'draw' ? ' secondary-button--active' : ''}`}
              onClick={() =>
                setActiveImageTool((current) =>
                  current?.nodeId === selectedImageNode.id && current.mode === 'draw'
                    ? null
                    : { nodeId: selectedImageNode.id, mode: 'draw' },
                )
              }
              type="button"
            >
              画笔 D
            </button>
            <button
              className={`secondary-button${activeImageTool?.nodeId === selectedImageNode.id && activeImageTool.mode === 'erase' ? ' secondary-button--active' : ''}`}
              onClick={() =>
                setActiveImageTool((current) =>
                  current?.nodeId === selectedImageNode.id && current.mode === 'erase'
                    ? null
                    : { nodeId: selectedImageNode.id, mode: 'erase' },
                )
              }
              type="button"
            >
              橡皮 E
            </button>
            <button className="secondary-button" onClick={() => setActiveImageTool(null)} type="button">
              退出绘制
            </button>
          </div>
          <p className="flow-dock__hint">选中图片后按 D 绘制，按 E 橡皮擦，按 Esc 退出。绘制层会跟随图片缩放与移动。</p>
        </section>
      ) : null}

      <section className="flow-dock__section">
        <p className="flow-dock__label">历史</p>
        <div className="flow-dock__grid">
          <button className="secondary-button" disabled={!canUndo} onClick={handleUndo} type="button">
            撤销
          </button>
          <button className="secondary-button" disabled={!canRedo} onClick={handleRedo} type="button">
            重做
          </button>
          <button className="secondary-button" onClick={handleFitView} type="button">
            适配视图
          </button>
          <button className="secondary-button" onClick={() => setGridVisible((current) => !current)} type="button">
            {gridVisible ? '隐藏网格' : '显示网格'}
          </button>
        </div>
      </section>

      <section className="flow-dock__section">
        <div className="flow-dock__palette-stack">
          <div className="flow-dock__palette" ref={canvasPaletteRef}>
            <button
              aria-expanded={canvasPaletteOpen}
              className={`flow-dock__palette-trigger${canvasPaletteOpen ? ' flow-dock__palette-trigger--active' : ''}`}
              onClick={() => {
                setCanvasPaletteOpen((current) => !current)
                setTonePaletteOpen(false)
              }}
              type="button"
            >
              <span className="flow-dock__palette-label">画布颜色</span>
              <span className="flow-dock__palette-preview" style={{ background: activeCanvasColor.background }} />
              <span className="flow-dock__palette-caret">{canvasPaletteOpen ? '▴' : '▾'}</span>
            </button>

            {canvasPaletteOpen ? (
              <div className="flow-dock__palette-menu">
                {canvasColorOptions.map((option) => (
                  <button
                    aria-label={option.label}
                    className={`flow-dock__palette-swatch${canvasColor === option.id ? ' flow-dock__palette-swatch--active' : ''}`}
                    key={option.id}
                    onClick={() => {
                      handleCanvasColorChange(option.id)
                      setCanvasPaletteOpen(false)
                    }}
                    title={option.label}
                    type="button"
                  >
                    <span className="flow-dock__palette-swatch-fill" style={{ background: option.background }} />
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flow-dock__palette" ref={tonePaletteRef}>
            <button
              aria-expanded={tonePaletteOpen}
              className={`flow-dock__palette-trigger${tonePaletteOpen ? ' flow-dock__palette-trigger--active' : ''}`}
              onClick={() => {
                setTonePaletteOpen((current) => !current)
                setCanvasPaletteOpen(false)
              }}
              type="button"
            >
              <span className="flow-dock__palette-label">节点样式</span>
              <span className="flow-dock__palette-preview" style={{ background: activeToneOption.preview }} />
              <span className="flow-dock__palette-caret">{tonePaletteOpen ? '▴' : '▾'}</span>
            </button>

            {tonePaletteOpen ? (
              <div className="flow-dock__palette-menu">
                {toneOptions.map((option) => (
                  <button
                    aria-label={option.label}
                    className={`flow-dock__palette-swatch${activeTone === option.tone ? ' flow-dock__palette-swatch--active' : ''}`}
                    key={option.tone}
                    onClick={() => {
                      handleApplyTone(option.tone)
                      setTonePaletteOpen(false)
                    }}
                    title={option.label}
                    type="button"
                  >
                    <span className="flow-dock__palette-swatch-fill" style={{ background: option.preview }} />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <section className="flow-dock__section">
        <p className="flow-dock__label">同步</p>
        <p className="flow-dock__label">Anytype</p>
        <div className="flow-dock__stack">
          <button
            className="secondary-button"
            onClick={() => void handleAnytypeConnect()}
            type="button"
          >
            {anytypeBusy ? '连接中…' : anytypeStatus?.connected ? '重新连接 Anytype' : '连接 Anytype'}
          </button>
          <button className="secondary-button" onClick={() => void refreshAnytypeStatus()} type="button">
            刷新状态
          </button>
        </div>
        <div className="flow-dock__field">
          <label className="flow-dock__field-label" htmlFor="anytype-space-select">
            Space
          </label>
          <select
            className="flow-dock__select"
            id="anytype-space-select"
            onChange={(event) =>
              updateAnytypeBinding({
                ...anytypeBinding,
                spaceId: event.target.value,
              })
            }
            value={anytypeBinding.spaceId}
          >
            <option value="">选择 Anytype space</option>
            {anytypeSpaces.map((space) => (
              <option key={space.id} value={space.id}>
                {space.name}
              </option>
            ))}
          </select>
        </div>
        <label className="flow-dock__checkbox">
          <input
            checked={anytypeBinding.syncEnabled}
            onChange={(event) =>
              updateAnytypeBinding({
                ...anytypeBinding,
                syncEnabled: event.target.checked,
              })
            }
            type="checkbox"
          />
          <span>保存时自动同步到 Anytype</span>
        </label>
        <div className="flow-dock__stack">
          <button
            className="secondary-button"
            disabled={!anytypeStatus?.connected || !anytypeBinding.spaceId}
            onClick={() => void handleManualAnytypeSync()}
            type="button"
          >
            立即同步
          </button>
          <button
            className="secondary-button"
            onClick={() => void copyToClipboard(getAnytypeBridgeBaseUrl())}
            type="button"
          >
            复制 Bridge 地址
          </button>
        </div>
        <p className="flow-dock__hint">
          {anytypeStatusHint}
        </p>
        {anytypeBinding.lastSyncedAt ? (
          <p className="flow-dock__hint">
            最近同步：{new Date(anytypeBinding.lastSyncedAt).toLocaleString()}
          </p>
        ) : null}
        {anytypeMessage ? <p className="flow-dock__hint">{anytypeMessage}</p> : null}
      </section>

      <section className="flow-dock__section">
        <p className="flow-dock__label">文件</p>
        <div className="flow-dock__grid">
          <button className="secondary-button" onClick={handleExportJson} type="button">
            导出 JSON
          </button>
          <button className="secondary-button" onClick={() => void handleExportBoardFile()} type="button">
            导出白板（含图片）
          </button>
          <button className="secondary-button" onClick={() => void handleExportPng()} type="button">
            导出 PNG
          </button>
          <button className="secondary-button" onClick={() => void copyToClipboard(directUrl)} type="button">
            复制编辑链接
          </button>
          <button className="secondary-button" onClick={() => void copyToClipboard(readonlyEmbedUrl)} type="button">
            复制嵌入链接
          </button>
        </div>
        <input
          accept=".json,.roleflow.json,application/json"
          className="flow-hidden-file-input"
          onChange={(event) => {
            const file = event.target.files?.[0]

            if (file) {
              void importBoardFile(file)
            }
          }}
          ref={boardFileInputRef}
          type="file"
        />
        <input
          accept={videoFileAccept}
          className="flow-hidden-file-input"
          multiple
          onChange={(event) => {
            const files = Array.from(event.target.files ?? [])

            if (files.length > 0) {
              void importVideoFiles(files)
            }

            if (videoFileInputRef.current) {
              videoFileInputRef.current.value = ''
            }
          }}
          ref={videoFileInputRef}
          type="file"
        />
        <button className="primary-button flow-dock__save" disabled={isSaving} onClick={() => void handleSave()} type="button">
          {isSaving
            ? '保存中…'
            : isTauriDesktop
              ? '保存'
              : directoryBindingPresentation.actionLabel}
        </button>
        {localFileMessage ? <p className="flow-dock__hint">{localFileMessage}</p> : null}
        {localFileName ? <p className="flow-dock__hint">{`已关联项目文件：${localFileName}`}</p> : null}
        {workspaceDirectoryName ? <p className="flow-dock__hint">{`工作目录：${workspaceDirectoryName}`}</p> : null}
        <p className="flow-dock__hint">快捷键：Ctrl/Cmd+S 保存，Ctrl/Cmd+Z 撤销，Delete 删除，Ctrl/Cmd+D 复制。</p>
        <p className="flow-dock__hint">支持直接粘贴图片到白板，图片会作为可连线、可分组、可查看细节的节点插入。</p>
        <p className="flow-dock__hint">从节点右侧拖到空白处，会自动生成并连接新节点。</p>
      </section>
    </aside>
  )
}
