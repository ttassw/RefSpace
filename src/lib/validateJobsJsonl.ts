export type ValidateJobsJsonlResult = {
  ok: boolean
  errors: string[]
}

const requiredFields = ['shot_id', 'mode', 'provider', 'prompt', 'duration', 'aspect_ratio', 'output_dir'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function validateJobsJsonl(text: string): ValidateJobsJsonlResult {
  const errors: string[] = []
  const lines = text.split(/\r?\n/)

  lines.forEach((line, index) => {
    const trimmedLine = line.trim()

    if (!trimmedLine) {
      return
    }

    let parsed: unknown

    try {
      parsed = JSON.parse(trimmedLine)
    } catch (error) {
      errors.push(`Line ${index + 1}: invalid JSON${error instanceof Error ? ` (${error.message})` : ''}.`)
      return
    }

    if (!isRecord(parsed)) {
      errors.push(`Line ${index + 1}: job must be a JSON object.`)
      return
    }

    for (const field of requiredFields) {
      if (!(field in parsed)) {
        errors.push(`Line ${index + 1}: missing required field "${field}".`)
      }
    }
  })

  if (lines.every((line) => line.trim().length === 0)) {
    errors.push('JSONL content is empty.')
  }

  return {
    ok: errors.length === 0,
    errors,
  }
}
