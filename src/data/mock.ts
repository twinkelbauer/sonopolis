import { setSignal } from '../core/signalBus'
import { SIGNAL_NAMES, type SignalName } from '../core/signals'

/** Slow random walk for every signal (except `skip`), so audio/visuals always have something to react to. */
export function startMock(skip: Set<SignalName> = new Set(), intervalMs = 500): () => void {
  const names = SIGNAL_NAMES.filter((n) => !skip.has(n))
  const values = Object.fromEntries(names.map((n) => [n, Math.random()])) as Record<SignalName, number>
  const id = setInterval(() => {
    for (const n of names) {
      values[n] = Math.min(1, Math.max(0, values[n] + (Math.random() - 0.5) * 0.08))
      setSignal(n, values[n])
    }
  }, intervalMs)
  return () => clearInterval(id)
}
