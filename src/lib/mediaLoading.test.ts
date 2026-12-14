import { expect, it } from 'vitest'
import { mapMediaInBatches } from './mediaLoading'

it('caps simultaneous reads at four and preserves input order', async () => {
  let running = 0
  let peak = 0
  const result = await mapMediaInBatches(Array.from({ length: 20 }, (_, index) => index), async index => {
    running += 1; peak = Math.max(peak, running)
    await new Promise(resolve => setTimeout(resolve, (20 - index) % 4))
    running -= 1
    return index * 2
  })
  expect(peak).toBe(4)
  expect(result).toEqual(Array.from({ length: 20 }, (_, index) => index * 2))
})

it('stops scheduling after a read failure and drains started reads before returning', async () => {
  const started: number[] = []
  let running = 0
  await expect(mapMediaInBatches([0, 1, 2, 3, 4, 5, 6, 7], async index => {
    started.push(index); running += 1
    try {
      if (index === 0) throw new Error('Unreadable source')
      await new Promise(resolve => setTimeout(resolve, 10))
      return index
    } finally { running -= 1 }
  })).rejects.toThrow('Unreadable source')
  expect(started).toEqual([0, 1, 2, 3])
  expect(running).toBe(0)
})
