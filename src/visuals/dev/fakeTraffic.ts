import { emitPhaseChange, setTrafficSignals, type Phase, type TrafficSignal } from '../../core/traffic'

/**
 * DEV ONLY: fake traffic lights around the inner city so the map has something to show
 * before real data is wired. Not the data team's MockSource; delete once real data flows.
 *
 * Active with ?source=fake, or in dev when no ?source is given.
 */

const BBOX = { west: 9.975, south: 53.543, east: 10.015, north: 53.558 }
const INTERSECTIONS = 40
const AMBER_S = 3
const RED_AMBER_S = 1

interface FakeSignal extends TrafficSignal {
  cycle: number
  offset: number
  green: number
}

function phaseAt(s: FakeSignal, t: number): Phase {
  const x = (((t + s.offset) % s.cycle) + s.cycle) % s.cycle
  if (x < s.green) return 'green'
  if (x < s.green + AMBER_S) return 'amber'
  if (x < s.cycle - RED_AMBER_S) return 'red'
  return 'redAmber'
}

let started = false

export function shouldUseFakeTraffic(): boolean {
  const source = new URLSearchParams(location.search).get('source')
  return source === 'fake' || (import.meta.env.DEV && source === null)
}

export function startFakeTraffic() {
  if (started) return
  started = true

  const fakes: FakeSignal[] = []
  for (let i = 0; i < INTERSECTIONS; i++) {
    const lon = BBOX.west + Math.random() * (BBOX.east - BBOX.west)
    const lat = BBOX.south + Math.random() * (BBOX.north - BBOX.south)
    const cycle = 60 + Math.random() * 30 // drifting cycle lengths, like the real thing
    const offset = Math.random() * cycle
    // Four heads per intersection: two directions, opposite phases.
    for (let h = 0; h < 4; h++) {
      const green = cycle * 0.4
      fakes.push({
        id: `fake-${i}-${h}`,
        intersectionId: `fake-${i}`,
        lon: lon + (h % 2 ? 0.00012 : -0.00012),
        lat: lat + (h < 2 ? 0.00008 : -0.00008),
        kind: h === 3 ? 'pedestrian' : h === 2 ? 'bike' : 'car',
        cycle,
        offset: h % 2 ? offset + cycle / 2 : offset,
        green,
        phase: 'unknown',
      })
    }
  }

  const now = () => performance.now() / 1000
  for (const s of fakes) s.phase = phaseAt(s, now())
  setTrafficSignals(fakes)

  setInterval(() => {
    const t = now()
    for (const s of fakes) {
      const next = phaseAt(s, t)
      if (next !== s.phase) emitPhaseChange({ id: s.id, phase: next, prev: s.phase, ts: Date.now() })
    }
  }, 100)

  console.info(`[visuals] fake traffic: ${fakes.length} signals`)
}
