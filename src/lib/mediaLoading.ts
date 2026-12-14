// Keep file reads bounded and finish started work before surfacing an error.
export async function mapMediaInBatches<T, R>(items: readonly T[], load: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let nextIndex = 0
  let failed = false
  const workers = Array.from({ length: Math.min(4, items.length) }, async () => {
    while (!failed && nextIndex < items.length) {
      const index = nextIndex++
      try { results[index] = await load(items[index]) }
      catch (error) { failed = true; throw error }
    }
  })
  const outcomes = await Promise.allSettled(workers)
  const failure = outcomes.find((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected')
  if (failure) throw failure.reason
  return results
}
