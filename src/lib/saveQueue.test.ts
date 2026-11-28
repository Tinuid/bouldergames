import { describe, it, expect } from 'vitest'
import { createSaveQueue, type SaveSettled } from './saveQueue'

// Ein von außen steuerbarer Request.
function deferred() {
  let resolve!: () => void
  let reject!: (e: unknown) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

// Alle anstehenden Microtasks abarbeiten.
const flush = () => new Promise((r) => setTimeout(r, 0))

function setup() {
  const sent: number[] = []
  const requests: ReturnType<typeof deferred>[] = []
  const settled: SaveSettled[] = []
  const queue = createSaveQueue<number>(
    (v) => {
      sent.push(v)
      const d = deferred()
      requests.push(d)
      return d.promise
    },
    (s) => settled.push(s),
  )
  return { queue, sent, requests, settled }
}

describe('createSaveQueue', () => {
  it('sendet einen einzelnen Stand und meldet Erfolg', async () => {
    const { queue, sent, requests, settled } = setup()
    queue.push(1)
    await flush()
    expect(sent).toEqual([1])
    expect(queue.busy).toBe(true)
    requests[0].resolve()
    await flush()
    expect(queue.busy).toBe(false)
    expect(settled).toEqual([{ ok: true }])
  })

  it('höchstens ein Request gleichzeitig, danach nur der letzte Wunschstand', async () => {
    const { queue, sent, requests, settled } = setup()
    queue.push(1) // Tap 1
    await flush()
    queue.push(2) // Tap 2 – während Tap 1 läuft
    queue.push(3) // Tap 3 – überholt Tap 2
    await flush()
    expect(sent).toEqual([1])
    requests[0].resolve()
    await flush()
    expect(sent).toEqual([1, 3])
    expect(queue.busy).toBe(true)
    expect(settled).toEqual([])
    requests[1].resolve()
    await flush()
    expect(settled).toEqual([{ ok: true }])
    expect(queue.busy).toBe(false)
  })

  it('ein Fehler verwirft den gemerkten Stand und meldet ihn', async () => {
    const { queue, sent, requests, settled } = setup()
    queue.push(1)
    await flush()
    queue.push(2)
    const boom = new Error('offline')
    requests[0].reject(boom)
    await flush()
    expect(sent).toEqual([1])
    expect(queue.busy).toBe(false)
    expect(settled).toEqual([{ ok: false, error: boom }])
  })

  it('nach einem Fehler geht es mit dem nächsten Tipp normal weiter', async () => {
    const { queue, sent, requests, settled } = setup()
    queue.push(1)
    await flush()
    requests[0].reject(new Error('offline'))
    await flush()
    queue.push(5)
    await flush()
    requests[1].resolve()
    await flush()
    expect(sent).toEqual([1, 5])
    expect(settled.map((s) => s.ok)).toEqual([false, true])
  })

  it('ein synchroner Wurf in send kommt als Fehler an', async () => {
    const settled: SaveSettled[] = []
    const queue = createSaveQueue<number>(
      () => {
        throw new Error('sync')
      },
      (s) => settled.push(s),
    )
    queue.push(1)
    await flush()
    expect(settled).toHaveLength(1)
    expect(settled[0].ok).toBe(false)
    expect(queue.busy).toBe(false)
  })

  it('ist schon beim Einreihen beschäftigt (Prop-Sync ruht sofort)', () => {
    const { queue } = setup()
    queue.push(1)
    expect(queue.busy).toBe(true)
  })
})
