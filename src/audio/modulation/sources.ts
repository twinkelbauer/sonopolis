import { carLoad, getCarCounters, onCarsChanged } from '../../core/cars'
import { getSignal } from '../../core/signalBus'
import { SIGNAL_NAMES } from '../../core/signals'
import { getSignalById, onPhaseChange } from '../../core/traffic'
import { viewport } from '../../core/viewport'

/**
 * Control sources for modulator devices, read from the map data in core/.
 * `level` sources return 0..1. `trigger` sources return a hit counter; the Signal device turns each
 * increment into an envelope. Add a source = add one entry to SOURCES.
 */
export interface ModSource {
  kind: 'level' | 'trigger'
  read(): number
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

// --- cars ---

let cityLoad = 0
onCarsChanged((list) => (cityLoad = mean(list.map((c) => carLoad(c.count)))))

function carsInView() {
  const b = viewport.getState().bounds
  if (!b) return cityLoad
  const [w, s, e, n] = b
  const inView = getCarCounters().filter((c) => c.lon >= w && c.lon <= e && c.lat >= s && c.lat <= n)
  return mean(inView.map((c) => carLoad(c.count)))
}

// --- traffic lights (only lights currently on screen count) ---

function greenShare() {
  const ids = viewport.getState().visibleIds
  if (!ids.length) return 0
  return ids.filter((id) => getSignalById(id)?.phase === 'green').length / ids.length
}

/** Leaky counter of visible phase changes: time constant TAU, FULL_RATE changes/s reads as 1. */
const TAU = 2
const FULL_RATE = 10
let activity = 0
let activityAt = performance.now()
let hits = 0

function decayActivity() {
  const now = performance.now()
  activity *= Math.exp(-(now - activityAt) / 1000 / TAU)
  activityAt = now
}

onPhaseChange((e) => {
  if (!viewport.getState().visibleIds.includes(e.id)) return
  decayActivity()
  activity += 1
  if (e.phase === 'green' || e.phase === 'red') hits++
})

export const SOURCES: Record<string, ModSource> = {
  ...Object.fromEntries(SIGNAL_NAMES.map((n): [string, ModSource] => [n, { kind: 'level', read: () => getSignal(n) }])),
  'cars in view': { kind: 'level', read: carsInView },
  'cars city': { kind: 'level', read: () => cityLoad },
  'lights green': { kind: 'level', read: greenShare },
  'light activity': {
    kind: 'level',
    read() {
      decayActivity()
      return Math.min(1, activity / (FULL_RATE * TAU))
    },
  },
  'light hit': { kind: 'trigger', read: () => hits },
}

export const SOURCE_NAMES = Object.keys(SOURCES)
