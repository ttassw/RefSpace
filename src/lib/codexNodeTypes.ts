export type CodexNodeOutputType = 'text' | 'jobs_jsonl' | 'image'

export type CodexNodeMode =
  | 'expand_content'
  | 'make_storyboard_text'
  | 'make_video_prompts'
  | 'make_jobs_jsonl'
  | 'rewrite_with_review'

export type CodexNodeStatus = 'idle' | 'running' | 'succeeded' | 'failed'

export type CodexNodeTextOptions = {
  outputFormat: 'markdown' | 'plain_text' | 'json' | 'jsonl'
  createOneNodePerShot?: boolean
}

export type CodexNodeJobOptions = {
  provider: 'jimeng' | 'seedance' | 'custom'
  mode: 'text_to_video' | 'image_to_video'
  aspectRatio: '16:9' | '9:16' | '1:1'
  duration: number
  outputDir: string
}

export type CodexNodeImageOptions = {
  provider: 'codex_cli'
  aspectRatio: '16:9' | '9:16' | '1:1'
  size: string
}

export type CodexNodeImagePrompt = {
  prompt: string
  title?: string
}

export type CodexNodeData = {
  kind: 'codexNode'
  title: string
  instruction: string
  mode: CodexNodeMode
  outputType: CodexNodeOutputType
  status: CodexNodeStatus
  lastRunAt: string | null
  lastOutputNodeIds: string[]
  textOptions?: CodexNodeTextOptions
  jobOptions?: CodexNodeJobOptions
  imageOptions?: CodexNodeImageOptions
  error?: string | null
  onRun?: () => void
  onDataChange?: (patch: Partial<CodexNodeData>) => void
}

export type StoredCodexNodeData = Omit<CodexNodeData, 'onRun' | 'onDataChange'>

export const CODEX_NODE_MODES: CodexNodeMode[] = [
  'expand_content',
  'make_storyboard_text',
  'make_video_prompts',
  'make_jobs_jsonl',
  'rewrite_with_review',
]

export const CODEX_NODE_OUTPUT_TYPES: CodexNodeOutputType[] = ['text', 'jobs_jsonl', 'image']
export const CODEX_NODE_STATUSES: CodexNodeStatus[] = ['idle', 'running', 'succeeded', 'failed']

const DEFAULT_TEXT_OPTIONS: CodexNodeTextOptions = {
  outputFormat: 'markdown',
  createOneNodePerShot: false,
}

const DEFAULT_JOB_OPTIONS: CodexNodeJobOptions = {
  provider: 'jimeng',
  mode: 'image_to_video',
  aspectRatio: '16:9',
  duration: 5,
  outputDir: 'outputs/video',
}

const DEFAULT_IMAGE_OPTIONS: CodexNodeImageOptions = {
  provider: 'codex_cli',
  aspectRatio: '16:9',
  size: '1536x1024',
}

export const DEFAULT_CODEX_NODE_DATA: StoredCodexNodeData = {
  kind: 'codexNode',
  title: 'CodexNode',
  instruction: '',
  mode: 'expand_content',
  outputType: 'text',
  status: 'idle',
  lastRunAt: null,
  lastOutputNodeIds: [],
  textOptions: DEFAULT_TEXT_OPTIONS,
  jobOptions: DEFAULT_JOB_OPTIONS,
  imageOptions: DEFAULT_IMAGE_OPTIONS,
  error: null,
}

function isCodexNodeMode(value: unknown): value is CodexNodeMode {
  return CODEX_NODE_MODES.includes(value as CodexNodeMode)
}

function isCodexNodeOutputType(value: unknown): value is CodexNodeOutputType {
  return CODEX_NODE_OUTPUT_TYPES.includes(value as CodexNodeOutputType)
}

function isCodexNodeStatus(value: unknown): value is CodexNodeStatus {
  return CODEX_NODE_STATUSES.includes(value as CodexNodeStatus)
}

function normalizeTextOptions(value: unknown): CodexNodeTextOptions {
  const candidate = value && typeof value === 'object' ? value as Partial<CodexNodeTextOptions> : {}
  const outputFormat = ['markdown', 'plain_text', 'json', 'jsonl'].includes(candidate.outputFormat ?? '')
    ? candidate.outputFormat as CodexNodeTextOptions['outputFormat']
    : DEFAULT_TEXT_OPTIONS.outputFormat

  return {
    outputFormat,
    createOneNodePerShot: typeof candidate.createOneNodePerShot === 'boolean'
      ? candidate.createOneNodePerShot
      : DEFAULT_TEXT_OPTIONS.createOneNodePerShot,
  }
}

function normalizeJobOptions(value: unknown): CodexNodeJobOptions {
  const candidate = value && typeof value === 'object' ? value as Partial<CodexNodeJobOptions> : {}
  const provider = ['jimeng', 'seedance', 'custom'].includes(candidate.provider ?? '')
    ? candidate.provider as CodexNodeJobOptions['provider']
    : DEFAULT_JOB_OPTIONS.provider
  const mode = ['text_to_video', 'image_to_video'].includes(candidate.mode ?? '')
    ? candidate.mode as CodexNodeJobOptions['mode']
    : DEFAULT_JOB_OPTIONS.mode
  const aspectRatio = ['16:9', '9:16', '1:1'].includes(candidate.aspectRatio ?? '')
    ? candidate.aspectRatio as CodexNodeJobOptions['aspectRatio']
    : DEFAULT_JOB_OPTIONS.aspectRatio

  return {
    provider,
    mode,
    aspectRatio,
    duration: typeof candidate.duration === 'number' && Number.isFinite(candidate.duration) && candidate.duration > 0
      ? candidate.duration
      : DEFAULT_JOB_OPTIONS.duration,
    outputDir: typeof candidate.outputDir === 'string' && candidate.outputDir.trim().length > 0
      ? candidate.outputDir.trim()
      : DEFAULT_JOB_OPTIONS.outputDir,
  }
}

function normalizeImageOptions(value: unknown): CodexNodeImageOptions {
  const candidate = value && typeof value === 'object' ? value as Partial<CodexNodeImageOptions> : {}
  const aspectRatio = ['16:9', '9:16', '1:1'].includes(candidate.aspectRatio ?? '')
    ? candidate.aspectRatio as CodexNodeImageOptions['aspectRatio']
    : DEFAULT_IMAGE_OPTIONS.aspectRatio

  return {
    provider: 'codex_cli',
    aspectRatio,
    size: typeof candidate.size === 'string' && candidate.size.trim().length > 0
      ? candidate.size.trim()
      : DEFAULT_IMAGE_OPTIONS.size,
  }
}

export function normalizeStoredCodexNodeData(data: Partial<StoredCodexNodeData> | null | undefined): StoredCodexNodeData {
  return {
    kind: 'codexNode',
    title: typeof data?.title === 'string' && data.title.trim().length > 0
      ? data.title
      : DEFAULT_CODEX_NODE_DATA.title,
    instruction: typeof data?.instruction === 'string' ? data.instruction : DEFAULT_CODEX_NODE_DATA.instruction,
    mode: isCodexNodeMode(data?.mode) ? data.mode : DEFAULT_CODEX_NODE_DATA.mode,
    outputType: isCodexNodeOutputType(data?.outputType) ? data.outputType : DEFAULT_CODEX_NODE_DATA.outputType,
    status: isCodexNodeStatus(data?.status) ? data.status : DEFAULT_CODEX_NODE_DATA.status,
    lastRunAt: typeof data?.lastRunAt === 'string' ? data.lastRunAt : null,
    lastOutputNodeIds: Array.isArray(data?.lastOutputNodeIds)
      ? data.lastOutputNodeIds.filter((nodeId): nodeId is string => typeof nodeId === 'string' && nodeId.trim().length > 0)
      : [],
    textOptions: normalizeTextOptions(data?.textOptions),
    jobOptions: normalizeJobOptions(data?.jobOptions),
    imageOptions: normalizeImageOptions(data?.imageOptions),
    error: typeof data?.error === 'string' ? data.error : null,
  }
}

export function toStoredCodexNodeData(data: CodexNodeData | StoredCodexNodeData): StoredCodexNodeData {
  return normalizeStoredCodexNodeData(data)
}

export function getCodexOutputNodeTitle(data: Pick<CodexNodeData, 'mode' | 'outputType'>) {
  if (data.outputType === 'jobs_jsonl') {
    return 'video_jobs.jsonl'
  }

  if (data.outputType === 'image') {
    return 'Generated image prompt'
  }

  switch (data.mode) {
    case 'expand_content':
      return 'Content expansion output'
    case 'make_storyboard_text':
      return 'Storyboard text output'
    case 'make_video_prompts':
      return 'Video prompts output'
    case 'rewrite_with_review':
      return 'Review rewrite output'
    case 'make_jobs_jsonl':
      return 'Jobs JSONL draft'
    default:
      return 'Codex output'
  }
}
