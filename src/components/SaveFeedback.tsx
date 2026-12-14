type SaveFeedbackMessage = {
  trigger: string
  label: string
  detail: string
}

export function SaveFeedback({ feedback }: { feedback: SaveFeedbackMessage | null }) {
  if (!feedback) return null

  return (
    <div
      aria-live="polite"
      className={`flow-save-feedback flow-save-feedback--${feedback.trigger}`}
      role="status"
    >
      <span aria-hidden="true" className="flow-save-feedback__icon">✓</span>
      <span className="flow-save-feedback__copy">
        <strong>{feedback.label}</strong>
        <span>{feedback.detail}</span>
      </span>
    </div>
  )
}
