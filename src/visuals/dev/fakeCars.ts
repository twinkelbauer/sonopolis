import { setCarCounters, type CarCounter } from '../../core/cars'

/**
 * DEV ONLY: fake car counting stations so the cars layer has something to show without the backend.
 * Counts drift every few seconds (the real feed only changes every 5 minutes). Active with ?source=fake.
 */

const BBOX = { west: 9.94, south: 53.53, east: 10.06, north: 53.58 }
const STATIONS = 60

let started = false

export function startFakeCars() {
  if (started) return
  started = true

  const cars: CarCounter[] = Array.from({ length: STATIONS }, (_, i) => ({
    id: `fake-car-${i}`,
    lon: BBOX.west + Math.random() * (BBOX.east - BBOX.west),
    lat: BBOX.south + Math.random() * (BBOX.north - BBOX.south),
    count: Math.round(Math.random() ** 2 * 250),
    ts: Date.now(),
  }))
  setCarCounters(cars)

  setInterval(() => {
    const c = cars[Math.floor(Math.random() * cars.length)]
    const next = { ...c, count: Math.max(0, Math.min(260, c.count + Math.round((Math.random() - 0.5) * 80))), ts: Date.now() }
    cars[cars.indexOf(c)] = next
    setCarCounters([next])
  }, 1500)
}
