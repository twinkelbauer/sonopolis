import { onCarsChanged } from '../../core/cars'
import { onPhaseChange } from '../../core/traffic'

/**
 * Shared pulse clock for all deck layers: every phase change starts a pulse at 1
 * that decays exponentially to 0. Layers read it with pulseOf(id, now).
 */

export const pulseSettings = { decayMs: 700 }

const startedAt = new Map<string, number>()
let version = 0

onPhaseChange((e) => {
  startedAt.set(e.id, performance.now())
  version++
})

/** Car stations pulse (key `car:<id>`) when their count changes; the first value seen does not pulse. */
const carCounts = new Map<string, number>()
onCarsChanged((list) => {
  const now = performance.now()
  for (const c of list) {
    const prev = carCounts.get(c.id)
    if (prev !== undefined && prev !== c.count) startedAt.set(`car:${c.id}`, now)
    carCounts.set(c.id, c.count)
  }
})

/** 0..1, 1 right after a phase change. */
export function pulseOf(id: string, now: number): number {
  const t0 = startedAt.get(id)
  if (t0 === undefined) return 0
  const v = Math.exp(-(now - t0) / pulseSettings.decayMs)
  if (v < 0.01) {
    startedAt.delete(id)
    return 0
  }
  return v
}

/** True while any pulse is still fading (the overlay keeps redrawing). */
export function isAnimating(): boolean {
  return startedAt.size > 0
}

/** Increments on every phase change (use as a deck updateTrigger for colors). */
export function phaseVersion(): number {
  return version
}
