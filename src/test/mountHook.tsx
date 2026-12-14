import { act, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'

export async function mountHook<T>(useSubject: () => T) {
  let value: T
  function Harness() {
    const result = useSubject()
    useLayoutEffect(() => { value = result }, [result])
    return null
  }
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const render = async () => { await act(async () => root.render(<Harness />)) }
  await render()
  return {
    get current() { return value },
    render,
    async unmount() { await act(async () => root.unmount()); container.remove() },
  }
}
